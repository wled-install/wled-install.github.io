import type { Catalog } from './catalog';
import type { BuildInfo } from './firmware/buildInfo';
import type { NightlyConfig, PackageRef, ReleaseWatch } from './nightly';

/**
 * Release watcher (INS-80). data/nightly.json lists under `releases` which upstream repositories are
 * watched. Every night the workflow compares their GitHub releases with the own release assets and
 * builds what is missing from the tag, with the same chain as the nightly builds. The site shows
 * these packages without an entry in catalog.json: release and firmwares are derived from the
 * packages (tag + env in build-info.json), like the nightly entries.
 *
 * Own release (asset store) per version: `<line>-<version>-stable`, the same id catalog.json uses,
 * so automatic packages join an existing catalog release (e.g. the ABC! builds of 16.0.1).
 */

/** Marker asset in the own release: which envs the watcher has built there (plan reads it). */
export const AUTO_MARKER = 'auto-build.json';

/** Failed builds of one env per release before the watcher gives up on it (owner, 2026-11-28). */
export const MAX_ATTEMPTS = 3;

export interface AutoMarker {
  watch: string;
  tag: string;
  commit: string | null;
  /** env → asset name */
  envs: Record<string, string>;
  /** env → failed build attempts (only envs that are not online) */
  attempts?: Record<string, number>;
}

/**
 * Marker after a build run: envs now online are recorded (and their failure count dropped),
 * every other attempted env gets one more failed attempt.
 */
export function recordAttempts(
  old: AutoMarker | null,
  watch: string,
  tag: string,
  attempted: string[],
  online: Record<string, string>,
  commit: string | null,
): AutoMarker {
  const same = old && old.watch === watch && old.tag === tag;
  const envs = { ...(same ? old.envs : {}), ...online };
  const attempts = { ...(same ? (old.attempts ?? {}) : {}) };
  for (const e of attempted) if (!envs[e]) attempts[e] = (attempts[e] ?? 0) + 1;
  for (const e of Object.keys(envs)) delete attempts[e];
  return { watch, tag, commit: commit ?? (same ? old.commit : null), envs, ...(Object.keys(attempts).length ? { attempts } : {}) };
}

export const autoReleaseId = (line: string, version: string) => `${line}-${version}-stable`;

/** Version from an upstream tag, or null if the tag is not watched (pattern does not match). */
export function versionFromTag(w: Pick<ReleaseWatch, 'tag'>, tag: string): string | null {
  const m = new RegExp(w.tag).exec(tag);
  return m?.[1] ?? null;
}

/** Numeric version comparison (16.0.10 > 16.0.9); missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

export interface UpstreamRelease {
  tag: string;
  draft: boolean;
  prerelease: boolean;
}

/** Upstream releases the watcher should offer: published, not a pre-release, tag matches, version >= since. */
export function wantedReleases(w: ReleaseWatch, upstream: UpstreamRelease[]): { tag: string; version: string }[] {
  return upstream
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => ({ tag: r.tag, version: versionFromTag(w, r.tag) }))
    .filter((r): r is { tag: string; version: string } => r.version !== null && compareVersions(r.version, w.since) >= 0)
    .sort((a, b) => compareVersions(a.version, b.version));
}

export interface PlannedBuild {
  watch: string;
  tag: string;
  version: string;
  /** own release (asset store) */
  release: string;
  /** envs still missing there (to build now) */
  envs: string[];
  /** envs that failed MAX_ATTEMPTS times: not built any more, only reported */
  gaveUp: string[];
}

/**
 * What has to be built: for each wanted upstream release the configured envs that the marker of
 * the own release does not list yet (no marker = nothing built). Failed envs stay missing and are
 * tried again the next night, at most MAX_ATTEMPTS times; after that they are only reported.
 */
export function planBuilds(
  w: ReleaseWatch,
  wanted: { tag: string; version: string }[],
  marker: (release: string) => AutoMarker | null,
): PlannedBuild[] {
  const out: PlannedBuild[] = [];
  for (const r of wanted) {
    const release = autoReleaseId(w.line, r.version);
    const m = marker(release);
    const same = m && m.watch === w.id && m.tag === r.tag;
    const done = new Set(same ? Object.keys(m.envs) : []);
    const failed = (same ? m.attempts : undefined) ?? {};
    const missing = w.envs.map((e) => e.env).filter((e) => !done.has(e));
    const gaveUp = missing.filter((e) => (failed[e] ?? 0) >= MAX_ATTEMPTS);
    const envs = missing.filter((e) => !gaveUp.includes(e));
    if (envs.length || gaveUp.length) out.push({ watch: w.id, tag: r.tag, version: r.version, release, envs, gaveUp });
  }
  return out;
}

/**
 * Watcher and env config a package belongs to: same line, tag of the watcher, env listed, version = tag version.
 * Release builds check out the tag and have no branch. A nightly built on the commit of a release also
 * records its tag, but names its branch: it stays a nightly.
 */
export function matchWatch(config: NightlyConfig, line: string, info: Pick<BuildInfo, 'tag' | 'env' | 'version' | 'branch'>) {
  if (info.branch) return null;
  for (const w of config.releases) {
    if (w.line !== line || !info.tag || !info.env) continue;
    const version = versionFromTag(w, info.tag);
    if (version === null || version !== info.version) continue;
    const env = w.envs.find((e) => e.env === info.env);
    if (env) return { watch: w, env, version };
  }
  return null;
}

/** If the tag is an own release of a watcher (`<line>-<version>-stable`), its watcher and version. */
export function parseAutoRelease(config: NightlyConfig, tag: string): { watch: ReleaseWatch; version: string } | null {
  for (const w of config.releases) {
    const prefix = `${w.line}-`;
    if (!tag.startsWith(prefix) || !tag.endsWith('-stable')) continue;
    const version = tag.slice(prefix.length, -'-stable'.length);
    if (/^\d+(\.\d+)*$/.test(version) && compareVersions(version, w.since) >= 0) return { watch: w, version };
  }
  return null;
}

export interface AutoEntries {
  releases: Catalog['releases'];
  firmwares: Catalog['firmwares'];
  used: Set<string>;
}

/**
 * Catalog entries of the automatic release builds. A package that catalog.json lists itself stays
 * a catalog entry (it is not derived twice). A release that catalog.json already has (same id)
 * is reused; otherwise a stable release without date is created.
 */
export function autoEntries(config: NightlyConfig, packages: PackageRef[], catalog: Pick<Catalog, 'releases' | 'firmwares'>): AutoEntries {
  const out: AutoEntries = { releases: [], firmwares: [], used: new Set() };
  const listed = new Set(catalog.firmwares.map((f) => f.id));
  const known = new Set(catalog.releases.map((r) => r.id));
  for (const p of [...packages].sort((a, b) => a.path.localeCompare(b.path))) {
    if (listed.has(p.path)) continue;
    const line = p.path.split('/')[0]!;
    const m = matchWatch(config, line, p.info);
    if (!m) continue;
    const release = autoReleaseId(line, m.version);
    if (!known.has(release)) {
      known.add(release);
      out.releases.push({ id: release, line, version: m.version, channel: 'stable', date: null, note: null });
    }
    out.used.add(p.path);
    out.firmwares.push({ id: p.path, release, board: m.env.board, label: m.env.label, legacy: null });
  }
  return out;
}
