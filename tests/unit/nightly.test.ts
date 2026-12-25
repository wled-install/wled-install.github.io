import { describe, expect, it } from 'vitest';
import type { BuildInfo } from '../../src/core/firmware/buildInfo';
import { nightlyEntries, nightlyPath, packagePath, validateNightly, type NightlyConfig, type PackageRef } from '../../src/core/nightly';

const config: NightlyConfig = {
  schema: 1,
  builds: [
    {
      id: 'wled-16x',
      line: 'wled',
      repo: 'wled/WLED',
      ref: '16_x',
      npm: true,
      override: null,
      envs: [
        { env: 'esp32dev', board: null, label: { de: 'ESP32', en: 'ESP32' } },
        { env: 'esp32_v57', board: 'v57', label: { de: 'V57', en: 'V57' } },
        { env: 'lolin_s2_mini', board: null, label: { de: 'S2', en: 'S2' } },
      ],
    },
  ],
  releases: [],
};

function pkg(line: string, env: string, version: string, built: string, branch = '16_x'): PackageRef {
  const info = { env, branch, version, built_at: built, release_name: env.toUpperCase() } as BuildInfo;
  return { path: packagePath(line, version, info.release_name), info };
}

describe('nightlyEntries', () => {
  it('derives release and firmwares from env + branch, newest package wins', () => {
    const r = nightlyEntries(config, [
      pkg('wled', 'esp32dev', '16.1.0-dev', '2026-11-24T02:00:00Z'),
      pkg('wled', 'esp32dev', '16.1.1-dev', '2026-11-26T02:00:00Z'),
      pkg('wled', 'esp32_v57', '16.1.1-dev', '2026-11-26T02:10:00Z'),
      pkg('wled', 'esp32dev', '17.0.0', '2026-11-26T03:00:00Z', 'main'), // other branch
      pkg('mm', 'lolin_s2_mini', '16.1.1-dev', '2026-11-26T03:00:00Z'), // other line
    ]);
    expect(r.releases).toEqual([
      { id: 'wled-16x-nightly', line: 'wled', version: '16.1.1-dev', channel: 'nightly', date: '2026-11-26', note: null },
    ]);
    expect(r.firmwares.map((f) => [f.id, f.board])).toEqual([
      ['wled/16.1.1-dev/ESP32DEV', null],
      ['wled/16.1.1-dev/ESP32_V57', 'v57'],
    ]);
    expect([...r.used]).toEqual(['wled/16.1.1-dev/ESP32DEV', 'wled/16.1.1-dev/ESP32_V57']);
    expect(r.missing).toEqual(['wled-16x-nightly: lolin_s2_mini']);
  });

  it('never takes a package listed in catalog.json, even a newer one of the same env and branch', () => {
    const nightly = pkg('wled', 'esp32_v57', '16.1.0-wled-16x', '2026-12-25T09:00:00Z');
    const local = pkg('wled', 'esp32_v57', '16.1.0', '2026-12-25T12:00:00Z');
    const r = nightlyEntries(config, [nightly, local], new Set([local.path]));
    expect(r.firmwares.map((f) => f.id)).toEqual([nightly.path]);
  });

  it('creates no release when nothing was built', () => {
    expect(nightlyEntries(config, []).releases).toEqual([]);
  });
});

describe('validateNightly', () => {
  it('rejects duplicate builds, envs and branches', () => {
    const b = config.builds[0]!;
    const bad = { ...config, builds: [{ ...b, envs: [...b.envs, b.envs[0]!] }, b, { ...b, id: 'other' }] };
    const r = validateNightly(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const all = r.errors.join('\n');
      expect(all).toMatch(/Build "wled-16x" doppelt/);
      expect(all).toMatch(/Env "esp32dev" doppelt/);
      expect(all).toMatch(/Branch "16_x" doppelt/);
    }
  });

  it('only allows override files below nightly/', () => {
    expect(validateNightly({ ...config, builds: [{ ...config.builds[0]!, override: '../secret.ini' }] }).ok).toBe(false);
  });
});

describe('packagePath', () => {
  it('replaces characters that are not allowed in folder names', () => {
    expect(packagePath('sr', '0.13.0 beta 3', 'X')).toBe('sr/0.13.0_beta_3/X');
  });

  it('keeps nightly packages apart from a release of the same version', () => {
    expect(nightlyPath(config.builds[0]!, '16.1.0', 'ESP32')).toBe('wled/16.1.0-wled-16x/ESP32');
    expect(nightlyPath({ id: 'wled-main', line: 'wled' }, '16.1.0', 'ESP32')).toBe('wled/16.1.0-wled-main/ESP32');
  });
});
