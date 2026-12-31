import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canCorrect, correctionLimit, correctionProblem } from '../public/core/correction.js';
import { correctButton, correctionNotice, correctionStanding, offCourseStanding } from '../public/screens/work/course.js';
import { correctDialogMarkup } from '../public/screens/work/dialogs.js';
import { words } from './markup-support.mjs';

const me = { id: 'ann', role: 'operator' };
const asked = '2026-12-20T09:11:00.000Z';
const detail = (correction = null, fields = {}) => ({
  item: { id: '42', state: 'leased', title: 'Fix the total', latestShift: { id: 's1', branch: 'agent/42', closedAt: null } },
  shifts: [{ id: 's1', round: 1, openedAt: '2026-12-20T09:00:00.000Z', closedAt: null }],
  runs: [{ id: '7', shiftId: 's1', role: 'implementer', round: 1, state: 'running', harness: 'acp', writes: true }],
  events: [], takeOver: null, correction, ...fields,
});
const correction = (fields = {}) => ({ note: 'Leave the <login> page alone', state: 'stopping', reason: '', requestedAt: asked, settledAt: null, round: null, runId: '7', by: 'ann', name: 'Ann', ...fields });
const next = { id: 's2', round: 2, openedAt: '2026-12-20T09:13:00.000Z', closedAt: null };

test('whoever may take the agent over may correct it, and the demo shows how', () => {
  assert.equal(canCorrect(detail(), me), true);
  assert.equal(canCorrect(detail(), { id: 'vic', role: 'viewer' }), false);
  assert.equal(canCorrect(detail(null, { runs: [{ ...detail().runs[0], harness: 'claude-code' }] }), me), false, 'an agent that cannot stop between steps keeps the note');
  assert.equal(canCorrect(detail(null, { runs: [] }), me), false);
  assert.equal(canCorrect(detail(correction()), me), false, 'one correction at a time');
  assert.equal(canCorrect(detail(null, { demo: true }), me), true);
  assert.match(correctButton(detail(), me), /data-action="work-correct-open"[^>]*data-id="42"|data-id="42"[^>]*data-action="work-correct-open"/);
  assert.equal(correctButton(detail(correction()), me), '');
});

test('the dialog says what happens to the agent and its work, and a correction that did not arrive is there to send again', () => {
  const html = correctDialogMarkup(detail());
  assert.match(html, /What should it do instead\?/);
  assert.match(html, /What it made stays on the branch/);
  assert.match(html, /maxlength="3800"[^>]*><\/textarea>/);
  assert.match(correctDialogMarkup(detail(null, { demo: true })), /The demo runs no agents, so nothing stops\./);
  assert.match(correctDialogMarkup(detail(correction({ state: 'failed', settledAt: asked }))), />Leave the &lt;login&gt; page alone<\/textarea>/);
  assert.deepEqual([correctionProblem('  '), correctionProblem('x'.repeat(correctionLimit + 1)), correctionProblem('Only the total.')], ['Type what the agent should do instead.', 'Keep it under 3800 characters.', '']);
});

test('the page says how far a correction got until the attempt after it', () => {
  assert.deepEqual([correctionStanding(detail(), me), correctionNotice(detail(), { viewer: me })], [null, '']);
  const waiting = correctionStanding(detail(correction()), me);
  assert.equal(waiting.head, 'The agent stops to go on with your words');
  assert.match(waiting.extra, /Leave the &lt;login&gt; page alone/);
  assert.equal(correctionStanding(detail(correction()), { id: 'bob', role: 'operator' }).head, 'The agent stops to go on with Ann’s words');
  const sent = correction({ state: 'sent', settledAt: '2026-12-20T09:13:00.000Z', round: 1 });
  const passed = detail(sent, { shifts: [detail().shifts[0], next] });
  assert.equal(correctionStanding(passed, me), null);
  const said = words(correctionNotice(passed, { viewer: me }));
  assert.match(said, /^You corrected the agent at .+ A fresh one went on at .+, from the same branch, with: /);
  assert.match(said, /Leave the <login> page alone/);
  const shownWithTheTask = words(correctionNotice({ ...passed, personNotes: [{ at: asked, by: 'ann', name: 'Ann', text: sent.note }] }, { viewer: me }));
  assert.match(shownWithTheTask, /from the same branch\. The words stand with the task\./);
  assert.doesNotMatch(shownWithTheTask, /login/, 'the same words do not stand on the page twice');
  assert.equal(correctionNotice(detail(sent, { shifts: [...passed.shifts, { ...next, id: 's3' }] }), { viewer: me }), '', 'a later attempt has its own story');
});

test('a correction that did not arrive says why, and what to do when the agent did stop', () => {
  const failed = correction({ state: 'failed', settledAt: '2026-12-20T09:41:00.000Z', reason: 'The agent did not stop within half an hour.' });
  const said = words(correctionNotice(detail(failed), { viewer: me }));
  assert.match(said, /^The correction did not reach the agent The agent did not stop within half an hour\. Send it again if it still matters\. .* Send it again$/);
  const parked = detail(failed, { runs: [], takeOver: { state: 'taken_over', by: 'ann' } });
  assert.match(words(correctionNotice(parked, { viewer: me })), /Hand the work back yourself/);
});

test('an agent that goes off course can be corrected before anything else, and says nothing more while it stops for the words', () => {
  const alerts = [{ problem: 'repeat', title: 'Runs the same command again and again', ask: 'Look at what the command says.', reason: 'It ran 5 times', since: '2026-12-20T09:05:00Z', endedAt: null }];
  const model = { course: { data: { runs: [{ runId: '7', alerts }] } }, now: Date.parse(asked), userId: 'ann', userRole: 'operator' };
  assert.match(words(offCourseStanding(detail(), model).actions), /^Correct it See what it does$/);
  assert.equal(offCourseStanding(detail(correction()), model), null);
});
