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

import { describe, expect, it } from "vitest";
import type { Template } from "./types";
import { findTemplate, validateProjectName } from "./validation";

describe("validateProjectName", () => {
  it.each(["my-game", "My_Game2", "a", "123"])("accepts %s", (name) => {
    expect(validateProjectName(name)).toBeUndefined();
  });

  it("requires a name", () => {
    expect(validateProjectName("")).toBe("Project name is required");
  });

  it.each(["my game", "game!", "../escape", "a/b", "café"])(
    "rejects %j",
    (name) => {
      expect(validateProjectName(name)).toMatch(/only letters, numbers/);
    },
  );
});

describe("findTemplate", () => {
  const template = (id: string, title: string): Template => ({
    kind: "download",
    id,
    title,
    description: "",
    type: "Game",
    downloadUrl: "https://example.com",
  });
  const templates = [
    template("1", "Platformer"),
    template("2", "Space Shooter"),
    template("space", "Something Else"),
  ];

  it("matches by exact id", () => {
    expect(findTemplate(templates, "2")?.title).toBe("Space Shooter");
  });

  it("prefers an id match over a title match", () => {
    expect(findTemplate(templates, "space")?.title).toBe("Something Else");
  });

  it("falls back to a case-insensitive title substring", () => {
    expect(findTemplate(templates, "SHOOT")?.id).toBe("2");
  });

  it("returns undefined when nothing matches", () => {
    expect(findTemplate(templates, "racing")).toBeUndefined();
  });
});
