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
import type { Cache } from "./cache";
import type { Context } from "./context";
import { KnownError } from "./error";
import {
  readGmOptions,
  resolveGmrtToolchainOptions,
  writeGmOptions,
} from "./gm-options";

/** A Context backed by an in-memory file system. */
function memoryCtx(
  files: Record<string, string> = {},
  platform: NodeJS.Platform = "linux",
) {
  const written: Record<string, string> = {};
  const ctx = {
    path: nodePath,
    os: { platform: () => platform },
    fs: {
      readFile: (p: string) => {
        const content = files[p];
        if (content === undefined) {
          return Promise.reject(
            Object.assign(new Error("not found"), { code: "ENOENT" }),
          );
        }
        return Promise.resolve(content);
      },
      writeFile: (p: string, content: string) => {
        written[p] = content;
        return Promise.resolve();
      },
    },
  } as unknown as Context;
  const cache = {
    getSubDirPath: () => Promise.resolve(nodePath.resolve("cache", "schemas")),
  } as unknown as Cache;
  return { ctx, cache, written };
}

const projectDir = nodePath.resolve("project");
const optionsPath = nodePath.join(projectDir, "gm-options.json");

describe("readGmOptions", () => {
  it("returns undefined when there is no gm-options.json", async () => {
    const { ctx, cache } = memoryCtx();
    expect(await readGmOptions(ctx, cache, projectDir)).toBeUndefined();
  });

  it("parses the toolchain string into a structured version", async () => {
    const { ctx, cache } = memoryCtx({
      [optionsPath]: JSON.stringify({ toolchain: "GMS2@2024.14" }),
    });
    const options = await readGmOptions(ctx, cache, projectDir);
    expect(options?.toolchain).toEqual({
      type: "GMS2",
      version: [2024, 14, undefined, undefined],
    });
  });

  it("passes through gms2, gmrt and externalTools sections", async () => {
    const { ctx, cache } = memoryCtx({
      [optionsPath]: JSON.stringify({
        gms2: { windows: { packageType: "nsis" } },
        gmrt: { scriptBuildType: "Debug" },
        externalTools: { someTool: { anything: [1, 2, 3] } },
      }),
    });
    const options = await readGmOptions(ctx, cache, projectDir);
    expect(options?.gms2?.windows?.packageType).toBe("nsis");
    expect(options?.gmrt?.scriptBuildType).toBe("Debug");
    expect(options?.externalTools).toEqual({
      someTool: { anything: [1, 2, 3] },
    });
  });

  it("accepts an empty object", async () => {
    const { ctx, cache } = memoryCtx({ [optionsPath]: "{}" });
    expect(await readGmOptions(ctx, cache, projectDir)).toMatchObject({
      toolchain: undefined,
    });
  });

  it("throws a KnownError for invalid JSON", async () => {
    const { ctx, cache } = memoryCtx({ [optionsPath]: "{ not json" });
    const promise = readGmOptions(ctx, cache, projectDir);
    await expect(promise).rejects.toThrow(KnownError);
    await expect(promise).rejects.toThrow("Not valid JSON");
  });

  it("rejects unknown top-level keys", async () => {
    const { ctx, cache } = memoryCtx({
      [optionsPath]: JSON.stringify({ toolchan: "GMS2" }),
    });
    await expect(readGmOptions(ctx, cache, projectDir)).rejects.toThrow(
      KnownError,
    );
  });

  it("reports the path of schema violations", async () => {
    const { ctx, cache } = memoryCtx({
      [optionsPath]: JSON.stringify({
        gms2: { windows: { packageType: "rar" } },
      }),
    });
    await expect(readGmOptions(ctx, cache, projectDir)).rejects.toThrow(
      /gms2\.windows\.packageType/,
    );
  });

  it("reports an unparseable toolchain string", async () => {
    const { ctx, cache } = memoryCtx({
      [optionsPath]: JSON.stringify({ toolchain: "Bogus@1" }),
    });
    await expect(readGmOptions(ctx, cache, projectDir)).rejects.toThrow(
      /Failed to parse toolchain string "Bogus@1"/,
    );
  });

  it("rethrows file system errors other than ENOENT", async () => {
    const { ctx, cache } = memoryCtx();
    (ctx.fs as { readFile: unknown }).readFile = () =>
      Promise.reject(Object.assign(new Error("denied"), { code: "EACCES" }));
    await expect(readGmOptions(ctx, cache, projectDir)).rejects.toThrow(
      "denied",
    );
  });
});

