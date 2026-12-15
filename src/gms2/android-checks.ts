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

import type { Context } from "~/context";
import { KnownError } from "~/error";
import type { Log } from "~/log";
import type { Gms2ToolchainOptions } from "./options";

type AndroidOptions = Gms2ToolchainOptions["android"];

/**
 * The first Gradle version that can run on each Java version, from
 * https://docs.gradle.org/current/userguide/compatibility.html
 */
const MIN_GRADLE_FOR_JAVA: Record<number, string> = {
  17: "7.3",
  18: "7.5",
  19: "7.6",
  20: "8.3",
  21: "8.5",
  22: "8.8",
  23: "8.10",
  24: "8.14",
  25: "9.1",
  26: "9.4",
  27: "9.8",
};

// Gradle 9 and the Android Gradle Plugin from version 8 won't run on older Java.
const MIN_JAVA_FOR_GRADLE_9 = 17;
const MIN_JAVA_FOR_AGP_8 = 17;

/**
 * Igor can't build for Android without the SDK and JDK locations, and only
 * complains that it needs a `uf` argument, so check up front. The NDK is only
 * needed to compile native code, which VM builds don't do.
 */
export function checkAndroidPaths(
  options: AndroidOptions,
  runtime: "YYC" | "VM" = "YYC",
): void {
  const required = ["sdkPath", "jdkPath"] as const;
  const missing: string[] = [
    ...required.filter((key) => !options[key]),
    ...(runtime === "YYC" && !options.ndkPath ? ["ndkPath"] : []),
  ];
  if (missing.length > 0) {
    throw new KnownError(
      `Building for Android requires ${missing.map((m) => `gms2.android.${m}`).join(", ")}.\nSet ${missing.length === 1 ? "it" : "them"} in gm-options.json or --toolchain-options.`,
    );
  }
}

/** Reads the major Java version out of the `release` file of a JDK. */
export function parseJavaMajor(release: string): number | undefined {
  const version = /^JAVA_VERSION="?([^"\r\n]+)"?/m.exec(release)?.[1];
  if (!version) {
    return undefined;
  }
  // Java 8 and earlier are "1.8.0_x", later ones "21.0.5"
  const parts = version.split(/[._]/);
  const major = Number(parts[0] === "1" ? parts[1] : parts[0]);
  return Number.isInteger(major) ? major : undefined;
}

/** Gradle and plugin versions the project asks for, when it says. */
export interface AndroidProjectVersions {
  gradle?: string;
  plugin?: string;
  config?: string;
}

type Version = [number, number];

function parseVersion(version: string | undefined): Version | undefined {
  const m = /^(\d+)\.(\d+)/.exec(version ?? "");
  return m ? [Number(m[1]), Number(m[2])] : undefined;
}

function atLeast(a: Version, b: Version): boolean {
  return a[0] !== b[0] ? a[0] > b[0] : a[1] >= b[1];
}

/**
 * Reads the Gradle versions from the project's Android options. The options
 * are per config: a config's own values override the project's.
 */
export async function readAndroidProjectVersions(
  ctx: Context,
  projectPath: string,
  config = "Default",
): Promise<AndroidProjectVersions> {
  try {
    const file = ctx.path.join(
      ctx.path.dirname(projectPath),
      "options",
      "android",
      "options_android.yy",
    );
    // GameMaker's JSON has trailing commas
    const text = (await ctx.fs.readFile(file, "utf-8")).replace(
      /,(\s*[}\]])/g,
      "$1",
    );
    const options = JSON.parse(text) as Record<string, unknown>;
    const overrides = (
      options["ConfigValues"] as
        | Record<string, Record<string, unknown>>
        | undefined
    )?.[config];
    const read = (key: string) => {
      const value = overrides?.[key] ?? options[key];
      return typeof value === "string" && value ? value : undefined;
    };
    return {
      gradle: read("option_android_gradle_version"),
      plugin: read("option_android_gradle_plugin_version"),
      config,
    };
  } catch {
    // Missing or unreadable options: nothing to check against
    return {};
  }
}

/**
 * Describes why `java` can't build with the project's Gradle and Android
 * Gradle Plugin versions, or returns undefined if they are compatible or we
 * can't tell.
 */
