import { createInterface } from 'node:readline/promises';
import { randomBytes } from 'node:crypto';
import { resolve, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { Store, storeKeysFromEnvironment } from '../src/store.ts';
import { hashPassword } from '../src/auth.ts';
import { newPassword } from '../src/identity/administration.ts';
import { AuditTrail } from '../src/audit/service.ts';
import type { UserRole } from '../src/types.ts';

if (process.env.UNFOLD_STORAGE === 'postgres') throw new Error('This command requires a SQLite installation');

const dataDir = resolve(process.env.UNFOLD_DATA_DIR || '.unfold');
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const read = createInterface({ input: process.stdin, output: process.stdout });
try {
  const name = (process.env.UNFOLD_USER_NAME || await read.question('Account name: ')).trim();
  const role = (process.env.UNFOLD_USER_ROLE || await read.question('Role (admin/operator/viewer): ')).trim() as UserRole;
  if (!/^[a-zA-Z0-9._@-]{1,100}$/.test(name) || !['admin','operator','viewer'].includes(role)) throw new Error('Provide a valid name and role.');
  const generated = !process.env.UNFOLD_USER_PASSWORD;
  const password = process.env.UNFOLD_USER_PASSWORD || newPassword();
  const store = new Store(join(dataDir, 'unfold.sqlite'), storeKeysFromEnvironment());
  try {
    if (store.getUserByName(name)) throw new Error('An account with that name already exists.');
    new AuditTrail({ store });
    store.addUser({ id: randomBytes(12).toString('hex'), name, role, passwordHash: hashPassword(password) });
    console.log(`Created ${name} (${role}).${generated ? `\nGenerated password (shown once): ${password}` : ''}`);
  } finally { store.close(); }
} finally { read.close(); }
