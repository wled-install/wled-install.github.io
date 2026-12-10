import catalogJson from '../../data/catalog.json';
import indexJson from '../../data/firmware-index.json';
import type { Catalog } from '../core/catalog';
import type { Chip } from '../core/firmware/espImage';
import { joinFirmwares, mergeCatalog, sortReleases, type Firmware, type FirmwareIndex } from '../core/firmwareIndex';

/** Catalog (incl. derived nightly entries) + package data, validated at build time (build-index, unit tests). */
const index = indexJson as FirmwareIndex;
export const catalog = mergeCatalog(catalogJson as Catalog, index);
export const firmwares: Firmware[] = joinFirmwares(catalog, index);

export const OFFERED_CHIPS: Chip[] = ['ESP8266', 'ESP32', 'ESP32-C3', 'ESP32-S2', 'ESP32-S3', 'ESP32-P4'];
export const featuredBoards = catalog.boards.filter((b) => b.featured);
export const boardById = new Map(catalog.boards.map((b) => [b.id, b]));
export const lineOrder = catalog.lines.map((l) => l.id);

export function byId(id: string | null | undefined): Firmware | undefined {
  return id ? firmwares.find((f) => f.id === id) : undefined;
}

/** Generic firmware for a chip: everything for the chip that does not belong to a featured ABC! board. */
export function genericForChip(chip: Chip): Firmware[] {
  const featured = new Set(featuredBoards.map((b) => b.id));
  return firmwares.filter((f) => f.info.chip === chip && !(f.board && featured.has(f.board)));
}

export function forBoard(board: string): Firmware[] {
  return firmwares.filter((f) => f.board === board);
}

export function releasesOf(list: Firmware[]) {
  return sortReleases([...new Map(list.map((f) => [f.release.id, f.release])).values()]);
}

export function linesOf(list: Firmware[]) {
  const ids = new Set(list.map((f) => f.line.id));
  return catalog.lines.filter((l) => ids.has(l.id));
}

/** Short variant name from technical data, e.g. "ESP32-S3 · 16 MB · OPI". */
export function variantName(f: Firmware): string {
  const b = f.board ? boardById.get(f.board) : undefined;
  const head = b ? b.name.replace('ABC! WLED Controller ', 'ABC! ') : f.info.chip;
  return `${head} · ${f.info.flash.size_mb} MB`;
}

export function fmtDate(d: string | null | undefined, lang: string): string {
  if (!d) return '–';
  const [y, m, day] = d.slice(0, 10).split('-');
  return lang === 'de' ? `${day}.${m}.${y}` : `${y}-${m}-${day}`;
}

/** source repository of the firmware, linked at the exact tag or commit it was built from (catalog data, hard rule 4) */
export function sourceOf(fw: Firmware): { repo: string; ref: string; url: string } {
  const repo = fw.info.repo ?? fw.line.repo;
  const gitRef = fw.info.tag ?? fw.info.commit ?? null;
  return {
    repo,
    ref: fw.info.tag ?? fw.info.commit?.slice(0, 7) ?? fw.release.version,
    url: `https://github.com/${repo}${gitRef ? `/tree/${gitRef}` : ''}`,
  };
}
