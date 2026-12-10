// Vitest on Windows loads modules twice when the cwd drive letter is lower case ("c:\"),
// which breaks every suite. Normalize the cwd to the real path casing first.
import { realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

process.chdir(realpathSync.native(process.cwd()));
const bin = join(process.cwd(), 'node_modules', 'vitest', 'vitest.mjs');
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
