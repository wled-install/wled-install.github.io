/**
 * Deploy side of the firmware store: download the package ZIPs of every catalog release, nightly
 * build and release-watcher release (INS-80), check them (INS-62) and unpack them to <out>/<line>/<version>/<release_name>/
 * (nightly: <line>/<version>-<build id>/<release_name>/).
 * Then `build-index --fw <out>` and `COPY_FIRMWARE=1 FIRMWARE_DIR=<out> npm run build`.
 *
 *   npm run fetch-firmware -- --out <ordner> [--from-dir <ordner>]
 *
 * Any invalid package or missing catalog release stops the deploy: the site online stays as it
 * is. A missing nightly release is only reported (the build may not have run yet).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { BuildInfo } from '../src/core/firmware/buildInfo';
import { BUILD_INFO, readPackageZip } from '../src/core/firmware/packageZip';
import { checkTarget, releaseTargets } from '../src/core/releases';
import { DirStore, GhStore, loadData, sha256, summary, type ReleaseStore } from './lib/firmware-store';

const { values } = parseArgs({ options: { out: { type: 'string' }, 'from-dir': { type: 'string' } } });
if (!values.out) {
  console.error('Aufruf: npm run fetch-firmware -- --out <ordner> [--from-dir <ordner>]');
  process.exit(2);
}
const out = resolve(values.out);
if (existsSync(out) && readdirSync(out).length) {
  console.error(`${out} ist nicht leer; bitte einen leeren Ordner angeben.`);
  process.exit(2);
}
const { catalog, nightly } = loadData();
const store: ReleaseStore = values['from-dir'] ? new DirStore(resolve(values['from-dir'])) : new GhStore();
const errors: string[] = [];
const notes: string[] = [];
let count = 0;
const tmp = mkdtempSync(join(tmpdir(), 'wled-fetch-'));

try {
  for (const target of releaseTargets(catalog, nightly, store.tags()).values()) {
    if (store.list(target.tag) === null) {
      (target.kind === 'catalog' ? errors : notes).push(`${target.tag}: Release fehlt in ${store.name}`);
      continue;
    }
    const dl = join(tmp, target.tag);
    store.download(target.tag, dl);
    const valid: { where: string; path: string; info: BuildInfo; files: Map<string, Uint8Array> }[] = [];
    for (const zip of readdirSync(dl).filter((f) => f.endsWith('.zip'))) {
      const where = `${target.tag}/${zip}`;
      const r = readPackageZip(readFileSync(join(dl, zip)), sha256);
      if (!r.ok) {
        errors.push(`${where}: ${r.errors.join('; ')}`);
        continue;
      }
      const t = checkTarget(target, r.info, catalog, nightly);
      if (t.errors.length) {
        errors.push(`${where}: ${t.errors.join('; ')}`);
        continue;
      }
      if (t.obsolete) {
        notes.push(`${where}: übersprungen, ${t.obsolete}`);
        continue;
      }
      valid.push({ where, path: t.path, info: r.info, files: r.files });
    }
    // nightly: an env may have an older asset under another name (renamed release name); the newest wins
    const keep =
      target.kind === 'nightly'
        ? valid.filter((p) => {
            const newer = valid.find((q) => q !== p && q.info.env === p.info.env && (q.info.built_at ?? '') > (p.info.built_at ?? ''));
            if (newer) notes.push(`${p.where}: übersprungen, ersetzt durch ${newer.where} (altes Asset kann gelöscht werden)`);
            return !newer;
          })
        : valid;
    for (const { where, path, files } of keep) {
      const dir = join(out, path);
      if (existsSync(join(dir, BUILD_INFO))) {
        errors.push(`${where}: Ziel ${path} doppelt belegt`);
        continue;
      }
      mkdirSync(dir, { recursive: true });
      for (const [name, data] of files) writeFileSync(join(dir, name), data);
      count++;
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

for (const n of notes) console.log(`  ℹ ${n}`);
if (errors.length) {
  console.error(`✖ ${errors.length} Problem(e), Deploy abgebrochen (die Seite bleibt unverändert):\n  ${errors.join('\n  ')}`);
  summary(
    `### ✖ Firmware-Prüfung fehlgeschlagen\n\nDie Seite bleibt unverändert. Bitte die Pakete korrigieren und den Workflow erneut starten.\n\n${errors.map((e) => `- ${e}`).join('\n')}`,
  );
  process.exit(1);
}
console.log(`${count} Paket(e) aus ${store.name} geprüft und nach ${out} entpackt.`);
summary(`### Firmware\n\n${count} Pakete geprüft.${notes.length ? '\n\n' + notes.map((n) => `- ${n}`).join('\n') : ''}`);
