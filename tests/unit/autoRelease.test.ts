import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  autoEntries,
  compareVersions,
  MAX_ATTEMPTS,
  matchWatch,
  parseAutoRelease,
  planBuilds,
  recordAttempts,
  versionFromTag,
  wantedReleases,
  type AutoMarker,
} from '../../src/core/autoRelease';
import type { Catalog } from '../../src/core/catalog';
import type { BuildInfo } from '../../src/core/firmware/buildInfo';
import { nightlyEntries, packagePath, validateNightly, type NightlyConfig, type PackageRef } from '../../src/core/nightly';
import { checkTarget, isPrerelease, releaseTargets } from '../../src/core/releases';

const catalog = JSON.parse(readFileSync('data/catalog.json', 'utf8')) as Catalog;
const nightly = JSON.parse(readFileSync('data/nightly.json', 'utf8')) as NightlyConfig;
const w = nightly.releases.find((r) => r.id === 'wled')!;

const info = (o: Partial<BuildInfo>) => ({ version: '16.0.1', release_name: 'ESP32', env: 'esp32dev', tag: 'v16.0.1', ...o }) as BuildInfo;
const pkg = (o: Partial<BuildInfo>, line = 'wled'): PackageRef => {
  const i = info(o);
  return { path: packagePath(line, i.version, i.release_name), info: i };
};

describe('release watcher config (INS-80)', () => {
  it('data/nightly.json has a valid watcher for the official WLED releases from 16.0.1', () => {
    expect(validateNightly(nightly).ok).toBe(true);
    expect(w).toMatchObject({ repo: 'wled/WLED', since: '16.0.1' });
    // every chip of the site is covered
    expect(w.envs.length).toBeGreaterThanOrEqual(15);
  });

  it('rejects a tag pattern without version group and duplicate envs', () => {
    const bad = { ...nightly, releases: [{ ...w, tag: '^v\\d+$', envs: [...w.envs, w.envs[0]!] }] };
    const r = validateNightly(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join('\n')).toMatch(/Gruppe für die Version[\s\S]*doppelt/);
  });
});

describe('tags and versions', () => {
  it('takes the version from stable tags only', () => {
    expect(versionFromTag(w, 'v16.0.1')).toBe('16.0.1');
    expect(versionFromTag(w, 'v16.1.0-beta')).toBeNull();
    expect(versionFromTag(w, 'nightly')).toBeNull();
  });

  it('compares versions numerically', () => {
    expect(compareVersions('16.0.10', '16.0.9')).toBe(1);
    expect(compareVersions('16.0', '16.0.0')).toBe(0);
    expect(compareVersions('0.15.4', '16.0.1')).toBe(-1);
  });

  it('wants published stable releases from "since" on, oldest first', () => {
    const up = [
      { tag: 'v16.1.0', draft: false, prerelease: false },
      { tag: 'nightly', draft: false, prerelease: true },
      { tag: 'v16.0.1', draft: false, prerelease: false },
      { tag: 'v16.0.0', draft: false, prerelease: false },
      { tag: 'v16.2.0', draft: true, prerelease: false },
      { tag: 'v16.1.1', draft: false, prerelease: true },
    ];
    expect(wantedReleases(w, up)).toEqual([
      { tag: 'v16.0.1', version: '16.0.1' },
      { tag: 'v16.1.0', version: '16.1.0' },
    ]);
  });
});

