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

import * as fs from "node:fs/promises";
import * as os from "node:os";
import nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { version } from "../package.json";
import { Cache } from "./cache";
import { KnownError } from "./error";
import type { ParsedEnv } from "./parse-env";
import { fakeContext } from "./test-utils";

const emptyEnv: ParsedEnv = {
  GAMEMAKER_CLI_CACHE_DIR: undefined,
  GAMEMAKER_CLI_LICENSE: undefined,
  GAMEMAKER_CLI_UNSTABLE_FEATURES: undefined,
  NO_COLOR: undefined,
  CI: undefined,
  LOCALAPPDATA: undefined,
  PROGRAMDATA: undefined,
  XDG_CACHE_HOME: undefined,
};

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(nodePath.join(os.tmpdir(), "gm-cli-cache-test-"));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

function makeCtx(
  overrides: {
    env?: Partial<ParsedEnv>;
    platform?: NodeJS.Platform;
    cwd?: string;
    home?: string;
  } = {},
) {
  return fakeContext({
    path: nodePath,
    fs,
    env: { ...emptyEnv, ...overrides.env },
    os: {
      platform: () => overrides.platform ?? "linux",
      homedir: () => overrides.home ?? nodePath.join(tmp, "home"),
      tmpdir: () => nodePath.join(tmp, "tmpdir"),
    },
    process: { cwd: () => overrides.cwd ?? tmp },
  });
}

async function readMeta(dir: string) {
  return JSON.parse(
    await fs.readFile(nodePath.join(dir, "cache.meta.json"), "utf-8"),
  ) as { version: string };
}

describe("Cache with an absolute path", () => {
  it("creates the cache directory lazily with meta and .gitignore files", async () => {
    const dir = nodePath.join(tmp, "my-cache");
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "absolute", path: dir });

    await expect(fs.access(dir)).rejects.toThrow();

    const sub = await cache.getSubDirPath(ctx, "downloads");
    expect(sub).toBe(nodePath.join(dir, "downloads"));
    expect((await fs.stat(sub)).isDirectory()).toBe(true);
    expect((await readMeta(dir)).version).toBe(version);
    expect(await fs.readFile(nodePath.join(dir, ".gitignore"), "utf-8")).toBe(
      "*\n",
    );
  });

  it("never uses the shared cache, even when preferShared is set", async () => {
    const dir = nodePath.join(tmp, "my-cache");
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    const sub = await cache.getSubDirPath(ctx, "x", { preferShared: true });
    expect(sub).toBe(nodePath.join(dir, "x"));
    expect(await cache._getInternalSharedPath(ctx)).toBeUndefined();
  });

  it("keeps an existing cache of a compatible version", async () => {
    const dir = nodePath.join(tmp, "my-cache");
    const ctx = makeCtx();
    const first = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    const sub = await first.getSubDirPath(ctx, "keep");
    await fs.writeFile(nodePath.join(sub, "file.txt"), "hello");

    const second = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    await second.getSubDirPath(ctx, "keep");
    expect(await fs.readFile(nodePath.join(sub, "file.txt"), "utf-8")).toBe(
      "hello",
    );
  });

  it("wipes an existing cache written by an incompatible version", async () => {
    const dir = nodePath.join(tmp, "my-cache");
    await fs.mkdir(nodePath.join(dir, "old"), { recursive: true });
    await fs.writeFile(nodePath.join(dir, "old", "file.txt"), "stale");
    await fs.writeFile(
      nodePath.join(dir, "cache.meta.json"),
      JSON.stringify({ version: "0.0.1" }),
    );

    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    await cache.getSubDirPath(ctx, "new");

    await expect(fs.access(nodePath.join(dir, "old"))).rejects.toThrow();
    expect((await readMeta(dir)).version).toBe(version);
  });

  it("wipes an existing cache with an unreadable meta file", async () => {
    const dir = nodePath.join(tmp, "my-cache");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(nodePath.join(dir, "cache.meta.json"), '{"wrong":1}');
    await fs.writeFile(nodePath.join(dir, "stale.txt"), "stale");

    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    await cache.getSubDirPath(ctx, "new");

    await expect(fs.access(nodePath.join(dir, "stale.txt"))).rejects.toThrow();
  });

  it("refuses to use a non-empty directory that is not a cache", async () => {
    const dir = nodePath.join(tmp, "documents");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(nodePath.join(dir, "precious.txt"), "do not delete");

    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    const promise = cache.getSubDirPath(ctx, "x");
    await expect(promise).rejects.toThrow(KnownError);
    await expect(promise).rejects.toThrow("not a cache directory");
    expect(await fs.readFile(nodePath.join(dir, "precious.txt"), "utf-8")).toBe(
      "do not delete",
    );
  });

  it("accepts an existing empty directory", async () => {
    const dir = nodePath.join(tmp, "empty");
    await fs.mkdir(dir);
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    await cache.getSubDirPath(ctx, "x");
    expect((await readMeta(dir)).version).toBe(version);
  });
});

