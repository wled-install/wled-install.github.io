// Downloads the Linux screenshot baselines from the latest successful run of the "Screenshots"
// workflow (.github/workflows/screenshots.yml) into tests/e2e/__screenshots__/linux. Needs gh
// (logged in) and the repository on GitHub. Commit the result in a PR so CI checks it.
//
//   npm run e2e:fetch-linux
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

const dir = join('tests', 'e2e', '__screenshots__', 'linux');
const gh = (args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();
const runs = JSON.parse(
  gh(['run', 'list', '--workflow', 'screenshots.yml', '--status', 'success', '--limit', '1', '--json', 'databaseId,headSha,createdAt']),
);
if (runs.length === 0) {
  console.error('Kein erfolgreicher Lauf des Workflows "Screenshots" gefunden. Erst auf GitHub starten.');
  process.exit(1);
}
const [run] = runs;
rmSync(dir, { recursive: true, force: true });
execFileSync('gh', ['run', 'download', String(run.databaseId), '--name', 'linux-screenshots', '--dir', dir], { stdio: 'inherit' });
console.log(`Linux-Vergleichsbilder aus Lauf ${run.databaseId} (${run.headSha.slice(0, 7)}, ${run.createdAt}) liegen in ${dir}`);
