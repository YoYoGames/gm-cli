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
import { spawnIgor } from "~/igor/spawn";
import { stopProcesses } from "~/kill-process";
import { getProjectName, type ProjectPath } from "~/project";
import type { Target } from "~/target";
import type { Gms2VersionPartial } from "~/toolchain";
import { addIgorHint, checkAndroidSetup } from "./android-checks";
import { findAndroidDevice, writeAndroidDevicesFile } from "./android-device";
import { findRuntimeIgor, installRuntimeIfNeeded } from "./install-runtime";
import {
  defaultGms2ToolchainOptions,
  type Gms2ToolchainOptions,
} from "./options";

export async function useGms2(
  ctx: Context,
  cache: Cache,
  command:
    | { type: "run" }
    | { type: "compile" }
    | {
        type: "package";
        outputPath?: string;
      },
  options: {
    prefabsDir: string;
    projectPath: ProjectPath;
    target: Target;
    runtime: "native" | "vm";
    licenseFile: string;
    verbose: boolean;
    version?: Gms2VersionPartial;
    toolchainOptions: Partial<Gms2ToolchainOptions>;
    config?: string;
  },
  tools: {
    igorPath: string;
    projectToolPath: string;
  },
) {
  const runtime = options.runtime === "native" ? "YYC" : "VM";
  const defaults = defaultGms2ToolchainOptions();
  const toolchainOptions: Gms2ToolchainOptions = {
    operagx: options.toolchainOptions.operagx ?? defaults.operagx,
    windows: options.toolchainOptions.windows ?? defaults.windows,
    mac: options.toolchainOptions.mac ?? defaults.mac,
    linux: options.toolchainOptions.linux ?? defaults.linux,
    android: options.toolchainOptions.android ?? defaults.android,
  };

  if (
    runtime === "YYC" &&
    options.target === "windows" &&
    !toolchainOptions.windows.visualStudioSdk
  ) {
    throw new KnownError(
      "Building for Windows with YYC requires setting a path to the Visual Studio SDK.\nSet gms2.windows.visualStudioSdk in gm-options.json or --toolchain-options",
    );
  }

  if (
    runtime === "YYC" &&
    options.target === "operagx" &&
    !toolchainOptions.operagx.emscriptenSdk
  ) {
    throw new KnownError(
      "Building for OperaGX with YYC requires setting a path to the Emscripten SDK.\nSet gms2.operagx.emscriptenSdk in gm-options.json. or --toolchain-options",
    );
  }

  if (options.target === "android") {
    await checkAndroidSetup(
      ctx,
      toolchainOptions.android,
      options.projectPath,
      options.config,
      ctx.makeTaskLogger("Checking Android setup", { noCollapse: true }),
      runtime,
    );
  }

  const runtimeLog = ctx.makeTaskLogger("Installing runtime");
  const runtimeLocation = await installRuntimeIfNeeded(ctx, runtimeLog, {
    licenseFile: options.licenseFile,
    igorPath: tools.igorPath,
    cache,
    version: options.version,
    target: options.target,
  });

  // Prefer the Igor that shipped with this runtime over the standalone one we
  // downloaded to bootstrap: only that pairing is guaranteed to agree on where
  // the build output belongs. See findRuntimeIgor().
  const igorPath =
    (await findRuntimeIgor(ctx, runtimeLocation)) ?? tools.igorPath;

  const buildCacheDir = await cache.getSubDirPath(
    ctx,
    `build-gms2-${options.target}-${runtime}`,
  );

  const userDir = await createLocalSettings(
    ctx,
    cache,
    toolchainOptions,
    options.licenseFile,
  );

  let device: { file: string; name: string } | undefined;
  if (
    command.type === "run" &&
    options.target === "android" &&
    toolchainOptions.android.sdkPath
  ) {
    const name = await findAndroidDevice(
      ctx,
      toolchainOptions.android.sdkPath,
      ctx.makeTaskLogger("Finding Android device", { noCollapse: true }),
    );
    device = {
      file: await writeAndroidDevicesFile(ctx, cache, name),
      name,
    };
  }

  let label: string;
  let igorAction: string;
  let extraArgs: string[] = [];
  let successMessage: string;

  if (command.type === "compile") {
    label = `Compiling for ${options.target}`;
    igorAction = "Compile";
    successMessage = "Compilation finished";
  } else if (command.type === "run") {
    label = `Compiling & running for ${options.target}`;
    igorAction = "Run";
    successMessage = "Game exited";
  } else {
    label = `Packaging for ${options.target}`;
    const projectDir = ctx.path.dirname(options.projectPath);
    const projectName = getProjectName(ctx, options.projectPath);
    const resolvedOutputPath =
      command.outputPath !== undefined
        ? ctx.path.resolve(projectDir, command.outputPath)
        : undefined;
    const {
      action,
      targetFile,
      extraArgs: packageArgs,
    } = getPackageAction(
      options.target,
      toolchainOptions,
      resolvedOutputPath,
      ctx.path.join(projectDir, projectName),
    );
    igorAction = action;
    extraArgs = ["-tf", targetFile, ...packageArgs];
    successMessage = `Package created: ${targetFile}`;
  }

  const actionLog = ctx.makeTaskLogger(label, {
    // To try avoid the scrollback buffer looking really strange when outputting a lot of content, we don't
    // collapse the main output when running/compiling a project.
    noCollapse: true,
  });

  try {
    await spawnIgor(ctx, actionLog, {
      igorPath,
      verbose: options.verbose,
      // adb leaves a server running that holds Igor's pipes open
      stopWaitingForStdioAfterExit: options.target === "android",
      args: constructIgorBuildArgs(
        ctx,
        {
          licenseFile: options.licenseFile,
          prefabsDir: options.prefabsDir,
          runtimeDir: runtimeLocation,
          target: options.target,
          cacheDir: buildCacheDir,
          projectPath: options.projectPath,
          projectToolPath: tools.projectToolPath,
          verbose: options.verbose,
          runtime,
          userDir,
          device,
          config: options.config,
        },
        igorAction,
        extraArgs,
      ),
      label: "Igor",
      onSignal: () => {
        stopProcesses(ctx);
      },
    });
  } catch (e) {
    actionLog.error("Failed");
    throw new KnownError(e instanceof Error ? addIgorHint(e.message) : e);
  }

  actionLog.success(successMessage);
}

