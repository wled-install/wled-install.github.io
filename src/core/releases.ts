import type { Catalog } from './catalog';
import type { BuildInfo } from './firmware/buildInfo';
import { matchWatch, parseAutoRelease } from './autoRelease';
import { nightlyPath, nightlyTag, packagePath, type NightlyBuild, type NightlyConfig, type ReleaseWatch } from './nightly';

/**
 * GitHub releases as firmware store (E5). Every catalog release and every nightly build has one
 * GitHub release whose tag is the release id; its assets are the package ZIPs. These rules are
 * shared by the upload (before anything goes online) and the deploy (before the site is built).
 */

export type ReleaseTarget =
  | { tag: string; kind: 'catalog'; release: Catalog['releases'][number]; line: Catalog['lines'][number] }
  | { tag: string; kind: 'nightly'; build: NightlyBuild; line: Catalog['lines'][number] }
  | { tag: string; kind: 'auto'; watch: ReleaseWatch; version: string; line: Catalog['lines'][number] };

/**
 * All releases of the store. `tags` are further existing or requested release tags: those that are
 * own releases of a release watcher (`<line>-<version>-stable`, not in catalog.json) become targets
 * too, because their versions are not known in advance (INS-80).
 */
export function releaseTargets(catalog: Catalog, nightly: NightlyConfig, tags: Iterable<string> = []): Map<string, ReleaseTarget> {
  const lines = new Map(catalog.lines.map((l) => [l.id, l]));
  const out = new Map<string, ReleaseTarget>();
  for (const r of catalog.releases) out.set(r.id, { tag: r.id, kind: 'catalog', release: r, line: lines.get(r.line)! });
  for (const b of nightly.builds) {
    const line = lines.get(b.line);
    if (line) out.set(nightlyTag(b), { tag: nightlyTag(b), kind: 'nightly', build: b, line });
  }
  for (const tag of tags) {
    if (out.has(tag)) continue;
    const a = parseAutoRelease(nightly, tag);
    const line = a && lines.get(a.watch.line);
    if (a && line) out.set(tag, { tag, kind: 'auto', watch: a.watch, version: a.version, line });
  }
  return out;
}

export interface TargetCheck {
  /** folder below the firmware root the package belongs to */
  path: string;
  errors: string[];
  /** package is valid but no longer wanted (nightly env removed from the config): skip with a note */
  obsolete?: string;
}

const norm = (v: string) => v.replace(/[^\w.-]+/g, '_');

/**
 * Does the package belong into this release? Catalog releases: same version and a catalog entry
 * for exactly this package (INS-77, no guessing). Nightly: built from the configured branch.
 */
export function checkTarget(target: ReleaseTarget, info: BuildInfo, catalog: Catalog, nightly?: NightlyConfig): TargetCheck {
  const errors: string[] = [];
  const path =
    target.kind === 'nightly'
      ? nightlyPath(target.build, info.version, info.release_name)
      : packagePath(target.line.id, info.version, info.release_name);
  // built by the release watcher from the tag: env and tag must belong to a watcher of this line
  const watched = nightly ? matchWatch(nightly, target.line.id, info) : null;
  if (target.kind === 'auto') {
    if (info.version !== target.version) errors.push(`Version ${info.version} passt nicht zu Release "${target.tag}"`);
    else if (!watched || watched.watch.id !== target.watch.id)
      errors.push(
        `nicht vom Release-Wächter "${target.watch.id}" gebaut (Tag ${info.tag ?? 'fehlt'}, Env ${info.env ?? 'fehlt'}${info.branch ? `, gebaut aus Branch "${info.branch}" statt aus dem Tag` : ''}; siehe data/nightly.json "releases")`,
      );
    return { path, errors };
  }
  if (target.kind === 'catalog') {
    const r = target.release;
    if (norm(info.version) !== norm(r.version))
      errors.push(`Version ${info.version} passt nicht zu Release "${r.id}" (Version ${r.version})`);
    else {
      const entry = catalog.firmwares.find((f) => f.id === path);
      if (!entry && watched) return { path, errors };
      if (!entry)
        errors.push(
          `kein Katalogeintrag für "${path}": in data/catalog.json unter "firmwares" eintragen (release "${r.id}", Board, Beschriftung)`,
        );
      else if (entry.release !== r.id) errors.push(`"${path}" gehört laut Katalog zu Release "${entry.release}", nicht "${r.id}"`);
    }
    return { path, errors };
  }
  const b = target.build;
  if (info.branch !== b.ref) errors.push(`gebaut aus Branch "${info.branch ?? 'unbekannt'}", erwartet "${b.ref}"`);
  if (!info.env) errors.push('env fehlt in build-info.json');
  if (errors.length) return { path, errors };
  if (!b.envs.some((e) => e.env === info.env))
    return { path, errors, obsolete: `Env "${info.env}" steht nicht (mehr) in data/nightly.json` };
  return { path, errors };
}

export function releaseTitle(t: ReleaseTarget): string {
  if (t.kind === 'catalog') return `${t.line.name.en} ${t.release.version} (${t.release.channel})`;
  if (t.kind === 'auto') return `${t.line.name.en} ${t.version} (stable)`;
  return `${t.line.name.en} nightly (${t.build.repo}@${t.build.ref})`;
}

export function isPrerelease(t: ReleaseTarget): boolean {
  if (t.kind === 'auto') return false;
  return t.kind === 'nightly' || t.release.channel === 'exp';
}