describe("writeGmOptions", () => {
  it("serialises the toolchain back to a string and adds a relative $schema", async () => {
    const { ctx, cache, written } = memoryCtx();
    await writeGmOptions(ctx, cache, projectDir, {
      toolchain: { type: "GMS2", version: [2024, 14, undefined, undefined] },
      gms2: { mac: { packageType: "dmg" } },
    });

    const parsed = JSON.parse(written[optionsPath] ?? "") as Record<
      string,
      unknown
    >;
    expect(parsed["toolchain"]).toBe("GMS2@2024.14");
    expect(parsed["gms2"]).toEqual({ mac: { packageType: "dmg" } });
    expect(typeof parsed["$schema"]).toBe("string");
    expect(nodePath.isAbsolute(parsed["$schema"] as string)).toBe(false);
    expect(written[optionsPath]?.endsWith("\n")).toBe(true);
  });

  it("writes a JSON schema into the cache", async () => {
    const { ctx, cache, written } = memoryCtx();
    await writeGmOptions(ctx, cache, projectDir, {});
    const schemaFile = Object.keys(written).find((p) =>
      p.includes("gm-options-schema-"),
    );
    expect(schemaFile).toBeDefined();
    expect(JSON.parse(written[schemaFile ?? ""] ?? "")).toHaveProperty(
      "properties.toolchain",
    );
  });

  it("round-trips through readGmOptions", async () => {
    const first = memoryCtx();
    await writeGmOptions(first.ctx, first.cache, projectDir, {
      toolchain: { type: "GMS2" },
      gmrt: { scriptBuildType: "Release" },
    });
    const second = memoryCtx(first.written);
    const options = await readGmOptions(second.ctx, second.cache, projectDir);
    expect(options?.toolchain).toEqual({ type: "GMS2" });
    expect(options?.gmrt?.scriptBuildType).toBe("Release");
  });
});

describe("resolveGmrtToolchainOptions", () => {
  const gmrt = {
    buildGraph: { mac: "mac.xml", windows: "win.xml", linux: "linux.xml" },
    jobRun: { windows: { vm: "RunVM", native: "RunNative" } },
    jobCompile: { windows: { vm: "CompileVM", native: "CompileNative" } },
    jobPackage: { operagx: { vm: "PackageVM", native: "PackageNative" } },
    scriptBuildType: "Debug" as const,
  };

  it("returns nothing when there is no gmrt section", () => {
    const { ctx } = memoryCtx();
    expect(
      resolveGmrtToolchainOptions(ctx, undefined, "run", "windows", "vm"),
    ).toEqual({});
  });

  it.each([
    ["run", "windows", "vm", "RunVM"],
    ["run", "windows", "native", "RunNative"],
    ["compile", "windows", "vm", "CompileVM"],
    ["package", "operagx", "native", "PackageNative"],
  ] as const)(
    "selects the %s job for %s/%s",
    (command, target, runtime, job) => {
      const { ctx } = memoryCtx();
      expect(
        resolveGmrtToolchainOptions(ctx, gmrt, command, target, runtime).job,
      ).toBe(job);
    },
  );

  it("leaves the job undefined when no override is configured", () => {
    const { ctx } = memoryCtx();
    expect(
      resolveGmrtToolchainOptions(ctx, gmrt, "run", "linux", "vm").job,
    ).toBeUndefined();
  });

  it.each([
    ["darwin", "mac.xml"],
    ["win32", "win.xml"],
    ["linux", "linux.xml"],
  ] as const)(
    "picks the build graph for host platform %s",
    (platform, graph) => {
      const { ctx } = memoryCtx({}, platform);
      expect(
        resolveGmrtToolchainOptions(ctx, gmrt, "run", "windows", "vm")
          .buildGraph,
      ).toBe(graph);
    },
  );

  it("passes through the script build type", () => {
    const { ctx } = memoryCtx();
    expect(
      resolveGmrtToolchainOptions(ctx, gmrt, "run", "windows", "vm")
        .scriptBuildType,
    ).toBe("Debug");
  });

  it("throws a KnownError on an unsupported host platform", () => {
    const { ctx } = memoryCtx({}, "freebsd");
    expect(() =>
      resolveGmrtToolchainOptions(ctx, gmrt, "run", "windows", "vm"),
    ).toThrow(KnownError);
  });
});
