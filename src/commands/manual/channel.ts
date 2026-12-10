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
import { findCachedIgor } from "~/igor";
import { readGmOptions } from "~/gm-options";
import { findProjectFile } from "~/project";
import type { ToolchainVersion } from "~/toolchain";
import {
  findRuntimeLocation,
  parseRuntimeVersionFromDirName,
  resolveRuntimeFeed,
  type RUNTIME_FEEDS,
} from "~/gms2/install-runtime";

export type ManualChannel = "lts" | "monthly" | "beta";

export const DEFAULT_MANUAL_CHANNEL: ManualChannel = "lts";

const FEED_TO_CHANNEL: Record<keyof typeof RUNTIME_FEEDS, ManualChannel> = {
  lts2026: "lts",
  monthly: "monthly",
  beta: "beta",
};

/**
 * Works out which manual (lts, monthly or beta) matches the runtime that
 * `gm-cli run` would use, following the same order: --toolchain flag, then
 * gm-options.json, then GMS2.
 *
 * This is best effort and never throws. It does no downloading: if there is no
 * project, no version to look up, or Igor is not already cached, the answer is
 * the default channel.
 */
export async function resolveManualChannel(
  ctx: Context,
  flags: { toolchain?: ToolchainVersion } = {},
): Promise<ManualChannel> {
  try {
    const projectPath = await findProjectFile(ctx, ctx.process.cwd());
    if (!projectPath) {
      return DEFAULT_MANUAL_CHANNEL;
    }
    const projectDir = ctx.path.dirname(projectPath);
    const cache = await Cache.initLazy(ctx, { type: "infer", projectDir });

    const gmOptions = await readGmOptions(ctx, cache, projectDir);
    const toolchain = flags.toolchain ??
      gmOptions?.toolchain ?? { type: "GMS2" };
    if (toolchain.type !== "GMS2") {
      // GMRT has no monthly/lts/beta channels
      return DEFAULT_MANUAL_CHANNEL;
    }

    const runtimeDir = await cache.getSubDirPath(ctx, "runtimes-gms2", {
      preferShared: true,
    });
    const location = await findRuntimeLocation(
      ctx,
      runtimeDir,
      toolchain.version,
    );
    // Same as `run`: a cached runtime decides the version, otherwise the request does
    const version = location
      ? parseRuntimeVersionFromDirName(ctx.path.basename(location))
      : toolchain.version;
    if (!version) {
      return DEFAULT_MANUAL_CHANNEL;
    }

    const igorPath = await findCachedIgor(ctx, cache);
    if (!igorPath) {
      return DEFAULT_MANUAL_CHANNEL;
    }

    const { feed } = await resolveRuntimeFeed(ctx, { igorPath, version });
    return FEED_TO_CHANNEL[feed];
  } catch {
    return DEFAULT_MANUAL_CHANNEL;
  }
}
