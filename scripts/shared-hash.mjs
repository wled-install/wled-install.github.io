// Hash of src/shared (paths + contents, line endings normalised). Used by shared:stamp, check-shared and sync-shared.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

export function sharedHash(sharedDir) {
  const h = createHash('sha256');
  for (const f of listFiles(sharedDir)) {
    h.update(relative(sharedDir, f).split(sep).join('/') + '\0');
    h.update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n') + '\0');
  }
  return h.digest('hex');
}
