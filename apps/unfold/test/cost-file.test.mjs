import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchCostFile } from '../public/core/cost-file.js';

function answering(response) {
  const before = globalThis.fetch;
  globalThis.fetch = async () => response;
  return () => { globalThis.fetch = before; };
}

test('a cost file comes with its name and the figures of its headers', async t => {
  t.after(answering(new Response('BilledCost\r\n1.5\r\n', { headers: {
    'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="unfold-focus-cost-2026-12-01-to-2027-01-01.csv"',
    'X-Unfold-Billed-Cost': '1.5', 'X-Unfold-Settled-Runs': '3', 'X-Unfold-Free-Runs': '1', 'X-Unfold-Unsettled-Runs': '1', 'X-Unfold-Unreported-Runs': '2', 'X-Unfold-Unowned-Work-Items': '0', 'X-Unfold-Truncated': 'true',
  } })));
  const file = await fetchCostFile('/api/ploeg/cost-export?month=2026-12&format=csv');
  assert.equal(await file.content.text(), 'BilledCost\r\n1.5\r\n');
  assert.deepEqual([file.type, file.name], ['text/csv; charset=utf-8', 'unfold-focus-cost-2026-12-01-to-2027-01-01.csv']);
  assert.deepEqual(file.figures, { usd: 1.5, settledRuns: 3, freeRuns: 1, unsettledRuns: 1, unreportedRuns: 2, unownedWorkItems: 0, truncated: true });
});

test('a cost file that cannot be made says why', async t => {
  t.after(answering(Response.json({ error: { code: 'ploeg_unavailable', message: 'Ploeg does not answer.' } }, { status: 502 })));
  await assert.rejects(fetchCostFile('/api/ploeg/cost-export'), /Ploeg does not answer\./);
});

test('a proxy that answers in place of Unfold still gives a readable reason', async t => {
  t.after(answering(new Response('<html>504</html>', { status: 504 })));
  await assert.rejects(fetchCostFile('/api/ploeg/cost-export'), /The cost file could not be made\. Try again in a minute\./);
});
