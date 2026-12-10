/**
 * One-time migration of the firmware currently offered on wled-install.github.io (INS-76).
 *
 *   npm run migrate-legacy -- --ref-repo <path to Wled-Install clone> [--out <folder>] [--write-draft]
 *
 * Reads the deployed site (branch gh-pages) of the reference clone via git (read only):
 * index.html (88 options), their manifests and the referenced binaries. For every option it
 *  1. describes the binaries with describeExisting() (technical data from the files),
 *  2. takes line/version/channel/board from data/legacy-map.json (reviewed by the owner),
 *  3. checks parity: the manifest generated from build-info.json must flash exactly the same
 *     bytes at the same offsets as the legacy manifest (and the *_noimprov variant),
 *  4. writes the package to --out and a report to docs (text only, no binaries in git).
 * --write-draft creates data/legacy-map.json from the option labels if it does not exist yet.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildManifest, describeExisting, type Chip, type EspWebToolsManifest } from '../src/core/firmware';

const { values } = parseArgs({
  options: {
    'ref-repo': { type: 'string' },
    ref: { type: 'string', default: 'origin/gh-pages' },
    out: { type: 'string' },
    report: { type: 'string' },
    'write-draft': { type: 'boolean', default: false },
  },
});
const repo = resolve(values['ref-repo'] ?? join(import.meta.dirname, '..', '..', '..', 'Wled-Install'));
const ref = values.ref!;
const root = join(import.meta.dirname, '..');
const outRoot = resolve(values.out ?? join(root, '.firmware-out', 'legacy'));
const mapPath = join(root, 'data', 'legacy-map.json');
const reportPath = resolve(values.report ?? join(root, '..', '..', 'docs', 'migration', 'legacy-report.md'));

const sha256 = (d: Uint8Array) => createHash('sha256').update(d).digest('hex');
const blobCache = new Map<string, Buffer>();
function blob(path: string): Buffer {
  const p = path.replace(/^\//, '');
  let b = blobCache.get(p);
  if (!b) {
    b = execFileSync('git', ['show', `${ref}:${p}`], { cwd: repo, maxBuffer: 64 * 1024 * 1024 });
    blobCache.set(p, b);
  }
  return b;
}
const text = (path: string) => blob(path).toString('utf8');

// ---------- legacy option list ----------
interface LegacyOption {
  group: string;
  label: string;
  manifest: string;
  manifestNoImprov: string;
  download: string;
}
const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
function readOptions(): LegacyOption[] {
  const html = text('index.html');
  const out: LegacyOption[] = [];
  // the legacy page never closes <optgroup>, so walk the tags in order
  const re =
    /<optgroup label="([^"]*)">|<option data-manifest_file="([^"]+)" data-manifest_file_noimprov="([^"]+)" data-download_file="([^"]+)">([^<]*)/g;
  let group = '';
  for (const t of html.matchAll(re)) {
    if (t[1] !== undefined) group = decode(t[1]);
    else out.push({ group, manifest: t[2]!, manifestNoImprov: t[3]!, download: t[4]!, label: decode(t[5]!) });
  }
  return out;
}

// ---------- mapping (owner-reviewed data, draft generated once) ----------
interface MapEntry {
  group: string;
  label: string;
  line: 'wled' | 'mm' | 'sr' | 'blaz' | 'troy';
  version: string;
  channel: 'stable' | 'nightly' | 'old' | 'exp';
  board: string | null;
  release_name: string;
  reviewed: boolean;
  /** removed by the owner; its URLs get a redirect (hard rule 1) */
  exclude?: boolean;
  exclude_reason?: string;
  /** nightly only: env, branch and build date, so the package matches data/nightly.json (step 2.7) */
  env?: string;
  branch?: string;
  built_at?: string;
  /** features confirmed by the owner (build flags are unknown for old binaries), checked against the app image */
  features?: string[];
}
type LegacyMap = Record<string, MapEntry>;

/** One-time draft from the human-written labels; every entry must be reviewed (reviewed: true). */
function draftEntry(o: LegacyOption): MapEntry {
  const g = o.group;
  const line: MapEntry['line'] = /Troy/i.test(g)
    ? 'troy'
    : /MoonMod/i.test(g)
      ? 'mm'
      : /Sound reactive/i.test(g)
        ? 'sr'
        : /Blazoncek/i.test(g)
          ? 'blaz'
          : 'wled';
  // nightly groups end with "(build date: …, version: X)"; otherwise the first version number after the colon
  const version = /version: ([\w.-]+)\)\s*$/.exec(g)?.[1] ?? /:\s*\D*?(\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?(?: beta \d+)?)/.exec(g)?.[1] ?? '?';
  const channel: MapEntry['channel'] = /Nightly/i.test(g)
    ? 'nightly'
    : /EXPERIMENTAL/i.test(g) || /EXPERIMENTAL/.test(o.label)
      ? 'exp'
      : line === 'sr' || /^0\.1[34]\./.test(version)
        ? 'old'
        : 'stable';
  const p4 = /P4\b.*?\bV(\d+)/i.exec(o.label);
  const board = /Recommended for ABC/i.test(g) ? (p4 ? `p4v${p4[1]}` : (/\bV(\d+)\b/.exec(o.label)?.[0]?.toLowerCase() ?? null)) : null;
  return { group: g, label: o.label, line, version, channel, board, release_name: posix.basename(o.download, '.bin'), reviewed: false };
}

