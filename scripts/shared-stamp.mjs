// Template only: record version and hash of src/shared in SHARED_VERSION.
import { readFileSync, writeFileSync } from 'node:fs';
import { sharedHash } from './shared-hash.mjs';

const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
writeFileSync('SHARED_VERSION', JSON.stringify({ version, hash: sharedHash('src/shared') }, null, 2) + '\n');
console.log(`SHARED_VERSION: ${version}`);
