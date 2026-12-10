import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildManifest, describeExisting, type DescribeInput } from '../../src/core/firmware';

const sha256 = (d: Uint8Array) => createHash('sha256').update(d).digest('hex');

function image(len: number, o: { mode?: number; size?: number; freq?: number; chipId?: number; idf?: string } = {}): Uint8Array {
  const b = new Uint8Array(len);
  b.set([0xe9, 3, o.mode ?? 2, ((o.size ?? 2) << 4) | (o.freq ?? 0xf)]);
  b[12] = o.chipId ?? 0;
  if (o.idf) {
    new DataView(b.buffer).setUint32(0x20, 0xabcd5432, true);
    b.set(new TextEncoder().encode(o.idf), 0x20 + 112);
  }
  return b;
}

function table(slot: number): Uint8Array {
  const b = new Uint8Array(0xc00).fill(0xff);
  const v = new DataView(b.buffer);
  [
    [0, 0x10, 0x10000, slot],
    [0, 0x11, 0x10000 + slot, slot],
  ].forEach(([t, s, off, size], i) => {
    const p = i * 32;
    b.fill(0, p, p + 32);
    b.set([0xaa, 0x50, t!, s!], p);
    v.setUint32(p + 4, off!, true);
    v.setUint32(p + 8, size!, true);
  });
  return b;
}

function legacyEsp32(over: Partial<DescribeInput> = {}): DescribeInput {
  return {
    platform: 'esp32',
    expectedChip: 'ESP32',
    parts: [
      { offset: 0x1000, data: image(17000, { mode: 3, freq: 0 }), label: '/suppl_dir/bootloader_dout_40m_v2022.bin' },
      { offset: 0x8000, data: table(0x180000), label: '/suppl_dir/partitions_v2022.bin' },
      { offset: 0xe000, data: new Uint8Array(8192).fill(0xff), label: '/suppl_dir/boot_app0_v2022.bin' },
      { offset: 0x10000, data: image(1_400_000, { idf: 'v4.4.4' }), label: '/bin_dir/1_Standard_version/0.15.3/WLED_0.15.3_ESP32.bin' },
    ],
    meta: { release_name: 'WLED_0.15.3_ESP32', version: '0.15.3' },
    sha256,
    ...over,
  };
}

describe('describeExisting (old binaries)', () => {
  it('describes a legacy ESP32 manifest and keeps exactly the same bytes and offsets', () => {
    const input = legacyEsp32();
    const r = describeExisting(input);
    expect(r.info).toMatchObject({ source: 'manual', env: null, built_at: null, chip: 'ESP32', idf: 'v4.4.4', app_offset: 0x10000 });
    const m = buildManifest(r.info, { baseUrl: 'https://x.invalid/p/' });
    const bySha = new Map(r.info.parts.map((p) => ['https://x.invalid/p/' + p.file, p.sha256]));
    expect(m.builds[0]!.parts.map((p) => [p.offset, bySha.get(p.path)])).toEqual(input.parts.map((p) => [p.offset, sha256(p.data)]));
  });

  it('reports mismatches between legacy bootloader and firmware as hints, not errors', () => {
    const r = describeExisting(legacyEsp32());
    expect(r.warnings.join('\n')).toMatch(/Flash-Modus: Bootloader dout, Firmware dio/);
    expect(r.warnings.join('\n')).toMatch(/Flash-Frequenz: Bootloader 40m, Firmware 80m/);
  });

  it('fails when the firmware is larger than the app slot (WLED_0.15.3_ESP32_WROVER case)', () => {
    const input = legacyEsp32();
    input.parts[3] = { ...input.parts[3]!, data: image(1_573_552) };
    expect(() => describeExisting(input)).toThrow(/passt nicht in den App-Bereich/);
  });

  it('fails when the manifest claims another chip', () => {
    expect(() => describeExisting(legacyEsp32({ expectedChip: 'ESP32-S3' }))).toThrow(/Manifest nennt ESP32-S3/);
  });

  it('fails when the firmware is not where the partition table starts the app', () => {
    const input = legacyEsp32();
    input.parts[3] = { ...input.parts[3]!, offset: 0x20000 };
    expect(() => describeExisting(input)).toThrow(/startet die App bei 0x10000/);
  });

  it('describes an ESP8266 binary', () => {
    const b = new Uint8Array(600_000);
    b.set([0xe9, 1, 3, (4 << 4) | 0]);
    const r = describeExisting({
      platform: 'esp8266',
      parts: [{ offset: 0, data: b, label: 'x' }],
      meta: { release_name: 'ESP8266', version: '0.15.3' },
      sha256,
    });
    expect(r.info).toMatchObject({ chip: 'ESP8266', flash: { size_mb: 4, mode: 'dout' }, parts: [{ role: 'app', offset: 0 }] });
  });
});
