/**
 * GitHub Pages limit: a site may be at most 1 GB (TODO 1). Fails above --max-mb, warns above --warn-mb.
 *
 *   npm run check-site-size -- [dist] [--max-mb 1000] [--warn-mb 800]
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { summary } from './lib/firmware-store';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'max-mb': { type: 'string', default: '1000' }, 'warn-mb': { type: 'string', default: '800' } },
});
const dir = positionals[0] ?? 'dist';
const size = (p: string): number =>
  statSync(p).isDirectory() ? readdirSync(p).reduce((s, n) => s + size(join(p, n)), 0) : statSync(p).size;
const mb = size(dir) / 1e6;
const max = Number(values['max-mb']);
const warn = Number(values['warn-mb']);
const text = `Größe von ${dir}: ${mb.toFixed(1)} MB (Grenze ${max} MB)`;
summary(`### Seitengröße\n\n${text}`);
if (mb > max) {
  console.error(`✖ ${text}`);
  process.exit(1);
}
console.log(mb > warn ? `⚠ ${text} – Aufbewahrung prüfen` : text);
