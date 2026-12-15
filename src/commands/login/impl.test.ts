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
import { describe, expect, it } from "vitest";
import { KnownError } from "~/error";
import { fakeContext } from "~/test-utils";
import { resolveProjectArg } from "./impl";

/** A Context whose file system has `dirs` (with their files) and `files`. */
function ctxWith(dirs: Record<string, string[]>, files: string[] = []) {
  const known = new Set(files.map((f) => nodePath.resolve(f)));
  return fakeContext({
    path: nodePath,
    fs: {
      access: (p: string) =>
        known.has(nodePath.resolve(p))
          ? Promise.resolve()
          : Promise.reject(new Error("ENOENT")),
      readdir: (p: string) => {
        const entries = dirs[nodePath.resolve(p)];
        return entries
          ? Promise.resolve(entries)
          : Promise.reject(new Error("ENOENT"));
      },
    },
  });
}

describe("resolveProjectArg", () => {
  it("accepts a .yyp file that exists", async () => {
    const ctx = ctxWith({}, ["game/My Game.yyp"]);
    expect(await resolveProjectArg(ctx, "game/My Game.yyp")).toBe(
      nodePath.resolve("game/My Game.yyp"),
    );
  });

  it("rejects a .yyp file that doesn't exist, so no cache is created for it", async () => {
    const ctx = ctxWith({});
    const promise = resolveProjectArg(ctx, "path/to/typo.yyp");
    await expect(promise).rejects.toBeInstanceOf(KnownError);
    await expect(promise).rejects.toThrow("does not exist");
  });

  it("finds the .yyp in a directory", async () => {
    const dir = nodePath.resolve("game");
    const ctx = ctxWith({ [dir]: ["readme.md", "game.yyp"] });
    expect(await resolveProjectArg(ctx, "game")).toBe(
      nodePath.join(dir, "game.yyp"),
    );
  });

  it("rejects a directory without a .yyp", async () => {
    const dir = nodePath.resolve("empty");
    const ctx = ctxWith({ [dir]: ["readme.md"] });
    await expect(resolveProjectArg(ctx, "empty")).rejects.toThrow(
      "No .yyp project file found",
    );
  });

  it("rejects a directory that can't be read", async () => {
    const ctx = ctxWith({});
    await expect(resolveProjectArg(ctx, "nowhere")).rejects.toThrow(
      "Could not read the directory",
    );
  });
});
