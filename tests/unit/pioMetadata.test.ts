import { describe, expect, it } from 'vitest';
import { defineText, extractJson, featuresOf, parseDefine, parseEnvMetadata } from '../../src/core/firmware/pioMetadata';

// shape as printed by PlatformIO 6.1.19 for esp32dev_ABCV43_qio (shortened), with git noise in front
const WLED_STDOUT = `git version 2.47.1.windows.1
Initialized empty Git repository in C:/Users/x/.platformio/.cache/tmp/pkg-installing-t7r2evm7/.git/
HEAD is now at bc3af18 separate alloc methods
{"esp32dev_ABCV43_qio": {"build_type": "release", "env_name": "esp32dev_ABCV43_qio",
 "defines": ["PLATFORMIO=60119", "WLED_USE_ETHERNET", "WLED_RELEASE_NAME=\\"ESP32_ETH_audioreactive_ABCV43_qio\\"",
  "WLED_PRODUCT_NAME=\\"ABC! WLED Controller V43\\"", "WLED_REPO=\\"wled-install/WLED\\"", "UM_AUDIOREACTIVE_ENABLE",
  "IDF_VER=\\"4.4.8.240628\\"", "ARDUINO_BOARD=\\"OLIMEX ESP32-PoE\\""],
 "prog_path": "C:\\\\p\\\\.pio\\\\build\\\\esp32dev_ABCV43_qio\\\\firmware.elf",
 "extra": {"flash_images": [
  {"offset": "0x1000", "path": "C:\\\\p\\\\.pio\\\\build\\\\esp32dev_ABCV43_qio\\\\bootloader.bin"},
  {"offset": "0x8000", "path": "C:\\\\p\\\\.pio\\\\build\\\\esp32dev_ABCV43_qio\\\\partitions.bin"},
  {"offset": "0xe000", "path": "C:\\\\pio\\\\packages\\\\framework-arduinoespressif32\\\\tools\\\\partitions\\\\boot_app0.bin"}]}}}`;

// WLED-MM idedata: unquoted release name, no IDF_VER/WLED_REPO, bootloader from the framework
const MM_STDOUT = `{"esp32_4MB_S": {"defines": ["WLED_RELEASE_NAME=esp32_4MB_S", "ARDUINO_BOARD=\\"Espressif ESP32 Dev Module\\""],
 "prog_path": null,
 "extra": {"flash_images": [{"offset": "0x1000", "path": "C:\\\\pio\\\\packages\\\\framework-arduinoespressif32@src-e9b1\\\\tools\\\\sdk\\\\bin\\\\bootloader_dio_80m.bin"}]}}}`;

describe('pio metadata', () => {
  it('finds the JSON after package-manager noise', () => {
    expect(Object.keys(extractJson(WLED_STDOUT) as object)).toEqual(['esp32dev_ABCV43_qio']);
  });

  it('parses quoted, unquoted and valueless defines', () => {
    expect(parseDefine('WLED_RELEASE_NAME="ESP32"')).toEqual(['WLED_RELEASE_NAME', 'ESP32']);
    expect(parseDefine('WLED_RELEASE_NAME=esp32_4MB_S')).toEqual(['WLED_RELEASE_NAME', 'esp32_4MB_S']);
    expect(parseDefine("WLED_PRODUCT_NAME='ABC! V43'")).toEqual(['WLED_PRODUCT_NAME', 'ABC! V43']);
    expect(parseDefine('WLED_USE_ETHERNET')).toEqual(['WLED_USE_ETHERNET', true]);
  });

  it('reads flash images, defines and features of a WLED build', () => {
    const m = parseEnvMetadata(WLED_STDOUT, 'esp32dev_ABCV43_qio');
    expect(m.flashImages.map((i) => i.offset)).toEqual([0x1000, 0x8000, 0xe000]);
    expect(defineText(m.defines, 'WLED_RELEASE_NAME')).toBe('ESP32_ETH_audioreactive_ABCV43_qio');
    expect(defineText(m.defines, 'WLED_PRODUCT_NAME')).toBe('ABC! WLED Controller V43');
    expect(defineText(m.defines, 'IDF_VER')).toBe('4.4.8.240628');
    expect(featuresOf(m)).toEqual(['audioreactive', 'ethernet']);
    expect(m.usermods).toEqual([]);
    expect(m.progPath).toMatch(/firmware\.elf$/);
  });

  it('recognises MultiRelay by the linked usermod, WLED 16 sets no flag for it (V57 MRU 16.1.0)', () => {
    const out = (libs: string[]) =>
      JSON.stringify({ v57: { defines: ['WLED_USE_ETHERNET'], includes: { build: ['O:\\b\\wled00'], compatlib: libs, toolchain: [] } } });
    const mru = parseEnvMetadata(out(['O:\\b\\usermods\\audioreactive', 'O:/b/usermods/multi_relay', 'O:/b/usermods/multi_relay']), 'v57');
    expect(mru.usermods).toEqual(['audioreactive', 'multi_relay']);
    expect(featuresOf(mru)).toEqual(['ethernet', 'multi_relay']); // audioreactive only counts when set up (UM_AUDIOREACTIVE_ENABLE)
    expect(featuresOf(parseEnvMetadata(out([]), 'v57'))).toEqual(['ethernet']);
  });

  it('handles the MoonModules variant with missing flags and a framework bootloader', () => {
    const m = parseEnvMetadata(MM_STDOUT, 'esp32_4MB_S');
    expect(defineText(m.defines, 'WLED_RELEASE_NAME')).toBe('esp32_4MB_S');
    expect(defineText(m.defines, 'IDF_VER')).toBeNull();
    expect(defineText(m.defines, 'WLED_REPO')).toBeNull();
    expect(m.flashImages[0]!.path).toMatch(/bootloader_dio_80m\.bin$/);
  });

  it('reports a missing env clearly', () => {
    expect(() => parseEnvMetadata(WLED_STDOUT, 'other')).toThrow(/Env "other" fehlt/);
  });
});
