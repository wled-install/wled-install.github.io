/**
 * Placeholder firmware for CI (TODO 21): PR runs have no firmware packages (they live in GitHub
 * releases, not in Git). This writes a tiny text file for every part listed in
 * data/firmware-index.json at the path the site requests, so E2E can check that generated
 * manifests point to served files. The contents are NOT firmware; never deploy this folder.
 *
 *   npm run stub-firmware -- [--out .firmware-out/stub]
 *   FIRMWARE_DIR=.firmware-out/stub npm run e2e
 */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import index from '../data/firmware-index.json' with { type: 'json' };

const MARKER = '.stub-firmware';
const { values } = parseArgs({ options: { out: { type: 'string', default: '.firmware-out/stub' } } });
const out = resolve(values.out);

if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, MARKER))) {
  console.error(`✖ ${out} ist nicht leer und kein Platzhalter-Ordner; abgebrochen`);
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, MARKER), 'placeholder files for CI, not firmware\n');

let n = 0;
for (const [id, fw] of Object.entries(index.firmwares)) {
  for (const p of fw.parts) {
    const file = join(out, id, p.file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `stub ${id}/${p.file}\n`);
    n++;
  }
}
console.log(`${n} Platzhalter für ${Object.keys(index.firmwares).length} Firmwares in ${out}`);
