import { resolve } from 'node:path';
import { loadConfig } from '../src/config.ts';
import { createApplication } from '../src/main.ts';

const source = process.argv[2];
if (!source || process.argv.length !== 3) throw new Error('Supply one immutable SQLite snapshot');
const app = await createApplication(loadConfig(), resolve(source));
await app.close();
