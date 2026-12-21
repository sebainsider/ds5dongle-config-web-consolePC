export const CONFIG_BODY_VERSION = 6;
export const CONFIG_BODY_SIZE = 32;
const LEGACY_CONFIG_BODY_VERSION = 5;
const MIN_CONFIG_BODY_SIZE = 24;
const TOUCHPAD_OFFSET = 25;
const LED_BRIGHTNESS_OFFSET = 31;
export const FEATURE_REPORT_PAYLOAD_SIZE = 63;

export type PollingRateMode = 0 | 1 | 2 | 3;
export type ControllerMode = 0 | 1 | 2;
export type AudioDeviceSelect = 0 | 1 | 2 | 3;
export type StatusGpioMode = 0 | 1;
export type PacketMode = 0 | 1;
export type LockVolumeMode = 0 | 1 | 2;
export type LedBrightnessMode = 0 | 1 | 2 | 3;

export const STATUS_GPIO_DISABLED = 0xff;

// Single-packet mode sends one audio frame per Bluetooth packet, which keeps
// small buffers stable. Below this length the double-packet default tends to
// stutter, so the UI suggests switching.
export const SINGLE_PACKET_BUFFER_THRESHOLD = 32;

// Pico 2 W exposes GPIO 0-22 and 26-28. The Pico SDK board definition reserves
// 23/24/25/29 for CYW43 and VSYS, while the firmware also reserves UART GPIO 0/1.
export const PICO2_W_STATUS_GPIO_PINS = [
  2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 26, 27, 28,
] as const;

const STATUS_GPIO_PIN_SET = new Set<number>(PICO2_W_STATUS_GPIO_PINS);

export interface ConfigBody {
  hapticsGain: number;
  speakerVolume: number;
  headsetVolume: number;
  speakerGain: number;
  inactiveTime: number;
  disablePicoLed: boolean;
  pollingRateMode: PollingRateMode;
  audioBufferLength: number;
  controllerMode: ControllerMode;
  enableUsbSn: boolean;
  enableKeyboard: boolean;
  micSelect: AudioDeviceSelect;
  speakerSelect: AudioDeviceSelect;
  enableWake: boolean;
  triggerReduce: number;
  lockVolume: LockVolumeMode;
  statusGpioPin: number;
  statusGpioMode: StatusGpioMode;
  packetMode: PacketMode;
  disconnectOnDock: boolean;
  sleepOnDock: boolean;
  ledBrightness: LedBrightnessMode | null;
}

export interface ConfigValidationIssue {
  field: keyof ConfigBody;
}

export const DEFAULT_CONFIG: ConfigBody = {
  hapticsGain: 1,
  speakerVolume: 100,
  headsetVolume: 100,
  speakerGain: 2,
  inactiveTime: 30,
  disablePicoLed: false,
  pollingRateMode: 1,
  audioBufferLength: 48,
  controllerMode: 2,
  enableUsbSn: false,
  enableKeyboard: false,
  micSelect: 0,
  speakerSelect: 0,
  enableWake: false,
  triggerReduce: 0,
  lockVolume: 0,
  statusGpioPin: STATUS_GPIO_DISABLED,
  statusGpioMode: 0,
  packetMode: 0,
  disconnectOnDock: false,
  sleepOnDock: false,
  ledBrightness: 0,
};

export const POLLING_RATE_OPTIONS: Array<{
  value: PollingRateMode;
  label: string;
}> = [
  { value: 0, label: "250 Hz" },
  { value: 1, label: "500 Hz" },
  { value: 2, label: "1000 Hz" },
  { value: 3, label: "Real-Time" },
];

export const CONTROLLER_MODE_OPTIONS: Array<{
  value: ControllerMode;
}> = [
  { value: 0 },
  { value: 1 },
  { value: 2 },
];

export const AUDIO_DEVICE_SELECT_OPTIONS: Array<{
  value: AudioDeviceSelect;
}> = [
  { value: 0 },
  { value: 1 },
  { value: 2 },
  { value: 3 },
];

export const LED_BRIGHTNESS_OPTIONS: Array<{
  value: LedBrightnessMode;
}> = [
  { value: 0 },
  { value: 1 },
  { value: 2 },
  { value: 3 },
];

