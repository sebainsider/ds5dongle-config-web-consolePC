import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { DeviceStrip } from "../src/components/DeviceStrip";
import { resources } from "../src/i18n/locales";
import { Ds5BridgeHidClient } from "../src/protocol/ds5BridgeHid";

async function readStatus(bytes: number[]) {
  const client = new Ds5BridgeHidClient({
    opened: true,
    async receiveFeatureReport(id: number) {
      expect(id).toBe(0xf9);
      return new DataView(Uint8Array.from(bytes).buffer);
    },
  } as unknown as HIDDevice);
  return client.readSignalStrength();
}

test("BOOTSEL uses bit 0 of status byte 4, with or without the HID report ID", async () => {
  for (const prefix of [[], [0xf9]]) {
    expect(await readStatus([...prefix, -52, 0x82, 2, 100, 0x03])).toEqual({
      rssi: -52,
      audioActivity: { speakerActive: true, micActive: false },
      supportsBootsel: true,
      supportsOnReconnect: true,
    });
    for (const payload of [
      [-52, 0x83, 1, 101],       // Legacy speaker diagnostics, no capabilities.
      [-52, 0x83, 1, 101, 0],    // Explicitly disabled.
      [-52, 0x80, 1, 101, 2],    // Other capability bits only.
      [-52, 0x03, 1, 101, 1],    // Missing activity marker.
      [-52, 0x84, 1, 101, 1],    // Invalid activity flags.
    ]) {
      expect((await readStatus([...prefix, ...payload])).supportsBootsel).toBe(false);
    }
  }
});

test("OnReconnect is advertised independently of BOOTSEL and legacy status padding", async () => {
  for (const prefix of [[], [0xf9]]) {
    for (const caps of [0, 1, 2, 3]) {
      const report = await readStatus([...prefix, -52, 0x80, 0, 0, caps]);
      expect(report.supportsOnReconnect).toBe(Boolean(caps & 2));
      expect(report.supportsBootsel).toBe(Boolean(caps & 1));
    }
    expect((await readStatus([...prefix, -52, 0x82])).supportsOnReconnect).toBe(false);
    expect((await readStatus([...prefix, -52, 0, 0, 0, 2])).supportsOnReconnect).toBe(false);
  }
});

test("BOOTSEL sends one padded command and propagates HID errors", async () => {
  const writes: number[][] = [];
  const client = new Ds5BridgeHidClient({
    opened: true,
    async sendFeatureReport(id: number, payload: Uint8Array) {
      writes.push([id, ...payload]);
      if (writes.length > 1) throw new Error("HID write failed");
    },
  } as unknown as HIDDevice);
  await client.rebootToBootsel();
  expect(writes).toEqual([[0xf6, 0x04, ...Array(62).fill(0)]]);
  await expect(client.rebootToBootsel()).rejects.toThrow("HID write failed");
});

test("BOOTSEL is separate from USB reconnect and requires a connected, capable device", async () => {
  const i18n = createInstance();
  await i18n.init({ resources, lng: "en" });
  const noop = () => undefined;
  const render = (connected: boolean, capable: boolean, isBusy = false) => renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <DeviceStrip
        authorizedDevices={[]} connected={connected} statusText="" needsReconnect={false}
        onReconnect={noop} onRebootToBootsel={capable ? noop : undefined}
        deviceLabel="DualSense" firmwareVersion="dev-custom" battery={null}
        signalStrengthRssi={-52} audioActivity={null} isBusy={isBusy} supported
        onConnect={noop} onConnectAuthorized={noop}
      />
    </I18nextProvider>,
  );
  const label = i18n.t("actions.bootsel");
  expect(render(false, true)).not.toContain(label);
  expect(render(true, false)).not.toContain(label);
  const ready = render(true, true);
  expect(ready).toContain(i18n.t("actions.reconnect"));
  expect(ready).toContain(label);
  const busy = render(true, true, true);
  const button = busy.split("<button").find(part => part.split("</button>")[0].includes(label));
  expect(button?.split(">")[0]).toContain("disabled=");
});

test("each locale labels BOOTSEL and explains the UF2 step", () => {
  for (const { translation } of Object.values(resources)) {
    expect(translation.actions.bootsel).toContain("BOOTSEL");
    expect(translation.actions.bootselConfirm.toUpperCase()).toContain("UF2");
  }
});