// ---------- run ----------
const options = readOptions();
let map: LegacyMap = existsSync(mapPath) ? (JSON.parse(readFileSync(mapPath, 'utf8')) as LegacyMap) : {};
if (values['write-draft'] && Object.keys(map).length === 0) {
  map = Object.fromEntries(options.map((o) => [o.download, draftEntry(o)]));
  mkdirSync(join(root, 'data'), { recursive: true });
  writeFileSync(mapPath, JSON.stringify(map, null, 2) + '\n', 'utf8');
  console.log(`Entwurf geschrieben: ${mapPath} (${options.length} Einträge, alle reviewed=false)`);
}

/**
 * Usermods register their name as a string in the app image. The map entry must declare exactly the
 * features whose marker is present (no guessing from file names; the binary only confirms the data).
 */
const USERMOD_MARKERS: Readonly<Record<string, string>> = { multi_relay: 'MultiRelay' };
function checkFeatures(declared: string[], app: Uint8Array): void {
  const image = Buffer.from(app);
  for (const [feature, marker] of Object.entries(USERMOD_MARKERS)) {
    const inImage = image.includes(marker);
    if (inImage !== declared.includes(feature))
      throw new Error(
        inImage
          ? `Firmware enthält Usermod "${marker}", legacy-map.json nennt features "${feature}" nicht`
          : `legacy-map.json nennt "${feature}", die Firmware enthält Usermod "${marker}" aber nicht`,
      );
  }
}

interface Row {
  o: LegacyOption;
  status: 'ok' | 'warn' | 'error' | 'removed';
  /** package folder relative to --out */
  pkg?: string;
  chip?: Chip;
  notes: string[];
}
const rows: Row[] = [];
for (const o of options) {
  const notes: string[] = [];
  try {
    const m = map[o.download];
    if (!m) throw new Error('kein Eintrag in data/legacy-map.json');
    if (m.exclude) {
      rows.push({ o, status: 'removed', notes: [m.exclude_reason ?? 'entfernt'] });
      continue;
    }
    if (!m.reviewed) notes.push('Zuordnung noch nicht geprüft (reviewed=false)');
    const legacy = JSON.parse(text(o.manifest)) as EspWebToolsManifest;
    const legacyNo = JSON.parse(text(o.manifestNoImprov)) as EspWebToolsManifest;
    const build = legacy.builds[0];
    if (!build || legacy.builds.length !== 1) throw new Error('Manifest hat nicht genau einen Build');
    const chipFamily = build.chipFamily as Chip;
    const parts = build.parts.map((p) => ({ offset: p.offset, data: new Uint8Array(blob(p.path)), label: p.path }));

    const r = describeExisting({
      platform: chipFamily === 'ESP8266' ? 'esp8266' : 'esp32',
      expectedChip: chipFamily,
      parts,
      meta: {
        release_name: m.release_name,
        version: m.version,
        env: m.env ?? null,
        branch: m.branch ?? null,
        built_at: m.built_at ?? null,
        features: m.features ?? [],
      },
      sha256,
    });
    notes.push(...r.warnings);
    const app = r.files.find((f) => f.name === 'firmware.bin');
    if (app) checkFeatures(m.features ?? [], app.data);

    // parity: same bytes at the same offsets, same chip, same improv behaviour
    const dir = join(outRoot, m.line, m.version.replace(/[^\w.-]+/g, '_'), r.info.release_name);
    const base = 'https://example.invalid/pkg/';
    const gen = buildManifest(r.info, { baseUrl: base });
    const genNo = buildManifest(r.info, { baseUrl: base, improv: false });
    const fileSha = new Map(r.info.parts.map((p) => [base + p.file, p.sha256]));
    const ours = gen.builds[0]!.parts.map((p) => `${p.offset}:${fileSha.get(p.path)}`).join(',');
    const theirs = [...build.parts]
      .sort((a, b) => a.offset - b.offset)
      .map((p) => `${p.offset}:${sha256(blob(p.path))}`)
      .join(',');
    if (ours !== theirs) throw new Error(`Parität verletzt: Teile/Inhalte weichen ab\n    neu:  ${ours}\n    alt:  ${theirs}`);
    if (gen.builds[0]!.chipFamily !== build.chipFamily) throw new Error('Parität verletzt: chipFamily');
    if (gen.new_install_improv_wait_time !== legacy.new_install_improv_wait_time) throw new Error('Parität verletzt: Improv-Wartezeit');
    if (genNo.new_install_improv_wait_time !== legacyNo.new_install_improv_wait_time)
      throw new Error('Parität verletzt: Improv-Wartezeit (noimprov)');

    mkdirSync(dir, { recursive: true });
    for (const f of r.files) writeFileSync(join(dir, f.name), f.data);
    writeFileSync(join(dir, 'build-info.json'), JSON.stringify(r.info, null, 2) + '\n', 'utf8');
    rows.push({
      o,
      status: notes.some((n) => !n.startsWith('Zuordnung')) ? 'warn' : 'ok',
      chip: r.info.chip,
      notes,
      pkg: posix.join(m.line, m.version.replace(/[^\w.-]+/g, '_'), r.info.release_name),
    });
  } catch (e) {
    rows.push({ o, status: 'error', notes: [...notes, e instanceof Error ? e.message : String(e)] });
  }
}