function getPackageAction(
  target: Target,
  options: Gms2ToolchainOptions,
  outputPath: string | undefined,
  defaultBasePath: string,
): {
  action: string;
  targetFile: string;
  extraArgs: string[];
} {
  switch (target) {
    case "windows": {
      const nsis = options.windows.packageType === "nsis";
      return {
        action: nsis ? "PackageNsis" : "PackageZip",
        targetFile: outputPath ?? `${defaultBasePath}${nsis ? ".exe" : ".zip"}`,
        extraArgs: [],
      };
    }
    case "mac": {
      const dmg = options.mac.packageType === "dmg";
      return {
        action: dmg ? "PackageDMG" : "PackageZip",
        targetFile: outputPath ?? `${defaultBasePath}${dmg ? ".dmg" : ".zip"}`,
        extraArgs: [],
      };
    }
    case "operagx": {
      let packageTypeArg: string;
      switch (options.operagx.packageType) {
        case undefined:
        case "zip":
          packageTypeArg = "OperaGXPackage_Zip";
          break;
        case "gamestrip":
          packageTypeArg = "OperaGXPackage_Gamestrip";
          break;
        case "wallpaper":
          packageTypeArg = "OperaGXPackage_Wallpaper";
          break;
        default:
          options.operagx.packageType satisfies never;
          throw new Error("Unreachable");
      }
      return {
        action: "Package",
        targetFile: outputPath ?? `${defaultBasePath}.zip`,
        extraArgs: ["-packagetype", packageTypeArg],
      };
    }
    case "linux": {
      const appimage = options.linux.packageType === "appimage";
      if (
        appimage &&
        outputPath !== undefined &&
        !outputPath.endsWith(".AppImage")
      ) {
        throw new KnownError(
          "When packaging for Linux with AppImage format, the output filename must end in .AppImage.",
        );
      }
      return {
        action: "Package",
        targetFile:
          outputPath ?? `${defaultBasePath}${appimage ? ".AppImage" : ".zip"}`,
        extraArgs: [],
      };
    }
    case "android": {
      const apk = options.android.packageType === "apk";
      return {
        action: "Package",
        targetFile: outputPath ?? `${defaultBasePath}${apk ? ".apk" : ".aab"}`,
        extraArgs: [],
      };
    }
    default:
      throw new KnownError("Target not supported in GM-CLI yet.");
  }
}

