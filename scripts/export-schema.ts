import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { BuildInfoSchema } from '../src/core/firmware/buildInfo';

// JSON Schema for editors and non-TS tools (e.g. the compile backend). Cross-field rules live only in the Zod schema.
const json = z.toJSONSchema(BuildInfoSchema, { io: 'input', unrepresentable: 'any' });
writeFileSync(new URL('../schemas/build-info.schema.json', import.meta.url), JSON.stringify(json, null, 2) + '\n', 'utf8');
console.log('schemas/build-info.schema.json geschrieben');
