import { describe, expect, it } from 'vitest';
import {
  appOffset,
  appSlotSize,
  buildManifest,
  FirmwareFormatError,
  minFlashMb,
  parseImageHeader,
  parsePartitionTable,
  validateBuildInfo,
  type BuildInfo,
} from '../../src/core/firmware';

/** Minimal ESP32-style image header: magic, segments, mode, size<<4|freq, ..., chip id at byte 12. */
function header(opts: { mode: number; size: number; freq: number; chipId?: number }): Uint8Array {
  const b = new Uint8Array(24);
  b[0] = 0xe9;
  b[1] = 3;
  b[2] = opts.mode;
  b[3] = (opts.size << 4) | opts.freq;
  b[12] = (opts.chipId ?? 0) & 0xff;
  b[13] = (opts.chipId ?? 0) >> 8;
  return b;
}

function partitionTable(entries: [label: string, type: number, sub: number, offset: number, size: number][]): Uint8Array {
  const b = new Uint8Array(0xc00).fill(0xff);
  const v = new DataView(b.buffer);
  entries.forEach(([label, type, sub, offset, size], i) => {
    const o = i * 32;
    b[o] = 0xaa;
    b[o + 1] = 0x50;
    b[o + 2] = type;
    b[o + 3] = sub;
    v.setUint32(o + 4, offset, true);
    v.setUint32(o + 8, size, true);
    b.fill(0, o + 12, o + 32);
    b.set(new TextEncoder().encode(label), o + 12);
  });
  return b;
}

// layout of WLED's default 4 MB table (as read from the LumenLED build)
const TABLE_4MB = partitionTable([
  ['nvs', 1, 0x02, 0x9000, 0x5000],
  ['otadata', 1, 0x00, 0xe000, 0x2000],
  ['app0', 0, 0x10, 0x10000, 0x180000],
  ['app1', 0, 0x11, 0x190000, 0x180000],
  ['spiffs', 1, 0x82, 0x310000, 0xf0000],
]);

describe('parseImageHeader', () => {
  it('reads an ESP32-S3 header (values of the LumenLED build)', () => {
    expect(parseImageHeader(header({ mode: 2, size: 2, freq: 0xf, chipId: 9 }), 'esp32')).toEqual({
      chip: 'ESP32-S3',
      flashMode: 'dio',
      flashSizeMb: 4,
      flashFreq: '80m',
    });
  });

  it('reads an ESP32-P4 header and keeps the unknown frequency code raw', () => {
    const h = parseImageHeader(header({ mode: 2, size: 4, freq: 0xf, chipId: 0x12 }), 'esp32');
    expect(h).toMatchObject({ chip: 'ESP32-P4', flashSizeMb: 16, flashFreq: '0xf' });
  });

  it('decodes ESP8266 size codes, which differ from ESP32', () => {
    const b = new Uint8Array(8);
    b.set([0xe9, 1, 2, (4 << 4) | 0]);
    expect(parseImageHeader(b, 'esp8266')).toEqual({ chip: 'ESP8266', flashMode: 'dio', flashSizeMb: 4, flashFreq: '40m' });
  });

  it('rejects files that are not ESP images', () => {
    const notImage = new Uint8Array(24).fill(0x50);
    expect(() => parseImageHeader(notImage, 'esp32')).toThrow(FirmwareFormatError);
  });

  it('rejects unknown chip ids instead of guessing', () => {
    expect(() => parseImageHeader(header({ mode: 0, size: 2, freq: 0, chipId: 0x77 }), 'esp32')).toThrow(/Chip-ID/);
  });
});

describe('partition table', () => {
  it('parses entries and stops at the 0xFF end marker', () => {
    const t = parsePartitionTable(TABLE_4MB);
    expect(t.map((p) => p.label)).toEqual(['nvs', 'otadata', 'app0', 'app1', 'spiffs']);
  });

  it('derives app offset, smallest app slot and required flash size', () => {
    const t = parsePartitionTable(TABLE_4MB);
    expect(appOffset(t)).toBe(0x10000);
    expect(appSlotSize(t)).toBe(0x180000);
    expect(minFlashMb(t)).toBe(4);
  });

  it('prefers a factory partition over ota_0', () => {
    const t = parsePartitionTable(
      partitionTable([
        ['ota_0', 0, 0x10, 0x200000, 0x100000],
        ['factory', 0, 0x00, 0x10000, 0x100000],
      ]),
    );
    expect(appOffset(t)).toBe(0x10000);
  });

  it('reports the P4 case: table needs 8 MB on a 16 MB chip', () => {
    const t = parsePartitionTable(
      partitionTable([
        ['app0', 0, 0x10, 0x10000, 0x330000],
        ['app1', 0, 0x11, 0x340000, 0x330000],
        ['spiffs', 1, 0x82, 0x670000, 0x180000],
        ['coredump', 1, 0x03, 0x7f0000, 0x10000],
      ]),
    );
    expect(minFlashMb(t)).toBe(8);
  });

  it('throws on data without a table', () => {
    expect(() => parsePartitionTable(new Uint8Array(64).fill(0xff))).toThrow(FirmwareFormatError);
  });
});