describe('planBuilds', () => {
  const wanted = [
    { tag: 'v16.0.1', version: '16.0.1' },
    { tag: 'v16.1.0', version: '16.1.0' },
  ];
  const all = w.envs.map((e) => e.env);

  it('builds every env of a release without marker (also when the release exists, e.g. with ABC! assets)', () => {
    const p = planBuilds(w, wanted, () => null);
    expect(p.map((x) => [x.release, x.envs.length])).toEqual([
      ['wled-16.0.1-stable', all.length],
      ['wled-16.1.0-stable', all.length],
    ]);
  });

  it('skips what the marker lists; failed envs are retried', () => {
    const done: AutoMarker = {
      watch: 'wled',
      tag: 'v16.0.1',
      commit: null,
      envs: Object.fromEntries(all.slice(1).map((e) => [e, `${e}.zip`])),
    };
    const p = planBuilds(w, wanted, (r) => (r === 'wled-16.0.1-stable' ? done : null));
    expect(p[0]).toMatchObject({ release: 'wled-16.0.1-stable', envs: [all[0]] });
    const complete = { ...done, envs: Object.fromEntries(all.map((e) => [e, `${e}.zip`])) };
    expect(planBuilds(w, wanted.slice(0, 1), () => complete)).toEqual([]);
  });

  it('does not trust a marker of another tag', () => {
    const other: AutoMarker = { watch: 'wled', tag: 'v16.0.0', commit: null, envs: Object.fromEntries(all.map((e) => [e, 'x.zip'])) };
    expect(planBuilds(w, wanted.slice(0, 1), () => other)[0]!.envs).toHaveLength(all.length);
  });

  it(`gives up an env after ${MAX_ATTEMPTS} failed attempts and only reports it (owner, 2026-11-28)`, () => {
    const envs = Object.fromEntries(all.slice(2).map((e) => [e, `${e}.zip`]));
    const m: AutoMarker = { watch: 'wled', tag: 'v16.0.1', commit: null, envs, attempts: { [all[0]!]: 2, [all[1]!]: MAX_ATTEMPTS } };
    const [p] = planBuilds(w, wanted.slice(0, 1), () => m);
    expect(p).toMatchObject({ envs: [all[0]], gaveUp: [all[1]] });
    // only given-up envs left: reported, but nothing to build
    const rest = { ...m, envs: { ...envs, [all[0]!]: 'a.zip' } };
    expect(planBuilds(w, wanted.slice(0, 1), () => rest)).toEqual([
      { watch: 'wled', tag: 'v16.0.1', version: '16.0.1', release: 'wled-16.0.1-stable', envs: [], gaveUp: [all[1]] },
    ]);
  });
});

describe('recordAttempts', () => {
  it('counts a failed attempt for every attempted env that is not online', () => {
    const m1 = recordAttempts(null, 'wled', 'v16.0.1', ['a', 'b'], { a: 'A.zip' }, 'abc1234');
    expect(m1).toEqual({ watch: 'wled', tag: 'v16.0.1', commit: 'abc1234', envs: { a: 'A.zip' }, attempts: { b: 1 } });
    const m2 = recordAttempts(m1, 'wled', 'v16.0.1', ['b'], {}, null);
    expect(m2).toMatchObject({ envs: { a: 'A.zip' }, attempts: { b: 2 }, commit: 'abc1234' });
  });

  it('drops the failure count once the env is online, and counts also when nothing was built', () => {
    const m = recordAttempts(
      { watch: 'wled', tag: 'v16.0.1', commit: null, envs: {}, attempts: { b: 2 } },
      'wled',
      'v16.0.1',
      ['b'],
      { b: 'B.zip' },
      null,
    );
    expect(m).toEqual({ watch: 'wled', tag: 'v16.0.1', commit: null, envs: { b: 'B.zip' } });
    expect(recordAttempts(null, 'wled', 'v16.0.1', ['x'], {}, null).attempts).toEqual({ x: 1 });
  });

  it('starts fresh for another tag', () => {
    const old: AutoMarker = { watch: 'wled', tag: 'v16.0.0', commit: null, envs: { a: 'A.zip' }, attempts: { b: 3 } };
    expect(recordAttempts(old, 'wled', 'v16.0.1', ['b'], {}, null)).toEqual({
      watch: 'wled',
      tag: 'v16.0.1',
      commit: null,
      envs: {},
      attempts: { b: 1 },
    });
  });
});

describe('autoEntries', () => {
  it('derives firmwares from tag + env and reuses the catalog release 16.0.1', () => {
    const r = autoEntries(nightly, [pkg({}), pkg({ env: 'lolin_s2_mini', release_name: 'ESP32-S2' })], catalog);
    expect(r.releases).toEqual([]); // wled-16.0.1-stable exists in catalog.json
    expect(r.firmwares.map((f) => [f.id, f.release, f.label.de])).toEqual([
      ['wled/16.0.1/ESP32', 'wled-16.0.1-stable', 'ESP32 (4 MB Flash)'],
      ['wled/16.0.1/ESP32-S2', 'wled-16.0.1-stable', 'ESP32-S2 (4 MB Flash)'],
    ]);
  });

  it('creates a stable release for a new version', () => {
    const r = autoEntries(nightly, [pkg({ version: '16.9.0', tag: 'v16.9.0' })], catalog);
    expect(r.releases).toEqual([{ id: 'wled-16.9.0-stable', line: 'wled', version: '16.9.0', channel: 'stable', date: null, note: null }]);
  });

  it('ignores packages without tag, of another line, with unknown env, or listed in catalog.json', () => {
    const abc = catalog.firmwares.find((f) => f.release === 'wled-16.0.1-stable')!;
    const listed: PackageRef = { path: abc.id, info: info({ env: 'esp32dev' }) };
    const r = autoEntries(nightly, [pkg({ tag: null }), pkg({}, 'mm'), pkg({ env: 'unknown' }), pkg({ tag: 'v16.0.0' }), listed], catalog);
    expect(r.firmwares).toEqual([]);
  });
});

