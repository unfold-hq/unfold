import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { state } from '../public/core/state.js';
import { liveRefresh, track } from '../public/views/ploeg-common.js';

test('a live refresh reports an update only for data read without error while its page is on screen', async () => {
  const view = { error: null };
  const polls = [];
  Object.assign(state, { bootstrap: { user: { role: 'operator' } }, view: 'runs' });
  const refresh = liveRefresh('runs', async () => { polls.push('poll'); }, () => view.error);
  await refresh();
  assert.deepEqual(polls, ['poll']);
  view.error = { message: 'Ploeg did not answer.' };
  await assert.rejects(refresh(), /Ploeg did not answer/);
  view.error = null;
  let finish;
  const load = track('runs', new Promise(done => { finish = done; }));
  const waiting = refresh();
  view.error = { message: 'Timed out.' };
  finish();
  await load;
  await assert.rejects(waiting, /Timed out/);
  assert.deepEqual(polls, ['poll', 'poll'], 'A refresh during a load a person started waits for that load instead of polling');
  view.error = null;
  state.view = 'activity';
  assert.equal(await refresh(), false, 'leaving the page reads nothing without counting as a failure');
  Object.assign(state, { bootstrap: null, view: 'now' });
});
