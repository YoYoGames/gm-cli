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
import {
  TARGETS,
  TargetSchema,
  supportedInGmrt,
  targetForPlatform,
} from "./target";

describe("TargetSchema", () => {
  it("accepts every known target", () => {
    for (const target of TARGETS) {
      expect(TargetSchema.parse(target)).toBe(target);
    }
  });

  it("is case-insensitive", () => {
    expect(TargetSchema.parse("Windows")).toBe("windows");
    expect(TargetSchema.parse("OPERAGX")).toBe("operagx");
  });

  it("rejects unknown targets", () => {
    expect(TargetSchema.safeParse("dreamcast").success).toBe(false);
  });
});

describe("supportedInGmrt", () => {
  it("is true only for the targets GMRT supports", () => {
    expect(TARGETS.filter(supportedInGmrt)).toEqual([
      "mac",
      "windows",
      "linux",
      "operagx",
    ]);
  });
});

describe("targetForPlatform", () => {
  it("maps host platforms to default targets", () => {
    expect(targetForPlatform("win32")).toBe("windows");
    expect(targetForPlatform("darwin")).toBe("mac");
    expect(targetForPlatform("linux")).toBe("linux");
  });

  it("throws for unsupported platforms", () => {
    expect(() => targetForPlatform("freebsd")).toThrow(
      "No default target for platform: freebsd",
    );
  });
});
