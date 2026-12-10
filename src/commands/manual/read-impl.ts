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
import type { ManualLanguage } from "./command";
import { marked } from "marked";
import { markedTerminal } from "marked-terminal";
import { searchManual } from "./search-manual";
import chalk from "chalk";
import { KnownError } from "~/error";
import supportsHyperlinks from "supports-hyperlinks";
import {
  DEFAULT_MANUAL_CHANNEL,
  resolveManualChannel,
  type ManualChannel,
} from "./channel";

const formatLink = chalk.blue.underline;

// Use Operating System Commands to create a terminal hyperlink
function toTerminalLink(
  input: string,
  language: ManualLanguage,
  channel: ManualChannel,
): string {
  const match = /^(.+?)\s+\(([^)]+)\)$/.exec(input);

  if (!match) {
    return input;
  }

  const [, title, url] = match;

  if (!title || !url) {
    return input;
  }

  return formatLink(
    `\x1b]8;;${toManualUrl(url, language, channel)}\x1b\\${title}\x1b]8;;\x1b\\`,
  );
}

// Converts "text (url)" -> italic "text"
function stripLink(link: string): string {
  const text = link.split(" (").at(0);
  return text ? `\x1b[3m${text}\x1b[0m` : link;
}

export function toManualUrl(
  articlePath: string,
  language: ManualLanguage,
  channel: ManualChannel = DEFAULT_MANUAL_CHANNEL,
) {
  if (/^https?:\/\//i.test(articlePath)) {
    return articlePath;
  }
  return `https://manual.gamemaker.io/${channel}/${language}/${articlePath}`;
}

export default async function (
  this: Context,
  flags: {
    language?: ManualLanguage;
  },
  query: string,
): Promise<void> {
  const language = flags.language ?? "en";
  const channel = await resolveManualChannel(this);
  const result = await searchManual(this, query, language, channel);

  if (!result.content || !result.url) {
    throw new KnownError("No results found");
  }

  // If NO_COLOR is set, simply display raw Markdown
  if ("NO_COLOR" in this.process.env) {
    this.process.stdout.write(result.content);
    return;
  }

  const useHyperlinks = supportsHyperlinks.stdout;

  marked.use(
    markedTerminal({
      showSectionPrefix: false,
      reflowText: true,
      link: useHyperlinks
        ? (link: string) => toTerminalLink(link, language, channel)
        : stripLink,
      href: useHyperlinks ? (href: string) => href : () => "",
    }),
  );

  // Display the Markdown contents using ANSI
  this.process.stdout.write(await marked(result.content));

  const formattedSource = formatLink(result.url);
  this.process.stdout.write(`\nArticle source: ${formattedSource}\n`);
}