export function decodeConfigBody(source: ArrayBuffer | DataView | Uint8Array): ConfigBody {
  const raw = toUint8Array(source);
  const bytes = raw[0] === 0xf7 ? raw.subarray(1) : raw;
  const version = bytes[0];
  const expected = version === CONFIG_BODY_VERSION ? CONFIG_BODY_SIZE : MIN_CONFIG_BODY_SIZE;
  if (bytes.length < expected) {
    throw new ConfigDecodeError("invalidBytes", { count: bytes.length, expected });
  }
  if (version !== CONFIG_BODY_VERSION && version !== LEGACY_CONFIG_BODY_VERSION) {
    throw new ConfigDecodeError("versionMismatch", {
      actual: version,
      expected: CONFIG_BODY_VERSION,
    });
  }
  const config = decodeFields(bytes);
  assertValidConfig(config);
  return config;
}

function assertValidConfig(config: ConfigBody): void {
  const issues = validateConfig(config);
  if (issues.length > 0) {
    throw new ConfigDecodeError("invalidConfig", {
      issues: issues.map((issue) => issue.field),
    });
  }
}

export function encodeConfigBody(config: ConfigBody, current?: DataView): Uint8Array<ArrayBuffer> {
  assertValidConfig(config);
  if (current) {
    decodeConfigBody(current);
  }
  const raw = current ? toUint8Array(current) : undefined;
  const existing = raw?.[0] === 0xf7 ? raw.subarray(1) : raw;
  const version = existing?.[0] ?? CONFIG_BODY_VERSION;
  const size = existing && version === LEGACY_CONFIG_BODY_VERSION ? existing.length : CONFIG_BODY_SIZE;
  const bytes = new Uint8Array(Math.min(size, FEATURE_REPORT_PAYLOAD_SIZE - 1));
  if (existing) {
    bytes.set(existing.subarray(0, bytes.length));
  }
  const view = new DataView(bytes.buffer);
  view.setUint8(0, version);
  view.setFloat32(1, config.hapticsGain, true);
  view.setUint8(5, config.speakerVolume);
  view.setUint8(6, config.headsetVolume);
  view.setUint8(7, config.speakerGain);
  view.setUint8(8, config.inactiveTime);
  view.setUint8(9, config.disablePicoLed ? 1 : 0);
  view.setUint8(10, config.pollingRateMode);
  view.setUint8(11, config.audioBufferLength);
  view.setUint8(12, config.controllerMode);
  view.setUint8(13, config.enableUsbSn ? 1 : 0);
  view.setUint8(14, config.enableKeyboard ? 1 : 0);
  view.setUint8(15, config.micSelect);
  view.setUint8(16, config.speakerSelect);
  view.setUint8(17, config.enableWake ? 1 : 0);
  view.setUint8(18, config.triggerReduce);
  view.setUint8(19, config.lockVolume);
  view.setUint8(20, config.statusGpioPin);
  view.setUint8(21, config.statusGpioMode);
  view.setUint8(22, config.packetMode);
  view.setUint8(23, config.disconnectOnDock ? 1 : 0);
  if (bytes.length >= TOUCHPAD_OFFSET) {
    view.setUint8(24, config.sleepOnDock ? 1 : 0);
  }
  // Only v6 identifies which byte holds brightness. Leave other settings intact.
  if (version === CONFIG_BODY_VERSION && config.ledBrightness !== null) {
    view.setUint8(LED_BRIGHTNESS_OFFSET, config.ledBrightness);
  }
  return bytes;
}

