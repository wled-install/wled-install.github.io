import { validateBuildInfo, type BuildInfo, type Part } from './buildInfo';
import {
  appOffset,
  appSlotSize,
  BOOTLOADER_OFFSET,
  FirmwareFormatError,
  IMAGE_MAGIC,
  minFlashMb,
  parseImageHeader,
  parsePartitionTable,
  type Chip,
} from './espImage';
import { defineText, featuresOf, type PioEnvMetadata } from './pioMetadata';

/**
 * Assemble a firmware package from a PlatformIO build (INS-71/72/79).
 * Pure function: all file contents are passed in, so it is testable without PlatformIO.
 * Roles of the flash images are detected from their content, not from file names.
 */

/** owner/name of a GitHub remote URL (https or ssh), null for anything else */
export function githubRepo(remoteUrl: string | null): string | null {
  return /^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[/:]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(remoteUrl ?? '')?.[1] ?? null;
}

export interface PackageInput {
  metadata: PioEnvMetadata;
  /** content of firmware.bin */
  app: Uint8Array;
  /** content of every metadata.flashImages[].path, keyed by that path */
  images: ReadonlyMap<string, Uint8Array>;
  /** "version" from the WLED tree's package.json */
  version: string;
  builtAt: string;
  /** checkout the firmware was built from; repo = owner/name on GitHub */
  git?: { repo?: string | null; branch?: string | null; tag?: string | null; commit?: string | null };
  sha256: (data: Uint8Array) => string;
}

export interface PackageFile {
  name: string;
  data: Uint8Array;
}

export interface PackageResult {
  info: BuildInfo;
  files: PackageFile[];
  /** not fatal, shown to the admin */
  warnings: string[];
}

export class PackageError extends Error {
  override name = 'PackageError';
}

const FIXED_NAME: Record<Part['role'], string> = {
  bootloader: 'bootloader.bin',
  partitions: 'partitions.bin',
  boot_app0: 'boot_app0.bin',
  app: 'firmware.bin',
};

function isPartitionTable(d: Uint8Array): boolean {
  return d[0] === 0xaa && d[1] === 0x50;
}

function platformOf(m: PioEnvMetadata): 'esp8266' | 'esp32' {
  if (m.defines.has('ARDUINO_ARCH_ESP8266') || m.defines.has('ESP8266')) return 'esp8266';
  if (m.defines.has('ARDUINO_ARCH_ESP32') || m.defines.has('ESP32') || m.flashImages.length > 0) return 'esp32';
  throw new PackageError(`Env "${m.env}": Plattform nicht erkennbar (weder ARDUINO_ARCH_ESP8266 noch ARDUINO_ARCH_ESP32 gesetzt)`);
}

