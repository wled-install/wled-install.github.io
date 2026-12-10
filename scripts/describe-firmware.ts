/**
 * Create a firmware package for binaries that will not be rebuilt (old versions, INS-76).
 *
 *   npm run describe-firmware -- --part 0x1000=bootloader.bin --part 0x8000=partitions.bin \
 *        --part 0xe000=boot_app0.bin --part 0x10000=WLED_0.15.3_ESP32.bin \
 *        --release-name ESP32 --version 0.15.3 [--product-name …] [--repo wled/WLED] [--built-at 2025-12-14T00:00:00Z] \
 *        [--out <folder>]
 *
 * ESP8266: a single --part 0x0=<file>. Chip, flash data, app offset and IDF version are read from
 * the files; only names, version and date come from the command line.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { describeExisting } from '../src/core/firmware/describe';

const { values } = parseArgs({
  options: {
    part: { type: 'string', multiple: true, default: [] },
    'release-name': { type: 'string' },
    version: { type: 'string' },
    'product-name': { type: 'string' },
    repo: { type: 'string' },
    'built-at': { type: 'string' },
    feature: { type: 'string', multiple: true, default: [] },
    out: { type: 'string' },
  },
});
if (!values['release-name'] || !values.version || values.part!.length === 0) {
  console.error('Pflicht: --part <adresse>=<datei> (mehrfach), --release-name, --version. Siehe Kopf von scripts/describe-firmware.ts');
  process.exit(2);
}
const parts = values.part!.map((p) => {
  const m = /^(0x[0-9a-f]+|\d+)=(.+)$/i.exec(p);
  if (!m) throw new Error(`--part "${p}": Format <adresse>=<datei>, z. B. 0x10000=firmware.bin`);
  const path = resolve(m[2]!);
  return { offset: Number(m[1]), data: new Uint8Array(readFileSync(path)), label: path };
});
// ESP32-family images always come with a partition table; ESP8266 images never do
const platform = parts.some((p) => p.data[0] === 0xaa && p.data[1] === 0x50) ? 'esp32' : 'esp8266';

try {
  const r = describeExisting({
    platform,
    parts,
    meta: {
      release_name: values['release-name'],
      version: values.version,
      product_name: values['product-name'] ?? null,
      repo: values.repo ?? null,
      built_at: values['built-at'] ?? null,
      features: values.feature!,
    },
    sha256: (d) => createHash('sha256').update(d).digest('hex'),
  });
  const dir = resolve(values.out ?? join(import.meta.dirname, '..', '.firmware-out', 'manual'), r.info.version, r.info.release_name);
  mkdirSync(dir, { recursive: true });
  for (const f of r.files) writeFileSync(join(dir, f.name), f.data);
  writeFileSync(join(dir, 'build-info.json'), JSON.stringify(r.info, null, 2) + '\n', 'utf8');
  console.log(`${r.info.chip}, ${r.info.flash.size_mb} MB ${r.info.flash.mode}/${r.info.flash.freq}, IDF ${r.info.idf ?? 'unbekannt'}`);
  for (const p of r.info.parts) console.log(`  0x${p.offset.toString(16).padStart(5, '0')}  ${p.file.padEnd(15)} ${p.size} Bytes`);
  for (const w of r.warnings) console.log(`  ⚠ ${w}`);
  console.log(`→ ${dir}`);
} catch (e) {
  console.error(`✖ ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
