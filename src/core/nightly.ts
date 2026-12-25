import { z } from 'zod';
import type { Catalog } from './catalog';
import type { BuildInfo } from './firmware/buildInfo';

/**
 * data/nightly.json: which nightly builds run (repo, branch, PlatformIO envs) and how their
 * packages appear on the site (board, label). Nightly releases and firmwares are not kept in
 * catalog.json: build-index derives them from this file and the packages (env + branch from
 * build-info.json), so a new nightly version needs no manual edit (INS-60).
 */

const Text = z.object({ de: z.string().min(1), en: z.string().min(1) });
const Id = z.string().regex(/^[a-z0-9][a-z0-9_.-]*$/, 'ID: Kleinbuchstaben, Ziffern, . _ -');
const Envs = z
  .array(
    z.object({
      env: z.string().regex(/^[\w.-]+$/),
      board: Id.nullable(),
      label: Text,
    }),
  )
  .min(1);

export const NightlySchema = z
  .object({
    schema: z.literal(1),
    builds: z.array(
      z.object({
        /** short id; the GitHub release (tag) is `<id>-nightly` */
        id: Id,
        line: Id,
        repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
        /** branch that is built every night */
        ref: z.string().regex(/^[\w./-]+$/),
        /** run `npm ci` in the source before building (web UI build of WLED) */
        npm: z.boolean(),
        /** file in this repo copied to platformio_override.ini (extra envs), or null */
        override: z
          .string()
          .regex(/^nightly\/[\w.-]+\.ini$/)
          .nullable(),
        envs: Envs,
      }),
    ),
    /**
     * Release watcher (INS-80): every night the GitHub releases of `repo` are compared with the own
     * release assets; a new stable release (tag matches `tag`, version >= `since`) is built from its
     * tag with these envs and offered without editing catalog.json (see autoRelease.ts).
     */
    releases: z
      .array(
        z.object({
          /** short id of the watcher */
          id: Id,
          line: Id,
          repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
          /** regular expression for the tag; the first group is the version, e.g. ^v(\d+\.\d+\.\d+)$ */
          tag: z.string().refine((t) => {
            try {
              return new RegExp(t).source.includes('(');
            } catch {
              return false;
            }
          }, 'gültiger regulärer Ausdruck mit einer Gruppe für die Version'),
          /** oldest version that is built */
          since: z.string().regex(/^\d+(\.\d+)*$/),
          npm: z.boolean(),
          override: z
            .string()
            .regex(/^nightly\/[\w.-]+\.ini$/)
            .nullable(),
          envs: Envs,
        }),
      )
      .default([]),
  })
  .superRefine((c, ctx) => {
    const seen = new Set<string>();
    c.builds.forEach((b, i) => {
      if (seen.has(b.id)) ctx.addIssue({ code: 'custom', message: `Build "${b.id}" doppelt`, path: ['builds', i, 'id'] });
      seen.add(b.id);
      const envs = new Set<string>();
      b.envs.forEach((e, j) => {
        if (envs.has(e.env)) ctx.addIssue({ code: 'custom', message: `Env "${e.env}" doppelt`, path: ['builds', i, 'envs', j, 'env'] });
        envs.add(e.env);
      });
    });
    const watchers = new Set<string>();
    c.releases.forEach((w, i) => {
      if (watchers.has(w.id)) ctx.addIssue({ code: 'custom', message: `Release-Wächter "${w.id}" doppelt`, path: ['releases', i, 'id'] });
      watchers.add(w.id);
      const envs = new Set<string>();
      w.envs.forEach((e, j) => {
        if (envs.has(e.env)) ctx.addIssue({ code: 'custom', message: `Env "${e.env}" doppelt`, path: ['releases', i, 'envs', j, 'env'] });
        envs.add(e.env);
      });
    });
    const branches = new Set<string>();
    c.builds.forEach((b, i) => {
      const key = `${b.line}|${b.ref}`;
      if (branches.has(key))
        ctx.addIssue({ code: 'custom', message: `Linie "${b.line}" mit Branch "${b.ref}" doppelt`, path: ['builds', i, 'ref'] });
      branches.add(key);
    });
  });

export type NightlyConfig = z.infer<typeof NightlySchema>;
export type NightlyBuild = NightlyConfig['builds'][number];
export type ReleaseWatch = NightlyConfig['releases'][number];

export function validateNightly(data: unknown): { ok: true; value: NightlyConfig } | { ok: false; errors: string[] } {
  const r = NightlySchema.safeParse(data);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || '(Wurzel)'}: ${i.message}`) };
}

export const nightlyTag = (b: Pick<NightlyBuild, 'id'>) => `${b.id}-nightly`;

/** Folder of a package below the firmware root (stable releases; nightly builds: nightlyPath). */
export function packagePath(line: string, version: string, releaseName: string): string {
  return `${line}/${version.replace(/[^\w.-]+/g, '_')}/${releaseName}`;
}

/**
 * Folder of a nightly package. The build id is part of the version folder: when upstream publishes a
 * release, the branch carries the same version until the next bump (16_x was "16.1.0" on the day v16.1.0
 * came out), and both builds use the same release names.
 */
export function nightlyPath(b: Pick<NightlyBuild, 'id' | 'line'>, version: string, releaseName: string): string {
  return packagePath(b.line, `${version}-${b.id}`, releaseName);
}

export interface PackageRef {
  /** path below the firmware root: <line>/<version>/<release_name>, nightly: see nightlyPath() */
  path: string;
  info: BuildInfo;
}

export interface NightlyEntries {
  releases: Catalog['releases'];
  firmwares: Catalog['firmwares'];
  /** package paths taken by a nightly entry */
  used: Set<string>;
  /** envs without a package (build never succeeded); not an error, the site just does not show them */
  missing: string[];
}

const newer = (a: BuildInfo, b: BuildInfo) => (a.built_at ?? '') > (b.built_at ?? '');

/**
 * Catalog entries of the nightly builds. A package belongs to a build if it lies below the build's
 * line and its build-info.json names the env and the branch. If several match (left-overs), the
 * newest wins; the others stay unused and build-index reports them. `listed` are the firmware ids of
 * catalog.json: such a package is never a nightly, even if it was built locally on the same branch.
 */
export function nightlyEntries(config: NightlyConfig, packages: PackageRef[], listed: ReadonlySet<string> = new Set()): NightlyEntries {
  const out: NightlyEntries = { releases: [], firmwares: [], used: new Set(), missing: [] };
  for (const b of config.builds) {
    const release = nightlyTag(b);
    const found: PackageRef[] = [];
    for (const e of b.envs) {
      const match = packages
        .filter((p) => !listed.has(p.path) && p.path.startsWith(`${b.line}/`) && p.info.env === e.env && p.info.branch === b.ref)
        .reduce<PackageRef | undefined>((best, p) => (!best || newer(p.info, best.info) ? p : best), undefined);
      if (!match) {
        out.missing.push(`${release}: ${e.env}`);
        continue;
      }
      found.push(match);
      out.used.add(match.path);
      out.firmwares.push({ id: match.path, release, board: e.board, label: e.label, legacy: null });
    }
    if (found.length === 0) continue;
    const latest = found.reduce((a, p) => (newer(p.info, a.info) ? p : a));
    out.releases.push({
      id: release,
      line: b.line,
      version: latest.info.version,
      channel: 'nightly',
      date: latest.info.built_at?.slice(0, 10) ?? null,
      note: null,
    });
  }
  return out;
}