// ---------- report ----------
const count = (s: Row['status']) => rows.filter((r) => r.status === s).length;
const head = `HEAD ${execFileSync('git', ['rev-parse', '--short', ref], { cwd: repo, encoding: 'utf8' }).trim()}`;
let md = `# Migration Bestand → Firmware-Pakete (Bericht)\n\nErzeugt von \`npm run migrate-legacy\` aus \`${ref}\` (${head}) am ${new Date().toISOString().slice(0, 10)}.\n\n`;
md += `| Ergebnis | Anzahl |\n|---|---|\n| ✅ ok (Parität erfüllt, keine Auffälligkeit) | ${count('ok')} |\n| ⚠️ Parität erfüllt, mit Hinweisen | ${count('warn')} |\n| ❌ Fehler | ${count('error')} |
| 🗑️ vom Inhaber entfernt | ${count('removed')} |\n| Summe | ${rows.length} |\n\n`;
md += `**Parität** heißt: Das aus \`build-info.json\` erzeugte Manifest flasht exakt dieselben Bytes (SHA-256) an dieselben Adressen wie das heutige Manifest; Chip und Improv-Wartezeit (auch \`_noimprov\`) sind gleich. Hinweise beschreiben Auffälligkeiten **im heutigen Bestand**; sie werden nicht automatisch korrigiert.\n\n`;
for (const group of [...new Set(rows.map((r) => r.o.group))]) {
  md += `## ${group}\n\n| | Firmware | Chip | Hinweise |\n|---|---|---|---|\n`;
  for (const r of rows.filter((x) => x.o.group === group)) {
    const icon = r.status === 'ok' ? '✅' : r.status === 'warn' ? '⚠️' : r.status === 'removed' ? '🗑️' : '❌';
    md += `| ${icon} | ${posix.basename(r.o.download)}<br><small>${r.o.label.replace(/\|/g, '/')}</small> | ${r.chip ?? '–'} | ${r.notes.map((n) => n.replace(/\|/g, '/').replace(/\n\s*/g, ' ')).join('<br>') || '–'} |\n`;
  }
  md += '\n';
}
mkdirSync(join(reportPath, '..'), { recursive: true });
// index of migrated packages (input for the catalog) and URLs of removed entries (need redirects)
writeFileSync(
  join(outRoot, 'index.json'),
  JSON.stringify(
    rows
      .filter((r) => r.pkg)
      .map((r) => ({
        legacy_download: r.o.download,
        legacy_manifest: r.o.manifest,
        legacy_manifest_noimprov: r.o.manifestNoImprov,
        label: r.o.label,
        pkg: r.pkg,
        ...map[r.o.download],
      })),
    null,
    2,
  ) + '\n',
  'utf8',
);
writeFileSync(
  join(root, 'data', 'removed-urls.json'),
  JSON.stringify(
    rows
      .filter((r) => r.status === 'removed')
      .map((r) => ({ urls: [r.o.manifest, r.o.manifestNoImprov, r.o.download], reason: r.notes[0] })),
    null,
    2,
  ) + '\n',
  'utf8',
);
writeFileSync(reportPath, md, 'utf8');
console.log(
  `ok ${count('ok')}, Hinweise ${count('warn')}, Fehler ${count('error')} von ${rows.length}\nBericht: ${reportPath}\nPakete: ${outRoot}`,
);
process.exit(count('error') ? 1 : 0);