const SHA = 'a'.repeat(64);
function v43(overrides: Partial<BuildInfo> = {}): BuildInfo {
  return {
    schema: 1,
    source: 'pio',
    env: 'esp32dev_ABCV43_qio',
    release_name: 'ESP32_ETH_audioreactive_ABCV43_qio',
    product_name: 'ABC! WLED Controller V43',
    version: '16.0.1',
    repo: 'wled-install/WLED',
    built_at: '2026-07-11T09:48:00Z',
    chip: 'ESP32',
    flash: { size_mb: 4, min_mb: 4, mode: 'qio', freq: '80m' },
    idf: '4.4.8.240628',
    psram: false,
    features: ['ethernet', 'audioreactive'],
    app_offset: 0x10000,
    parts: [
      { role: 'bootloader', file: 'bootloader.bin', offset: 0x1000, size: 17104, sha256: SHA },
      { role: 'partitions', file: 'partitions.bin', offset: 0x8000, size: 3072, sha256: SHA },
      { role: 'boot_app0', file: 'boot_app0.bin', offset: 0xe000, size: 8192, sha256: SHA },
      { role: 'app', file: 'firmware.bin', offset: 0x10000, size: 1308384, sha256: SHA },
    ],
    ...overrides,
  };
}

describe('validateBuildInfo', () => {
  it('accepts a complete ESP32 package', () => {
    expect(validateBuildInfo(v43()).ok).toBe(true);
  });

  it('accepts a MoonModules-style package without repo, product name and IDF version', () => {
    const r = validateBuildInfo(v43({ product_name: null, repo: null, idf: null, release_name: 'esp32_4MB_S' }));
    expect(r.ok).toBe(true);
  });

  it('rejects a bootloader at the wrong offset for the chip', () => {
    const bad = v43({ chip: 'ESP32-S3' });
    const r = validateBuildInfo(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join('\n')).toMatch(/Bootloader muss bei 0x0 liegen/);
  });

  it('rejects overlapping parts and a missing bootloader', () => {
    const parts = v43()
      .parts.filter((p) => p.role !== 'bootloader')
      .map((p) => (p.role === 'partitions' ? { ...p, size: 0x7000 } : p));
    const r = validateBuildInfo(v43({ parts }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.join('\n')).toMatch(/überlappen/);
      expect(r.errors.join('\n')).toMatch(/"bootloader" fehlt/);
    }
  });

  it('rejects parts beyond the flash size', () => {
    const r = validateBuildInfo(v43({ flash: { size_mb: 1, mode: 'qio', freq: '80m' } }));
    expect(r.ok).toBe(false);
  });

  it('accepts an ESP8266 package with only the firmware at 0x0', () => {
    const r = validateBuildInfo(
      v43({
        chip: 'ESP8266',
        env: 'nodemcuv2',
        release_name: 'ESP8266',
        app_offset: 0,
        idf: null,
        parts: [{ role: 'app', file: 'firmware.bin', offset: 0, size: 900000, sha256: SHA }],
      }),
    );
    expect(r.ok).toBe(true);
  });

  it('gives readable errors for wrong types', () => {
    const r = validateBuildInfo({ schema: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBeGreaterThan(3);
  });
});

describe('buildManifest', () => {
  const base = 'https://wled-install.github.io/fw/wled/16.0.1/ESP32_ETH_audioreactive_ABCV43_qio/';

  it('produces the legacy manifest structure with absolute part URLs', () => {
    expect(buildManifest(v43(), { baseUrl: base })).toEqual({
      name: 'WLED (ESP32, ABC! WLED Controller V43)',
      version: '16.0.1',
      new_install_prompt_erase: false,
      new_install_improv_wait_time: 10,
      builds: [
        {
          chipFamily: 'ESP32',
          parts: [
            { path: base + 'bootloader.bin', offset: 4096 },
            { path: base + 'partitions.bin', offset: 32768 },
            { path: base + 'boot_app0.bin', offset: 57344 },
            { path: base + 'firmware.bin', offset: 65536 },
          ],
        },
      ],
    });
  });

  it('supports the "no Wi-Fi setup" variant (legacy *_noimprov.json)', () => {
    expect(buildManifest(v43(), { baseUrl: base, improv: false }).new_install_improv_wait_time).toBe(0);
  });

  it('erases by default; without erasing ESP Web Tools has to ask (INS-13)', () => {
    expect(buildManifest(v43(), { baseUrl: base, erase: true }).new_install_prompt_erase).toBe(false);
    expect(buildManifest(v43(), { baseUrl: base, erase: false }).new_install_prompt_erase).toBe(true);
  });

  // WLED reports "WLED" via Improv; an equal name would make ESP Web Tools update without erasing (INS-13)
  it('never uses the bare firmware name that WLED reports', () => {
    expect(buildManifest(v43(), { baseUrl: base }).name).not.toBe('WLED');
    expect(buildManifest(v43({ product_name: null }), { baseUrl: base }).name).toBe('WLED (ESP32)');
  });

  it('sorts parts by offset regardless of their order in build-info.json', () => {
    const shuffled = v43({ parts: [...v43().parts].reverse() });
    expect(buildManifest(shuffled, { baseUrl: base }).builds[0]!.parts.map((p) => p.offset)).toEqual([4096, 32768, 57344, 65536]);
  });

  it('requires a base URL ending with a slash', () => {
    expect(() => buildManifest(v43(), { baseUrl: base.slice(0, -1) })).toThrow();
  });
});
