import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockedSentence, blockerNames, blockersOf } from '../public/core/blockers.js';
import { workerWait } from '../public/core/slow-start.js';
import { detailMarkup } from '../public/screens/work/detail.js';
import { liveModel } from '../public/live/model.js';
import { liveSentence } from '../public/live/parts.js';

import { nowPage } from '../public/screens/now/page.js';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { byId, words } from './markup-support.mjs';

const now = Date.parse('2026-09-20T12:00:00Z');
const asked = '2026-09-20T10:00:00Z';
const blocker = { provider: 'vikunja', externalId: '41', title: 'Collect the <contact> details', workItemId: '41' };
const second = { provider: 'vikunja', externalId: '42', title: '', workItemId: null };

function queued(waitingFor) {
  const detail = structuredClone(ploegDemo.details['103']);
  return { ...detail, item: { ...detail.item, provider: 'vikunja', state: 'queued', nextEligibleAt: null, infraFailures: 0, latestShift: null, createdAt: asked, updatedAt: asked, waitingFor }, shifts: [], runs: [], checkpoints: [], events: [], demo: false, fetchedAt: asked };
}

const page = detail => detailMarkup(detail, { lane: 'queued', team: '', detailId: detail.item.id, listHref: '#work', canCancel: true, sessions: [], userId: 'u1', now });
const live = detail => liveSentence(liveModel({ detail, now, ticketCreatedAt: asked }));

test('a queued Work Item names the tasks it waits for, and only while it is queued', () => {
  assert.equal(blockerNames(queued([blocker]).item), '“Collect the <contact> details”');
  assert.equal(blockerNames(queued([second, blocker]).item), 'task 42 and 1 other task');
  assert.equal(blockerNames(queued([blocker, second, second]).item), '“Collect the <contact> details” and 2 other tasks');
  assert.equal(blockedSentence(queued([blocker]).item), 'It starts when “Collect the <contact> details” is done in Vikunja.');
  assert.deepEqual([blockedSentence(queued([]).item), blockedSentence(queued(undefined).item)], ['', ''], 'an older Ploeg reports no field');
  assert.deepEqual(blockersOf({ ...queued([blocker]).item, state: 'leased' }), []);
});

test('the Work Item page links the task it waits for and never blames the workers', () => {
  const html = page(queued([blocker]));
  assert.match(words(byId(html, 'work-standing')), /Waiting for another task/);
  assert.match(words(html), /It starts when this task is done in Vikunja\. To start it sooner, remove the dependency there/);
  assert.match(html, /href="#work\/41">Collect the &lt;contact&gt; details<\/a>/);
  assert.doesNotMatch(html, /worker of the Team is free|No worker has picked this up/);
  assert.match(page(queued([blocker, second])), /It starts when these tasks are done in Vikunja\./);
  assert.match(page(queued([])), /No worker has picked this up for 2 h/);
  assert.deepEqual([workerWait(queued([blocker]), now), workerWait(queued([]), now)], [null, 7200]);
});

test('the live view and Now say the same', () => {
  assert.deepEqual(live(queued([blocker])), { head: 'Waiting for another task.', sub: 'It starts when “Collect the <contact> details” is done in Vikunja.', tone: 'neutral' });
  assert.equal(live(queued([])).head, 'Waiting for a worker.');
  const { item } = queued([blocker]);
  const html = nowPage({ data: { demo: false, waiting: [], running: [], recent: [], active: [item], errors: {}, fetchedAt: asked }, error: null, loading: false, summary: { data: null, error: null } }, {}, now);
  assert.match(html, /Waiting for “Collect the &lt;contact&gt; details”/);
  assert.doesNotMatch(words(byId(html, 'now-work')), /starts when a worker/);
});
