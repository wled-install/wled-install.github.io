// Fails if src/shared differs from what SHARED_VERSION records (shared code is changed in the template only).
import { readFileSync } from 'node:fs';
import { sharedHash } from './shared-hash.mjs';

const { version, hash } = JSON.parse(readFileSync('SHARED_VERSION', 'utf8'));
if (sharedHash('src/shared') !== hash) {
  console.error(
    `src/shared weicht von SHARED_VERSION ${version} ab. Gemeinsamen Code nur in wled-tools-template ändern ` +
      '(dort "npm run shared:stamp") und hier per "npm run sync-shared" übernehmen.',
  );
  process.exit(1);
}
console.log(`src/shared unverändert (Version ${version})`);
