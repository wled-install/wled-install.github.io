/**
 * Join data/catalog.json, data/nightly.json and the build-info.json of every package into
 * data/firmware-index.json, the single data file the web app reads besides the catalog.
 * Run after packages change (the deploy workflow does it before the build).
 *
 *   npm run build-index -- --fw <firmware root>
 *
 * Fails if a catalog entry has no valid package or a package belongs to nothing (INS-77).
 * Nightly envs without a package are only reported: a failed nightly must not block the site.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { validateCatalog } from '../src/core/catalog';
import { validateBuildInfo } from '../src/core/firmware/buildInfo';
import { mergeCatalog, type FirmwareIndex } from '../src/core/firmwareIndex';
import { autoEntries } from '../src/core/autoRelease';
import { nightlyEntries, validateNightly, type PackageRef } from '../src/core/nightly';

const { values } = parseArgs({ options: { fw: { type: 'string' } } });
const root = join(import.meta.dirname, '..');
const fwRoot = values.fw ?? process.env.FIRMWARE_DIR;
if (!fwRoot || !existsSync(fwRoot)) {
  console.error('--fw <ordner mit den Paketen> fehlt (oder Umgebungsvariable FIRMWARE_DIR)');
  process.exit(2);
}
const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

const cat = validateCatalog(readJson(join(root, 'data', 'catalog.json')));
if (!cat.ok) {
  console.error('data/catalog.json ungültig:\n  ' + cat.errors.join('\n  '));
  process.exit(1);
}
const nightly = validateNightly(readJson(join(root, 'data', 'nightly.json')));
if (!nightly.ok) {
  console.error('data/nightly.json ungültig:\n  ' + nightly.errors.join('\n  '));
  process.exit(1);
}

const errors: string[] = [];
function packagesIn(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...packagesIn(p));
    else if (name === 'build-info.json') out.push(relative(fwRoot!, dir).split(sep).join('/'));
  }
  return out;
}
const packages: PackageRef[] = [];
for (const path of packagesIn(fwRoot)) {
  const v = validateBuildInfo(readJson(join(fwRoot, path, 'build-info.json')));
  if (!v.ok) {
    errors.push(`${path}: build-info.json ungültig: ${v.errors.join('; ')}`);
    continue;
  }
  for (const p of v.value.parts) if (!existsSync(join(fwRoot, path, p.file))) errors.push(`${path}: Datei ${p.file} fehlt`);
  packages.push({ path, info: v.value });
}
const byPath = new Map(packages.map((p) => [p.path, p]));

const n = nightlyEntries(nightly.value, packages, new Set(cat.value.firmwares.map((f) => f.id)));
const a = autoEntries(nightly.value, packages, cat.value);
const index: FirmwareIndex = {
  generated: new Date().toISOString(),
  firmwares: {},
  nightly: { releases: n.releases, firmwares: n.firmwares },
  auto: { releases: a.releases, firmwares: a.firmwares },
};
const merged = validateCatalog(mergeCatalog(cat.value, index));
if (!merged.ok) errors.push(...merged.errors.map((e) => `Katalog mit Nightly- und Release-Einträgen: ${e}`));

const unused = new Set(byPath.keys());
for (const f of [...cat.value.firmwares, ...n.firmwares, ...a.firmwares]) {
  const p = byPath.get(f.id);
  if (!p) {
    if (!errors.some((e) => e.startsWith(`${f.id}:`))) errors.push(`${f.id}: Paket fehlt`);
    continue;
  }
  index.firmwares[f.id] = p.info;
  unused.delete(f.id);
}
for (const extra of unused) errors.push(`${extra}: Paket gehört zu keinem Katalog-, Nightly- oder Release-Eintrag`);
if (errors.length) {
  console.error(`${errors.length} Problem(e):\n  ` + errors.join('\n  '));
  process.exit(1);
}
writeFileSync(join(root, 'data', 'firmware-index.json'), JSON.stringify(index, null, 1) + '\n', 'utf8');
console.log(
  `data/firmware-index.json: ${Object.keys(index.firmwares).length} Firmwares` +
    ` (davon ${n.firmwares.length} Nightly in ${n.releases.length} Releases, ${a.firmwares.length} automatisch aus Releases)`,
);
if (n.missing.length) console.log(`Nightly ohne Paket (nicht angezeigt):\n  ${n.missing.join('\n  ')}`);
