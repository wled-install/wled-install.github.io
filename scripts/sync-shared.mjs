// Copy src/shared and SHARED_VERSION from the template into this project.
//   npm run sync-shared -- <path to wled-tools-template>
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sharedHash } from './shared-hash.mjs';

const template = resolve(process.argv[2] ?? '../wled-tools-template');
const src = join(template, 'src', 'shared');
if (!existsSync(src)) {
  console.error(`Keine Vorlage unter ${template} gefunden`);
  process.exit(1);
}
if (resolve(src) === resolve('src/shared')) {
  console.error('sync-shared läuft in der Vorlage selbst; dort stattdessen "npm run shared:stamp" verwenden.');
  process.exit(1);
}
const stamp = JSON.parse(readFileSync(join(template, 'SHARED_VERSION'), 'utf8'));
if (sharedHash(src) !== stamp.hash) {
  console.error('In der Vorlage passt src/shared nicht zu SHARED_VERSION. Dort zuerst "npm run shared:stamp" ausführen.');
  process.exit(1);
}
rmSync('src/shared', { recursive: true, force: true });
cpSync(src, 'src/shared', { recursive: true });
writeFileSync('SHARED_VERSION', JSON.stringify(stamp, null, 2) + '\n');
console.log(`src/shared auf Version ${stamp.version} gebracht`);
