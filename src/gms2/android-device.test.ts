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

import { describe, expect, it } from "vitest";
import { parseAdbDevices } from "./android-device";

describe("parseAdbDevices", () => {
  it("returns the only connected device", () => {
    expect(
      parseAdbDevices("List of devices attached\n2C231FDH3000NL\tdevice\n\n"),
    ).toEqual(["2C231FDH3000NL"]);
  });

  it("keeps the order of several devices", () => {
    expect(
      parseAdbDevices(
        "List of devices attached\r\nemulator-5554\tdevice\r\nABC123\tdevice\r\n",
      ),
    ).toEqual(["emulator-5554", "ABC123"]);
  });

  it("skips devices that are not ready", () => {
    expect(
      parseAdbDevices(
        "List of devices attached\nAAA\tunauthorized\nBBB\toffline\nCCC\tdevice\n",
      ),
    ).toEqual(["CCC"]);
  });

  it("ignores the messages printed when the adb server starts", () => {
    expect(
      parseAdbDevices(
        "* daemon not running; starting now at tcp:5037\n* daemon started successfully\nList of devices attached\nXYZ\tdevice\n",
      ),
    ).toEqual(["XYZ"]);
  });

  it("returns nothing when no devices are attached", () => {
    expect(parseAdbDevices("List of devices attached\n\n")).toEqual([]);
  });
});