describe("Cache with an inferred path", () => {
  it("uses GAMEMAKER_CLI_CACHE_DIR and disables the shared cache", async () => {
    const dir = nodePath.join(tmp, "env-cache");
    const ctx = makeCtx({ env: { GAMEMAKER_CLI_CACHE_DIR: dir } });
    const cache = await Cache.initLazy(ctx, { type: "infer" });
    expect(await cache._getInternalLocalPath(ctx)).toBe(dir);
    expect(await cache._getInternalSharedPath(ctx)).toBeUndefined();
  });

  it("uses .gmcache in the given project dir", async () => {
    const projectDir = nodePath.join(tmp, "proj");
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "infer", projectDir });
    expect(await cache._getInternalLocalPath(ctx)).toBe(
      nodePath.join(projectDir, ".gmcache"),
    );
  });

  it("allows the shared cache outside CI but not in CI", async () => {
    const projectDir = nodePath.join(tmp, "proj");
    const local = makeCtx();
    const outsideCi = await Cache.initLazy(local, {
      type: "infer",
      projectDir,
    });
    expect(await outsideCi._getInternalSharedPath(local)).toBeDefined();

    const ci = makeCtx({ env: { CI: true } });
    const inCi = await Cache.initLazy(ci, { type: "infer", projectDir });
    expect(await inCi._getInternalSharedPath(ci)).toBeUndefined();
  });

  it("falls back to .gmcache in the cwd when it contains a .yyp", async () => {
    await fs.writeFile(nodePath.join(tmp, "Game.yyp"), "{}");
    const ctx = makeCtx({ cwd: tmp });
    const cache = await Cache.initLazy(ctx, { type: "infer" });
    expect(await cache._getInternalLocalPath(ctx)).toBe(
      nodePath.join(tmp, ".gmcache"),
    );
  });

  it("throws a KnownError when the cwd has no .yyp", async () => {
    const ctx = makeCtx({ cwd: tmp });
    await expect(Cache.initLazy(ctx, { type: "infer" })).rejects.toThrow(
      "No .yyp project file found",
    );
  });
});

describe("peekSubDirPath", () => {
  it("returns the path without creating anything", async () => {
    const dir = nodePath.join(tmp, "my-cache");
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    expect(cache.peekSubDirPath(ctx, "runtimes")).toBe(
      nodePath.join(dir, "runtimes"),
    );
    await expect(fs.access(dir)).rejects.toThrow();
  });

  it("returns the shared path when preferred and allowed", async () => {
    const home = nodePath.join(tmp, "home");
    const ctx = makeCtx({ home });
    const cache = await Cache.initLazy(ctx, {
      type: "infer",
      projectDir: nodePath.join(tmp, "proj"),
    });
    expect(cache.peekSubDirPath(ctx, "x", { preferShared: true })).toBe(
      nodePath.join(home, ".cache", "GameMakerCLI", "x"),
    );
    expect(cache.peekSubDirPath(ctx, "x")).toBe(
      nodePath.join(tmp, "proj", ".gmcache", "x"),
    );
    await expect(fs.access(home)).rejects.toThrow();
  });

  it("falls back to the local path when the shared cache is not allowed", async () => {
    const dir = nodePath.join(tmp, "my-cache");
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "absolute", path: dir });
    expect(cache.peekSubDirPath(ctx, "x", { preferShared: true })).toBe(
      nodePath.join(dir, "x"),
    );
  });

  it("is undefined when no cache location is allowed", async () => {
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "shared-only" });
    expect(cache.peekSubDirPath(ctx, "x")).toBeUndefined();
    expect(
      cache.peekSubDirPath(ctx, "x", { preferShared: true }),
    ).toBeDefined();
  });
});

