import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Store } from '../src/store.ts';

test('a transaction that fails leaves nothing behind, and internal credentials are encrypted on disk', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-store-'));
  const store = new Store(join(directory, 'store.db'));
  t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
  assert.throws(() => store.transaction(() => { store.addUser({ id: 'half', name: 'half', role: 'operator', passwordHash: 'x' }); throw new Error('stop'); }), /stop/);
  assert.equal(store.getUser('half'), undefined);
  const secret = 'sensitive-reference-with-quotes-"-and-\\';
  store.setSecret('test-secret', { secret });
  assert.equal(store.getSecret<{ secret: string }>('test-secret')!.secret, secret);
  for (const path of [join(directory, 'store.db'), join(directory, 'store.db-wal')]) assert.equal((await readFile(path)).includes(Buffer.from(secret)), false);
});
