import assert from 'node:assert/strict';
import { test } from 'node:test';
import { olderRefusalAfter, snoozeFingerprint, snoozeKey, sortOut } from '../public/core/snoozes.js';
import { countsFromNow } from '../public/core/counts.js';
import { loopCounts } from '../public/screens/now/reading.js';
import { nowPage } from '../public/screens/now/page.js';
import { byId, words } from './markup-support.mjs';
import { refusedKey } from '../public/screens/now/refused.js';

const at = Date.parse('2026-10-18T12:00:00Z');
const stuck = (id, extra = {}) => ({ id, team: 'bronze', state: 'needs_human', title: `Stuck ${id}`, url: '', createdAt: '2026-10-18T08:00:00Z', updatedAt: '2026-10-18T09:00:00Z', provider: 'vikunja', externalId: id, latestShift: null, pullRequestUrl: '', ...extra });
const refusal = (id, extra = {}) => ({ provider: 'vikunja', externalId: id, team: 'bronze', title: `Refused ${id}`, code: 'label_missing', reason: 'no label', allowedLabels: ['repo/unfold'], refusedAt: '2026-10-18T07:00:00Z', url: `https://tracker.test/tasks/${id}`, link: 'task', ...extra });
const nowData = (extra = {}) => ({
  demo: false, teams: ['bronze'], fetchedAt: '2026-10-18T12:00:00Z', errors: {}, running: [], active: [], recent: [],
  waiting: [stuck('7'), stuck('8'), { id: '9', team: 'bronze', state: 'awaiting_review', title: 'Review me', createdAt: '2026-10-18T08:00:00Z', updatedAt: '2026-10-18T09:00:00Z', pullRequestUrl: 'https://forge.test/pulls/3' }],
  refused: [refusal('25'), refusal('26')],
  ...extra,
});
const draw = (data, options) => nowPage({ data, error: null, summary: null }, options, at);
const snoozeOf = (entry, kind, extra = {}) => ({ key: snoozeKey(entry, kind), fingerprint: snoozeFingerprint(entry, kind), kind: 'snooze', untilAt: null, createdAt: '2026-10-18T10:00:00Z', ...extra });

test('a snooze keys a Work Item by id and a refusal by provider and task, and remembers what would change', () => {
  assert.equal(snoozeKey(stuck('7'), 'work'), 'work:7');
  assert.equal(snoozeKey(refusal('25'), 'task'), 'task:vikunja:25');
  assert.equal(snoozeFingerprint(stuck('7'), 'work'), 'needs_human|2026-10-18T09:00:00Z');
  assert.equal(snoozeFingerprint(refusal('25'), 'task'), 'label_missing|2026-10-18T07:00:00Z');
});

test('snoozed and dismissed rows leave the lists until their snooze ends or the item changes', () => {
  const data = nowData();
  const snoozes = [snoozeOf(data.waiting[0], 'work', { untilAt: '2026-10-19T12:00:00Z' }), snoozeOf(data.refused[0], 'task', { kind: 'dismiss' })];
  const sorted = sortOut(data, snoozes, at);
  assert.deepEqual(sorted.data.waiting.map(entry => entry.id), ['8', '9']);
  assert.deepEqual(sorted.data.refused.map(entry => entry.externalId), ['26']);
  assert.deepEqual(sorted.snoozed.map(item => [item.kind, item.snooze.kind]), [['work', 'snooze'], ['task', 'dismiss']]);

  assert.equal(sortOut(data, snoozes, Date.parse('2026-10-19T12:00:01Z')).data.waiting.length, 3, 'a snooze for a day ends after a day');
  const changed = nowData({ waiting: [stuck('7', { updatedAt: '2026-10-18T11:00:00Z' })], refused: [refusal('25', { refusedAt: '2026-10-18T11:30:00Z' })] });
  const again = sortOut(changed, snoozes, at);
  assert.equal(again.data.waiting.length, 1, 'a Work Item that changed shows again');
  assert.equal(again.data.refused.length, 1, 'a refusal Ploeg made again shows again');
  assert.equal(sortOut(nowData({ waiting: [stuck('7', { state: 'awaiting_review', ci: { state: 'error', checks: [] } })] }), snoozes, at).data.waiting.length, 1, 'a new state shows again');
  assert.equal(sortOut(nowData(), [snoozeOf(data.waiting[2], 'work')], at).data.waiting.length, 3, 'only Needs-you rows can be snoozed');
  assert.deepEqual(sortOut(nowData({ errors: { waiting: 'no' } }), snoozes, at).data.errors, { waiting: 'no' });
  assert.equal(sortOut(null, snoozes, at).data, null);
});

