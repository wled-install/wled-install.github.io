/**
 * Upload firmware packages as release assets (INS-60–62, proposal B). Every package is checked
 * first; if one fails, nothing is uploaded and the version online stays as it is.
 *
 *   npm run upload-firmware -- <release-id> <paket…> [--deploy] [--prune] [--dry-run] [--to-dir <ordner>]
 *   npm run upload-firmware -- --all <firmware-root> [--dry-run] [--to-dir <ordner>]
 *
 * <paket> is a package folder (with build-info.json), an asset ZIP, or a folder of ZIPs.
 * <release-id> is a release id from data/catalog.json (e.g. wled-16.0.1-stable) or
 * `<build>-nightly` from data/nightly.json. --all uploads every package below a firmware root
 * into its release (initial upload of the migrated packages). --deploy starts the deploy
 * workflow afterwards, --prune deletes assets of the release that were not uploaded now.
 * --to-dir writes into a local folder instead of GitHub (dry run of the whole chain).
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { assetName, BUILD_INFO, checkPackage, readPackageZip, zipPackage, type PackageCheck } from '../src/core/firmware/packageZip';
import { autoEntries } from '../src/core/autoRelease';
import { nightlyEntries, type PackageRef } from '../src/core/nightly';
import { checkTarget, isPrerelease, releaseTargets, releaseTitle, type ReleaseTarget } from '../src/core/releases';
import { validateBuildInfo } from '../src/core/firmware/buildInfo';
import { DirStore, GhStore, loadData, readPackageDir, sha256, type ReleaseStore } from './lib/firmware-store';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    all: { type: 'string' },
    deploy: { type: 'boolean', default: false },
    prune: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    'to-dir': { type: 'string' },
  },
});

const { catalog, nightly } = loadData();
const targets = releaseTargets(catalog, nightly, positionals.slice(0, 1));
const store: ReleaseStore = values['to-dir'] ? new DirStore(resolve(values['to-dir'])) : new GhStore();

interface Item {
  source: string;
  check: PackageCheck;
}

/** Inputs → checked packages. */
function collect(inputs: string[]): Item[] {
  const items: Item[] = [];
  for (const input of inputs) {
    const p = resolve(input);
    if (!existsSync(p)) {
      items.push({ source: input, check: { ok: false, errors: ['nicht gefunden'] } });
    } else if (statSync(p).isDirectory() && existsSync(join(p, BUILD_INFO))) {
      items.push({ source: input, check: checkPackage(readPackageDir(p), sha256) });
    } else if (statSync(p).isDirectory()) {
      const zips = readdirSync(p).filter((f) => f.endsWith('.zip'));
      if (zips.length === 0)
        items.push({ source: input, check: { ok: false, errors: ['weder build-info.json noch ZIP-Dateien im Ordner'] } });
      for (const z of zips) items.push({ source: join(input, z), check: readPackageZip(readFileSync(join(p, z)), sha256) });
    } else {
      items.push({ source: input, check: readPackageZip(readFileSync(p), sha256) });
    }
  }
  return items;
}

/** Check packages against the release; returns problems (empty = ok). */
function validate(target: ReleaseTarget, items: Item[]): string[] {
  const problems: string[] = [];
  const names = new Map<string, string>();
  for (const it of items) {
    if (!it.check.ok) {
      problems.push(`${it.source}:\n    ${it.check.errors.join('\n    ')}`);
      continue;
    }
    const t = checkTarget(target, it.check.info, catalog, nightly);
    if (t.errors.length) problems.push(`${it.source}:\n    ${t.errors.join('\n    ')}`);
    if (t.obsolete) problems.push(`${it.source}: ${t.obsolete}`);
    const name = assetName(it.check.info);
    if (names.has(name)) problems.push(`${it.source}: gleicher Asset-Name ${name} wie ${names.get(name)}`);
    names.set(name, it.source);
    for (const w of it.check.warnings) console.log(`  ⚠ ${it.source}: ${w}`);
  }
  return problems;
}