describe('release targets of the watcher', () => {
  it('turns own release tags of new versions into targets, nothing else', () => {
    const t = releaseTargets(catalog, nightly, ['wled-16.9.0-stable', 'wled-15.0.0-stable', 'random', 'mm-16.9.0-stable']);
    expect(t.get('wled-16.9.0-stable')).toMatchObject({ kind: 'auto', version: '16.9.0' });
    expect(t.has('wled-15.0.0-stable')).toBe(false); // older than "since"
    expect(t.has('random')).toBe(false);
    expect(t.has('mm-16.9.0-stable')).toBe(false); // no watcher for the line
    expect(isPrerelease(t.get('wled-16.9.0-stable')!)).toBe(false);
    expect(parseAutoRelease(nightly, 'wled-16.0.1-stable')?.version).toBe('16.0.1');
  });

  it('accepts watcher packages in the catalog release and in new releases, rejects foreign ones', () => {
    const t = releaseTargets(catalog, nightly, ['wled-16.9.0-stable']);
    expect(checkTarget(t.get('wled-16.0.1-stable')!, info({}), catalog, nightly)).toEqual({ path: 'wled/16.0.1/ESP32', errors: [] });
    expect(checkTarget(t.get('wled-16.0.1-stable')!, info({}), catalog).errors.join()).toMatch(/kein Katalogeintrag/);
    const n = t.get('wled-16.9.0-stable')!;
    expect(checkTarget(n, info({ version: '16.9.0', tag: 'v16.9.0' }), catalog, nightly).errors).toEqual([]);
    expect(checkTarget(n, info({ version: '16.9.0', tag: null }), catalog, nightly).errors.join()).toMatch(/nicht vom Release-Wächter/);
    expect(checkTarget(n, info({ version: '16.0.1' }), catalog, nightly).errors.join()).toMatch(/passt nicht/);
    expect(matchWatch(nightly, 'wled', info({ env: 'nodemcuv2', release_name: 'ESP8266' }))?.env.label.en).toMatch(/ESP8266/);
  });
});

describe('nightly built on the commit of a release (v16.1.0 = 16_x on 2026-12-25)', () => {
  const release = info({ version: '16.1.0', tag: 'v16.1.0', branch: null });
  const nightlyInfo = info({ version: '16.1.0', tag: 'v16.1.0', branch: '16_x', built_at: '2026-12-25T09:08:50Z' });
  // state of that day: 16.1.0 had no entry in the catalog yet
  const before: Catalog = {
    ...catalog,
    releases: catalog.releases.filter((r) => r.id !== 'wled-16.1.0-stable'),
    firmwares: catalog.firmwares.filter((f) => f.release !== 'wled-16.1.0-stable'),
  };
  const targets = releaseTargets(before, nightly, ['wled-16.1.0-stable']);
  const check = (tag: string, i: BuildInfo) => checkTarget(targets.get(tag)!, i, before, nightly);

  it('gets its own folder', () => {
    const a = check('wled-16.1.0-stable', release);
    const b = check('wled-16x-nightly', nightlyInfo);
    expect([a.errors, b.errors]).toEqual([[], []]);
    expect(a.path).toBe('wled/16.1.0/ESP32');
    expect(b.path).toBe('wled/16.1.0-wled-16x/ESP32');
  });

  it('is listed once, as nightly, and the release as stable', () => {
    const packages: PackageRef[] = [
      { path: check('wled-16.1.0-stable', release).path, info: release },
      { path: check('wled-16x-nightly', nightlyInfo).path, info: nightlyInfo },
    ];
    expect(nightlyEntries(nightly, packages).firmwares.map((f) => [f.id, f.release])).toEqual([
      ['wled/16.1.0-wled-16x/ESP32', 'wled-16x-nightly'],
    ]);
    expect(autoEntries(nightly, packages, before).firmwares.map((f) => [f.id, f.release])).toEqual([
      ['wled/16.1.0/ESP32', 'wled-16.1.0-stable'],
    ]);
  });

  it('is not accepted as a release build', () => {
    expect(check('wled-16.1.0-stable', nightlyInfo).errors.join()).toMatch(/nicht vom Release-Wächter.*Branch "16_x"/);
    // nor with the ABC! firmwares of 16.1.0 in the catalog
    const now = releaseTargets(catalog, nightly, []).get('wled-16.1.0-stable')!;
    expect(checkTarget(now, nightlyInfo, catalog, nightly).errors).not.toEqual([]);
    expect(checkTarget(now, release, catalog, nightly)).toEqual({ path: 'wled/16.1.0/ESP32', errors: [] });
  });
});
