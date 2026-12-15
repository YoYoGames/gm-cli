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

import type { Cache } from "~/cache";
import type { Context } from "~/context";
import { KnownError } from "~/error";
import type { Log } from "~/log";

/**
 * Parses the output of `adb devices`, returning the serials of the devices that
 * are ready to use. Offline and unauthorized devices are skipped.
 */
export function parseAdbDevices(output: string): string[] {
  const serials: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const [serial, state] = line.trim().split(/\s+/);
    if (serial && state === "device") {
      serials.push(serial);
    }
  }
  return serials;
}

function runAdbDevices(ctx: Context, adbPath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const child = ctx.child_process.spawn(adbPath, ["devices"], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let output = "";
    child.stdout.on("data", (data: Buffer) => {
      output += data.toString();
    });
    child.on("error", reject);
    // Wait for exit rather than close: if adb has to start its server, the
    // server can keep our stdout open long after the client has finished.
    child.on("exit", () => {
      setTimeout(() => {
        child.stdout.destroy();
        resolve(output);
      }, 200);
    });
  });
}

/**
 * Picks the Android device to run on: the only connected device, or the first
 * one if there are several (saying which, so it's clear where the game goes). Igor can't pick one itself when run headless, it
 * ends up calling `adb -s ""` and fails without saying why.
 */
export async function findAndroidDevice(
  ctx: Context,
  sdkPath: string,
  log?: Log,
): Promise<string> {
  const adbPath = ctx.path.join(
    sdkPath,
    "platform-tools",
    ctx.process.platform === "win32" ? "adb.exe" : "adb",
  );
  let output: string;
  try {
    output = await runAdbDevices(ctx, adbPath);
  } catch {
    throw new KnownError(
      `Could not run adb at "${adbPath}". Check gms2.android.sdkPath in gm-options.json.`,
    );
  }
  const devices = parseAdbDevices(output);
  const [device] = devices;
  if (device === undefined) {
    throw new KnownError(
      "No Android device found. Connect a device (or start an emulator) and check that `adb devices` lists it as 'device'.",
    );
  }
  if (devices.length > 1) {
    log?.message(
      `${String(devices.length)} Android devices connected, using ${device}`,
    );
  }
  return device;
}

/**
 * Writes the devices file that makes Igor run on `device`. Igor reads the adb
 * serial from the `hostname` field of the device entry.
 */
export async function writeAndroidDevicesFile(
  ctx: Context,
  cache: Cache,
  device: string,
): Promise<string> {
  const dir = await cache.getSubDirPath(ctx, "gms2-devices");
  const file = ctx.path.join(dir, "devices.json");
  await ctx.fs.writeFile(
    file,
    JSON.stringify({ android: { [device]: { hostname: device } } }, null, 2) +
      "\n",
  );
  return file;
}
