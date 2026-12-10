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
import fs from "node:fs/promises";
import nodeOs from "node:os";
import nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeContext } from "~/test-utils";
import { channelForVersion, resolveManualChannel } from "./channel";

describe("channelForVersion", () => {
  it.each([
    ["2026.1.1.30", [2026, 1, 1, 30], "lts"],
    ["2026.0.0.23", [2026, 0, 0, 23], "lts"],
    ["2026.1", [2026, 1, undefined, undefined], "lts"],
    ["2026", [2026, undefined, undefined, undefined], "lts"],
    ["2026.200.0.1157", [2026, 200, 0, 1157], "beta"],
    ["2026.100.0.1", [2026, 100, 0, 1], "beta"],
    ["2024.1300.0.753", [2024, 1300, 0, 753], "beta"],
    ["2026.99.0.1", [2026, 99, 0, 1], "lts"],
    ["2024.14.4.265", [2024, 14, 4, 265], "monthly"],
    ["2024.14", [2024, 14, undefined, undefined], "monthly"],
    ["2023.8.2.2", [2023, 8, 2, 2], "monthly"],
    ["2.1.4.200", [2, 1, 4, 200], "monthly"],
  ] as const)("maps %s to %s", (_name, version, expected) => {
    expect(channelForVersion([...version])).toBe(expected);
  });
});

describe("resolveManualChannel", () => {
  let tmp: string;
  let project: string;
  let home: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(nodePath.join(nodeOs.tmpdir(), "gm-channel-test-"));
    project = nodePath.join(tmp, "project");
    home = nodePath.join(tmp, "home");
    await fs.mkdir(project);
    await fs.writeFile(nodePath.join(project, "Game.yyp"), "{}");
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const makeCtx = (cwd = project) =>
    fakeContext({
      fs,
      path: nodePath,
      process: { cwd: () => cwd },
      env: {
        CI: undefined,
        GAMEMAKER_CLI_CACHE_DIR: undefined,
        GAMEMAKER_CLI_LICENSE: undefined,
        GAMEMAKER_CLI_UNSTABLE_FEATURES: undefined,
        NO_COLOR: undefined,
        LOCALAPPDATA: undefined,
        PROGRAMDATA: undefined,
        XDG_CACHE_HOME: undefined,
      },
      os: {
        platform: () => "linux",
        homedir: () => home,
        tmpdir: () => nodePath.join(tmp, "tmpdir"),
      },
    });

  const writeOptions = (options: object) =>
    fs.writeFile(
      nodePath.join(project, "gm-options.json"),
      JSON.stringify(options),
    );

  const cacheDir = () => nodePath.join(home, ".cache", "GameMakerCLI");

  const installRuntime = (version: string) =>
    fs.mkdir(nodePath.join(cacheDir(), "runtimes-gms2", `runtime-${version}`), {
      recursive: true,
    });

  const listing = async (dir: string) =>
    (await fs.readdir(dir, { recursive: true })).sort();

  it("is LTS when not in a project", async () => {
    const empty = nodePath.join(tmp, "empty");
    await fs.mkdir(empty);
    await expect(resolveManualChannel(makeCtx(empty))).resolves.toBe("lts");
  });

  it("is LTS for a project with no options and no runtimes", async () => {
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("lts");
  });

  it("uses the version requested in gm-options.json when nothing is cached", async () => {
    await writeOptions({ toolchain: "GMS2@2026.200" });
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("beta");
    await writeOptions({ toolchain: "GMS2@2024.14" });
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("monthly");
    await writeOptions({ toolchain: "GMS2@2026.1" });
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("lts");
  });

  it("prefers the version of a cached runtime that satisfies the request", async () => {
    await installRuntime("2024.14.4.268");
    await installRuntime("2026.200.0.1157");
    await writeOptions({ toolchain: "GMS2@2024.14" });
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("monthly");
  });

  it("uses the newest cached runtime when no version is requested", async () => {
    await installRuntime("2024.14.4.268");
    await installRuntime("2026.200.0.1157");
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("beta");
  });

  it("is LTS for a GMRT toolchain", async () => {
    await installRuntime("2026.200.0.1157");
    await writeOptions({ toolchain: "GMRT@0.18" });
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("lts");
  });

  it("is LTS when gm-options.json is invalid", async () => {
    await fs.writeFile(nodePath.join(project, "gm-options.json"), "not json");
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("lts");
  });

  it("does not create or change anything on disk", async () => {
    await writeOptions({ toolchain: "GMS2@2026.200" });
    const before = [await listing(project), await listing(tmp)];
    await resolveManualChannel(makeCtx());
    expect([await listing(project), await listing(tmp)]).toEqual(before);
    await expect(
      fs.access(nodePath.join(project, ".gmcache")),
    ).rejects.toThrow();
    await expect(fs.access(home)).rejects.toThrow();
  });

  it("leaves an existing cache from another version untouched", async () => {
    await installRuntime("2026.200.0.1157");
    await fs.writeFile(
      nodePath.join(cacheDir(), "cache.meta.json"),
      JSON.stringify({ version: "0.0.1" }),
    );
    await expect(resolveManualChannel(makeCtx())).resolves.toBe("beta");
    await expect(
      fs.access(
        nodePath.join(cacheDir(), "runtimes-gms2", "runtime-2026.200.0.1157"),
      ),
    ).resolves.toBeUndefined();
  });
});
