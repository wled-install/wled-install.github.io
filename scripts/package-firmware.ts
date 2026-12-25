/**
 * Create firmware packages from an existing PlatformIO build (INS-73, INS-79).
 *
 *   npm run package-firmware -- <wled-folder> <env> [<env> …] [--out <folder>] [--zip <folder>] [--pio <pio.exe>]
 *
 * --zip additionally writes each package as release asset <zip-folder>/<release_name>.zip,
 * ready for `npm run upload-firmware` or for dragging into a GitHub release (INS-61).
 * Run `pio run -e <env>` first. The WLED folder is only read; packages are written to
 * --out (default: .firmware-out/ in this repo) as <out>/<version>/<release_name>/.
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { assemblePackage, githubRepo, PackageError } from '../src/core/firmware/package';
import { assetName, zipPackage } from '../src/core/firmware/packageZip';
import { parseEnvMetadata } from '../src/core/firmware/pioMetadata';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, zip: { type: 'string' }, pio: { type: 'string' } },
});
const [wledDirArg, ...envs] = positionals;
if (!wledDirArg || envs.length === 0) {
  console.error('Aufruf: npm run package-firmware -- <wled-ordner> <env> [<env> …] [--out <ordner>] [--zip <ordner>] [--pio <pio.exe>]');
  process.exit(2);
}
const wledDir = resolve(wledDirArg);
const outRoot = resolve(values.out ?? join(import.meta.dirname, '..', '.firmware-out'));
const defaultPio = join(homedir(), '.platformio', 'penv', process.platform === 'win32' ? 'Scripts/pio.exe' : 'bin/pio');
const pio = values.pio ?? (existsSync(defaultPio) ? defaultPio : 'pio');

const sha256 = (d: Uint8Array) => createHash('sha256').update(d).digest('hex');

function wledVersion(): string {
  const v = (JSON.parse(readFileSync(join(wledDir, 'package.json'), 'utf8')) as { version?: string }).version;
  if (!v) throw new PackageError(`Keine "version" in ${join(wledDir, 'package.json')}`);
  return v;
}

function gitInfo(): { repo: string | null; branch: string | null; tag: string | null; commit: string | null } {
  if (!existsSync(join(wledDir, '.git'))) return { repo: null, branch: null, tag: null, commit: null };
  const git = (...a: string[]) => {
    try {
      return execFileSync('git', a, { cwd: wledDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
    } catch {
      return null;
    }
  };
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  // release builds check out a tag (detached HEAD): record it, the release watcher matches on it (INS-80)
  const tag = git('describe', '--tags', '--exact-match', 'HEAD');
  const repo = githubRepo(git('remote', 'get-url', 'origin'));
  return { repo, branch: branch === 'HEAD' ? null : branch, tag, commit: git('rev-parse', 'HEAD') };
}

let failed = 0;
const version = wledVersion();
const git = gitInfo();

for (const env of envs) {
  console.log(`\n▶ ${env}`);
  try {
    // ESP-IDF 5 tooling (e.g. the P4 fork) refuses to run under Git Bash/MSYS: drop MSYSTEM for the child process
    const childEnv = { ...process.env };
    delete childEnv.MSYSTEM;
    const r = spawnSync(pio, ['project', 'metadata', '-e', env, '--json-output'], {
      cwd: wledDir,
      env: childEnv,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0)
      throw new PackageError(`"pio project metadata" fehlgeschlagen (Exit ${r.status}):\n${(r.stderr || r.stdout).slice(-1500)}`);
    const metadata = parseEnvMetadata(r.stdout, env);

    const buildDir = metadata.progPath ? dirname(metadata.progPath) : join(wledDir, '.pio', 'build', env);
    const appPath = join(buildDir, 'firmware.bin');
    if (!existsSync(appPath)) throw new PackageError(`${appPath} fehlt – zuerst "pio run -e ${env}" ausführen`);
    const images = new Map<string, Uint8Array>();
    for (const img of metadata.flashImages) {
      if (!existsSync(img.path)) throw new PackageError(`Flash-Image fehlt: ${img.path} – Build vollständig?`);
      images.set(img.path, readFileSync(img.path));
    }

    const { info, files, warnings } = assemblePackage({
      metadata,
      app: readFileSync(appPath),
      images,
      version,
      builtAt: statSync(appPath).mtime.toISOString(),
      git,
      sha256,
    });

    const dir = join(outRoot, info.version, info.release_name);
    mkdirSync(dir, { recursive: true });
    for (const f of files) writeFileSync(join(dir, f.name), f.data);
    writeFileSync(join(dir, 'build-info.json'), JSON.stringify(info, null, 2) + '\n', 'utf8');
    if (values.zip) {
      const zipDir = resolve(values.zip);
      mkdirSync(zipDir, { recursive: true });
      writeFileSync(join(zipDir, assetName(info)), zipPackage(info, new Map(files.map((f) => [f.name, f.data]))));
    }

    console.log(
      `  ${info.chip}, ${info.flash.size_mb} MB ${info.flash.mode}/${info.flash.freq}` +
        (info.flash.min_mb ? `, Partitionen ${info.flash.min_mb} MB` : ''),
    );
    for (const p of info.parts) console.log(`  0x${p.offset.toString(16).padStart(5, '0')}  ${p.file.padEnd(15)} ${p.size} Bytes`);
    for (const w of warnings) console.log(`  ⚠ ${w}`);
    console.log(`  → ${dir}`);
  } catch (e) {
    failed++;
    console.error(`  ✖ ${e instanceof Error ? e.message : String(e)}`);
  }
}
console.log(failed ? `\n${failed} von ${envs.length} Env(s) fehlgeschlagen.` : `\nFertig: ${envs.length} Paket(e).`);
process.exit(failed ? 1 : 0);