async function createLocalSettings(
  ctx: Context,
  cache: Cache,
  toolchainOptions: Gms2ToolchainOptions,
  licenseFile: string,
): Promise<string | undefined> {
  const localSettings: Record<string, string> = {};
  if (toolchainOptions.operagx.emscriptenSdk) {
    localSettings["machine.Platform Settings.operagx.sdk_dir"] =
      toolchainOptions.operagx.emscriptenSdk;
  }
  if (toolchainOptions.windows.visualStudioSdk) {
    localSettings["machine.Platform Settings.Windows.visual_studio_path"] =
      toolchainOptions.windows.visualStudioSdk;
  }
  if (toolchainOptions.android.sdkPath) {
    localSettings["machine.Platform Settings.Android.Paths.sdk_location"] =
      toolchainOptions.android.sdkPath;
  }
  if (toolchainOptions.android.ndkPath) {
    localSettings["machine.Platform Settings.Android.Paths.ndk_location"] =
      toolchainOptions.android.ndkPath;
  }
  if (toolchainOptions.android.jdkPath) {
    localSettings["machine.Platform Settings.Android.Paths.jdk_location"] =
      toolchainOptions.android.jdkPath;
  }
  if (toolchainOptions.android.keystoreFile) {
    localSettings["machine.Platform Settings.Android.Keystore.filename"] =
      toolchainOptions.android.keystoreFile;
  }
  if (toolchainOptions.android.keystoreAlias) {
    localSettings["machine.Platform Settings.Android.Keystore.alias"] =
      toolchainOptions.android.keystoreAlias;
  }
  const { keystorePassword, keystoreAliasPassword } = toolchainOptions.android;
  if (keystorePassword || keystoreAliasPassword) {
    const email = await readLicenseEmail(ctx, licenseFile);
    if (keystorePassword) {
      localSettings[
        "machine.Platform Settings.Android.Keystore.keystore_password"
      ] = encryptKeystorePassword(keystorePassword, email);
    }
    if (keystoreAliasPassword) {
      localSettings[
        "machine.Platform Settings.Android.Keystore.keystore_alias_password"
      ] = encryptKeystorePassword(keystoreAliasPassword, email);
    }
  }
  // add more options here...

  if (Object.keys(localSettings).length === 0) {
    return undefined;
  }

  const userDir = await cache.getSubDirPath(ctx, "gms2-local-settings");
  await ctx.fs.writeFile(
    ctx.path.join(userDir, "local_settings.json"),
    JSON.stringify(localSettings, null, 2) + "\n",
  );
  return userDir;
}

// Igor keys the keystore password encryption on the license email.
async function readLicenseEmail(
  ctx: Context,
  licenseFile: string,
): Promise<string> {
  const license = await ctx.fs.readFile(licenseFile, "utf-8");
  const email = /<key>email<\/key>\s*<string>([^<]+)<\/string>/i.exec(
    license,
  )?.[1];
  if (!email) {
    throw new KnownError(`Found no email in the license file.`);
  }
  return email;
}

function encryptKeystorePassword(password: string, email: string): string {
  const salt = Buffer.from(email, "utf-8").toString("hex").toUpperCase();
  let encrypted = "";
  for (let i = 0; i < password.length; i++) {
    encrypted += String.fromCharCode(
      password.charCodeAt(i) ^ salt.charCodeAt(i % salt.length),
    );
  }
  return Buffer.from(encrypted, "utf-8").toString("base64");
}

// GMAssetCompiler ignores some project options unless the matching feature flag is on.
const ASSET_COMPILER_FEATURE_FLAGS = ["strip_unused_assets"];

/**
 * Igor obfuscates the flag list before passing it as `/ffe=`: the comma
 * separated list as UTF-8, every byte shifted by 10, then base64.
 */
function encodeFeatureFlags(flags: string[]): string {
  const bytes = Buffer.from(flags.join(","), "utf-8");
  for (const [i, byte] of bytes.entries()) {
    bytes[i] = byte + 10;
  }
  return bytes.toString("base64");
}

export interface CommonIgorBuildArgs {
  licenseFile: string;
  prefabsDir: string;
  runtimeDir: string;
  target: Target;
  cacheDir: string;
  projectPath: ProjectPath;
  projectToolPath: string;
  verbose: boolean;
  runtime: "YYC" | "VM";
  userDir?: string;
  /** Device to run on, as a devices.json file and the name of an entry in it */
  device?: { file: string; name: string };
  config?: string;
}

export function constructIgorBuildArgs(
  ctx: Context,
  commonArgs: CommonIgorBuildArgs,
  action: string,
  extraArgs: string[] = [],
): string[] {
  // Seems like -of argument is ignored on Windows
  const outputFileName =
    ctx.process.platform === "win32"
      ? `${getProjectName(ctx, commonArgs.projectPath)}.win`
      : "outputFile";
  const outputFile = ctx.path.join(
    commonArgs.cacheDir,
    "output",
    outputFileName,
  );
  return [
    "-rp",
    commonArgs.runtimeDir,
    "-cache",
    commonArgs.cacheDir,
    "-project",
    commonArgs.projectPath,
    "-runtime",
    commonArgs.runtime,
    "-of",
    outputFile,
    "-lf",
    commonArgs.licenseFile,
    "-prefabs",
    commonArgs.prefabsDir,
    ...(commonArgs.verbose ? ["-v"] : []),
    "-projectool",
    commonArgs.projectToolPath,
    "-ac",
    `/ffe=${encodeFeatureFlags(ASSET_COMPILER_FEATURE_FLAGS)}`,
    "-jsonErrors",
    ...(commonArgs.userDir ? ["-uf", commonArgs.userDir] : []),
    ...(commonArgs.device
      ? ["-df", commonArgs.device.file, "-d", commonArgs.device.name]
      : []),
    ...(commonArgs.config ? ["-config", commonArgs.config] : []),
    ...extraArgs,
    "--",
    commonArgs.target,
    action,
  ];
}