function upload(target: ReleaseTarget, items: Item[]): void {
  const tmp = mkdtempSync(join(tmpdir(), 'wled-upload-'));
  try {
    const files: string[] = [];
    for (const it of items) {
      if (!it.check.ok) continue;
      const file = join(tmp, assetName(it.check.info));
      writeFileSync(file, zipPackage(it.check.info, it.check.files));
      files.push(file);
    }
    const names = new Set(files.map((f) => f.slice(tmp.length + 1)));
    console.log(
      `→ ${target.tag}: ${files.length} Paket(e) nach ${store.name}${values['dry-run'] ? ' (Probelauf, nichts hochgeladen)' : ''}`,
    );
    for (const n of names) console.log(`    ${n}`);
    const stale = (store.list(target.tag) ?? []).filter((n) => n.endsWith('.zip') && !names.has(n));
    if (values['dry-run']) return;
    store.ensureRelease(
      target.tag,
      releaseTitle(target),
      'Firmware-Pakete für wled-install.github.io (ein ZIP pro Paket, siehe README). Nach Änderungen: Actions → Deploy → Run workflow.',
      isPrerelease(target),
    );
    store.upload(target.tag, files);
    if (values.prune) for (const n of stale) store.deleteAsset(target.tag, n);
    else if (stale.length) console.log(`    weitere Assets bleiben unverändert: ${stale.join(', ')}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** --all: group the packages below a firmware root by release, like build-index does. */
function groupAll(fwRoot: string): Map<string, string[]> {
  const refs: PackageRef[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === BUILD_INFO) {
        const v = validateBuildInfo(JSON.parse(readFileSync(p, 'utf8')));
        if (v.ok) refs.push({ path: dir.slice(fwRoot.length + 1).replaceAll('\\', '/'), info: v.value });
      }
    }
  };
  walk(fwRoot);
  const groups = new Map<string, string[]>();
  const add = (tag: string, path: string) => groups.set(tag, [...(groups.get(tag) ?? []), join(fwRoot, path)]);
  for (const f of catalog.firmwares) if (refs.some((r) => r.path === f.id)) add(f.release, f.id);
  for (const f of nightlyEntries(nightly, refs).firmwares) add(f.release, f.id);
  for (const f of autoEntries(nightly, refs, catalog).firmwares) add(f.release, f.id);
  return groups;
}

let jobs: [string, string[]][];
if (values.all) {
  jobs = [...groupAll(resolve(values.all))];
  for (const [tag] of jobs) if (!targets.has(tag)) for (const [k, v] of releaseTargets(catalog, nightly, [tag])) targets.set(k, v);
} else {
  const [tag, ...inputs] = positionals;
  if (!tag || inputs.length === 0) {
    console.error('Aufruf: npm run upload-firmware -- <release-id> <paket…> [--deploy] [--prune] [--dry-run] [--to-dir <ordner>]');
    console.error('Release-IDs: ' + [...targets.keys()].join(', '));
    process.exit(2);
  }
  jobs = [[tag, inputs]];
}

let failed = false;
const checked: [ReleaseTarget, Item[]][] = [];
for (const [tag, inputs] of jobs) {
  const target = targets.get(tag);
  if (!target) {
    console.error(`✖ Unbekanntes Release "${tag}". Bekannt: ${[...targets.keys()].join(', ')}`);
    failed = true;
    continue;
  }
  const items = collect(inputs);
  const problems = validate(target, items);
  if (problems.length) {
    failed = true;
    console.error(`✖ ${tag}: ${problems.length} Problem(e), nichts hochgeladen:\n  ${problems.join('\n  ')}`);
  } else checked.push([target, items]);
}
if (failed) {
  console.error('\nAbgebrochen: kein Release wurde verändert.');
  process.exit(1);
}
for (const [target, items] of checked) upload(target, items);
if (values.deploy && !values['dry-run']) {
  if (store instanceof GhStore) {
    store.triggerDeploy();
    console.log('Deploy-Workflow gestartet (Actions → Deploy).');
  } else console.log('--deploy wird bei --to-dir ignoriert.');
}
console.log(`\nFertig: ${checked.reduce((n, [, i]) => n + i.length, 0)} Paket(e) in ${checked.length} Release(s).`);
