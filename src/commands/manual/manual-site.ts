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
import { z } from "zod";
import { Cache } from "~/cache";
import type { Context } from "~/context";
import type { ManualLanguage } from "./command";
import type { ManualChannel } from "./channel";
import { htmlToMarkdown, stripControlCharacters } from "./html-to-markdown";

/**
 * Searches the GameMaker manual website using its own article index
 * (`whxdata/search_topics.js`), then fetches the matching article.
 */

const MANUAL_BASE_URL = "https://manual.gamemaker.io";
const INDEX_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_SUMMARY_LENGTH = 2000;

const EntrySchema = z.object({
  title: z.string(),
  summary: z.string().optional(),
  relUrl: z.string(),
});

const TopicsFileSchema = z.object({
  metadata: z.record(z.string(), EntrySchema),
});

export interface ManualEntry {
  title: string;
  summary: string;
  relUrl: string;
}

export function toArticleUrl(
  relUrl: string,
  language: ManualLanguage,
  channel: ManualChannel,
): string {
  return `${MANUAL_BASE_URL}/${channel}/${language}/${relUrl}`;
}

/**
 * Parses the contents of `whxdata/search_topics.js`, which is JSON (possibly
 * JSON-encoded twice) wrapped in a call to `rh._.exports(...)`.
 * The file is parsed as data and never executed.
 */
export function parseTopicsFile(raw: string): ManualEntry[] {
  const match = /^\s*rh\._\.exports\(([\s\S]*)\)\s*;?\s*$/.exec(raw);
  if (!match?.[1]) {
    throw new Error("Unrecognised manual index format");
  }
  let value: unknown = JSON.parse(match[1]);
  if (typeof value === "string") {
    value = JSON.parse(value);
  }
  const parsed = TopicsFileSchema.parse(value);
  return Object.values(parsed.metadata).map((e) => ({
    title: e.title,
    summary: (e.summary ?? "").slice(0, MAX_SUMMARY_LENGTH),
    relUrl: e.relUrl,
  }));
}

function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[_\-\s]+/g, " ")
    .trim();
}

function scoreEntry(entry: ManualEntry, query: string, tokens: string[]) {
  const title = normalise(entry.title);
  const summary = normalise(entry.summary);
  let score = 0;
  if (title === query) {
    score += 100;
  } else if (title.startsWith(query)) {
    score += 60;
  } else if (title.includes(query)) {
    score += 40;
  }
  for (const token of tokens) {
    if (title.includes(token)) {
      score += 10;
    }
    if (summary.includes(token)) {
      score += 2;
    }
  }
  return score;
}

/** Returns the best matching entry, or undefined if nothing matches. */
export function findBestEntry(
  entries: ManualEntry[],
  rawQuery: string,
): ManualEntry | undefined {
  const query = normalise(rawQuery);
  if (!query) {
    return undefined;
  }
  const tokens = query.split(" ");
  let best: { entry: ManualEntry; score: number } | undefined;
  for (const entry of entries) {
    const score = scoreEntry(entry, query, tokens);
    // Strict `>` keeps the earlier (manual order) entry on ties
    if (score > 0 && (!best || score > best.score)) {
      best = { entry, score };
    }
  }
  return best?.entry;
}

async function readCachedIndex(
  ctx: Context,
  file: string,
): Promise<ManualEntry[] | undefined> {
  try {
    const stat = await ctx.fs.stat(file);
    if (Date.now() - stat.mtimeMs > INDEX_MAX_AGE_MS) {
      return undefined;
    }
    return z
      .array(EntrySchema.required({ summary: true }))
      .parse(JSON.parse(await ctx.fs.readFile(file, "utf-8")));
  } catch {
    return undefined;
  }
}

/**
 * The path to cache an index at. This uses the per-user shared cache so that
 * other users of the machine can't plant files in it. In CI there is no shared
 * cache, so a temporary one is used. Undefined if no cache can be set up, in
 * which case the index is simply not cached.
 */
async function indexCacheFile(
  ctx: Context,
  language: ManualLanguage,
  channel: ManualChannel,
): Promise<string | undefined> {
  try {
    const cache = await Cache.initLazy(
      ctx,
      ctx.env.CI ? { type: "temporary" } : { type: "shared-only" },
    );
    const dir = await cache.getSubDirPath(ctx, "manual", {
      preferShared: true,
    });
    return ctx.path.join(dir, `${channel}-${language}.json`);
  } catch {
    return undefined;
  }
}

async function loadIndex(
  ctx: Context,
  language: ManualLanguage,
  channel: ManualChannel,
): Promise<ManualEntry[]> {
  const file = await indexCacheFile(ctx, language, channel);

  const cached = file ? await readCachedIndex(ctx, file) : undefined;
  if (cached) {
    return cached;
  }

  const response = await ctx.fetch(
    `${MANUAL_BASE_URL}/${channel}/${language}/whxdata/search_topics.js`,
  );
  if (!response.ok) {
    throw new Error(`HTTP ${String(response.status)}`);
  }
  const entries = parseTopicsFile(await response.text());

  if (file) {
    try {
      await ctx.fs.writeFile(file, JSON.stringify(entries));
    } catch {
      // The cache is only an optimisation
    }
  }
  return entries;
}

export interface ManualSiteResult {
  content: string;
  url: string;
}

/** Throws on network or format problems. Returns undefined if nothing matches. */
export async function searchManualSite(
  ctx: Context,
  query: string,
  language: ManualLanguage,
  channel: ManualChannel,
): Promise<ManualSiteResult | undefined> {
  const entries = await loadIndex(ctx, language, channel);
  const entry = findBestEntry(entries, query);
  if (!entry) {
    return undefined;
  }
  const url = toArticleUrl(entry.relUrl, language, channel);
  const article = await fetchArticleMarkdown(ctx, url);
  return {
    // The index summary can be a short placeholder, so it is only a fallback
    content:
      article ??
      stripControlCharacters(`# ${entry.title}\n\n${entry.summary}\n`),
    url,
  };
}

/**
 * Resolves a link found in an article against the article's URL. Some
 * translated articles have relative links that climb out of the manual's
 * language folder (e.g. `../../../../GameMaker_Language/...`). Those would
 * point at pages that don't exist, so they are kept inside the language folder.
 */
export function resolveArticleLink(href: string, articleUrl: string): string {
  const resolved = new URL(href, articleUrl);
  const article = new URL(articleUrl);
  const [, channel, language] = article.pathname.split("/");
  const root = `/${channel ?? ""}/${language ?? ""}/`;
  if (
    resolved.origin === article.origin &&
    channel &&
    language &&
    !resolved.pathname.startsWith(root) &&
    resolved.pathname.startsWith(`/${channel}/`)
  ) {
    resolved.pathname = `${root}${resolved.pathname.slice(channel.length + 2)}`;
  }
  return resolved.href;
}

/** The article's Markdown, or undefined if it can't be fetched or has no content. */
async function fetchArticleMarkdown(
  ctx: Context,
  url: string,
): Promise<string | undefined> {
  try {
    const response = await ctx.fetch(url);
    if (!response.ok) {
      return undefined;
    }
    const markdown = htmlToMarkdown(await response.text(), {
      resolveHref: (href) => resolveArticleLink(href, url),
    });
    return markdown || undefined;
  } catch {
    return undefined;
  }
}
