// Shared builders for synthetic firmware images and PlatformIO metadata (unit tests only).
import { createHash } from 'node:crypto';
import type { PackageInput } from '../../src/core/firmware/package';
import type { PioEnvMetadata } from '../../src/core/firmware/pioMetadata';

export const sha256 = (d: Uint8Array) => createHash('sha256').update(d).digest('hex');

export function image(len: number, opts: { mode?: number; size?: number; freq?: number; chipId?: number } = {}): Uint8Array {
  const b = new Uint8Array(len);
  b[0] = 0xe9;
  b[1] = 3;
  b[2] = opts.mode ?? 0;
  b[3] = ((opts.size ?? 2) << 4) | (opts.freq ?? 0xf);
  b[12] = (opts.chipId ?? 0) & 0xff;
  b[13] = (opts.chipId ?? 0) >> 8;
  return b;
}

export function table(appSize: number, endMb = 4): Uint8Array {
  const b = new Uint8Array(0xc00).fill(0xff);
  const v = new DataView(b.buffer);
  const rows: [number, number, number, number][] = [
    [1, 0x02, 0x9000, 0x5000],
    [1, 0x00, 0xe000, 0x2000],
    [0, 0x10, 0x10000, appSize],
    [0, 0x11, 0x10000 + appSize, appSize],
  ];
  const fsStart = 0x10000 + 2 * appSize;
  rows.push([1, 0x82, fsStart, endMb * 0x100000 - fsStart]);
  rows.forEach(([t, s, o, size], i) => {
    const p = i * 32;
    b.fill(0, p, p + 32);
    b[p] = 0xaa;
    b[p + 1] = 0x50;
    b[p + 2] = t;
    b[p + 3] = s;
    v.setUint32(p + 4, o, true);
    v.setUint32(p + 8, size, true);
  });
  return b;
}

export const BL = 'C:/p/.pio/build/env/bootloader.bin';
export const PT = 'C:/p/.pio/build/env/partitions.bin';
export const BA = 'C:/pio/framework/tools/partitions/boot_app0.bin';

export function meta(defines: [string, string | true][], images: [number, string][]): PioEnvMetadata {
  return {
    env: 'esp32dev_ABCV43_qio',
    defines: new Map(defines),
    flashImages: images.map(([offset, path]) => ({ offset, path })),
    usermods: [],
    progPath: null,
  };
}

export const V43_DEFINES: [string, string | true][] = [
  ['ARDUINO_ARCH_ESP32', true],
  ['WLED_RELEASE_NAME', 'ESP32_ETH_audioreactive_ABCV43_qio'],
  ['WLED_PRODUCT_NAME', 'ABC! WLED Controller V43'],
  ['WLED_REPO', 'wled-install/WLED'],
  ['IDF_VER', '4.4.8.240628'],
  ['WLED_USE_ETHERNET', true],
  ['UM_AUDIOREACTIVE_ENABLE', true],
];

export function v43Input(over: Partial<PackageInput> = {}): PackageInput {
  return {
    metadata: meta(V43_DEFINES, [
      [0x1000, BL],
      [0x8000, PT],
      [0xe000, BA],
    ]),
    app: image(1_300_000),
    images: new Map([
      [BL, image(17_000)],
      [PT, table(0x180000)],
      [BA, new Uint8Array(8192).fill(0xff)],
    ]),
    version: '16.0.1',
    builtAt: '2026-07-11T09:48:00.000Z',
    sha256,
    ...over,
  };
}
