import type { Catalog } from './catalog';
import type { BuildInfo } from './firmware/buildInfo';
import type { Chip } from './firmware/espImage';

/** data/firmware-index.json: technical data of every package, keyed by firmware id (written by build-index). */
export interface FirmwareIndex {
  generated: string;
  firmwares: Record<string, BuildInfo>;
  /** catalog entries derived from data/nightly.json and the nightly packages */
  nightly: { releases: Catalog['releases']; firmwares: Catalog['firmwares'] };
  /** catalog entries derived from the release watcher packages (INS-80) */
  auto?: { releases: Catalog['releases']; firmwares: Catalog['firmwares'] };
}

/** catalog.json plus the derived nightly and release-watcher entries: the catalog the site shows. */
export function mergeCatalog(catalog: Catalog, index: Pick<FirmwareIndex, 'nightly' | 'auto'>): Catalog {
  return {
    ...catalog,
    releases: [...catalog.releases, ...index.nightly.releases, ...(index.auto?.releases ?? [])],
    firmwares: [...catalog.firmwares, ...index.nightly.firmwares, ...(index.auto?.firmwares ?? [])],
  };
}

/** One selectable firmware: catalog entry joined with its package data. */
export interface Firmware {
  id: string;
  label: Catalog['firmwares'][number]['label'];
  board: string | null;
  legacy: Catalog['firmwares'][number]['legacy'];
  release: Catalog['releases'][number];
  line: Catalog['lines'][number];
  info: BuildInfo;
  recommended: boolean;
}

export const CHANNEL_ORDER = { stable: 0, nightly: 1, old: 2, exp: 3 } as const;

export function joinFirmwares(catalog: Catalog, index: FirmwareIndex): Firmware[] {
  const releases = new Map(catalog.releases.map((r) => [r.id, r]));
  const lines = new Map(catalog.lines.map((l) => [l.id, l]));
  const recommended = new Set(catalog.boards.map((b) => b.recommended).filter(Boolean));
  return catalog.firmwares.flatMap((f) => {
    const info = index.firmwares[f.id];
    const release = releases.get(f.release);
    const line = release && lines.get(release.line);
    if (!info || !release || !line) return [];
    return [{ id: f.id, label: f.label, board: f.board, legacy: f.legacy, release, line, info, recommended: recommended.has(f.id) }];
  });
}

/** Does the list contain a stable release? (e.g. the official WLED for ESP32-P4 is nightly only so far) */
export const hasStable = (list: { release: { channel: string } }[]) => list.some((f) => f.release.channel === 'stable');

/** Releases newest first within channel order (stable, nightly, old, experimental). */
export function sortReleases<T extends { channel: keyof typeof CHANNEL_ORDER; date: string | null; version: string }>(rs: T[]): T[] {
  return [...rs].sort(
    (a, b) =>
      CHANNEL_ORDER[a.channel] - CHANNEL_ORDER[b.channel] ||
      (b.date ?? '').localeCompare(a.date ?? '') ||
      b.version.localeCompare(a.version, 'en', { numeric: true }),
  );
}

export function firmwaresForChip(all: Firmware[], chip: Chip): Firmware[] {
  return all.filter((f) => f.info.chip === chip);
}

export function firmwaresForBoard(all: Firmware[], board: string): Firmware[] {
  return all.filter((f) => f.board === board);
}
