import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { PloegClient, PloegError } from '../src/ploeg.ts';
import { connectedRelease, type PloegContractGate } from '../src/ploeg-compatibility.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { configuration } from './api-support.ts';
import { compareReleases, featureTooNew, featuresAfter, isPloegRelease, ploegFeatures } from '../src/ploeg-features.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const admission = '/api/v1/operator/work-items';

test('a release comes after its candidates, and a development build is no release', () => {
  assert(compareReleases('0.2.0-rc.108', '0.2.0-rc.109') < 0);
  assert(compareReleases('0.2.0-rc.108', '0.2.0-rc.20') > 0);
  assert(compareReleases('0.2.0', '0.2.0-rc.200') > 0);
  assert(compareReleases('0.3.0-rc.1', '0.2.9') > 0);
  assert.equal(compareReleases('0.2.0-rc.108', 'v0.2.0-rc.108'), 0);
  assert.deepEqual(['0.2.0', '0.2.0-rc.7', 'dev', '(devel)', ''].map(isPloegRelease), [true, true, false, false, false]);
});

test('an older Ploeg misses what came later, and a newer one misses nothing', () => {
  assert.deepEqual(featuresAfter('0.2.0-rc.301').map(feature => feature.id), ['choose-a-version', 'take-answer', 'agent-health']);
  assert.deepEqual(featuresAfter('0.2.0'), []);
  assert.equal(new Set(ploegFeatures.map(feature => feature.id)).size, ploegFeatures.length);
  assert.deepEqual(ploegFeatures.map(feature => feature.since), ploegFeatures.map(feature => feature.since).toSorted(compareReleases), 'the list goes from old to new');
});

test('only a body that carries a later field is too new', () => {
  const plain = { title: 'Greet', roles: [{ role: 'reviewer' }] };
  assert.equal(featureTooNew('0.2.0-rc.274', 'POST', admission, plain), undefined);
  assert.equal(featureTooNew('0.2.0-rc.274', 'POST', admission, { ...plain, roles: [{ role: 'reviewer' }, { role: 'implementer', instructions: 'Keep it small.' }] })?.id, 'agent-per-step');
  assert.equal(featureTooNew('0.2.0-rc.277', 'POST', admission, { ...plain, roles: [{ role: 'implementer', instructions: 'Keep it small.' }] }), undefined);
  assert.equal(featureTooNew('0.2.0-rc.290', 'PUT', '/api/v1/operator/teams/shop/tracker-bindings/7?dryRun=true', { roles: [{ role: 'implementer', runsOn: undefined, trial: { harness: 'opencode', ref: 'a', tasks: 3 } }] }), undefined);
  assert.equal(featureTooNew('0.2.0-rc.289', 'PUT', '/api/v1/operator/teams/shop/tracker-bindings/7', { roles: [{ role: 'implementer', trial: { harness: 'opencode', ref: 'a', tasks: 3 } }] })?.id, 'agent-trials');
  assert.equal(featureTooNew('0.2.0-rc.134', 'POST', '/api/v1/operator/own-work', { title: 'Greet' }), undefined, 'a route Ploeg does not have answers for itself');
});

async function ploegOf(t: TestContext, release: string | null) {
  const env = `UNFOLD_PLOEG_FEATURES_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const sent: string[] = [];
  const known = structuredClone(ploegDemo.details['101']!.item);
  const server = createServer((req, res) => {
    sent.push(`${req.method} ${new URL(req.url!, 'http://ploeg.invalid').pathname}`);
    const body = req.url!.startsWith('/api/v1/operator/work-items?') ? { items: [{ ...known, id: '7', state: 'resting' }, known], nextCursor: null } : { targets: [] };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...body }));
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.close(); server.closeAllConnections(); delete process.env[env]; });
  const gate: PloegContractGate = { status: { state: 'compatible', ploeg: release, checkedAt: '2026-12-30T10:00:00Z' } };
  const client = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, tokenEnv: env } }, gate);
  return { client, sent, known };
}

test('a choice an older Ploeg does not know is refused in plain words before anything is sent', async t => {
  const chosen = { requestId: 'start-1', team: 'delivery', target: 'app', title: 'Greet', description: 'Say hello.', roles: [{ role: 'implementer', instructions: 'Keep it small.' }] };
  const older = await ploegOf(t, '0.2.0-rc.200');
  await assert.rejects(older.client.admitWorkItem(admin, chosen), (error: unknown) => error instanceof PloegError && error.status === 501 && error.code === 'ploeg_feature_missing' && error.message === 'This Ploeg (0.2.0-rc.200) cannot do this yet: Choosing an agent, a model and instructions for each step. It comes with Ploeg 0.2.0-rc.277, so Unfold sent nothing.');
  assert.deepEqual(older.sent, []);
  for (const release of ['0.2.0-rc.277', 'development', null]) {
    const current = await ploegOf(t, release);
    await current.client.admitWorkItem(admin, chosen).catch(() => undefined);
    assert.deepEqual(current.sent, ['POST /api/v1/operator/work-items'], `Ploeg ${release} is asked`);
  }
});

test('a list goes on without the Work Items a newer Ploeg has in a state this Unfold does not know', async t => {
  const { client, known } = await ploegOf(t, '0.9.0');
  assert.deepEqual((await client.items(admin, known.team, 'all')).items.map(item => item.id), [known.id]);
});

test('the connected release is what Ploeg says it is, and nothing while it has not said or runs a development build', () => {
  const says = (ploeg: string | null): PloegContractGate => ({ status: { state: 'compatible', ploeg, checkedAt: '2026-12-30T10:00:00Z' } });
  assert.equal(connectedRelease(says('0.2.0-rc.200')), '0.2.0-rc.200');
  for (const gate of [undefined, { status: { state: 'unchecked' as const } }, says(null), says('development')]) assert.equal(connectedRelease(gate), undefined);
});
