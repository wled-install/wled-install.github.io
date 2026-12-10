/**
 * Readers for ESP firmware binaries: image header and partition table.
 * All technical firmware data (chip, flash mode/size, app offset) comes from
 * the built files themselves, never from file or board names (INS-70).
 */

export const CHIPS = ['ESP8266', 'ESP32', 'ESP32-S2', 'ESP32-S3', 'ESP32-C3', 'ESP32-C6', 'ESP32-H2', 'ESP32-P4'] as const;
export type Chip = (typeof CHIPS)[number];

export const FLASH_MODES = ['qio', 'qout', 'dio', 'dout'] as const;
export type FlashMode = (typeof FLASH_MODES)[number];

/** Chip id in the extended image header (esp_image_header_t.chip_id). */
const CHIP_ID: Readonly<Record<number, Chip>> = {
  0x0000: 'ESP32',
  0x0002: 'ESP32-S2',
  0x0005: 'ESP32-C3',
  0x0009: 'ESP32-S3',
  0x000d: 'ESP32-C6',
  0x0010: 'ESP32-H2',
  0x0012: 'ESP32-P4',
};

/** Flash size code in the high nibble of header byte 3. */
const SIZE_MB_ESP32: Readonly<Record<number, number>> = { 0: 1, 1: 2, 2: 4, 3: 8, 4: 16, 5: 32, 6: 64, 7: 128 };
const SIZE_MB_ESP8266: Readonly<Record<number, number>> = { 0: 0.5, 1: 0.25, 2: 1, 3: 2, 4: 4, 5: 2, 6: 4, 8: 8, 9: 16 };

/** Flash frequency code (low nibble of byte 3); identical for ESP8266, ESP32, -S2, -S3, -C3. */
const FREQ_CLASSIC: Readonly<Record<number, string>> = { 0x0: '40m', 0x1: '26m', 0x2: '20m', 0xf: '80m' };
const CLASSIC_FREQ_CHIPS: readonly Chip[] = ['ESP8266', 'ESP32', 'ESP32-S2', 'ESP32-S3', 'ESP32-C3'];

export const IMAGE_MAGIC = 0xe9;

export interface ImageHeader {
  chip: Chip;
  flashMode: FlashMode;
  flashSizeMb: number;
  /** e.g. "80m"; raw code like "0xf" where the mapping for the chip is not known */
  flashFreq: string;
}

export class FirmwareFormatError extends Error {
  override name = 'FirmwareFormatError';
}

/**
 * Parse the header of an app or bootloader image.
 * `platform` must be given because ESP8266 images have no chip id field.
 */
export function parseImageHeader(buf: Uint8Array, platform: 'esp8266' | 'esp32'): ImageHeader {
  const minLen = platform === 'esp32' ? 24 : 8;
  if (buf.length < minLen) throw new FirmwareFormatError(`Datei zu kurz für einen Image-Header (${buf.length} Bytes)`);
  if (buf[0] !== IMAGE_MAGIC) {
    throw new FirmwareFormatError(`Kein ESP-Image: erstes Byte ist 0x${(buf[0] ?? 0).toString(16)}, erwartet 0xe9`);
  }
  const mode = FLASH_MODES[buf[2] ?? 255];
  if (!mode) throw new FirmwareFormatError(`Unbekannter Flash-Modus-Code ${buf[2]}`);
  const sizeCode = (buf[3] ?? 0) >> 4;
  const freqCode = (buf[3] ?? 0) & 0x0f;

  let chip: Chip;
  let sizeMb: number | undefined;
  if (platform === 'esp8266') {
    chip = 'ESP8266';
    sizeMb = SIZE_MB_ESP8266[sizeCode];
  } else {
    const id = (buf[12] ?? 0) | ((buf[13] ?? 0) << 8);
    const c = CHIP_ID[id];
    if (!c) throw new FirmwareFormatError(`Unbekannte Chip-ID 0x${id.toString(16)} im Image-Header`);
    chip = c;
    sizeMb = SIZE_MB_ESP32[sizeCode];
  }
  if (sizeMb === undefined) throw new FirmwareFormatError(`Unbekannter Flash-Größen-Code ${sizeCode}`);
  const freq = CLASSIC_FREQ_CHIPS.includes(chip) ? FREQ_CLASSIC[freqCode] : undefined;
  return { chip, flashMode: mode, flashSizeMb: sizeMb, flashFreq: freq ?? `0x${freqCode.toString(16)}` };
}

