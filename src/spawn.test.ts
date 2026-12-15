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

import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { KnownError } from "./error";
import type { Log } from "./log";
import { spawnProcess } from "./spawn";
import { fakeContext } from "./test-utils";

function fakeChild() {
  const child = Object.assign(new EventEmitter(), {
    stdout: Object.assign(new EventEmitter(), { destroy: () => undefined }),
    stderr: Object.assign(new EventEmitter(), { destroy: () => undefined }),
  });
  const ctx = fakeContext({
    process: Object.assign(new EventEmitter(), {
      platform: "linux" as const,
      env: {},
    }),
    child_process: { spawn: () => child },
  });
  return { child, ctx };
}

function run(
  setup: (child: ReturnType<typeof fakeChild>["child"]) => void,
  opts: Partial<Parameters<typeof spawnProcess>[2]> = {},
) {
  const { child, ctx } = fakeChild();
  const messages: string[] = [];
  const log: Log = {
    message: (m) => void messages.push(m),
    error: () => undefined,
    success: () => undefined,
  };
  const promise = spawnProcess(ctx, log, {
    cmd: "tool",
    args: [],
    errorLabel: "Tool",
    ...opts,
  });
  setup(child);
  return { promise, messages };
}

describe("spawnProcess", () => {
  it("resolves when the child exits with code 0", async () => {
    const { promise } = run((child) => child.emit("close", 0, null));
    await expect(promise).resolves.toBeUndefined();
  });

  it("rejects with a KnownError when the child exits non-zero", async () => {
    const { promise } = run((child) => child.emit("close", 3, null));
    await expect(promise).rejects.toThrow(KnownError);
    await expect(promise).rejects.toThrow("Tool exited with code 3");
  });

  it("shows Windows' unsigned -1 exit code as -1", async () => {
    const { promise } = run((child) => child.emit("close", 4294967295, null));
    await expect(promise).rejects.toThrow("Tool exited with code -1");
  });

  it("stops waiting for stdio that a background process keeps open", async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      const { promise } = run((child) => child.emit("exit", 0, null), {
        stopWaitingForStdioAfterExit: true,
      });
      void promise.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(100);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps waiting for stdio by default", async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      const { promise } = run((child) => child.emit("exit", 0, null));
      void promise.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(5000);
      expect(settled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports the exit code when the stdio never closes", async () => {
    vi.useFakeTimers();
    try {
      const { promise } = run((child) => child.emit("exit", 2, null), {
        stopWaitingForStdioAfterExit: true,
      });
      const assertion = expect(promise).rejects.toThrow(
        "Tool exited with code 2",
      );
      await vi.advanceTimersByTimeAsync(1000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("logs each non-empty stdout line", async () => {
    const { promise, messages } = run((child) => {
      child.stdout.emit("data", Buffer.from("one\n\ntwo\n"));
      child.emit("close", 0, null);
    });
    await promise;
    expect(messages).toEqual(["one", "two"]);
  });

  it("uses stderr as the error message when the child fails", async () => {
    const { promise } = run((child) => {
      child.stderr.emit("data", Buffer.from("boom"));
      child.emit("close", 1, null);
    });
    await expect(promise).rejects.toThrow("boom");
  });
});
