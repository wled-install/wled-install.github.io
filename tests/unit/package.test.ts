import { describe, expect, it } from 'vitest';
import { assemblePackage, githubRepo, PackageError } from '../../src/core/firmware/package';
import { BA, BL, image, meta, PT, table, v43Input, V43_DEFINES } from './fixtures';

describe('assemblePackage', () => {
  it('builds a complete ESP32 package with roles detected from content', () => {
    const r = assemblePackage(v43Input());
    expect(r.info.parts.map((p) => [p.role, p.file, p.offset])).toEqual([
      ['bootloader', 'bootloader.bin', 0x1000],
      ['partitions', 'partitions.bin', 0x8000],
      ['boot_app0', 'boot_app0.bin', 0xe000],
      ['app', 'firmware.bin', 0x10000],
    ]);
    expect(r.info).toMatchObject({
      chip: 'ESP32',
      release_name: 'ESP32_ETH_audioreactive_ABCV43_qio',
      product_name: 'ABC! WLED Controller V43',
      flash: { size_mb: 4, min_mb: 4, mode: 'qio', freq: '80m' },
      features: ['audioreactive', 'ethernet'],
      app_offset: 0x10000,
      source: 'pio',
    });
    expect(r.files.map((f) => f.name).sort()).toEqual(['boot_app0.bin', 'bootloader.bin', 'firmware.bin', 'partitions.bin']);
    expect(r.warnings).toEqual([]);
  });

  it('names the checkout as source, not the update repository WLED_REPO of the firmware', () => {
    const commit = '0123456789abcdef0123456789abcdef01234567';
    const repo = (git?: Parameters<typeof assemblePackage>[0]['git']) => assemblePackage(v43Input(git ? { git } : {})).info.repo;
    expect(repo({ repo: 'wled/WLED', tag: 'v16.1.0', commit })).toBe('wled/WLED');
    expect(repo({ repo: null, commit })).toBeNull(); // the page then names the repository of the line
    expect(repo(undefined)).toBe('wled-install/WLED');
  });

  it('reads owner/name from GitHub remotes only', () => {
    for (const url of [
      'https://github.com/wled/WLED.git',
      'https://github.com/wled/WLED',
      'https://github.com/wled/WLED/',
      'git@github.com:wled/WLED.git',
      'ssh://git@github.com/wled/WLED.git',
    ])
      expect(githubRepo(url), url).toBe('wled/WLED');
    for (const url of [null, '', 'https://gitlab.com/wled/WLED.git', 'https://example.com/github.com/wled/WLED', 'C:/repos/WLED'])
      expect(githubRepo(url)).toBeNull();
  });

  it('does not depend on the order or names of the flash images', () => {
    const odd = v43Input({
      metadata: meta(V43_DEFINES, [
        [0xe000, 'x/a.bin'],
        [0x1000, 'x/b.bin'],
        [0x8000, 'x/c.bin'],
      ]),
      images: new Map([
        ['x/a.bin', new Uint8Array(8192).fill(0xff)],
        ['x/b.bin', image(17_000)],
        ['x/c.bin', table(0x180000)],
      ]),
    });
    expect(assemblePackage(odd).info.parts.map((p) => p.role)).toEqual(['bootloader', 'partitions', 'boot_app0', 'app']);
  });

  it('warns when the partition table uses less flash than the chip has (P4 shield case)', () => {
    const p4 = v43Input({
      metadata: meta(
        [
          ['ARDUINO_ARCH_ESP32', true],
          ['WLED_RELEASE_NAME', 'ESP32-P4_16MB'],
        ],
        [
          [0x2000, BL],
          [0x8000, PT],
          [0xe000, BA],
        ],
      ),
      app: image(2_300_000, { size: 4, chipId: 0x12 }),
      images: new Map([
        [BL, image(20_000, { size: 4, chipId: 0x12 })],
        [PT, table(0x330000, 8)],
        [BA, new Uint8Array(8192).fill(0xff)],
      ]),
    });
    const r = assemblePackage(p4);
    expect(r.info.flash).toMatchObject({ size_mb: 16, min_mb: 8 });
    expect(r.warnings.join()).toMatch(/nur 8 MB von 16 MB/);
  });

  it('packages ESP8266 builds as a single image at 0x0', () => {
    const r = assemblePackage(
      v43Input({
        metadata: meta(
          [
            ['ARDUINO_ARCH_ESP8266', true],
            ['WLED_RELEASE_NAME', 'ESP8266'],
          ],
          [],
        ),
        app: (() => {
          const b = new Uint8Array(900_000);
          b.set([0xe9, 1, 2, (4 << 4) | 0]);
          return b;
        })(),
        images: new Map(),
      }),
    );
    expect(r.info.chip).toBe('ESP8266');
    expect(r.info.parts).toHaveLength(1);
    expect(r.info.parts[0]).toMatchObject({ role: 'app', offset: 0 });
  });

  it('rejects firmware that does not fit into the app slot', () => {
    expect(() => assemblePackage(v43Input({ app: image(0x190000) }))).toThrow(/passt nicht in den App-Bereich/);
  });

  it('rejects a bootloader built for another chip', () => {
    const wrong = v43Input();
    (wrong.images as Map<string, Uint8Array>).set(BL, image(17_000, { chipId: 9 }));
    expect(() => assemblePackage(wrong)).toThrow(/Bootloader ist für ESP32-S3/);
  });

  it('rejects a bootloader at the wrong offset', () => {
    const wrong = v43Input({
      metadata: meta(V43_DEFINES, [
        [0x0, BL],
        [0x8000, PT],
        [0xe000, BA],
      ]),
    });
    expect(() => assemblePackage(wrong)).toThrow(PackageError);
  });

  it('requires WLED_RELEASE_NAME', () => {
    const noName = v43Input({ metadata: meta([['ARDUINO_ARCH_ESP32', true]], [[0x1000, BL]]) });
    expect(() => assemblePackage(noName)).toThrow(/WLED_RELEASE_NAME/);
  });

  it('warns about a flash mode mismatch between bootloader and firmware', () => {
    const mix = v43Input();
    (mix.images as Map<string, Uint8Array>).set(BL, image(17_000, { mode: 2 }));
    expect(assemblePackage(mix).warnings.join()).toMatch(/Flash-Modus im Bootloader \(dio\)/);
  });
});
