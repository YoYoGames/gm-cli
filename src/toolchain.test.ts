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
  gms2VersionCompare,
  gms2VersionSatisfies,
  gms2VersionToString,
  parseToolchainVersion,
  toolchainVersionToString,
} from "./toolchain";

describe("parseToolchainVersion", () => {
  it("parses a bare toolchain type, case-insensitively", () => {
    expect(parseToolchainVersion("GMS2")).toEqual({ type: "GMS2" });
    expect(parseToolchainVersion("gmrt")).toEqual({ type: "GMRT" });
  });

  it("parses full and partial GMS2 versions", () => {
    expect(parseToolchainVersion("GMS2@2024.14.4.210")).toEqual({
      type: "GMS2",
      version: [2024, 14, 4, 210],
    });
    expect(parseToolchainVersion("GMS2@2024.14")).toEqual({
      type: "GMS2",
      version: [2024, 14, undefined, undefined],
    });
  });

  it("parses GMRT versions as semver ranges", () => {
    const result = parseToolchainVersion("GMRT@0.18");
    expect(result.type).toBe("GMRT");
    if (result.type !== "GMRT" || !result.version) {
      throw new Error("expected a GMRT version");
    }
    expect(result.version.raw).toBe("0.18");
    expect(result.version.test("0.18.3")).toBe(true);
    expect(result.version.test("0.19.0")).toBe(false);
  });

  it("rejects an unknown toolchain type", () => {
    expect(() => parseToolchainVersion("Foo@1.0")).toThrow(
      "Expected GMS2 or GMRT",
    );
  });

  it("rejects malformed versions", () => {
    expect(() => parseToolchainVersion("GMS2@beta")).toThrow(
      "Expected version in format A.B.C.D",
    );
    expect(() => parseToolchainVersion("GMS2@1.2.3.4.5")).toThrow();
    expect(() => parseToolchainVersion("GMRT@1.2.3.4")).toThrow(
      "Expected version in format X.Y.Z",
    );
  });
});

describe("toolchainVersionToString", () => {
  it.each(["GMS2", "GMS2@2024.14.4", "GMS2@2024", "GMRT", "GMRT@0.18"])(
    "round-trips %s",
    (s) => {
      expect(toolchainVersionToString(parseToolchainVersion(s))).toBe(s);
    },
  );
});

describe("gms2VersionSatisfies", () => {
  const prefix = (s: string) => {
    const parsed = parseToolchainVersion(`GMS2@${s}`);
    if (parsed.type !== "GMS2" || !parsed.version) {
      throw new Error("expected a GMS2 version");
    }
    return parsed.version;
  };

  it("only compares the components given in the prefix", () => {
    const full = prefix("2024.14.4.210");
    expect(gms2VersionSatisfies(full, prefix("2024"))).toBe(true);
    expect(gms2VersionSatisfies(full, prefix("2024.14"))).toBe(true);
    expect(gms2VersionSatisfies(full, prefix("2024.14.4.210"))).toBe(true);
    expect(gms2VersionSatisfies(full, prefix("2024.13"))).toBe(false);
    expect(gms2VersionSatisfies(prefix("2023.14.4.210"), prefix("2024"))).toBe(
      false,
    );
  });
});

describe("gms2VersionCompare", () => {
  it("orders by the most significant differing component", () => {
    expect(
      gms2VersionCompare([2024, 14, 0, 0], [2024, 13, 9, 9]),
    ).toBeGreaterThan(0);
    expect(gms2VersionCompare([2023, 99, 0, 0], [2024, 0, 0, 0])).toBeLessThan(
      0,
    );
    expect(gms2VersionCompare([2024, 1, 2, 3], [2024, 1, 2, 3])).toBe(0);
  });

  it("treats missing components as zero", () => {
    expect(
      gms2VersionCompare(
        [2024, undefined, undefined, undefined],
        [2024, 0, 0, 0],
      ),
    ).toBe(0);
  });

  it("sorts newest first when used as a descending comparator", () => {
    const versions: [number, number, number, number][] = [
      [2023, 6, 1, 1],
      [2024, 14, 4, 210],
      [2024, 8, 0, 5],
    ];
    versions.sort((a, b) => gms2VersionCompare(b, a));
    expect(versions[0]).toEqual([2024, 14, 4, 210]);
    expect(versions[2]).toEqual([2023, 6, 1, 1]);
  });
});

describe("gms2VersionToString", () => {
  it("renders unspecified components as *", () => {
    expect(gms2VersionToString([2024, 14, undefined, undefined])).toBe(
      "2024.14.*.*",
    );
  });
});
