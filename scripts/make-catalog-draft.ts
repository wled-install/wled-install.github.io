/**
 * One-time: create data/catalog.json from the migrated packages (index.json of migrate-legacy)
 * and data/legacy-map.json. Afterwards the catalog is maintained by hand (INS-63) and this
 * script refuses to overwrite it.
 *
 *   npm run make-catalog-draft -- --index <legacy-out>/index.json
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { validateCatalog, type Catalog } from '../src/core/catalog';

const { values } = parseArgs({ options: { index: { type: 'string' }, force: { type: 'boolean', default: false } } });
const root = join(import.meta.dirname, '..');
const target = join(root, 'data', 'catalog.json');
if (existsSync(target) && !values.force) {
  console.error('data/catalog.json existiert bereits und wird von Hand gepflegt. Abbruch (--force zum Überschreiben).');
  process.exit(1);
}
if (!values.index) {
  console.error('--index <pfad zu index.json aus migrate-legacy> fehlt');
  process.exit(2);
}

interface IndexEntry {
  legacy_download: string;
  legacy_manifest: string;
  legacy_manifest_noimprov: string;
  label: string;
  pkg: string;
  group: string;
  line: string;
  version: string;
  channel: 'stable' | 'nightly' | 'old' | 'exp';
  board: string | null;
}
const index = JSON.parse(readFileSync(values.index, 'utf8')) as IndexEntry[];

const lines: Catalog['lines'] = [
  {
    id: 'wled',
    name: { de: 'WLED (offiziell)', en: 'WLED (official)' },
    kind: 'standard',
    repo: 'wled/WLED',
    description: {
      de: 'Die offizielle WLED-Firmware. Für die meisten Nutzer die richtige Wahl.',
      en: 'The official WLED firmware. The right choice for most users.',
    },
  },
  {
    id: 'mm',
    name: { de: 'WLED MoonModules', en: 'WLED MoonModules' },
    kind: 'fork',
    repo: 'MoonModules/WLED-MM',
    description: {
      de: 'Erweitertes Audio und 2D-Effekte. Größe S, M oder XL bestimmt den Funktionsumfang.',
      en: 'Extended audio and 2D effects. Size S, M or XL sets the feature set.',
    },
  },
  {
    id: 'blaz',
    name: { de: 'Blazoncek-Fork', en: 'Blazoncek fork' },
    kind: 'fork',
    repo: 'blazoncek/WLED',
    description: {
      de: 'Fork eines WLED-Kernentwicklers mit neuen Funktionen vor dem offiziellen Release.',
      en: 'Fork by a WLED core developer with new features before the official release.',
    },
  },
  {
    id: 'sr',
    name: { de: 'WLED Sound Reactive', en: 'WLED Sound Reactive' },
    kind: 'fork',
    repo: 'atuline/WLED',
    description: {
      de: 'Früherer Audio-Fork, inzwischen in WLED aufgegangen. Nur für bestehende Installationen.',
      en: 'Former audio fork, now merged into WLED. Only for existing installations.',
    },
  },
  {
    id: 'troy',
    name: { de: 'Troys Fork für ESP32-P4', en: "Troy's fork for ESP32-P4" },
    kind: 'fork',
    repo: 'troyhacks/WLED',
    description: { de: 'Experimenteller Fork für den neuen ESP32-P4.', en: 'Experimental fork for the new ESP32-P4.' },
  },
];

const boards: Catalog['boards'] = [
  {
    id: 'v43',
    name: 'ABC! WLED Controller V43',
    chip: 'ESP32',
    spec: { de: 'ESP32 · 4 MB · Ethernet · Mikrofon-Anschluss', en: 'ESP32 · 4 MB · Ethernet · microphone input' },
    featured: true,
    image: 'v43',
    recommended: 'wled/16.0.1/WLED_16.0.1_ESP32_ETH_audioreactive_ABCV43_qio',
  },
  {
    id: 'v57',
    name: 'ABC! WLED Controller V57',
    chip: 'ESP32',
    spec: { de: 'ESP32 · 8 MB · 2 MB PSRAM · Ethernet · Relais', en: 'ESP32 · 8 MB · 2 MB PSRAM · Ethernet · relay' },
    featured: true,
    image: 'v57',
    recommended: 'wled/16.0.1/WLED_16.0.1_ESP32_ETH_audioreactive_ABCV57_PSRAM2MB_8MB_qio',
  },
  {
    id: 'v73',
    name: 'ABC! WLED Controller mini V73',
    chip: 'ESP32',
    spec: { de: 'ESP32 · 4 MB · kompakt', en: 'ESP32 · 4 MB · compact' },
    featured: true,
    image: 'v73',
    recommended: 'wled/16.0.1/WLED_16.0.1_ESP32_audioreactive_ABCV73_qio',
  },
  {
    id: 'v47',
    name: 'ABC! WLED Controller V47',
    chip: 'ESP32',
    spec: null,
    featured: false,
    image: null,
    recommended: 'wled/0.15.4/WLED_0.15.4_ESP32_ETH_audioreactive_ABCV47_qio',
  },
  {
    id: 'p4v1',
    name: 'ABC! WLED Shield ESP32-P4 V1',
    chip: 'ESP32-P4',
    spec: null,
    featured: false,
    image: null,
    recommended: 'troy/14.5.1/WLED_MM_esp32p4_8MB_ABCVP4-SHIELD-V1',
  },
  {
    id: 'p4v2',
    name: 'ABC! WLED Shield ESP32-P4 V2',
    chip: 'ESP32-P4',
    spec: null,
    featured: false,
    image: null,
    recommended: 'troy/14.5.1/WLED_MM_esp32p4_8MB_ABCVP4-SHIELD-V2',
  },
];

const relId = (e: IndexEntry) => `${e.line}-${e.version}-${e.channel}`.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-');
const releases = new Map<string, Catalog['releases'][number]>();
for (const e of index) {
  const id = relId(e);
  if (releases.has(id)) continue;
  const date = /build date: (\d{4}-\d{2}-\d{2})/.exec(e.group)?.[1] ?? null;
  const paren = /\(([^)]*EXPERIMENTAL[^)]*)\)/.exec(e.group)?.[1] ?? null;
  releases.set(id, {
    id,
    line: e.line,
    version: e.version,
    channel: e.channel,
    date,
    note: paren
      ? { de: 'Basiert auf ESP-IDF 4.4.3, experimentell, soll Neustarts beheben', en: paren.replace(/\bbased\b/, 'based,').trim() }
      : null,
  });
}

const catalog: Catalog = {
  schema: 1,
  lines,
  boards,
  releases: [...releases.values()],
  firmwares: index.map((e) => ({
    id: e.pkg,
    release: relId(e),
    board: e.board,
    // German labels: translation pending (docs/TODO.md), English text from the legacy site for now
    label: { de: e.label, en: e.label },
    legacy: { download: e.legacy_download, manifest: e.legacy_manifest, manifest_noimprov: e.legacy_manifest_noimprov },
  })),
};

const v = validateCatalog(catalog);
if (!v.ok) {
  console.error('Katalog ungültig:\n  ' + v.errors.join('\n  '));
  process.exit(1);
}
writeFileSync(target, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
console.log(
  `data/catalog.json: ${catalog.lines.length} Linien, ${catalog.boards.length} Boards, ${catalog.releases.length} Releases, ${catalog.firmwares.length} Firmwares`,
);
