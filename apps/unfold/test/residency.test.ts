import test from 'node:test';
import assert from 'node:assert/strict';
import { residencyPlaces, residencyReport } from '../src/residency.ts';
import { Store } from '../src/store.ts';
import { StatusBoard } from '../src/status.ts';
import type { AppConfig, User } from '../src/types.ts';

const live = { mode: 'live', litellm: { baseUrl: 'https://gateway.example/v1', adminUrl: 'https://gateway.example', masterKey: '' }, ploeg: { url: 'http://ploeg.internal:8080', tokenEnv: 'PLOEG_TOKEN' } } as unknown as AppConfig;
const demo = { mode: 'demo', ploeg: { url: 'http://demo', demo: true } } as unknown as AppConfig;

test('without Ploeg’s own answer the report says the gateway decides and never guesses what answered', () => {
  const report = residencyReport({ config: live, admin: true });
  assert.equal(report.state, 'unknown');
  assert.match(report.summary, /the gateway’s own policy decides where requests go/);
});

test('the demo says it is a demo', () => {
  const report = residencyReport({ config: demo, admin: true });
  assert.equal(report.state, 'not_used');
  assert.match(report.summary, /^This is a demo\. It makes no model calls/);
  assert.deepEqual(report.places.map(place => place.where), ['This machine, as a demo', 'Illustrative demo data inside Unfold']);
});

test('places name what the configuration says, give hosts to administrators only and never a region', () => {
  const forAdmin = residencyPlaces(live, true);
  assert.deepEqual(forAdmin.map(place => [place.id, place.where, place.region]), [
    ['unfold', 'The machine or cluster that runs this workbench', null],
    ['ploeg', 'The Ploeg API at ploeg.internal:8080', null],
    ['workspaces', 'Where Ploeg starts each Run', null],
  ]);
  assert.match(forAdmin[0].detail!, /region is unknown/);
  assert.equal(residencyPlaces(live, false)[1].where, 'The connected Ploeg API');
  assert.deepEqual(residencyPlaces({ ...live, ploeg: undefined } as AppConfig, true).map(place => place.where), ['The machine or cluster that runs this workbench', 'Not connected']);
});

test('the Status report carries the line without changing the overall answer', async () => {
  const board = new StatusBoard(live, new Store(':memory:'), { gateway: async () => true, ploeg: async () => 'ok' });
  const admin: User = { id: 'u-admin', name: 'admin', role: 'admin' };
  const report = await board.report(admin);
  assert.equal(report.residency.state, 'unknown');
  assert.equal(report.overall, 'operational');
});
