import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { assemblePackage } from '../../src/core/firmware/package';
import { assetName, BUILD_INFO, checkPackage, readPackageZip, zipPackage } from '../../src/core/firmware/packageZip';
import { image, sha256, v43Input } from './fixtures';

function v43() {
  const r = assemblePackage(v43Input());
  return { info: r.info, files: new Map(r.files.map((f) => [f.name, f.data])) };
}

function errorsOf(r: ReturnType<typeof checkPackage>): string {
  expect(r.ok).toBe(false);
  return r.ok ? '' : r.errors.join('\n');
}

describe('package ZIP (release asset)', () => {
  it('round-trips a package and names the asset after the release name', () => {
    const { info, files } = v43();
    const zip = zipPackage(info, files);
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(['boot_app0.bin', 'bootloader.bin', BUILD_INFO, 'firmware.bin', 'partitions.bin']);
    const r = readPackageZip(zip, sha256);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.info).toEqual(info);
    expect(assetName(info)).toBe('ESP32_ETH_audioreactive_ABCV43_qio.zip');
  });

  it('accepts a ZIP of a folder (one top-level directory)', () => {
    const { info, files } = v43();
    const flat = unzipSync(zipPackage(info, files));
    const nested = zipSync(Object.fromEntries(Object.entries(flat).map(([k, v]) => [`my-build/${k}`, v])));
    expect(readPackageZip(nested, sha256).ok).toBe(true);
  });

  it('rejects broken ZIPs and sub-folders', () => {
    expect(errorsOf(readPackageZip(strToU8('not a zip'), sha256))).toMatch(/keine gültige ZIP-Datei/);
    const { info, files } = v43();
    const flat = unzipSync(zipPackage(info, files));
    const deep = zipSync({ ...flat, 'x/y/z.bin': new Uint8Array(1) });
    expect(errorsOf(readPackageZip(deep, sha256))).toMatch(/Unterordner/);
  });
});

describe('checkPackage (INS-62)', () => {
  it('requires build-info.json and a valid schema', () => {
    const { files } = v43();
    const missing = new Map(files);
    missing.delete(BUILD_INFO);
    expect(errorsOf(checkPackage(missing, sha256))).toMatch(/build-info.json fehlt/);
    expect(errorsOf(checkPackage(new Map([[BUILD_INFO, strToU8('{')]]), sha256))).toMatch(/kein gültiges JSON/);
    expect(errorsOf(checkPackage(new Map([[BUILD_INFO, strToU8('{"schema":1}')]]), sha256))).toMatch(/build-info.json: /);
  });

  const withInfo = (files: Map<string, Uint8Array>, info: unknown) =>
    new Map([...files, [BUILD_INFO, strToU8(JSON.stringify(info))] as [string, Uint8Array]]);

  it('reports missing, empty, truncated and swapped parts', () => {
    const { info, files } = v43();
    const f = withInfo(files, info);
    const missing = new Map(f);
    missing.delete('partitions.bin');
    expect(errorsOf(checkPackage(missing, sha256))).toMatch(/partitions.bin fehlt/);
    expect(errorsOf(checkPackage(new Map(f).set('firmware.bin', new Uint8Array()), sha256))).toMatch(/firmware.bin ist leer/);
    const cut = f.get('firmware.bin')!.subarray(0, 1000);
    expect(errorsOf(checkPackage(new Map(f).set('firmware.bin', cut), sha256))).toMatch(/abgeschnitten/);
    const swapped = image(f.get('firmware.bin')!.length);
    swapped[100] = 1;
    expect(errorsOf(checkPackage(new Map(f).set('firmware.bin', swapped), sha256))).toMatch(/Prüfsumme/);
  });

  it('rejects unknown files', () => {
    const { info, files } = v43();
    expect(errorsOf(checkPackage(withInfo(files, info).set('readme.txt', strToU8('hi')), sha256))).toMatch(/unbekannte Datei.*readme.txt/);
  });

  it('rejects a chip that does not match the images', () => {
    const { info, files } = v43();
    expect(errorsOf(checkPackage(withInfo(files, { ...info, chip: 'ESP32-S2' }), sha256))).toMatch(
      /Firmware ist für ESP32, build-info.json nennt ESP32-S2/,
    );
  });

  it('accepts the package itself without warnings', () => {
    const { info, files } = v43();
    const r = checkPackage(withInfo(files, info), sha256);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.warnings).toEqual([]);
  });
});
