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
import type { Context } from "./context";
import { KnownError } from "./error";
import {
  findProjectFile,
  getProjectName,
  parseProjectPath,
  type ProjectPath,
} from "./project";

const pathCtx = { path: nodePath } as unknown as Context;

describe("parseProjectPath", () => {
  it("resolves a .yyp path to an absolute path", () => {
    const result = parseProjectPath(pathCtx, "game/My Game.yyp");
    expect(nodePath.isAbsolute(result)).toBe(true);
    expect(nodePath.basename(result)).toBe("My Game.yyp");
  });

  it("rejects other extensions with a KnownError", () => {
    expect(() => parseProjectPath(pathCtx, "game.txt")).toThrow(KnownError);
    expect(() => parseProjectPath(pathCtx, "game")).toThrow(".yyp extension");
  });
});

describe("findProjectFile", () => {
  const ctxWith = (files: string[]) =>
    ({
      path: nodePath,
      fs: { readdir: () => Promise.resolve(files) },
    }) as never;

  it("returns the absolute path of the .yyp in the directory", async () => {
    const result = await findProjectFile(
      ctxWith(["README.md", "Game.yyp", "scripts"]),
      "proj",
    );
    expect(result).toBe(nodePath.resolve("proj", "Game.yyp"));
  });

  it("returns undefined when there is no .yyp", async () => {
    expect(await findProjectFile(ctxWith(["a.txt"]), "proj")).toBeUndefined();
  });
});

describe("getProjectName", () => {
  it("strips the directory and extension", () => {
    const projectPath = nodePath.resolve("x", "Cool.yyp") as ProjectPath;
    expect(getProjectName(pathCtx, projectPath)).toBe("Cool");
  });
});
