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
import type { ManualLanguage } from "./command";
import type { Context } from "~/context";
import { KnownError } from "~/error";
import { DEFAULT_MANUAL_CHANNEL, type ManualChannel } from "./channel";
import { searchManualSite } from "./manual-site";

export interface SearchResult {
  content?: string;
  url?: string;
}

/**
 * Searches the manual website's article index and returns the best match as
 * Markdown, along with its URL. If nothing matches, the result is empty.
 * Throws a KnownError if the website can't be searched.
 */
export async function searchManual(
  context: Context,
  query: string,
  language: ManualLanguage,
  channel: ManualChannel = DEFAULT_MANUAL_CHANNEL,
): Promise<SearchResult> {
  try {
    return (await searchManualSite(context, query, language, channel)) ?? {};
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new KnownError(
      `Could not search the GameMaker manual website: ${reason}`,
    );
  }
}
