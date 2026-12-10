/**
 * Nightly build of one entry of data/nightly.json (replaces the old nightly_build_*.yaml):
 * clone the branch, add the override envs, build every env with PlatformIO and package it as
 * release asset ZIP. Uploading is a separate step (upload-firmware), so it can be checked first.
 *
 *   npm run nightly-build -- <build-id> [--work <ordner>] [--zip <ordner>] [--source <wled-ordner>] [--dry-run]
 *   npm run nightly-build -- --plan     # list of build ids as JSON (matrix of the workflow)
 *   npm run nightly-build -- --release <wächter-id> --tag <tag> [--envs a,b] [...]   # release build (INS-80)
 *
 * --release builds an upstream release from its tag with the envs of a release watcher in
 * data/nightly.json ("releases"); --envs limits it to the envs the watcher plan found missing.
 *
 * A failed env does not stop the others; its previous asset stays online (INS-62). The run
 * fails only if no env could be built. --source uses an existing checkout instead of cloning.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { autoReleaseId, versionFromTag } from '../src/core/autoRelease';
import { nightlyTag } from '../src/core/nightly';
import { loadData, ROOT, summary } from './lib/firmware-store';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    plan: { type: 'boolean', default: false },
    only: { type: 'string' },
    work: { type: 'string' },
    zip: { type: 'string' },
    source: { type: 'string' },
    release: { type: 'string' },
    tag: { type: 'string' },
    envs: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  },
});
const { nightly } = loadData();

if (values.plan) {
  // workflow_dispatch may restrict the run to one build ("" = all)
  const ids = nightly.builds.map((b) => b.id).filter((id) => !values.only || id === values.only);
  if (ids.length === 0) {
    console.error(`Unbekannter Build "${values.only}". Bekannt: ${nightly.builds.map((b) => b.id).join(', ')}`);
    process.exit(1);
  }
  const line = `builds=${JSON.stringify(ids)}`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line + '\n');
  console.log(line);
  process.exit(0);
}

/** What to build: a nightly build (branch) or a release watcher (tag); same chain for both. */
interface Job {
  id: string;
  repo: string;
  ref: string;
  npm: boolean;
  override: string | null;
  envs: { env: string }[];
  /** GitHub release the assets go to (for the log) */
  target: string;
}

function job(): Job {
  if (values.release) {
    const w = nightly.releases.find((r) => r.id === values.release);
    const version = w && values.tag ? versionFromTag(w, values.tag) : null;
    if (!w || !values.tag || version === null) {
      console.error(
        `Aufruf: npm run nightly-build -- --release <wächter-id> --tag <tag> [--envs a,b]\n` +
          `Wächter: ${nightly.releases.map((r) => `${r.id} (Tag-Muster ${r.tag})`).join(', ') || 'keine'}`,
      );
      process.exit(2);
    }
    const only = values.envs ? new Set(values.envs.split(',').filter(Boolean)) : null;
    const unknown = [...(only ?? [])].filter((e) => !w.envs.some((x) => x.env === e));
    if (unknown.length) {
      console.error(`Env(s) nicht im Wächter "${w.id}": ${unknown.join(', ')}`);
      process.exit(2);
    }
    return {
      id: `${w.id}-${version}`,
      repo: w.repo,
      ref: values.tag,
      npm: w.npm,
      override: w.override,
      envs: w.envs.filter((e) => !only || only.has(e.env)),
      target: autoReleaseId(w.line, version),
    };
  }
  const b = nightly.builds.find((x) => x.id === positionals[0]);
  if (!b) {
    console.error(`Aufruf: npm run nightly-build -- <build-id>\nBekannt: ${nightly.builds.map((x) => x.id).join(', ')}`);
    process.exit(2);
  }
  return { id: b.id, repo: b.repo, ref: b.ref, npm: b.npm, override: b.override, envs: b.envs, target: nightlyTag(b) };
}
const build = job();
const work = resolve(values.work ?? join(ROOT, '.nightly', build.id));
const src = values.source ? resolve(values.source) : join(work, 'src');
const zipDir = resolve(values.zip ?? join(work, 'assets'));
const dry = values['dry-run'];

