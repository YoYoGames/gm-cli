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

import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  addIgorHint,
  androidWarnings,
  checkAndroidPaths,
  javaCompatibilityProblem,
  parseJavaMajor,
  readAndroidProjectVersions,
} from "./android-checks";
import { fakeContext } from "../test-utils";

function ctxWithRelease(release: string | undefined) {
  return fakeContext({
    path,
    fs: {
      readFile: () =>
        release === undefined
          ? Promise.reject(new Error("ENOENT"))
          : Promise.resolve(release),
    },
  } as never);
}

describe("checkAndroidPaths", () => {
  it("accepts a complete set of paths", () => {
    expect(() => {
      checkAndroidPaths({ sdkPath: "sdk", ndkPath: "ndk", jdkPath: "jdk" });
    }).not.toThrow();
  });

  it("names every missing path", () => {
    expect(() => {
      checkAndroidPaths({ sdkPath: "sdk" });
    }).toThrow("gms2.android.jdkPath, gms2.android.ndkPath");
  });

  it("does not need the NDK for VM builds", () => {
    expect(() => {
      checkAndroidPaths({ sdkPath: "sdk", jdkPath: "jdk" }, "VM");
    }).not.toThrow();
    expect(() => {
      checkAndroidPaths({ sdkPath: "sdk", jdkPath: "jdk" }, "YYC");
    }).toThrow("gms2.android.ndkPath");
  });
});

describe("parseJavaMajor", () => {
  it("reads modern versions", () => {
    expect(parseJavaMajor('IMPLEMENTOR="x"\nJAVA_VERSION="25.0.3"\n')).toBe(25);
    expect(parseJavaMajor('JAVA_VERSION="21.0.5"\r\n')).toBe(21);
  });

  it("reads Java 8 style versions", () => {
    expect(parseJavaMajor('JAVA_VERSION="1.8.0_392"')).toBe(8);
  });

  it("returns undefined without a version", () => {
    expect(parseJavaMajor("nothing here")).toBeUndefined();
  });
});