export interface PartitionEntry {
  label: string;
  type: number;
  subtype: number;
  offset: number;
  size: number;
}

const PART_MAGIC_0 = 0xaa;
const PART_MAGIC_1 = 0x50;
const PART_ENTRY = 32;

export function parsePartitionTable(buf: Uint8Array): PartitionEntry[] {
  const out: PartitionEntry[] = [];
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = 0; i + PART_ENTRY <= buf.length; i += PART_ENTRY) {
    if (buf[i] !== PART_MAGIC_0 || buf[i + 1] !== PART_MAGIC_1) break; // 0xFFFF end or 0xEBEB MD5 entry
    const labelBytes = buf.subarray(i + 12, i + 28);
    const end = labelBytes.indexOf(0);
    out.push({
      label: new TextDecoder().decode(end === -1 ? labelBytes : labelBytes.subarray(0, end)),
      type: buf[i + 2] ?? 0,
      subtype: buf[i + 3] ?? 0,
      offset: view.getUint32(i + 4, true),
      size: view.getUint32(i + 8, true),
    });
  }
  if (out.length === 0) throw new FirmwareFormatError('Keine gültige Partitionstabelle (Magic 0xAA50 fehlt)');
  return out;
}

const APP_TYPE = 0x00;
const SUB_FACTORY = 0x00;
const SUB_OTA_0 = 0x10;

/** Offset the bootloader starts the app from: factory partition, else ota_0, else the first app partition. */
export function appOffset(parts: readonly PartitionEntry[]): number {
  const apps = parts.filter((p) => p.type === APP_TYPE);
  const app = apps.find((p) => p.subtype === SUB_FACTORY) ?? apps.find((p) => p.subtype === SUB_OTA_0) ?? apps[0];
  if (!app) throw new FirmwareFormatError('Partitionstabelle enthält keine App-Partition');
  return app.offset;
}

/** Size of the smallest app slot; the firmware must fit into it. */
export function appSlotSize(parts: readonly PartitionEntry[]): number {
  const sizes = parts.filter((p) => p.type === APP_TYPE).map((p) => p.size);
  if (sizes.length === 0) throw new FirmwareFormatError('Partitionstabelle enthält keine App-Partition');
  return Math.min(...sizes);
}

/** Flash size the partition table needs (end of the last partition), in MB. */
export function minFlashMb(parts: readonly PartitionEntry[]): number {
  const end = Math.max(...parts.map((p) => p.offset + p.size));
  return end / (1024 * 1024);
}

/**
 * Offset the ROM loads the second-stage bootloader from. Hardware fact per chip
 * (ESP-IDF docs), used to validate packages, not to guess anything.
 */
export const BOOTLOADER_OFFSET: Readonly<Record<Exclude<Chip, 'ESP8266'>, number>> = {
  ESP32: 0x1000,
  'ESP32-S2': 0x1000,
  'ESP32-S3': 0x0,
  'ESP32-C3': 0x0,
  'ESP32-C6': 0x0,
  'ESP32-H2': 0x0,
  'ESP32-P4': 0x2000,
};

/** esp_app_desc_t right after the image header and first segment header (ESP32 family only). */
export interface AppDescriptor {
  /** IDF version the firmware was built with, e.g. "v4.4.4" or "4.4.8.240628" */
  idfVer: string | null;
  projectName: string | null;
  /** compile time of the app descriptor (Arduino builds: often the core library build, not the WLED build) */
  date: string | null;
  time: string | null;
}

const APP_DESC_OFFSET = 0x20;
const APP_DESC_MAGIC = 0xabcd5432;

export function parseAppDescriptor(buf: Uint8Array): AppDescriptor | null {
  if (buf.length < APP_DESC_OFFSET + 144 || buf[0] !== IMAGE_MAGIC) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.getUint32(APP_DESC_OFFSET, true) !== APP_DESC_MAGIC) return null;
  const text = (rel: number, len: number) => {
    const b = buf.subarray(APP_DESC_OFFSET + rel, APP_DESC_OFFSET + rel + len);
    const end = b.indexOf(0);
    const s = new TextDecoder().decode(end === -1 ? b : b.subarray(0, end)).trim();
    return s.length ? s : null;
  };
  return { projectName: text(48, 32), time: text(80, 16), date: text(96, 16), idfVer: text(112, 32) };
}
