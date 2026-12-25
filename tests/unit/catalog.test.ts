import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCatalog, type Catalog } from '../../src/core/catalog';
import { mergeCatalog, type FirmwareIndex } from '../../src/core/firmwareIndex';
import { validateNightly } from '../../src/core/nightly';

const catalog = JSON.parse(readFileSync('data/catalog.json', 'utf8')) as Catalog;
const index = JSON.parse(readFileSync('data/firmware-index.json', 'utf8')) as FirmwareIndex;
const site = mergeCatalog(catalog, index);
const clone = (): Catalog => structuredClone(catalog);

describe('data/catalog.json', () => {
  it('is valid', () => {
    const r = validateCatalog(catalog);
    if (!r.ok) throw new Error(r.errors.join('\n'));
  });

  it('features exactly the ABC! boards V43, V57, V73 (INS-03)', () => {
    expect(catalog.boards.filter((b) => b.featured).map((b) => b.id)).toEqual(['v43', 'v57', 'v73']);
  });

  it('does not contain the removed 0.15.3 WROVER build (TODO 12)', () => {
    expect(catalog.firmwares.some((f) => f.legacy?.download.endsWith('WLED_0.15.3_ESP32_WROVER.bin'))).toBe(false);
  });

  it('keeps nightly entries out of catalog.json (they come from data/nightly.json)', () => {
    expect(catalog.releases.filter((r) => r.channel === 'nightly')).toEqual([]);
  });

  it('shows the V57 nightly at V57', () => {
    expect(site.firmwares.find((f) => f.release === 'wled-16x-nightly' && f.id.includes('ABCV57'))?.board).toBe('v57');
  });

  it('contains the 84 migrated firmwares (46 in the catalog, 38 nightly) and the 5 ABC! firmwares of 16.1.0', () => {
    expect(catalog.firmwares.length).toBe(51);
    expect(site.firmwares.length).toBe(89);
    expect(Object.keys(index.firmwares).length).toBe(89);
  });

  it('merged with the nightly entries is still valid', () => {
    const r = validateCatalog(site);
    if (!r.ok) throw new Error(r.errors.join('\n'));
  });
});

describe('data/nightly.json', () => {
  it('is valid and builds the five nightly branches', () => {
    const r = validateNightly(JSON.parse(readFileSync('data/nightly.json', 'utf8')));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.value.builds.map((b) => `${b.repo}@${b.ref}`)).toEqual([
      'wled/WLED@16_x',
      'wled/WLED@main',
      'MoonModules/WLED-MM@mdev',
      'blazoncek/WLED@dev',
      'troyhacks/WLED@P4_Experimental_Dev',
    ]);
  });

  it('every override file exists and its envs are exactly the builds envs that are not upstream ones', () => {
    const r = validateNightly(JSON.parse(readFileSync('data/nightly.json', 'utf8')));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    for (const b of [...r.value.builds, ...r.value.releases]) {
      if (!b.override) continue;
      expect(existsSync(b.override), b.override).toBe(true);
      const own = [...readFileSync(b.override, 'utf8').matchAll(/^\[env:([^\]]+)\]/gm)].map((m) => m[1]);
      for (const env of own)
        expect(
          b.envs.map((e) => e.env),
          `${b.id}: ${env}`,
        ).toContain(env);
    }
  });

  it('builds the ABC! controllers V43 and V57 in the 16_x and main nightlies (INS-81)', () => {
    const r = validateNightly(JSON.parse(readFileSync('data/nightly.json', 'utf8')));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    for (const id of ['wled-16x', 'wled-main']) {
      const b = r.value.builds.find((x) => x.id === id)!;
      const boards = Object.fromEntries(b.envs.filter((e) => e.board).map((e) => [e.env, e.board]));
      expect(boards, id).toEqual({ esp32dev_ETH_ABCV43_qio: 'v43', esp32dev_ETH_ABCV57_PSRAM2MB_8MB_qio: 'v57' });
    }
  });

  it('offers ESP32-P4 nightlies: official WLED without board and Troy for the shield V2 (INS-82)', () => {
    const r = validateNightly(JSON.parse(readFileSync('data/nightly.json', 'utf8')));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const p4 = r.value.builds.find((x) => x.id === 'wled-main')!.envs.find((e) => e.env === 'esp32p4_16MB')!;
    expect(p4.board).toBeNull();
    // the official firmware has no Ethernet on the P4 yet; users must see that before installing
    expect(p4.label.de).toContain('kein Ethernet');
    expect(p4.label.en).toContain('no Ethernet');
    const troy = r.value.builds.find((x) => x.line === 'troy')!;
    expect(troy.envs.map((e) => [e.env, e.board])).toEqual([['ABC_WLED_ESP32P4_Shield_V2', 'p4v2']]);
    // the tested version stays the recommendation
    expect(catalog.boards.find((b) => b.id === 'p4v2')!.recommended).toMatch(/^troy\/14\.5\.1\//);
  });

  it('board envs of the override files carry the board name of the catalog as WLED_PRODUCT_NAME', () => {
    const r = validateNightly(JSON.parse(readFileSync('data/nightly.json', 'utf8')));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const names = new Map(catalog.boards.map((b) => [b.id, b.name]));
    for (const b of r.value.builds) {
      if (!b.override) continue;
      const ini = readFileSync(b.override, 'utf8');
      for (const e of b.envs.filter((x) => x.board)) {
        const section = ini.split(/^\[/m).find((s) => s.startsWith(`env:${e.env}]`)) ?? '';
        expect(section, `${b.id}: ${e.env}`).toContain(`'-D WLED_PRODUCT_NAME="${names.get(e.board!)}"'`);
      }
    }
  });
});

describe('catalog cross checks', () => {
  it('rejects a recommendation that belongs to another board', () => {
    const c = clone();
    c.boards[0]!.recommended = c.boards[1]!.recommended;
    const r = validateCatalog(c);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/gehört zu Board/);
  });

  it('rejects unknown releases and duplicate ids', () => {
    const c = clone();
    c.firmwares[0]!.release = 'nope';
    c.firmwares[1]!.id = c.firmwares[2]!.id;
    const r = validateCatalog(c);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.join()).toMatch(/unbekanntes Release "nope"/);
      expect(r.errors.join()).toMatch(/doppelt/);
    }
  });

  it('requires a recommendation for featured boards', () => {
    const c = clone();
    c.boards[0]!.recommended = null;
    expect(validateCatalog(c).ok).toBe(false);
  });
});