export function javaCompatibilityProblem(
  java: number,
  project: AndroidProjectVersions,
): string | undefined {
  const gradle = parseVersion(project.gradle);
  const plugin = parseVersion(project.plugin);
  const used = project.config ? ` (config ${project.config})` : "";

  if (gradle) {
    const needed = parseVersion(MIN_GRADLE_FOR_JAVA[java]);
    if (needed && !atLeast(gradle, needed)) {
      const supported = Object.entries(MIN_GRADLE_FOR_JAVA)
        .filter(([, v]) => atLeast(gradle, parseVersion(v) ?? [0, 0]))
        .map(([j]) => Number(j));
      const start = `Java ${String(java)} needs Gradle ${MIN_GRADLE_FOR_JAVA[java] ?? ""} or newer, but the project uses Gradle ${project.gradle ?? ""}${used}`;
      if (supported.length === 0) {
        // Older than every Gradle in the table, so no JDK in it can work
        return `${start}. Raise the Gradle version in the project's Android options to at least ${MIN_GRADLE_FOR_JAVA[java] ?? ""}.`;
      }
      const maxJava = Math.max(...supported);
      // Android Gradle Plugin 8 can't run on a JDK older than 17
      const jdkAdvice =
        plugin && plugin[0] >= 8
          ? `a JDK between ${String(MIN_JAVA_FOR_AGP_8)} and ${String(maxJava)}`
          : `a JDK up to Java ${String(maxJava)}`;
      return `${start}, which supports up to Java ${String(maxJava)}. Use ${jdkAdvice}, or raise the Gradle version in the project's Android options.`;
    }
    if (gradle[0] >= 9 && java < MIN_JAVA_FOR_GRADLE_9) {
      return `Gradle ${project.gradle ?? ""}${used} needs Java ${String(MIN_JAVA_FOR_GRADLE_9)} or newer, but gms2.android.jdkPath is Java ${String(java)}.`;
    }
  }
  if (plugin && plugin[0] >= 8 && java < MIN_JAVA_FOR_AGP_8) {
    return `Android Gradle Plugin ${project.plugin ?? ""}${used} needs Java ${String(MIN_JAVA_FOR_AGP_8)} or newer, but gms2.android.jdkPath is Java ${String(java)}.`;
  }
  return undefined;
}

/** Warnings about the Android setup that may cause the build to fail later. */
export async function androidWarnings(
  ctx: Context,
  options: AndroidOptions,
  project: AndroidProjectVersions = {},
): Promise<string[]> {
  const warnings: string[] = [];

  if (!options.keystoreFile) {
    warnings.push(
      "No Android keystore is set (gms2.android.keystoreFile). Builds using Gradle 9 fail with \"Cannot convert '' to File\" without one.",
    );
  }

  if (options.jdkPath) {
    let major: number | undefined;
    try {
      major = parseJavaMajor(
        await ctx.fs.readFile(
          ctx.path.join(options.jdkPath, "release"),
          "utf-8",
        ),
      );
    } catch {
      // Not a JDK we can read the version of, leave it to Gradle to complain.
    }
    const problem =
      major === undefined
        ? undefined
        : javaCompatibilityProblem(major, project);
    if (problem) {
      warnings.push(problem);
    }
  }

  return warnings;
}

export async function checkAndroidSetup(
  ctx: Context,
  options: AndroidOptions,
  projectPath: string,
  config: string | undefined,
  log: Log,
  runtime: "YYC" | "VM" = "YYC",
): Promise<void> {
  checkAndroidPaths(options, runtime);
  const project = await readAndroidProjectVersions(ctx, projectPath, config);
  for (const warning of await androidWarnings(ctx, options, project)) {
    log.message(`Warning: ${warning}`);
  }
}

/**
 * Igor sometimes exits with an error code and nothing else on stderr. Point at
 * what to try next so the user isn't left with only an exit code.
 */
export function addIgorHint(message: string): string {
  if (/^Igor exited with code -?\d+$/.test(message)) {
    return `${message}\nIgor gave no reason. Run again with --verbose and check the output above this error.`;
  }
  return message;
}
