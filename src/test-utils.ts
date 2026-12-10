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
import type { Context } from "./context";

type AnyFunction = (...args: never[]) => unknown;

/**
 * A function member of a fake. Its parameters and return type are not checked,
 * because many real members (e.g. `fs.readFile`) are heavily overloaded and
 * a simple fake can't match every overload.
 */
type LooseMember<T> = T extends AnyFunction ? AnyFunction : T;

/** A partial version of one `Context` member, e.g. `Context["os"]`. */
type FakeMember<T> = T extends AnyFunction
  ? AnyFunction
  : { [K in keyof T]?: LooseMember<T[K]> };

export type FakeContext = { [K in keyof Context]?: FakeMember<Context[K]> };

/**
 * Builds a `Context` from just the parts a test needs.
 *
 * Unlike a plain `as unknown as Context` cast, this fails to compile if a
 * fake uses a member that no longer exists on `Context`, or gives a
 * non-function member the wrong type. The fake still has to cover whatever
 * the code under test actually uses: anything else is `undefined` at runtime.
 */
export function fakeContext(parts: FakeContext): Context {
  return parts as Context;
}