describe("Cache with a temporary path", () => {
  it("uses a directory under the OS temp dir with no shared cache", async () => {
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "temporary" });
    expect(await cache._getInternalLocalPath(ctx)).toBe(
      nodePath.join(tmp, "tmpdir", "gm-cli-cache"),
    );
    expect(await cache._getInternalSharedPath(ctx)).toBeUndefined();
  });
});

describe("Cache shared-only", () => {
  it("has no local path", async () => {
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "shared-only" });
    expect(await cache._getInternalLocalPath(ctx)).toBeUndefined();
    expect(await cache._getInternalSharedPath(ctx)).toBeDefined();
  });

  it("is an invariant violation in CI", async () => {
    const ctx = makeCtx({ env: { CI: true } });
    await expect(Cache.initLazy(ctx, { type: "shared-only" })).rejects.toThrow(
      "shared-only cache in CI",
    );
  });
});

describe("shared cache location", () => {
  const sharedPath = async (ctx: ReturnType<typeof makeCtx>) => {
    const cache = await Cache.initLazy(ctx, { type: "shared-only" });
    return cache._getInternalSharedPath(ctx);
  };

  it("uses ~/Library/Caches on macOS", async () => {
    const home = nodePath.join(tmp, "home");
    expect(await sharedPath(makeCtx({ platform: "darwin", home }))).toBe(
      nodePath.join(home, "Library", "Caches", "GameMakerCLI"),
    );
  });

  it("uses LOCALAPPDATA on Windows, falling back to ~/AppData/Local", async () => {
    const home = nodePath.join(tmp, "home");
    const appData = nodePath.join(tmp, "appdata");
    expect(
      await sharedPath(
        makeCtx({ platform: "win32", home, env: { LOCALAPPDATA: appData } }),
      ),
    ).toBe(nodePath.join(appData, "GameMakerCLI", "cache"));
    expect(await sharedPath(makeCtx({ platform: "win32", home }))).toBe(
      nodePath.join(home, "AppData", "Local", "GameMakerCLI", "cache"),
    );
  });

  it("respects XDG_CACHE_HOME on Linux, falling back to ~/.cache", async () => {
    const home = nodePath.join(tmp, "home");
    const xdg = nodePath.join(tmp, "xdg");
    expect(
      await sharedPath(makeCtx({ home, env: { XDG_CACHE_HOME: xdg } })),
    ).toBe(nodePath.join(xdg, "GameMakerCLI"));
    expect(await sharedPath(makeCtx({ home }))).toBe(
      nodePath.join(home, ".cache", "GameMakerCLI"),
    );
  });
});

describe("Cache.getSubDirPath", () => {
  it("uses the shared cache when preferred and allowed", async () => {
    const home = nodePath.join(tmp, "home");
    const ctx = makeCtx({ home });
    const cache = await Cache.initLazy(ctx, {
      type: "infer",
      projectDir: nodePath.join(tmp, "proj"),
    });
    const sub = await cache.getSubDirPath(ctx, "tools", { preferShared: true });
    expect(sub).toBe(nodePath.join(home, ".cache", "GameMakerCLI", "tools"));
  });

  it("uses the local cache by default", async () => {
    const projectDir = nodePath.join(tmp, "proj");
    const ctx = makeCtx();
    const cache = await Cache.initLazy(ctx, { type: "infer", projectDir });
    const sub = await cache.getSubDirPath(ctx, "tools");
    expect(sub).toBe(nodePath.join(projectDir, ".gmcache", "tools"));
  });
});