test('refusals older than a week fold away and stop counting, and the badge equals the banner', () => {
  const old = refusal('30', { refusedAt: new Date(at - olderRefusalAfter - 60_000).toISOString() });
  const data = nowData({ refused: [refusal('25'), old] });
  const snoozes = [snoozeOf(data.waiting[0], 'work')];
  const sorted = sortOut(data, snoozes, at);
  assert.deepEqual(sorted.older.map(entry => entry.externalId), ['30']);
  const counts = countsFromNow(data, snoozes, at);
  assert.deepEqual({ waiting: counts.waiting, needsYou: counts.needsYou, refused: counts.refused }, { waiting: 3, needsYou: 1, refused: 1 });
  const view = { data: { ...sorted.data, running: [], active: [], recent: [] }, summary: null };
  assert.equal(loopCounts(view).needYou, counts.waiting, 'the day line counts what the Now badge counts');
  const straying = { ...view, data: { ...view.data, offCourse: [{ runId: '9', workItemId: '5', problems: [{ problem: 'repeat' }] }] } };
  assert.equal(loopCounts(straying).needYou, counts.waiting + 1, 'and an agent that goes off course');

  const html = draw(data, { snoozes });
  assert.match(html, /<details class="[^"]*" id="now-snoozed"><summary/, 'what was put off stays folded');
  assert.match(html, /<details class="[^"]*" id="now-older"><summary/);
  assert.match(words(byId(html, 'now-snoozed')), /^Put off 1 Stuck 7 Snoozed until it changes/);
  assert.match(byId(html, 'now-snoozed'), /data-action="now-unsnooze" data-key="work:7"/);
  assert.match(words(byId(html, 'now-older')), /^Could not start, over a week ago 1 Refused 30/);
  assert.doesNotMatch(html.replace(byId(html, 'now-snoozed'), '').replace(byId(html, 'now-older'), ''), /Stuck 7|Refused 30/);
  assert.match(draw(data, { snoozes, sections: new Set(['now-snoozed']) }), /id="now-snoozed" open>/);
});

test('work that stopped and tasks that could not start can be put off from their open row, a review cannot', () => {
  const data = nowData();
  const openRow = (key, options = {}) => draw(data, { snoozes: [], openRow: key, ...options });
  const work = openRow('w-7');
  assert.match(work, /data-key="work:7"[^>]*data-until="1d"[\s\S]*For a day[\s\S]*data-until="1w"[\s\S]*For a week[\s\S]*data-until="change"[\s\S]*Until it changes/);
  assert.match(openRow(`x-${refusedKey(data.refused[0])}`), /data-key="task:vikunja:25"[^>]*data-until="1d"/);
  assert.doesNotMatch(openRow('w-9'), /data-action="now-snooze"/, 'a pull request ready for review has no Snooze');
  assert.doesNotMatch(draw(data, { snoozes: [] }), /data-action="now-snooze"/, 'a closed row does not offer it');
  assert.doesNotMatch(openRow('w-7', { snoozes: undefined }), /data-action="now-snooze"/, 'without the person’s snoozes there is no Snooze');
});

test('when everything that waits is put off Now says so and still offers those rows', () => {
  const data = nowData({ waiting: [stuck('7')], refused: [refusal('25')] });
  const snoozes = [snoozeOf(data.waiting[0], 'work'), snoozeOf(data.refused[0], 'task', { kind: 'dismiss' })];
  const html = draw(data, { snoozes });
  assert.match(words(html), /^Nothing waits for you/);
  assert.match(words(byId(html, 'now-snoozed')), /^Put off 2/);
  assert.equal(countsFromNow(data, snoozes, at).waiting, 0);
});

test('snoozed text is escaped', () => {
  const entry = stuck('7', { title: '<img src=x onerror=alert(1)>' });
  const data = nowData({ waiting: [entry] });
  const html = draw(data, { snoozes: [snoozeOf(entry, 'work')] });
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x/);
});