function run(cmd: string, args: string[], cwd: string): boolean {
  console.log(`$ ${cmd} ${args.join(' ')}${cwd === ROOT ? '' : `   (in ${cwd})`}`);
  if (dry) return true;
  // ESP-IDF 5 tooling refuses to run under Git Bash/MSYS (see docs/03): drop MSYSTEM for children
  const env = { ...process.env };
  delete env.MSYSTEM;
  const r = spawnSync(cmd, args, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' });
  return r.status === 0;
}

console.log(`▶ ${build.id}: ${build.repo}@${build.ref}, ${build.envs.length} Env(s) → Release ${build.target}`);
if (!values.source) {
  if (!dry) rmSync(work, { recursive: true, force: true });
  if (!dry) mkdirSync(work, { recursive: true });
  if (!run('git', ['clone', '--depth', '1', '--branch', build.ref, `https://github.com/${build.repo}.git`, src], ROOT)) {
    console.error('✖ git clone fehlgeschlagen');
    process.exit(1);
  }
}
if (build.override) {
  const target = join(src, 'platformio_override.ini');
  console.log(`$ copy ${build.override} → ${target}`);
  if (!dry) {
    if (existsSync(target)) console.log('  ⚠ platformio_override.ini existiert im Quellbaum und wird ersetzt');
    copyFileSync(join(ROOT, build.override), target);
  }
}
if (build.npm && !run('npm', [existsSync(join(src, 'package-lock.json')) || dry ? 'ci' : 'install'], src)) {
  console.error('✖ npm im Quellbaum fehlgeschlagen');
  process.exit(1);
}

const results: { env: string; ok: boolean; step: string }[] = [];
for (const e of build.envs) {
  console.log(`\n── ${e.env}`);
  // one retry like the old workflows: downloads of toolchains occasionally fail
  const built = run('pio', ['run', '-e', e.env], src) || run('pio', ['run', '-e', e.env], src);
  if (!built) {
    results.push({ env: e.env, ok: false, step: 'pio run' });
    continue;
  }
  const pack = () =>
    run(
      'npx',
      ['tsx', join(ROOT, 'scripts', 'package-firmware.ts'), src, e.env, '--out', join(work, 'packages'), '--zip', zipDir, '--pio', 'pio'],
      ROOT,
    );
  // The first build in a fresh clone creates files (wled00/my_config.h, wled00/html_*.h). That
  // changes the PlatformIO project hash (it includes the source file list), and the next pio call,
  // the metadata query of package-firmware, wipes .pio/build. Build once more and package again;
  // after that the hash is stable (found in the release probe build 2026-11-28, TODO 35).
  let packed = pack();
  if (!packed) {
    console.log(`  ↻ ${e.env}: Paketieren fehlgeschlagen, Env wird einmal neu gebaut`);
    packed = run('pio', ['run', '-e', e.env], src) && pack();
  }
  results.push({ env: e.env, ok: packed, step: packed ? '' : 'package-firmware' });
}

const ok = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
for (const f of failed) console.log(`::warning title=Build ${build.id}::${f.env}: ${f.step} fehlgeschlagen, alte Version bleibt online`);
summary(
  `### ${values.release ? 'Release' : 'Nightly'} ${build.id} (${build.repo}@${build.ref})\n\n| Env | Ergebnis |\n|---|---|\n` +
    results.map((r) => `| ${r.env} | ${r.ok ? '✅' : `✖ ${r.step}`} |`).join('\n'),
);
console.log(`\n${ok} von ${results.length} Env(s) gebaut${dry ? ' (Probelauf)' : ''}; Assets: ${zipDir}`);
process.exit(ok === 0 && !dry ? 1 : 0);