export function assemblePackage(input: PackageInput): PackageResult {
  const { metadata: m } = input;
  const warnings: string[] = [];
  const releaseName = defineText(m.defines, 'WLED_RELEASE_NAME');
  if (!releaseName) throw new PackageError(`Env "${m.env}": WLED_RELEASE_NAME ist nicht gesetzt`);

  const platform = platformOf(m);
  let appHeader;
  try {
    appHeader = parseImageHeader(input.app, platform);
  } catch (e) {
    throw new PackageError(`firmware.bin: ${(e as Error).message}`);
  }
  const chip: Chip = appHeader.chip;
  const parts: { role: Part['role']; offset: number; data: Uint8Array }[] = [];
  let minMb: number | null = null;
  let appAt = 0;

  if (platform === 'esp8266') {
    if (m.flashImages.length > 0) warnings.push('ESP8266-Build meldet zusätzliche Flash-Images; sie werden ignoriert');
    parts.push({ role: 'app', offset: 0, data: input.app });
  } else {
    for (const img of m.flashImages) {
      const data = input.images.get(img.path);
      if (!data) throw new PackageError(`Datei aus den Metadaten fehlt: ${img.path}`);
      if (data.length === 0) throw new PackageError(`Datei ist leer: ${img.path}`);
      let role: Part['role'];
      if (isPartitionTable(data)) role = 'partitions';
      else if (data[0] === IMAGE_MAGIC) {
        role = 'bootloader';
        const blHeader = parseImageHeader(data, 'esp32');
        if (blHeader.chip !== chip) throw new PackageError(`Bootloader ist für ${blHeader.chip}, Firmware für ${chip}`);
        if (blHeader.flashMode !== appHeader.flashMode) {
          warnings.push(`Flash-Modus im Bootloader (${blHeader.flashMode}) weicht von der Firmware (${appHeader.flashMode}) ab`);
        }
        if (blHeader.flashSizeMb !== appHeader.flashSizeMb) {
          warnings.push(`Flash-Größe im Bootloader (${blHeader.flashSizeMb} MB) weicht von der Firmware (${appHeader.flashSizeMb} MB) ab`);
        }
      } else role = 'boot_app0';
      if (parts.some((p) => p.role === role)) throw new PackageError(`Zwei Flash-Images mit Rolle "${role}" (${img.path})`);
      parts.push({ role, offset: img.offset, data });
    }
    const table = parts.find((p) => p.role === 'partitions');
    if (!table) throw new PackageError('Keine Partitionstabelle unter den Flash-Images');
    let entries;
    try {
      entries = parsePartitionTable(table.data);
    } catch (e) {
      throw new PackageError(`partitions.bin: ${(e as FirmwareFormatError).message}`);
    }
    appAt = appOffset(entries);
    minMb = minFlashMb(entries);
    const slot = appSlotSize(entries);
    if (input.app.length > slot) {
      throw new PackageError(`Firmware (${input.app.length} Bytes) passt nicht in den App-Bereich (${slot} Bytes)`);
    }
    if (input.app.length > slot * 0.95) warnings.push(`Firmware belegt über 95 % des App-Bereichs (${input.app.length} von ${slot} Bytes)`);
    if (minMb < appHeader.flashSizeMb) {
      warnings.push(`Partitionstabelle nutzt nur ${minMb} MB von ${appHeader.flashSizeMb} MB Flash`);
    }
    const bl = parts.find((p) => p.role === 'bootloader');
    if (bl && bl.offset !== BOOTLOADER_OFFSET[chip as Exclude<Chip, 'ESP8266'>]) {
      throw new PackageError(
        `Bootloader liegt bei 0x${bl.offset.toString(16)}, für ${chip} erwartet 0x${BOOTLOADER_OFFSET[chip as Exclude<Chip, 'ESP8266'>].toString(16)}`,
      );
    }
    parts.push({ role: 'app', offset: appAt, data: input.app });
  }

  const info: BuildInfo = {
    schema: 1,
    source: 'pio',
    env: m.env,
    release_name: releaseName,
    product_name: defineText(m.defines, 'WLED_PRODUCT_NAME'),
    version: input.version,
    // the page links repo + tag/commit as source. WLED_REPO only says where the device looks for updates and may
    // be another repository without this tag (ABC! builds), so it counts only if the checkout is unknown
    repo: input.git?.commit ? (input.git.repo ?? null) : defineText(m.defines, 'WLED_REPO'),
    branch: input.git?.branch ?? null,
    ...(input.git?.tag ? { tag: input.git.tag } : {}),
    commit: input.git?.commit ?? null,
    built_at: input.builtAt,
    chip,
    flash: { size_mb: appHeader.flashSizeMb, min_mb: minMb, mode: appHeader.flashMode, freq: appHeader.flashFreq },
    idf: defineText(m.defines, 'IDF_VER'),
    psram: m.defines.has('BOARD_HAS_PSRAM'),
    features: featuresOf(m),
    app_offset: appAt,
    parts: parts
      .sort((a, b) => a.offset - b.offset)
      .map((p) => ({ role: p.role, file: FIXED_NAME[p.role], offset: p.offset, size: p.data.length, sha256: input.sha256(p.data) })),
  };
  const v = validateBuildInfo(info);
  if (!v.ok) throw new PackageError(`Paket ungültig:\n  ${v.errors.join('\n  ')}`);
  return { info: v.value, files: parts.map((p) => ({ name: FIXED_NAME[p.role], data: p.data })), warnings };
}