describe("androidWarnings", () => {
  it("warns about a missing keystore", async () => {
    const warnings = await androidWarnings(ctxWithRelease(undefined), {});
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("keystoreFile");
  });

  it("warns when the Java version is too new for the project's Gradle", async () => {
    const warnings = await androidWarnings(
      ctxWithRelease('JAVA_VERSION="25.0.3"'),
      { jdkPath: "jdk", keystoreFile: "k" },
      { gradle: "8.9", config: "Default" },
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("Java 25 needs Gradle 9.1");
    expect(warnings[0]).toContain("up to Java 22");
  });

  it("does not warn when the Java version suits the project's Gradle", async () => {
    expect(
      await androidWarnings(
        ctxWithRelease('JAVA_VERSION="25.0.3"'),
        { jdkPath: "jdk", keystoreFile: "k" },
        { gradle: "9.6.0" },
      ),
    ).toEqual([]);
  });

  it("does not guess when the project doesn't say which Gradle it uses", async () => {
    expect(
      await androidWarnings(
        ctxWithRelease('JAVA_VERSION="25.0.3"'),
        { jdkPath: "jdk", keystoreFile: "k" },
        {},
      ),
    ).toEqual([]);
  });

  it("is quiet for Java 21 with a keystore", async () => {
    expect(
      await androidWarnings(ctxWithRelease('JAVA_VERSION="21.0.5"'), {
        jdkPath: "jdk",
        keystoreFile: "k",
      }),
    ).toEqual([]);
  });

  it("ignores a JDK it can't read", async () => {
    expect(
      await androidWarnings(ctxWithRelease(undefined), {
        jdkPath: "jdk",
        keystoreFile: "k",
      }),
    ).toEqual([]);
  });
});

describe("addIgorHint", () => {
  it("adds a hint to a bare exit code", () => {
    expect(addIgorHint("Igor exited with code -1")).toContain("--verbose");
  });

  it("leaves real error messages alone", () => {
    expect(addIgorHint("Something specific broke")).toBe(
      "Something specific broke",
    );
  });
});

describe("javaCompatibilityProblem", () => {
  it.each([
    [17, "8.9"],
    [21, "8.10.2"],
    [22, "8.9"],
    [23, "8.10.2"],
    [25, "9.1"],
    [25, "9.6.0"],
    [17, "9.6.0"],
  ])("accepts Java %i with Gradle %s", (java, gradle) => {
    expect(javaCompatibilityProblem(java, { gradle })).toBeUndefined();
  });

  it.each([
    [23, "8.9", "up to Java 22"],
    [24, "8.10.2", "up to Java 23"],
    [25, "8.14", "up to Java 24"],
    [26, "9.1", "up to Java 25"],
  ])("rejects Java %i with Gradle %s", (java, gradle, upTo) => {
    expect(javaCompatibilityProblem(java, { gradle })).toContain(upTo);
  });

  it("asks to upgrade Gradle when it is older than every supported one", () => {
    const problem = javaCompatibilityProblem(17, { gradle: "7.2" });
    expect(problem).toContain("Raise the Gradle version");
    expect(problem).toContain("at least 7.3");
    expect(problem).not.toContain("Infinity");
  });

  it("only suggests a JDK 17 minimum with Android Gradle Plugin 8", () => {
    expect(
      javaCompatibilityProblem(25, { gradle: "8.9", plugin: "8.7.0" }),
    ).toContain("between 17 and 22");
    expect(
      javaCompatibilityProblem(25, { gradle: "8.9", plugin: "7.4.0" }),
    ).toContain("a JDK up to Java 22");
  });

  it("rejects Java older than Gradle 9 needs", () => {
    expect(javaCompatibilityProblem(11, { gradle: "9.6.0" })).toContain(
      "needs Java 17",
    );
  });

  it("rejects Java older than the Android Gradle Plugin needs", () => {
    expect(
      javaCompatibilityProblem(11, { gradle: "8.9", plugin: "8.7.0" }),
    ).toContain("Android Gradle Plugin 8.7.0");
  });

  it("names the config the versions came from", () => {
    expect(
      javaCompatibilityProblem(25, { gradle: "8.9", config: "Uploader" }),
    ).toContain("(config Uploader)");
  });

  it("can't tell for Java versions it doesn't know about", () => {
    expect(javaCompatibilityProblem(40, { gradle: "8.9" })).toBeUndefined();
  });
});

describe("readAndroidProjectVersions", () => {
  // Same layout as a GameMaker options file: trailing commas, and per-config
  // overrides under ConfigValues
  const yy = `{
  "$GMAndroidOptions":"v1",
  "ConfigValues":{
    "Uploader":{
      "option_android_gradle_plugin_version":"8.8.0",
      "option_android_gradle_version":"8.10.2",
    },
    "AsDom":{
      "option_android_display_name":"AsDom",
    },
  },
  "option_android_gradle_plugin_version":"9.4.0",
  "option_android_gradle_version":"9.6.0",
}`;
  const ctx = fakeContext({
    path,
    fs: { readFile: () => Promise.resolve(yy) },
  } as never);

  it("reads the project's values for the default config", async () => {
    expect(await readAndroidProjectVersions(ctx, "p/game.yyp")).toEqual({
      gradle: "9.6.0",
      plugin: "9.4.0",
      config: "Default",
    });
  });

  it("lets a config override the project's values", async () => {
    expect(
      await readAndroidProjectVersions(ctx, "p/game.yyp", "Uploader"),
    ).toEqual({ gradle: "8.10.2", plugin: "8.8.0", config: "Uploader" });
  });

  it("falls back to the project's values for what a config leaves out", async () => {
    expect(
      await readAndroidProjectVersions(ctx, "p/game.yyp", "AsDom"),
    ).toEqual({ gradle: "9.6.0", plugin: "9.4.0", config: "AsDom" });
  });

  it("returns nothing when the options can't be read", async () => {
    const broken = fakeContext({
      path,
      fs: { readFile: () => Promise.reject(new Error("ENOENT")) },
    } as never);
    expect(await readAndroidProjectVersions(broken, "p/game.yyp")).toEqual({});
  });
});
