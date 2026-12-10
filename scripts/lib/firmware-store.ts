/**
 * Helpers shared by upload-firmware, fetch-firmware and nightly-build: data files, package
 * folders, and the release store (GitHub releases via the gh CLI, or a local folder for dry runs).
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { validateCatalog, type Catalog } from '../../src/core/catalog';
import { validateNightly, type NightlyConfig } from '../../src/core/nightly';

export const ROOT = join(import.meta.dirname, '..', '..');
export const sha256 = (d: Uint8Array) => createHash('sha256').update(d).digest('hex');

export function loadData(): { catalog: Catalog; nightly: NightlyConfig } {
  const cat = validateCatalog(JSON.parse(readFileSync(join(ROOT, 'data', 'catalog.json'), 'utf8')));
  if (!cat.ok) throw new Error('data/catalog.json ungültig:\n  ' + cat.errors.join('\n  '));
  const n = validateNightly(JSON.parse(readFileSync(join(ROOT, 'data', 'nightly.json'), 'utf8')));
  if (!n.ok) throw new Error('data/nightly.json ungültig:\n  ' + n.errors.join('\n  '));
  return { catalog: cat.value, nightly: n.value };
}

/** All files of a package folder (flat). */
export function readPackageDir(dir: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isFile()) files.set(name, readFileSync(p));
  }
  return files;
}

/** Markdown for the job summary of a GitHub Actions run (ignored locally). */
export function summary(md: string): void {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
}

export interface ReleaseStore {
  readonly name: string;
  /** asset names of a release, or null if the release does not exist */
  list(tag: string): string[] | null;
  /** download all ZIP assets of a release into dir */
  download(tag: string, dir: string): void;
  ensureRelease(tag: string, title: string, notes: string, prerelease: boolean): void;
  /** upload files, replacing assets with the same name */
  upload(tag: string, files: string[]): void;
  deleteAsset(tag: string, name: string): void;
  /** tags of all releases of the store */
  tags(): string[];
  /** content of one (small, text) asset, or null if the release or the asset does not exist */
  readText(tag: string, name: string): string | null;
}

/** Local folder <root>/<tag>/*.zip: same behaviour as GitHub, for tests and dry runs. */
export class DirStore implements ReleaseStore {
  readonly name: string;
  constructor(private readonly root: string) {
    this.name = `Ordner ${root}`;
  }
  list(tag: string) {
    const d = join(this.root, tag);
    return existsSync(d) ? readdirSync(d) : null;
  }
  download(tag: string, dir: string) {
    mkdirSync(dir, { recursive: true });
    for (const f of this.list(tag) ?? []) if (f.endsWith('.zip')) copyFileSync(join(this.root, tag, f), join(dir, f));
  }
  ensureRelease(tag: string) {
    mkdirSync(join(this.root, tag), { recursive: true });
  }
  upload(tag: string, files: string[]) {
    for (const f of files) copyFileSync(f, join(this.root, tag, basename(f)));
  }
  deleteAsset(tag: string, name: string) {
    rmSync(join(this.root, tag, name));
  }
  tags() {
    return existsSync(this.root) ? readdirSync(this.root).filter((d) => statSync(join(this.root, d)).isDirectory()) : [];
  }
  readText(tag: string, name: string) {
    const p = join(this.root, tag, name);
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  }
}

/** GitHub releases of the current repository (or GH_REPO) via the gh CLI; needs GH_TOKEN in CI. */
export class GhStore implements ReleaseStore {
  readonly name = `GitHub-Releases (${process.env.GH_REPO ?? 'aktuelles Repo'})`;
  private gh(args: string[], allowFail = false): { ok: boolean; out: string } {
    const r = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.error) throw new Error(`gh nicht gefunden (GitHub CLI installieren und "gh auth login"): ${r.error.message}`);
    const ok = r.status === 0;
    if (!ok && !allowFail) throw new Error(`gh ${args.slice(0, 3).join(' ')} … fehlgeschlagen:\n${(r.stderr || r.stdout).trim()}`);
    return { ok, out: (r.stdout ?? '').trim() };
  }
  list(tag: string) {
    const r = this.gh(['release', 'view', tag, '--json', 'assets', '--jq', '.assets[].name'], true);
    return r.ok ? r.out.split('\n').filter(Boolean) : null;
  }
  download(tag: string, dir: string) {
    mkdirSync(dir, { recursive: true });
    if ((this.list(tag) ?? []).some((n) => n.endsWith('.zip')))
      this.gh(['release', 'download', tag, '--pattern', '*.zip', '--dir', dir, '--clobber']);
  }
  ensureRelease(tag: string, title: string, notes: string, prerelease: boolean) {
    if (this.list(tag) !== null) return;
    this.gh(['release', 'create', tag, '--title', title, '--notes', notes, ...(prerelease ? ['--prerelease'] : [])]);
  }
  upload(tag: string, files: string[]) {
    if (files.length) this.gh(['release', 'upload', tag, ...files, '--clobber']);
  }
  deleteAsset(tag: string, name: string) {
    this.gh(['release', 'delete-asset', tag, name, '--yes']);
  }
  triggerDeploy() {
    this.gh(['workflow', 'run', 'deploy.yml']);
  }
  tags() {
    return this.gh(['release', 'list', '--limit', '1000', '--json', 'tagName', '--jq', '.[].tagName']).out.split('\n').filter(Boolean);
  }
  readText(tag: string, name: string) {
    if (!(this.list(tag) ?? []).includes(name)) return null;
    return this.gh(['release', 'download', tag, '--pattern', name, '--output', '-']).out;
  }
}
