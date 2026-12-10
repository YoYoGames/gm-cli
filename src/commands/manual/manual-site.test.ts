/**
 * Copyright 2026, Opera Norway AS
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at:
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import fs from "node:fs/promises";
import nodeOs from "node:os";
import nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeContext } from "~/test-utils";
import {
  findBestEntry,
  parseTopicsFile,
  searchManualSite,
  resolveArticleLink,
  toArticleUrl,
  type ManualEntry,
} from "./manual-site";

const ENTRIES: ManualEntry[] = [
  {
    title: "array_pop",
    summary: "This function will remove the last element in the given array.",
    relUrl: "GameMaker_Language/GML_Reference/Variable_Functions/array_pop.htm",
  },
  {
    title: "array_last",
    summary: "Returns the last element. To remove it use array_pop.",
    relUrl:
      "GameMaker_Language/GML_Reference/Variable_Functions/array_last.htm",
  },
  {
    title: "Data Structures",
    summary: "Data structures such as lists, maps and grids.",
    relUrl:
      "GameMaker_Language/GML_Reference/Data_Structures/Data_Structures.htm",
  },
  {
    title: "ds_list_create",
    summary: "Creates a new list data structure.",
    relUrl:
      "GameMaker_Language/GML_Reference/Data_Structures/DS_Lists/ds_list_create.htm",
  },
];

const metadata = Object.fromEntries(ENTRIES.map((e, i) => [String(i), e]));
const wrap = (value: unknown) => `rh._.exports(${JSON.stringify(value)});`;

describe("parseTopicsFile", () => {
  it("parses a plain JSON payload", () => {
    expect(parseTopicsFile(wrap({ metadata })).map((e) => e.title)).toEqual(
      ENTRIES.map((e) => e.title),
    );
  });

  it("parses a payload that is JSON-encoded twice", () => {
    expect(parseTopicsFile(wrap(JSON.stringify({ metadata })))).toHaveLength(
      ENTRIES.length,
    );
  });

  it("rejects an unrecognised format", () => {
    expect(() => parseTopicsFile("<html></html>")).toThrow();
  });

  it("rejects a payload of the wrong shape", () => {
    expect(() =>
      parseTopicsFile(wrap({ metadata: { 0: { title: 1 } } })),
    ).toThrow();
  });
});

describe("findBestEntry", () => {
  it("prefers an exact title match", () => {
    expect(findBestEntry(ENTRIES, "array_pop")?.title).toBe("array_pop");
  });

  it("matches multi-word queries against titles", () => {
    expect(findBestEntry(ENTRIES, "data structures")?.title).toBe(
      "Data Structures",
    );
  });

  it("is case-insensitive", () => {
    expect(findBestEntry(ENTRIES, "ARRAY_POP")?.title).toBe("array_pop");
  });

  it("falls back to summary text", () => {
    expect(findBestEntry(ENTRIES, "grids")?.title).toBe("Data Structures");
  });

  it("returns undefined when nothing matches or the query is empty", () => {
    expect(findBestEntry(ENTRIES, "zzzzqqqq")).toBeUndefined();
    expect(findBestEntry(ENTRIES, "   ")).toBeUndefined();
  });
});

describe("toArticleUrl", () => {
  it("builds a URL from channel and language", () => {
    expect(toArticleUrl("a/b.htm", "de", "beta")).toBe(
      "https://manual.gamemaker.io/beta/de/a/b.htm",
    );
  });
});

describe("searchManualSite", () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(nodePath.join(nodeOs.tmpdir(), "gm-manual-test-"));
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  // The shared cache goes under a fake home directory inside the temp directory
  const makeCtx = (fetch: unknown, env: { CI?: boolean } = {}) =>
    fakeContext({
      fetch: fetch as typeof globalThis.fetch,
      fs,
      path: nodePath,
      env: {
        CI: env.CI,
        GAMEMAKER_CLI_CACHE_DIR: undefined,
        GAMEMAKER_CLI_LICENSE: undefined,
        GAMEMAKER_CLI_UNSTABLE_FEATURES: undefined,
        NO_COLOR: undefined,
        LOCALAPPDATA: undefined,
        PROGRAMDATA: undefined,
        XDG_CACHE_HOME: undefined,
      },
      os: {
        platform: () => "linux",
        homedir: () => nodePath.join(tmp, "home"),
        tmpdir: () => nodePath.join(tmp, "tmpdir"),
      },
    });

  const ARTICLE_HTML =
    "<body><h1>array_pop</h1><p>Removes the <i>last</i> element.</p></body>";

  /** Serves the index and article pages; `article` controls the article response. */
  const makeFetch = (article: () => Response | Promise<Response>) =>
    vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("search_topics.js")) {
        return new Response(wrap({ metadata }));
      }
      return article();
    });

  const isIndexCall = (call: unknown[]) =>
    String(call[0]).endsWith("search_topics.js");

  it("fetches the index, then the best matching article as Markdown", async () => {
    const fetch = makeFetch(() => new Response(ARTICLE_HTML));
    const result = await searchManualSite(
      makeCtx(fetch),
      "array_pop",
      "en",
      "monthly",
    );
    const url =
      "https://manual.gamemaker.io/monthly/en/GameMaker_Language/GML_Reference/Variable_Functions/array_pop.htm";
    expect(fetch).toHaveBeenCalledWith(
      "https://manual.gamemaker.io/monthly/en/whxdata/search_topics.js",
    );
    expect(fetch).toHaveBeenCalledWith(url);
    expect(result).toEqual({
      url,
      content: "# array_pop\n\nRemoves the *last* element.",
    });
  });

  it("falls back to the index summary when the article request fails", async () => {
    const fetch = makeFetch(() => new Response("nope", { status: 404 }));
    const result = await searchManualSite(
      makeCtx(fetch),
      "array_pop",
      "en",
      "lts",
    );
    expect(result?.content).toBe(
      `# array_pop\n\n${ENTRIES[0]?.summary ?? ""}\n`,
    );
  });

  it("removes control characters from the index summary fallback", async () => {
    const dirty = [
      {
        title: "evil\u001b[2Jtitle",
        summary: "line one\u001b]0;pwned\u0007\n\tline two",
        relUrl: "a/evil.htm",
      },
    ];
    const fetch = vi
      .fn()
      .mockImplementation(async (url: string) =>
        url.endsWith("search_topics.js")
          ? new Response(wrap({ metadata: { 0: dirty[0] } }))
          : new Response("nope", { status: 404 }),
      );
    const result = await searchManualSite(makeCtx(fetch), "evil", "en", "lts");
    expect(result?.content).toBe(
      "# evil[2Jtitle\n\nline one]0;pwned\n\tline two\n",
    );
  });

  it("falls back to the index summary when the article has no content", async () => {
    const fetch = makeFetch(() => new Response("<html><body></body></html>"));
    const result = await searchManualSite(
      makeCtx(fetch),
      "array_pop",
      "en",
      "lts",
    );
    expect(result?.content).toContain("# array_pop");
    expect(result?.content).toContain("remove the last element");
  });

  it("falls back to the index summary when the article fetch throws", async () => {
    const fetch = makeFetch(() => {
      throw new Error("ECONNRESET");
    });
    const result = await searchManualSite(
      makeCtx(fetch),
      "array_pop",
      "en",
      "lts",
    );
    expect(result?.content).toContain("# array_pop");
  });

  it("reuses the cached index instead of fetching it again", async () => {
    const fetch = makeFetch(() => new Response(ARTICLE_HTML));
    const ctx = makeCtx(fetch);
    await searchManualSite(ctx, "array_pop", "en", "lts");
    await searchManualSite(ctx, "ds_list_create", "en", "lts");
    expect(fetch.mock.calls.filter(isIndexCall)).toHaveLength(1);
  });

  it("keeps separate caches per channel", async () => {
    const fetch = makeFetch(() => new Response(ARTICLE_HTML));
    const ctx = makeCtx(fetch);
    await searchManualSite(ctx, "array_pop", "en", "lts");
    await searchManualSite(ctx, "array_pop", "en", "beta");
    expect(fetch.mock.calls.filter(isIndexCall)).toHaveLength(2);
  });

  it("returns undefined without fetching an article when nothing matches", async () => {
    const fetch = makeFetch(() => new Response(ARTICLE_HTML));
    await expect(
      searchManualSite(makeCtx(fetch), "zzzzqqqq", "en", "lts"),
    ).resolves.toBeUndefined();
    expect(fetch.mock.calls.filter((c) => !isIndexCall(c))).toHaveLength(0);
  });

  it("caches the index in the per-user shared cache, not a shared temp dir", async () => {
    const fetch = makeFetch(() => new Response(ARTICLE_HTML));
    await searchManualSite(makeCtx(fetch), "array_pop", "en", "lts");
    const cached = nodePath.join(
      tmp,
      "home",
      ".cache",
      "GameMakerCLI",
      "manual",
      "lts-en.json",
    );
    expect(JSON.parse(await fs.readFile(cached, "utf-8"))).toHaveLength(
      ENTRIES.length,
    );
    await expect(
      fs.access(nodePath.join(tmp, "tmpdir", "gm-cli-manual")),
    ).rejects.toThrow();
  });

  it("uses a temporary cache in CI, where there is no shared cache", async () => {
    const fetch = makeFetch(() => new Response(ARTICLE_HTML));
    const ctx = makeCtx(fetch, { CI: true });
    await searchManualSite(ctx, "array_pop", "en", "lts");
    await searchManualSite(ctx, "array_pop", "en", "lts");
    expect(fetch.mock.calls.filter(isIndexCall)).toHaveLength(1);
    await expect(fs.access(nodePath.join(tmp, "home"))).rejects.toThrow();
  });

  it("throws when the index cannot be fetched", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response("nope", { status: 403 }));
    await expect(
      searchManualSite(makeCtx(fetch), "array_pop", "en", "lts"),
    ).rejects.toThrow("HTTP 403");
  });
});

