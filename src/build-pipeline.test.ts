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

import nodePath from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Cache } from "./cache";
import { KnownError } from "./error";
import type { Log } from "./log";
import { fakeContext } from "./test-utils";
import {
  getLicense,
  licenseFailureHint,
  licenseSummary,
  withLicenseHint,
} from "./build-pipeline";

describe("licenseFailureHint", () => {
  it("points at a project license that overrides a global login", () => {
    const hint = licenseFailureHint({
      file: "/p/.gmcache/license/licence.plist",
      source: "project-cache",
    });
    expect(hint).toContain("/p/.gmcache/license/licence.plist");
    expect(hint).toContain("takes precedence over a global login");
    expect(hint).toContain("gm-cli login <key>");
  });

  it("explains --license and the environment variable", () => {
    expect(licenseFailureHint({ file: "x", source: "flag" })).toContain(
      "--license",
    );
    expect(licenseFailureHint({ file: "x", source: "env" })).toContain(
      "GAMEMAKER_CLI_LICENSE",
    );
  });
});

describe("licenseSummary", () => {
  it("names the file and where it came from", () => {
    expect(licenseSummary({ file: "a.plist", source: "cache" })).toBe(
      "Using license: a.plist",
    );
    expect(
      licenseSummary({ file: "p.plist", source: "project-cache" }),
    ).toContain("project's cache: p.plist");
    expect(licenseSummary({ file: "x", source: "flag" })).toContain(
      "--license",
    );
    expect(licenseSummary({ file: "x", source: "env" })).toContain(
      "GAMEMAKER_CLI_LICENSE",
    );
  });
});

describe("withLicenseHint", () => {
  const license = { file: "lic.plist", source: "cache" } as const;

  it("adds the hint to licence related failures", async () => {
    const promise = withLicenseHint(license, () =>
      Promise.reject(new KnownError("Your licence has expired")),
    );
    await expect(promise).rejects.toThrow(
      /expired\nThis looks like a license problem\. The license used is lic/,
    );
    await expect(promise).rejects.toBeInstanceOf(KnownError);
  });

  it("recognises the error Igor gives for a license it rejects", async () => {
    const igor = new KnownError(
      "Permission Error : Unable to obtain permission to execute\nGMAssetCompiler.dll exited with non-zero status (-1)",
    );
    await expect(
      withLicenseHint(
        { file: "p/.gmcache/license/licence.plist", source: "project-cache" },
        () => Promise.reject(igor),
      ),
    ).rejects.toThrow(
      /Unable to obtain permission[\s\S]*precedence over a global login/,
    );
  });

  it("leaves other failures alone", async () => {
    const error = new KnownError("Compile failed");
    await expect(
      withLicenseHint(license, () => Promise.reject(error)),
    ).rejects.toBe(error);
  });

  it("passes through success", async () => {
    await expect(
      withLicenseHint(license, () => Promise.resolve()),
    ).resolves.toBeUndefined();
  });
});

const GUEST = "<dict><key>name</key><string>Guest</string></dict>";
const SIGNED_IN = "<dict><key>name</key><string>Someone</string></dict>";

vi.mock("./igor", () => ({
  fetchLicense: vi.fn(
    (_ctx: unknown, _log: unknown, { outputFile }: { outputFile: string }) => {
      fetched.push(outputFile);
      return Promise.resolve();
    },
  ),
}));
const fetched: string[] = [];

const log: Log = {
  message: () => undefined,
  error: () => undefined,
  success: () => undefined,
};

/**
 * Runs getLicense against an in-memory file system. `projectDir` and
 * `globalDir` are the license dirs the cache reports; `files` maps the paths
 * of licence files to their content.
 */
function lookup(
  files: Record<string, string>,
  {
    projectDir = "/proj/.gmcache/license",
    globalDir = "/global/license",
    flags = {},
    env = {},
  }: {
    projectDir?: string | undefined;
    globalDir?: string;
    flags?: { license?: string };
    env?: Record<string, string>;
  } = {},
) {
  const ctx = fakeContext({
    path: nodePath.posix,
    env,
    fs: {
      access: (p: string) =>
        p in files ? Promise.resolve() : Promise.reject(new Error("ENOENT")),
      readFile: (p: string) => Promise.resolve(files[p] ?? ""),
    },
  });
  const cache = {
    peekSubDirPath: (
      _ctx: unknown,
      _name: string,
      opts?: { preferShared?: boolean },
    ) => (opts?.preferShared ? globalDir : projectDir),
    getSubDirPath: () => Promise.resolve(globalDir),
  } as unknown as Cache;
  fetched.length = 0;
  return getLicense(ctx, flags as never, cache, "igor", log);
}

describe("getLicense", () => {
  const projectFile = "/proj/.gmcache/license/licence.plist";
  const globalFile = "/global/license/licence.plist";

  it("prefers --license over everything", async () => {
    expect(
      await lookup(
        { [projectFile]: SIGNED_IN },
        {
          flags: { license: "flag.plist" },
          env: { GAMEMAKER_CLI_LICENSE: "e" },
        },
      ),
    ).toEqual({ file: "flag.plist", source: "flag" });
  });

  it("then uses GAMEMAKER_CLI_LICENSE", async () => {
    expect(
      await lookup(
        { [projectFile]: SIGNED_IN },
        { env: { GAMEMAKER_CLI_LICENSE: "env.plist" } },
      ),
    ).toEqual({ file: "env.plist", source: "env" });
  });

  it("uses a signed-in license in the project's cache over the global one", async () => {
    expect(
      await lookup({ [projectFile]: SIGNED_IN, [globalFile]: SIGNED_IN }),
    ).toEqual({ file: projectFile, source: "project-cache" });
  });

  it("ignores a guest license in the project's cache", async () => {
    expect(
      await lookup({ [projectFile]: GUEST, [globalFile]: SIGNED_IN }),
    ).toEqual({ file: globalFile, source: "cache" });
  });

  it("uses the cache license when there is no project license", async () => {
    expect(await lookup({ [globalFile]: SIGNED_IN })).toEqual({
      file: globalFile,
      source: "cache",
    });
    expect(fetched).toEqual([]);
  });

  it("doesn't treat the cache as a project cache when both are the same dir", async () => {
    // CI, GAMEMAKER_CLI_CACHE_DIR and --cacheDir: one dir for everything
    expect(
      await lookup(
        { [globalFile]: SIGNED_IN },
        { projectDir: "/global/license" },
      ),
    ).toEqual({ file: globalFile, source: "cache" });
  });

  it("works when no project cache is allowed", async () => {
    expect(
      await lookup({ [globalFile]: SIGNED_IN }, { projectDir: undefined }),
    ).toEqual({ file: globalFile, source: "cache" });
  });

  it("fetches a guest license when there is none", async () => {
    expect(await lookup({})).toEqual({ file: globalFile, source: "cache" });
    expect(fetched).toEqual([globalFile]);
  });
});
