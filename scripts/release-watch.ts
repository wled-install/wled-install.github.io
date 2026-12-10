/**
 * Release watcher (INS-80): finds new upstream releases and records what was built.
 *
 *   npm run release-watch -- --plan [--from-dir <ordner>] [--upstream <datei.json>]
 *       compares the GitHub releases of every watcher in data/nightly.json ("releases") with the
 *       own releases and prints the missing builds as JSON (matrix of the workflow):
 *       releases=[{"watch":"wled","tag":"v16.0.1","envs":"esp32dev,…"}]
 *   npm run release-watch -- --upload <wächter-id> <tag> <zip-ordner> --envs a,b [--from-dir <ordner>]
 *       uploads the packages into the own release <line>-<version>-stable (upload-firmware, all
 *       checks included), then writes its marker asset (auto-build.json): envs that are online are
 *       skipped by the next plan; every other env of --envs counts one failed attempt and is tried
 *       again the next night, at most MAX_ATTEMPTS (3) times, then only reported.
 *   npm run release-watch -- --mark <wächter-id> <tag> <zip-ordner>   # only the marker (repair)
 *   npm run release-watch -- --reset <wächter-id> <tag> [env…]        # forget failed attempts (all or these envs)
 *
 * --from-dir uses a local folder instead of the own GitHub releases, --upstream a JSON file
 * ({ "<repo>": [{ "tag": "...", "draft": false, "prerelease": false }] }) instead of the GitHub API.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  AUTO_MARKER,
  autoReleaseId,
  MAX_ATTEMPTS,
  planBuilds,
  recordAttempts,
  versionFromTag,
  wantedReleases,
  type AutoMarker,
  type UpstreamRelease,
} from '../src/core/autoRelease';
import { assetName, readPackageZip } from '../src/core/firmware/packageZip';
import { releaseTargets, releaseTitle } from '../src/core/releases';
import { DirStore, GhStore, loadData, ROOT, sha256, summary, type ReleaseStore } from './lib/firmware-store';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    plan: { type: 'boolean', default: false },
    mark: { type: 'boolean', default: false },
    reset: { type: 'boolean', default: false },
    upload: { type: 'boolean', default: false },
    envs: { type: 'string' },
    'from-dir': { type: 'string' },
    upstream: { type: 'string' },
  },
});
const { catalog, nightly } = loadData();
const store: ReleaseStore = values['from-dir'] ? new DirStore(resolve(values['from-dir'])) : new GhStore();

function readMarker(release: string): AutoMarker | null {
  const text = store.readText(release, AUTO_MARKER);
  if (!text) return null;
  try {
    return JSON.parse(text) as AutoMarker;
  } catch {
    return null; // broken marker: build again
  }
}

function upstreamReleases(repo: string): UpstreamRelease[] {
  if (values.upstream) {
    const all = JSON.parse(readFileSync(values.upstream, 'utf8')) as Record<string, UpstreamRelease[]>;
    return all[repo] ?? [];
  }
  const r = spawnSync('gh', ['api', `repos/${repo}/releases`, '--paginate', '--jq', '.[] | {tag: .tag_name, draft, prerelease}'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`Releases von ${repo} nicht lesbar:\n${(r.stderr || r.stdout).trim()}`);
  return r.stdout
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as UpstreamRelease);
}

if (values.plan) {
  const jobs: { watch: string; tag: string; envs: string }[] = [];
  const lines: string[] = [];
  for (const w of nightly.releases) {
    const wanted = wantedReleases(w, upstreamReleases(w.repo));
    const planned = planBuilds(w, wanted, readMarker);
    for (const p of planned) if (p.envs.length) jobs.push({ watch: p.watch, tag: p.tag, envs: p.envs.join(',') });
    const todo = planned.filter((p) => p.envs.length);
    lines.push(
      `${w.id} (${w.repo}, ab ${w.since}): ${wanted.length} Release(s) ${wanted.map((r) => r.tag).join(', ') || '–'}; ` +
        (todo.length ? `zu bauen: ${todo.map((p) => `${p.tag} (${p.envs.length} Env)`).join(', ')}` : 'nichts zu bauen'),
    );
    for (const p of planned)
      if (p.gaveUp.length) {
        const msg = `${p.tag}: nach ${MAX_ATTEMPTS} Fehlversuchen aufgegeben: ${p.gaveUp.join(', ')} (Env prüfen; neu versuchen: npm run release-watch -- --reset ${w.id} ${p.tag})`;
        lines.push(`  ⚠ ${msg}`);
        console.log(`::warning title=Release-Wächter ${w.id}::${msg}`);
      }
  }
  for (const l of lines) console.log(l);
  const out = `releases=${JSON.stringify(jobs)}`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out + '\n');
  console.log(out);
  summary(`### Release-Wächter\n\n${lines.map((l) => `- ${l}`).join('\n')}`);
  process.exit(0);
}

if (values.mark || values.upload) {
  const [watchId, tag, zipDir] = positionals;
  const w = nightly.releases.find((r) => r.id === watchId);
  const version = w && tag ? versionFromTag(w, tag) : null;
  if (!w || !tag || !zipDir || version === null) {
    console.error('Aufruf: npm run release-watch -- --upload|--mark <wächter-id> <tag> <zip-ordner> [--envs a,b]');
    process.exit(2);
  }
  const release = autoReleaseId(w.line, version);
  // envs this run tried to build (from the plan); each one not online afterwards counts as a failed attempt
  const attempted = (values.envs ?? '').split(',').filter(Boolean);
  const dir = resolve(zipDir);
  const zips = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.zip')) : [];
  let uploadFailed = false;
  if (values.upload) {
    if (zips.length === 0) {
      console.error(`✖ Keine Pakete in ${zipDir} (alle Envs fehlgeschlagen?)`);
      uploadFailed = true;
    } else {
      // same checks as every other upload; nothing goes online if one package is wrong
      const args = ['tsx', join(ROOT, 'scripts', 'upload-firmware.ts'), release, dir];
      if (values['from-dir']) args.push('--to-dir', resolve(values['from-dir']));
      const r = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
      uploadFailed = r.status !== 0;
    }
  }
  const online: Record<string, string> = {};
  let commit: string | null = null;
  const assets = store.list(release) ?? [];
  for (const z of zips) {
    const r = readPackageZip(readFileSync(join(dir, z)), sha256);
    if (!r.ok || !r.info.env || r.info.tag !== tag) continue;
    // only what is really online in the release counts as built
    if (!assets.includes(assetName(r.info))) continue;
    online[r.info.env] = assetName(r.info);
    commit = r.info.commit ?? commit;
  }
  const marker = recordAttempts(readMarker(release), w.id, tag, attempted, online, commit);
  if (Object.keys(marker.envs).length === 0 && Object.keys(marker.attempts ?? {}).length === 0) {
    console.error(`✖ Nichts zu markieren (keine Pakete online, keine Envs mit --envs angegeben).`);
    process.exit(1);
  }
  const target = releaseTargets(catalog, nightly, [release]).get(release)!;
  const tmp = mkdtempSync(join(tmpdir(), 'wled-mark-'));
  try {
    const file = join(tmp, AUTO_MARKER);
    writeFileSync(file, JSON.stringify(marker, null, 2) + '\n');
    store.ensureRelease(
      release,
      releaseTitle(target),
      'Firmware-Pakete für wled-install.github.io (ein ZIP pro Paket, siehe README).',
      false,
    );
    store.upload(release, [file]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const failed = Object.entries(marker.attempts ?? {}).map(([e, n]) => `${e} (${n}/${MAX_ATTEMPTS})`);
  console.log(
    `${release}: ${Object.keys(marker.envs).length} Env(s) online` + (failed.length ? `, fehlgeschlagen: ${failed.join(', ')}` : ''),
  );
  process.exit(uploadFailed ? 1 : 0);
}

if (values.reset) {
  const [watchId, tag, ...only] = positionals;
  const w = nightly.releases.find((r) => r.id === watchId);
  const version = w && tag ? versionFromTag(w, tag) : null;
  if (!w || !tag || version === null) {
    console.error('Aufruf: npm run release-watch -- --reset <wächter-id> <tag> [env…]');
    process.exit(2);
  }
  const release = autoReleaseId(w.line, version);
  const m = readMarker(release);
  const attempts = { ...(m?.attempts ?? {}) };
  const cleared = Object.keys(attempts).filter((e) => only.length === 0 || only.includes(e));
  if (!m || cleared.length === 0) {
    console.log(`${release}: keine Fehlversuche${only.length ? ` für ${only.join(', ')}` : ''} gespeichert.`);
    process.exit(0);
  }
  for (const e of cleared) delete attempts[e];
  const tmp = mkdtempSync(join(tmpdir(), 'wled-mark-'));
  try {
    const file = join(tmp, AUTO_MARKER);
    const next: AutoMarker = { watch: m.watch, tag: m.tag, commit: m.commit, envs: m.envs };
    if (Object.keys(attempts).length) next.attempts = attempts;
    writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
    store.upload(release, [file]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`${release}: Fehlversuche gelöscht für ${cleared.join(', ')}; die nächste Nacht baut sie erneut.`);
  process.exit(0);
}

console.error('Aufruf: npm run release-watch -- --plan | --upload <wächter-id> <tag> <zip-ordner> --envs … | --mark … | --reset …');
process.exit(2);
