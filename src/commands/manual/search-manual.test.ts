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
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Context } from "~/context";
import { KnownError } from "~/error";
import { searchManual } from "./search-manual";
import { searchManualSite } from "./manual-site";

vi.mock("./manual-site", () => ({ searchManualSite: vi.fn() }));

const siteMock = vi.mocked(searchManualSite);
const ctx = {} as unknown as Context;

beforeEach(() => {
  siteMock.mockReset();
});

describe("searchManual", () => {
  it("returns the website result", async () => {
    siteMock.mockResolvedValue({ content: "# array_pop", url: "https://x/y" });
    await expect(searchManual(ctx, "array_pop", "de", "beta")).resolves.toEqual(
      { content: "# array_pop", url: "https://x/y" },
    );
    expect(siteMock).toHaveBeenCalledWith(ctx, "array_pop", "de", "beta");
  });

  it("defaults to the lts manual", async () => {
    siteMock.mockResolvedValue({ content: "c", url: "u" });
    await searchManual(ctx, "q", "en");
    expect(siteMock).toHaveBeenCalledWith(ctx, "q", "en", "lts");
  });

  it("returns an empty result when nothing matches", async () => {
    siteMock.mockResolvedValue(undefined);
    await expect(searchManual(ctx, "zzzz", "en")).resolves.toEqual({});
  });

  it("reports website failures as a KnownError", async () => {
    siteMock.mockRejectedValue(new Error("HTTP 503"));
    const promise = searchManual(ctx, "q", "en");
    await expect(promise).rejects.toBeInstanceOf(KnownError);
    await expect(promise).rejects.toThrow(
      "Could not search the GameMaker manual website: HTTP 503",
    );
  });
});