export function validateConfig(config: ConfigBody): ConfigValidationIssue[] {
  const issues: ConfigValidationIssue[] = [];

  if (!Number.isFinite(config.hapticsGain) || config.hapticsGain < 1 || config.hapticsGain > 2) {
    issues.push({ field: "hapticsGain" });
  }

  if (!Number.isInteger(config.speakerVolume) || config.speakerVolume < 0 || config.speakerVolume > 127) {
    issues.push({ field: "speakerVolume" });
  }

  if (!Number.isInteger(config.headsetVolume) || config.headsetVolume < 0 || config.headsetVolume > 127) {
    issues.push({ field: "headsetVolume" });
  }

  if (!Number.isInteger(config.speakerGain) || config.speakerGain < 0 || config.speakerGain > 7) {
    issues.push({ field: "speakerGain" });
  }

  if (!Number.isInteger(config.inactiveTime) || config.inactiveTime < 0 || config.inactiveTime > 60) {
    issues.push({ field: "inactiveTime" });
  }

  if (!Number.isInteger(config.pollingRateMode) || config.pollingRateMode < 0 || config.pollingRateMode > 3) {
    issues.push({ field: "pollingRateMode" });
  }

  if (
    !Number.isInteger(config.audioBufferLength) ||
    config.audioBufferLength < 16 ||
    config.audioBufferLength > 128
  ) {
    issues.push({ field: "audioBufferLength" });
  }

  if (!Number.isInteger(config.controllerMode) || config.controllerMode < 0 || config.controllerMode > 2) {
    issues.push({ field: "controllerMode" });
  }

  if (!Number.isInteger(config.micSelect) || config.micSelect < 0 || config.micSelect > 3) {
    issues.push({ field: "micSelect" });
  }

  if (!Number.isInteger(config.speakerSelect) || config.speakerSelect < 0 || config.speakerSelect > 3) {
    issues.push({ field: "speakerSelect" });
  }

  if (!Number.isInteger(config.triggerReduce) || config.triggerReduce < 0 || config.triggerReduce > 10) {
    issues.push({ field: "triggerReduce" });
  }

  if (!Number.isInteger(config.lockVolume) || config.lockVolume < 0 || config.lockVolume > 2) {
    issues.push({ field: "lockVolume" });
  }

  if (!isStatusGpioPinAvailable(config.statusGpioPin)) {
    issues.push({ field: "statusGpioPin" });
  }

  if (!Number.isInteger(config.statusGpioMode) || config.statusGpioMode < 0 || config.statusGpioMode > 1) {
    issues.push({ field: "statusGpioMode" });
  }

  if (!Number.isInteger(config.packetMode) || config.packetMode < 0 || config.packetMode > 1) {
    issues.push({ field: "packetMode" });
  }

  if (config.ledBrightness !== null &&
      (!Number.isInteger(config.ledBrightness) || config.ledBrightness < 0 || config.ledBrightness > 3)) {
    issues.push({ field: "ledBrightness" });
  }

  return issues;
}

export function normalizeConfig(config: ConfigBody): ConfigBody {
  return {
    hapticsGain: roundToStep(config.hapticsGain, 0.01),
    speakerVolume: clampInteger(config.speakerVolume, 0, 127),
    headsetVolume: clampInteger(config.headsetVolume, 0, 127),
    speakerGain: clampInteger(config.speakerGain, 0, 7),
    inactiveTime: clampInteger(config.inactiveTime, 0, 60),
    disablePicoLed: Boolean(config.disablePicoLed),
    pollingRateMode: clampInteger(config.pollingRateMode, 0, 3) as PollingRateMode,
    audioBufferLength: clampInteger(config.audioBufferLength, 16, 128),
    controllerMode: clampInteger(config.controllerMode, 0, 2) as ControllerMode,
    enableUsbSn: Boolean(config.enableUsbSn),
    enableKeyboard: Boolean(config.enableKeyboard),
    micSelect: clampInteger(config.micSelect, 0, 3) as AudioDeviceSelect,
    speakerSelect: clampInteger(config.speakerSelect, 0, 3) as AudioDeviceSelect,
    enableWake: Boolean(config.enableWake),
    triggerReduce: clampInteger(config.triggerReduce, 0, 10),
    lockVolume: clampInteger(config.lockVolume, 0, 2) as LockVolumeMode,
    statusGpioPin: isStatusGpioPinAvailable(config.statusGpioPin)
      ? config.statusGpioPin
      : STATUS_GPIO_DISABLED,
    statusGpioMode: clampInteger(config.statusGpioMode, 0, 1) as StatusGpioMode,
    packetMode: clampInteger(config.packetMode, 0, 1) as PacketMode,
    disconnectOnDock: Boolean(config.disconnectOnDock),
    sleepOnDock: Boolean(config.sleepOnDock),
    ledBrightness: config.ledBrightness === null
      ? null
      : clampInteger(config.ledBrightness, 0, 3) as LedBrightnessMode,
  };
}

