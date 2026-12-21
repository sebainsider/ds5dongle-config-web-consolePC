import { describe, expect, test } from "bun:test";
import { Ds5BridgeHidClient } from "../src/protocol/ds5BridgeHid";
import {
  CONFIG_BODY_SIZE,
  CONFIG_BODY_VERSION,
  DEFAULT_CONFIG,
  SINGLE_PACKET_BUFFER_THRESHOLD,
  configsEqual,
  decodeConfigBody,
  encodeConfigBody,
  normalizeConfig,
  shouldSuggestSinglePacket,
  validateConfig,
  type ConfigBody,
} from "../src/protocol/config";

const customized: ConfigBody = {
  ...DEFAULT_CONFIG,
  audioBufferLength: 20,
  pollingRateMode: 3,
  packetMode: 1,
  disconnectOnDock: true,
  sleepOnDock: true,
  ledBrightness: 2,
};

describe("config body wire layout", () => {
  test("places brightness after the six touchpad settings in version 6", () => {
    const bytes = encodeConfigBody(customized);

    expect(CONFIG_BODY_VERSION).toBe(6);
    expect(CONFIG_BODY_SIZE).toBe(32);
    expect(bytes.length).toBe(32);
    expect(bytes[0]).toBe(6);
    expect(bytes[22]).toBe(1); // packet_mode
    expect(bytes[23]).toBe(1); // disconnect_on_dock
    expect(bytes[24]).toBe(1); // sleep_on_dock
    expect(bytes[25]).toBe(0); // touchpad_mouse
    expect(bytes[31]).toBe(2); // led_brightness
  });

  test("round-trips the new packet fields, with and without a report id prefix", () => {
    expect(decodeConfigBody(encodeConfigBody(customized))).toEqual(customized);
    expect(decodeConfigBody(new Uint8Array([0xf7, ...encodeConfigBody(customized)]))).toEqual(customized);
  });

  test("decodes legacy 24-byte and 25-byte config bodies with trailing fields defaulting", () => {
    const legacy24 = encodeConfigBody(customized).slice(0, 24);
    legacy24[0] = 5;
    expect(decodeConfigBody(legacy24)).toEqual({ ...customized, sleepOnDock: false, ledBrightness: null });
    expect(decodeConfigBody(new Uint8Array([0xf7, ...legacy24]))).toEqual({
      ...customized,
      sleepOnDock: false,
      ledBrightness: null,
    });

    const legacy25 = encodeConfigBody(customized).slice(0, 25);
    legacy25[0] = 5;
    expect(decodeConfigBody(legacy25)).toEqual({ ...customized, ledBrightness: null });
  });

  test("rejects truncated version 6 reports", () => {
    expect(() => decodeConfigBody(encodeConfigBody(customized).slice(0, 31))).toThrow("invalidBytes");
  });

  test.each([
    { version: 5, tail: [3], command: 1 },
    { version: 5, tail: [2, 13, 12, 1, 1, 4], command: 1 },
    { version: 6, tail: [2, 13, 12, 1, 1, 4, 1], command: 6 },
  ])("applies settings without overwriting existing touchpad or legacy LED bytes (%j)", async ({
    version, tail, command,
  }) => {
    const current = new Uint8Array(64);
    current[0] = 0xf7;
    current.set(encodeConfigBody(customized).subarray(0, 25), 1);
    current[1] = version;
    current.set(tail, 26);
    const writes: Uint8Array[] = [];
    const device = {
      opened: true,
      receiveFeatureReport: async () => new DataView(current.buffer),
      sendFeatureReport: async (id: number, report: Uint8Array) => {
        expect(id).toBe(0xf6);
        writes.push(report);
        current.set(report.subarray(1), 1);
      },
    } as unknown as HIDDevice;
    const client = new Ds5BridgeHidClient(device);
    const existing = await client.readConfig();
    expect(existing.ledBrightness).toBe(version === 6 ? 1 : null);
    const applied = await client.applyConfig({ ...existing, inactiveTime: 35, ledBrightness: 3 });
    expect(applied.inactiveTime).toBe(35);
    expect(applied.ledBrightness).toBe(version === 6 ? 3 : null);
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe(command);
    const expectedTail = version === 6 ? [...tail.slice(0, -1), 3] : tail;
    expect([...writes[0].subarray(26, 26 + tail.length)]).toEqual(expectedTail);
  });

  test("accepts both the 1000 Hz and the real-time polling modes", () => {
    for (const pollingRateMode of [2, 3] as const) {
      const config: ConfigBody = { ...DEFAULT_CONFIG, pollingRateMode };

      expect(validateConfig(config)).toEqual([]);
      expect(decodeConfigBody(encodeConfigBody(config)).pollingRateMode).toBe(pollingRateMode);
    }
  });

  test("rejects polling and packet modes the firmware cannot store", () => {
    expect(
      validateConfig({ ...DEFAULT_CONFIG, pollingRateMode: 4 as ConfigBody["pollingRateMode"] }).map(
        (issue) => issue.field,
      ),
    ).toEqual(["pollingRateMode"]);
    expect(
      validateConfig({ ...DEFAULT_CONFIG, packetMode: 2 as ConfigBody["packetMode"] }).map((issue) => issue.field),
    ).toEqual(["packetMode"]);
    expect(
      validateConfig({ ...DEFAULT_CONFIG, ledBrightness: 4 as ConfigBody["ledBrightness"] }).map(
        (issue) => issue.field,
      ),
    ).toEqual(["ledBrightness"]);
  });

  test("normalizes stray values back into range", () => {
    const normalized = normalizeConfig({
      ...DEFAULT_CONFIG,
      pollingRateMode: 9 as ConfigBody["pollingRateMode"],
      packetMode: 7 as ConfigBody["packetMode"],
      disconnectOnDock: 1 as unknown as boolean,
      ledBrightness: 9 as ConfigBody["ledBrightness"],
    });

    expect(normalized.pollingRateMode).toBe(3);
    expect(normalized.packetMode).toBe(1);
    expect(normalized.disconnectOnDock).toBe(true);
    expect(normalized.ledBrightness).toBe(3);
  });

  test("compares the new fields when detecting unsaved edits", () => {
    expect(configsEqual(DEFAULT_CONFIG, { ...DEFAULT_CONFIG })).toBe(true);
    expect(configsEqual(DEFAULT_CONFIG, { ...DEFAULT_CONFIG, packetMode: 1 })).toBe(false);
    expect(configsEqual(DEFAULT_CONFIG, { ...DEFAULT_CONFIG, disconnectOnDock: true })).toBe(false);
    expect(configsEqual(DEFAULT_CONFIG, { ...DEFAULT_CONFIG, sleepOnDock: true })).toBe(false);
    expect(configsEqual(DEFAULT_CONFIG, { ...DEFAULT_CONFIG, ledBrightness: 2 })).toBe(false);
  });
});

describe("single packet suggestion", () => {
  test("uses 32 as the threshold", () => {
    expect(SINGLE_PACKET_BUFFER_THRESHOLD).toBe(32);
  });

  test("suggests single packet only for small buffers in double packet mode", () => {
    const suggest = (audioBufferLength: number, packetMode: 0 | 1) =>
      shouldSuggestSinglePacket({ audioBufferLength, packetMode });

    expect(suggest(16, 0)).toBe(true);
    expect(suggest(31, 0)).toBe(true);
    expect(suggest(32, 0)).toBe(false);
    expect(suggest(31, 1)).toBe(false);
    expect(suggest(48, 0)).toBe(false);
  });
});
