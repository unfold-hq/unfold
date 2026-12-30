import { strict as assert } from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { actionPhrase } from '../../../unfold/public/controls/action-phrases.js';
import { AuditChain } from '../../../unfold/src/audit/chain.ts';
import type { OcsfEvent } from '../../../unfold/src/audit/ocsf.ts';
import { RECORDS, TAMPERED } from './record-example.ts';

const TENANT = 'example';

function recordedDay(): AuditChain {
  const chain = new AuditChain(new DatabaseSync(':memory:'));
  for (const { at, path } of RECORDS)
    chain.append(TENANT, {
      time: Date.parse(`2026-12-30T${at}:00Z`),
      class_uid: 6003,
      activity_id: 1,
      type_uid: 600301,
      metadata: {},
      actor: { user: { name: 'You' } },
      api: { operation: path },
    } as unknown as OcsfEvent);
  return chain;
}

test('Unfold has words for every action in the example', () => {
  for (const { path } of RECORDS) assert.notEqual(actionPhrase(path), path);
});

test('the records hold together until somebody takes a name off', () => {
  const chain = recordedDay();
  assert.equal(chain.verify(TENANT).ok, true);

  const sequence = RECORDS.findIndex(({ id }) => id === TAMPERED) + 1;
  chain.db.exec('DROP TRIGGER audit_records_append_only');
  chain.db
    .prepare(
      `UPDATE audit_records SET event = replace(event, '"You"', '"Nobody"') WHERE tenant_id = ? AND seq = ?`,
    )
    .run(TENANT, sequence);

  assert.deepEqual(chain.verify(TENANT).break, { sequence, reason: 'hash' });
});