export function shouldSuggestSinglePacket(
  config: Pick<ConfigBody, "audioBufferLength" | "packetMode">,
): boolean {
  return config.packetMode === 0 && config.audioBufferLength < SINGLE_PACKET_BUFFER_THRESHOLD;
}

export function isStatusGpioPinAvailable(value: number): boolean {
  return Number.isInteger(value) && (value === STATUS_GPIO_DISABLED || STATUS_GPIO_PIN_SET.has(value));
}

export function configsEqual(left: ConfigBody | null, right: ConfigBody | null): boolean {
  if (!left || !right) {
    return left === right;
  }

  return (
    Math.abs(left.hapticsGain - right.hapticsGain) < 0.001 &&
    left.speakerVolume === right.speakerVolume &&
    left.headsetVolume === right.headsetVolume &&
    left.speakerGain === right.speakerGain &&
    left.inactiveTime === right.inactiveTime &&
    left.disablePicoLed === right.disablePicoLed &&
    left.pollingRateMode === right.pollingRateMode &&
    left.audioBufferLength === right.audioBufferLength &&
    left.controllerMode === right.controllerMode &&
    left.enableUsbSn === right.enableUsbSn &&
    left.enableKeyboard === right.enableKeyboard &&
    left.micSelect === right.micSelect &&
    left.speakerSelect === right.speakerSelect &&
    left.enableWake === right.enableWake &&
    left.triggerReduce === right.triggerReduce &&
    left.lockVolume === right.lockVolume &&
    left.statusGpioPin === right.statusGpioPin &&
    left.statusGpioMode === right.statusGpioMode &&
    left.packetMode === right.packetMode &&
    left.disconnectOnDock === right.disconnectOnDock &&
    left.sleepOnDock === right.sleepOnDock &&
    left.ledBrightness === right.ledBrightness
  );
}

export function fieldIssue(
  issues: ConfigValidationIssue[],
  field: keyof ConfigBody,
): ConfigValidationIssue | undefined {
  return issues.find((issue) => issue.field === field);
}

export class ConfigDecodeError extends Error {
  constructor(
    public readonly code: "invalidConfig" | "invalidBytes" | "versionMismatch",
    public readonly values: Record<string, unknown>,
  ) {
    super(code);
    this.name = "ConfigDecodeError";
  }
}

function decodeFields(bytes: Uint8Array): ConfigBody {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    hapticsGain: view.getFloat32(1, true),
    speakerVolume: view.getUint8(5),
    headsetVolume: view.getUint8(6),
    speakerGain: view.getUint8(7),
    inactiveTime: view.getUint8(8),
    disablePicoLed: view.getUint8(9) === 1,
    pollingRateMode: view.getUint8(10) as PollingRateMode,
    audioBufferLength: view.getUint8(11),
    controllerMode: view.getUint8(12) as ControllerMode,
    enableUsbSn: view.getUint8(13) === 1,
    enableKeyboard: view.getUint8(14) === 1,
    micSelect: view.getUint8(15) as AudioDeviceSelect,
    speakerSelect: view.getUint8(16) as AudioDeviceSelect,
    enableWake: view.getUint8(17) === 1,
    triggerReduce: view.getUint8(18),
    lockVolume: view.getUint8(19) as LockVolumeMode,
    statusGpioPin: view.getUint8(20),
    statusGpioMode: view.getUint8(21) as StatusGpioMode,
    packetMode: view.getUint8(22) as PacketMode,
    disconnectOnDock: view.getUint8(23) === 1,
    sleepOnDock: bytes.length >= TOUCHPAD_OFFSET && view.getUint8(24) === 1,
    ledBrightness: bytes[0] === CONFIG_BODY_VERSION ? bytes[LED_BRIGHTNESS_OFFSET] as LedBrightnessMode : null,
  };
}

function toUint8Array(source: ArrayBuffer | DataView | Uint8Array): Uint8Array {
  if (source instanceof Uint8Array) {
    return source;
  }

  if (source instanceof DataView) {
    return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  }

  return new Uint8Array(source);
}

function roundToStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function clampInteger(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}