describe("resolveArticleLink", () => {
  const article =
    "https://manual.gamemaker.io/lts/de/GameMaker_Language/GML_Reference/Variable_Functions/array_pop.htm";

  it("resolves ordinary relative links", () => {
    expect(resolveArticleLink("array_last.htm", article)).toBe(
      "https://manual.gamemaker.io/lts/de/GameMaker_Language/GML_Reference/Variable_Functions/array_last.htm",
    );
    expect(resolveArticleLink("../../GML_Overview/Arrays.htm", article)).toBe(
      "https://manual.gamemaker.io/lts/de/GameMaker_Language/GML_Overview/Arrays.htm",
    );
  });

  it("keeps links that climb out of the language folder inside it", () => {
    expect(
      resolveArticleLink(
        "../../../../GameMaker_Language/GML_Overview/Arrays.htm",
        article,
      ),
    ).toBe(
      "https://manual.gamemaker.io/lts/de/GameMaker_Language/GML_Overview/Arrays.htm",
    );
  });

  it("leaves other sites alone", () => {
    expect(resolveArticleLink("https://example.com/x", article)).toBe(
      "https://example.com/x",
    );
  });

  it("keeps anchors", () => {
    expect(
      resolveArticleLink("../../GML_Overview/Data_Types.htm#variable", article),
    ).toBe(
      "https://manual.gamemaker.io/lts/de/GameMaker_Language/GML_Overview/Data_Types.htm#variable",
    );
  });
});
