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
import { Cache } from "~/cache";
import type { Context } from "~/context";
import { readGmOptionsFile } from "~/gm-options";
import {
  findRuntimeLocation,
  parseRuntimeVersionFromDirName,
} from "~/gms2/install-runtime";
import { findProjectFile } from "~/project";
import type { Gms2VersionPartial } from "~/toolchain";

export type ManualChannel = "lts" | "monthly" | "beta";

export const DEFAULT_MANUAL_CHANNEL: ManualChannel = "lts";

/** Beta runtimes have a minor version of 100 or more, e.g. 2026.200.0.1157. */
const FIRST_BETA_MINOR = 100;
/** The first major version that is released as an LTS, e.g. 2026.1.1.30. */
const FIRST_LTS_MAJOR = 2026;

/**
 * Which manual matches a GameMaker version. The release channel follows from
 * the version number:
 * - beta:    2026.200.x.x (minor of 100 or more)
 * - LTS:     2026.1.x.x
 * - monthly: older versions, e.g. 2024.14.x.x
 */
export function channelForVersion(version: Gms2VersionPartial): ManualChannel {
  const [major, minor] = version;
  if (minor !== undefined && minor >= FIRST_BETA_MINOR) {
    return "beta";
  }
  return major >= FIRST_LTS_MAJOR ? "lts" : "monthly";
}

/**
 * Works out which manual (LTS, monthly or beta) matches the runtime that
 * `gm-cli run` would use: the toolchain in `gm-options.json`, otherwise GMS2.
 * If a matching runtime is cached its version decides, otherwise the version
 * requested in the toolchain does.
 *
 * This only reads. It never creates or changes a cache, downloads anything
 * or starts a process. It never throws: with no project, no known version, a
 * GMRT toolchain or any problem reading files, the answer is the default.
 */
export async function resolveManualChannel(
  ctx: Context,
): Promise<ManualChannel> {
  try {
    const projectPath = await findProjectFile(ctx, ctx.process.cwd());
    if (!projectPath) {
      return DEFAULT_MANUAL_CHANNEL;
    }
    const projectDir = ctx.path.dirname(projectPath);

    const gmOptions = await readGmOptionsFile(ctx, projectDir);
    const toolchain = gmOptions?.toolchain ?? { type: "GMS2" };
    if (toolchain.type !== "GMS2") {
      // GMRT has no LTS, monthly or beta channels
      return DEFAULT_MANUAL_CHANNEL;
    }

    const cache = await Cache.initLazy(ctx, { type: "infer", projectDir });
    const runtimeDir = cache.peekSubDirPath(ctx, "runtimes-gms2", {
      preferShared: true,
    });
    let cachedVersion: Gms2VersionPartial | undefined;
    if (runtimeDir) {
      try {
        const location = await findRuntimeLocation(
          ctx,
          runtimeDir,
          toolchain.version,
        );
        cachedVersion = location
          ? parseRuntimeVersionFromDirName(ctx.path.basename(location))
          : undefined;
      } catch {
        // No runtimes have been installed yet
      }
    }

    const version = cachedVersion ?? toolchain.version;
    return version ? channelForVersion(version) : DEFAULT_MANUAL_CHANNEL;
  } catch {
    return DEFAULT_MANUAL_CHANNEL;
  }
}
