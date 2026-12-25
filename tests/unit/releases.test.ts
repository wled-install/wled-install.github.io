import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Catalog } from '../../src/core/catalog';
import type { BuildInfo } from '../../src/core/firmware/buildInfo';
import type { NightlyConfig } from '../../src/core/nightly';
import { checkTarget, isPrerelease, releaseTargets, type ReleaseTarget } from '../../src/core/releases';

const catalog = JSON.parse(readFileSync('data/catalog.json', 'utf8')) as Catalog;
const nightly = JSON.parse(readFileSync('data/nightly.json', 'utf8')) as NightlyConfig;
const targets = releaseTargets(catalog, nightly);
const t = (tag: string): ReleaseTarget => targets.get(tag)!;
const info = (o: Partial<BuildInfo>) => ({ version: '16.0.1', release_name: 'X', env: null, branch: null, ...o }) as BuildInfo;

describe('releaseTargets', () => {
  it('has one release per catalog release and per nightly build', () => {
    expect(targets.size).toBe(catalog.releases.length + nightly.builds.length);
    expect(targets.get('wled-16x-nightly')?.kind).toBe('nightly');
    expect(isPrerelease(t('wled-16x-nightly'))).toBe(true);
    expect(isPrerelease(t('wled-16.0.1-stable'))).toBe(false);
  });
});

describe('checkTarget', () => {
  it('accepts a rebuilt ABC! firmware with the catalog name (INS-60)', () => {
    const r = checkTarget(t('wled-16.0.1-stable'), info({ release_name: 'ESP32_audioreactive_ABCV73_qio' }), catalog);
    expect(r).toEqual({ path: 'wled/16.0.1/ESP32_audioreactive_ABCV73_qio', errors: [] });
  });

  it('rejects a wrong version and packages without catalog entry (INS-77)', () => {
    expect(checkTarget(t('wled-0.15.4-stable'), info({}), catalog).errors.join()).toMatch(/passt nicht zu Release/);
    expect(checkTarget(t('wled-16.0.1-stable'), info({ release_name: 'NEW' }), catalog).errors.join()).toMatch(/kein Katalogeintrag/);
  });

  it('checks branch and env of nightly packages; removed envs are obsolete, not errors', () => {
    const n = t('wled-16x-nightly');
    expect(checkTarget(n, info({ env: 'esp32dev', branch: 'main' }), catalog).errors.join()).toMatch(/Branch "main"/);
    expect(checkTarget(n, info({ env: 'esp32dev', branch: '16_x', version: '16.2.0-dev' }), catalog)).toEqual({
      path: 'wled/16.2.0-dev-wled-16x/X',
      errors: [],
    });
    const gone = checkTarget(n, info({ env: 'gone', branch: '16_x' }), catalog);
    expect(gone.errors).toEqual([]);
    expect(gone.obsolete).toMatch(/nicht \(mehr\)/);
  });
});
