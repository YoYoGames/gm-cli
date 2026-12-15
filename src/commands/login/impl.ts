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

import { Cache, type CacheType } from "~/cache";
import { exists, type Context } from "~/context";
import { downloadIgor, fetchLicense } from "~/igor";
import { KnownError } from "~/error";
import { findProjectFile, parseProjectPath, type ProjectPath } from "~/project";

export const LICENSE_FILENAME = "licence.plist";

/** Accepts a .yyp file, or a directory that contains one. */
export async function resolveProjectArg(
  ctx: Context,
  arg: string,
): Promise<ProjectPath> {
  if (arg.endsWith(".yyp")) {
    const file = parseProjectPath(ctx, arg);
    // Without this a typo'd path gets a license cache created next to it
    if (!(await exists(ctx, file))) {
      throw new KnownError(`Project file '${file}' does not exist.`);
    }
    return file;
  }
  const dir = ctx.path.resolve(arg);
  let found: ProjectPath | undefined;
  try {
    found = await findProjectFile(ctx, dir);
  } catch {
    throw new KnownError(`Could not read the directory '${dir}'.`);
  }
  if (!found) {
    throw new KnownError(`No .yyp project file found in '${dir}'.`);
  }
  return found;
}

export default async function (
  this: Context,
  flags: { print?: boolean; cacheDir?: string },
  accessKey: string,
  projectArg?: string,
): Promise<void> {
  const explicitProject =
    projectArg !== undefined
      ? await resolveProjectArg(this, projectArg)
      : undefined;
  const projectPath =
    explicitProject ?? (await findProjectFile(this, this.process.cwd()));

  // By default the license is saved globally so one sign-in covers every
  // project. A project argument, --cacheDir, GAMEMAKER_CLI_CACHE_DIR or CI
  // (none of which allow the shared cache) save it in that cache instead.
  const saveGlobally =
    explicitProject === undefined &&
    !flags.cacheDir &&
    !this.env.GAMEMAKER_CLI_CACHE_DIR &&
    !this.env.CI;

  const cacheType: CacheType = flags.cacheDir
    ? { type: "absolute", path: flags.cacheDir }
    : projectPath
      ? { type: "infer", projectDir: this.path.dirname(projectPath) }
      : // It's fine not to use the cache in a project dir, if so we just use a temporary one
        { type: "temporary" };

  // Used for downloading Igor
  const cache = await Cache.initLazy(this, cacheType);

  if (cacheType.type === "temporary" && !flags.print && !saveGlobally) {
    throw new KnownError(
      "No project found in the current directory. Pass the project to sign in for, run this command from a project directory, or use --print to output the license to stdout.",
    );
  }

  const igorLog = this.makeTaskLogger("Downloading Igor");
  let igorPath: string;
  try {
    igorPath = await downloadIgor(this, igorLog, cache);
  } catch (e) {
    igorLog.error("Failed to download Igor");
    throw new KnownError(e);
  }
  igorLog.success("Igor downloaded");

  const licenseFile = flags.print
    ? this.path.join(
        this.os.tmpdir(),
        `gm-licence-${String(this.process.pid)}.plist`,
      )
    : this.path.join(
        saveGlobally
          ? await (
              await Cache.initLazy(this, { type: "shared-only" })
            ).getSubDirPath(this, "license", { preferShared: true })
          : await cache.getSubDirPath(this, "license"),
        LICENSE_FILENAME,
      );

  const fetchLog = this.makeTaskLogger("Fetching license");
  try {
    await fetchLicense(this, igorLog, {
      igorPath,
      accessKey,
      outputFile: licenseFile,
    });
  } catch (e) {
    fetchLog.error("Failed to fetch license");
    throw new KnownError(e);
  }
  if (flags.print) {
    const content = await this.fs.readFile(licenseFile, "utf-8");
    this.process.stdout.write("\n" + content + "\n");
    await this.fs.rm(licenseFile);
  } else {
    fetchLog.success(`License saved to "${licenseFile}"`);
  }
}
