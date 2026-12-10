import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { validateBuildInfo, type BuildInfo } from './buildInfo';
import { appSlotSize, parseImageHeader, parsePartitionTable } from './espImage';

/**
 * Release-asset format of a firmware package (E5, INS-60–62): one ZIP per package, named
 * `<release_name>.zip`, containing build-info.json and the parts it lists, nothing else.
 * Every package is checked before it is uploaded and again before it is deployed; a package
 * that fails never replaces the version that is online.
 */

export const BUILD_INFO = 'build-info.json';

export type PackageCheck =
  { ok: true; info: BuildInfo; files: Map<string, Uint8Array>; warnings: string[] } | { ok: false; errors: string[] };

/** Asset name of a package; release names only contain characters that are safe in asset names. */
export function assetName(info: Pick<BuildInfo, 'release_name'>): string {
  return `${info.release_name.replace(/[^\w.-]+/g, '_')}.zip`;
}

/**
 * Check a package given as file name → content (INS-62): build-info.json valid, every part present,
 * not empty, size and SHA-256 as listed, chip in the image headers = chip in build-info.json,
 * firmware fits into its partition, no unknown files.
 */
export function checkPackage(files: Map<string, Uint8Array>, sha256: (d: Uint8Array) => string): PackageCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const raw = files.get(BUILD_INFO);
  if (!raw) return { ok: false, errors: [`${BUILD_INFO} fehlt`] };
  let json: unknown;
  try {
    json = JSON.parse(strFromU8(raw));
  } catch (e) {
    return { ok: false, errors: [`${BUILD_INFO} ist kein gültiges JSON: ${(e as Error).message}`] };
  }
  const v = validateBuildInfo(json);
  if (!v.ok) return { ok: false, errors: v.errors.map((e) => `${BUILD_INFO}: ${e}`) };
  const info = v.value;

  for (const p of info.parts) {
    const d = files.get(p.file);
    if (!d) errors.push(`${p.file} fehlt`);
    else if (d.length === 0) errors.push(`${p.file} ist leer`);
    else if (d.length !== p.size)
      errors.push(`${p.file}: ${d.length} Bytes, laut ${BUILD_INFO} ${p.size} (abgeschnitten oder falsche Datei?)`);
    else if (sha256(d) !== p.sha256) errors.push(`${p.file}: Prüfsumme passt nicht zu ${BUILD_INFO} (falsche Datei?)`);
  }
  const listed = new Set([BUILD_INFO, ...info.parts.map((p) => p.file)]);
  for (const name of files.keys()) if (!listed.has(name)) errors.push(`unbekannte Datei im Paket: ${name}`);
  if (errors.length) return { ok: false, errors };

  const part = (role: string) => info.parts.find((p) => p.role === role);
  const data = (role: string) => files.get(part(role)!.file)!;
  const platform = info.chip === 'ESP8266' ? 'esp8266' : 'esp32';
  try {
    const app = parseImageHeader(data('app'), platform);
    if (platform === 'esp32' && app.chip !== info.chip) errors.push(`Firmware ist für ${app.chip}, ${BUILD_INFO} nennt ${info.chip}`);
    if (part('bootloader')) {
      const bl = parseImageHeader(data('bootloader'), platform);
      if (bl.chip !== info.chip) errors.push(`Bootloader ist für ${bl.chip}, ${BUILD_INFO} nennt ${info.chip}`);
    }
    if (part('partitions')) {
      const slot = appSlotSize(parsePartitionTable(data('partitions')));
      const size = part('app')!.size;
      if (size > slot) errors.push(`Firmware (${size} Bytes) passt nicht in den App-Bereich der Partitionstabelle (${slot} Bytes)`);
    }
  } catch (e) {
    errors.push((e as Error).message);
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, info, files, warnings };
}

/** Pack a package (build-info.json + parts) into the asset ZIP. Parts are already compressed poorly, level 6 is enough. */
export function zipPackage(info: BuildInfo, files: Map<string, Uint8Array>): Uint8Array {
  const entries: Record<string, Uint8Array> = { [BUILD_INFO]: strToU8(JSON.stringify(info, null, 2) + '\n') };
  for (const p of info.parts) {
    const d = files.get(p.file);
    if (!d) throw new Error(`${p.file} fehlt`);
    entries[p.file] = d;
  }
  return zipSync(entries, { level: 6, mtime: info.built_at ? new Date(info.built_at) : new Date('2020-01-01T00:00:00Z') });
}

/**
 * Read and check an asset ZIP. A single top-level folder is tolerated (a folder zipped in the
 * file manager), sub-folders below it are not.
 */
export function readPackageZip(zip: Uint8Array, sha256: (d: Uint8Array) => string): PackageCheck {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip);
  } catch (e) {
    return { ok: false, errors: [`keine gültige ZIP-Datei: ${(e as Error).message}`] };
  }
  const names = Object.keys(entries).filter((n) => !n.endsWith('/'));
  const tops = new Set(names.map((n) => (n.includes('/') ? n.slice(0, n.indexOf('/') + 1) : '')));
  const prefix = tops.size === 1 ? [...tops][0]! : '';
  const files = new Map<string, Uint8Array>();
  for (const n of names) {
    const rel = n.slice(prefix.length);
    if (rel.includes('/')) return { ok: false, errors: [`Unterordner im ZIP nicht erlaubt: ${n}`] };
    files.set(rel, entries[n]!);
  }
  return checkPackage(files, sha256);
}
