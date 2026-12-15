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

import { buildCommand } from "@stricli/core";

export const loginCommand = buildCommand({
  loader: async () => import("./impl"),
  parameters: {
    positional: {
      kind: "tuple",
      parameters: [
        {
          brief: "Access key",
          placeholder: "access-key",
          parse: String,
        },
        {
          brief:
            "Project .yyp file or its directory, to save the license in that project's cache instead of the global one",
          placeholder: "project",
          parse: String,
          optional: true,
        },
      ],
    },
    flags: {
      print: {
        kind: "boolean",
        brief: "Print the license to stdout instead of saving to a file",
        optional: true,
      },
      cacheDir: {
        kind: "parsed",
        parse: String,
        brief: "Cache directory (saves the license there, not globally)",
        optional: true,
      },
    },
  },
  docs: {
    brief: "Sign-in using an access key",
    fullDescription:
      "Sign-in using an access key.\n\nThe license is saved globally, so you only need to sign in once and it is used by every project. Pass a project to save it in that project's cache only. In CI, or when GAMEMAKER_CLI_CACHE_DIR or --cacheDir is set, the license is saved in the project's (or given) cache instead.\n\nYou can issue an access key at: https://gamemaker.io/en/account/access-keys",
  },
});
