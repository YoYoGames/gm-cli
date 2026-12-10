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
import { getPlatformSuffix } from "./npm";
import { fakeContext } from "./test-utils";

// The tests include platforms and architectures that Node doesn't list
const ctxFor = (platform: string, arch: string) =>
  fakeContext({
    process: {
      platform: platform as NodeJS.Platform,
      arch: arch as NodeJS.Architecture,
    },
  });

describe("getPlatformSuffix", () => {
  it.each([
    ["win32", "x64", "win-x64"],
    ["win32", "arm64", "win-x64"],
    ["linux", "x64", "linux-x64"],
    ["linux", "arm64", "linux-arm64"],
    ["darwin", "x64", "osx-x64"],
    ["darwin", "arm64", "osx-arm64"],
  ])("maps %s/%s to %s", (platform, arch, expected) => {
    expect(getPlatformSuffix(ctxFor(platform, arch))).toBe(expected);
  });

  it("applies per-platform overrides", () => {
    expect(
      getPlatformSuffix(ctxFor("win32", "arm64"), {
        win32: { arm64: "win-arm64" },
      }),
    ).toBe("win-arm64");
  });

  it("throws for an unsupported architecture", () => {
    expect(() => getPlatformSuffix(ctxFor("linux", "ia32"))).toThrow(
      "Unsupported platform/arch: linux/ia32",
    );
  });
});
