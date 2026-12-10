import { validateBuildInfo, type BuildInfo, type Part } from './buildInfo';
import {
  appOffset,
  appSlotSize,
  BOOTLOADER_OFFSET,
  IMAGE_MAGIC,
  minFlashMb,
  parseAppDescriptor,
  parseImageHeader,
  parsePartitionTable,
  type Chip,
  type ImageHeader,
} from './espImage';
import { PackageError, type PackageFile, type PackageResult } from './package';

/**
 * Describe firmware that is NOT rebuilt (old versions, INS-76): the binaries and their
 * flash offsets are given (e.g. from a legacy manifest), technical data is read from the
 * files, and only line/version/name come from the admin.
 */

export interface ExistingPart {
  offset: number;
  data: Uint8Array;
  /** for messages only, e.g. the legacy path */
  label: string;
}

export interface DescribeInput {
  platform: 'esp8266' | 'esp32';
  parts: ExistingPart[];
  /** chip the legacy manifest claims (chipFamily); a mismatch with the binary is an error */
  expectedChip?: Chip;
  meta: {
    release_name: string;
    version: string;
    /** known for migrated nightly builds (from the old workflow), otherwise unknown */
    env?: string | null;
    branch?: string | null;
    product_name?: string | null;
    repo?: string | null;
    built_at?: string | null;
    features?: string[];
  };
  sha256: (data: Uint8Array) => string;
}

const FIXED_NAME: Record<Part['role'], string> = {
  bootloader: 'bootloader.bin',
  partitions: 'partitions.bin',
  boot_app0: 'boot_app0.bin',
  app: 'firmware.bin',
};

export function describeExisting(input: DescribeInput): PackageResult {
  const warnings: string[] = [];
  if (input.parts.length === 0) throw new PackageError('Keine Dateien angegeben');
  for (const p of input.parts) if (p.data.length === 0) throw new PackageError(`Datei ist leer: ${p.label}`);

  let chip: Chip;
  const roles: { role: Part['role']; part: ExistingPart }[] = [];
  let appHeader: ImageHeader;
  let minMb: number | null = null;

  if (input.platform === 'esp8266') {
    if (input.parts.length !== 1 || input.parts[0]!.offset !== 0)
      throw new PackageError('ESP8266: genau eine Datei ab Adresse 0x0 erwartet');
    const p = input.parts[0]!;
    appHeader = parseImageHeader(p.data, 'esp8266');
    chip = 'ESP8266';
    roles.push({ role: 'app', part: p });
  } else {
    const firstImage = input.parts.find((p) => p.data[0] === IMAGE_MAGIC);
    if (!firstImage) throw new PackageError('Keine ESP-Image-Datei (Bootloader oder Firmware) gefunden');
    chip = parseImageHeader(firstImage.data, 'esp32').chip;
    if (chip === 'ESP8266') throw new PackageError('unerwarteter Chip');
    const blOffset = BOOTLOADER_OFFSET[chip];
    for (const p of input.parts) {
      let role: Part['role'];
      if (p.data[0] === 0xaa && p.data[1] === 0x50) role = 'partitions';
      else if (p.data[0] === IMAGE_MAGIC) {
        const h = parseImageHeader(p.data, 'esp32');
        if (h.chip !== chip) throw new PackageError(`${p.label} ist für ${h.chip}, andere Teile für ${chip}`);
        role = p.offset === blOffset ? 'bootloader' : 'app';
      } else role = 'boot_app0';
      if (roles.some((r) => r.role === role)) throw new PackageError(`Zwei Dateien mit Rolle "${role}" (${p.label})`);
      roles.push({ role, part: p });
    }
    const app = roles.find((r) => r.role === 'app');
    const table = roles.find((r) => r.role === 'partitions');
    const bl = roles.find((r) => r.role === 'bootloader');
    if (!app) throw new PackageError('Firmware (App-Image) fehlt');
    if (!table) throw new PackageError('Partitionstabelle fehlt');
    if (!bl) throw new PackageError(`Bootloader bei 0x${blOffset.toString(16)} fehlt (für ${chip})`);
    appHeader = parseImageHeader(app.part.data, 'esp32');
    const blHeader = parseImageHeader(bl.part.data, 'esp32');
    const entries = parsePartitionTable(table.part.data);
    if (appOffset(entries) !== app.part.offset) {
      throw new PackageError(
        `Firmware liegt bei 0x${app.part.offset.toString(16)}, die Partitionstabelle startet die App bei 0x${appOffset(entries).toString(16)}`,
      );
    }
    const slot = appSlotSize(entries);
    if (app.part.data.length > slot)
      throw new PackageError(`Firmware (${app.part.data.length} Bytes) passt nicht in den App-Bereich (${slot} Bytes)`);
    minMb = minFlashMb(entries);
    if (blHeader.flashMode !== appHeader.flashMode)
      warnings.push(`Flash-Modus: Bootloader ${blHeader.flashMode}, Firmware ${appHeader.flashMode}`);
    if (blHeader.flashSizeMb !== appHeader.flashSizeMb)
      warnings.push(`Flash-Größe: Bootloader ${blHeader.flashSizeMb} MB, Firmware ${appHeader.flashSizeMb} MB`);
    if (blHeader.flashFreq !== appHeader.flashFreq)
      warnings.push(`Flash-Frequenz: Bootloader ${blHeader.flashFreq}, Firmware ${appHeader.flashFreq}`);
    if (minMb > appHeader.flashSizeMb)
      warnings.push(`Partitionstabelle braucht ${minMb} MB, Firmware-Header nennt ${appHeader.flashSizeMb} MB`);
    else if (minMb < appHeader.flashSizeMb) warnings.push(`Partitionstabelle nutzt nur ${minMb} MB von ${appHeader.flashSizeMb} MB`);
  }
  if (input.expectedChip && input.expectedChip !== chip) {
    throw new PackageError(`Manifest nennt ${input.expectedChip}, die Firmware ist für ${chip}`);
  }

  const app = roles.find((r) => r.role === 'app')!;
  const desc = input.platform === 'esp32' ? parseAppDescriptor(app.part.data) : null;
  const sorted = [...roles].sort((a, b) => a.part.offset - b.part.offset);
  const info: BuildInfo = {
    schema: 1,
    source: 'manual',
    env: input.meta.env ?? null,
    release_name: input.meta.release_name,
    product_name: input.meta.product_name ?? null,
    version: input.meta.version,
    repo: input.meta.repo ?? null,
    branch: input.meta.branch ?? null,
    commit: null,
    built_at: input.meta.built_at ?? null,
    chip,
    // flash size: the larger of header and partition table, so the parts check covers the real layout
    flash: { size_mb: Math.max(appHeader.flashSizeMb, minMb ?? 0), min_mb: minMb, mode: appHeader.flashMode, freq: appHeader.flashFreq },
    idf: desc?.idfVer ?? null,
    features: input.meta.features ?? [],
    app_offset: app.part.offset,
    parts: sorted.map((r) => ({
      role: r.role,
      file: FIXED_NAME[r.role],
      offset: r.part.offset,
      size: r.part.data.length,
      sha256: input.sha256(r.part.data),
    })),
  };
  const v = validateBuildInfo(info);
  if (!v.ok) throw new PackageError(`Beschreibung ungültig:\n  ${v.errors.join('\n  ')}`);
  const files: PackageFile[] = sorted.map((r) => ({ name: FIXED_NAME[r.role], data: r.part.data }));
  return { info: v.value, files, warnings };
}
