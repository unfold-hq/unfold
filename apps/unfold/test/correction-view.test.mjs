import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canCorrect, correctButton, correctDialogMarkup, correctionLimit, correctionMarkup, correctionProblem } from '../public/core/correction.js';
import { offCourseBox } from '../public/core/off-course.js';
import { takeOverMarkup } from '../public/core/take-over.js';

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
  assert.equal(correctionMarkup(detail(), { viewer: me }), '');
  const waiting = correctionMarkup(detail(correction()), { viewer: me });
  assert.match(waiting, /The agent stops to go on with your words/);
  assert.match(waiting, /Leave the &lt;login&gt; page alone/);
  assert.match(correctionMarkup(detail(correction()), { viewer: { id: 'bob', role: 'operator' } }), /go on with Ann’s words/);
  const sent = correction({ state: 'sent', settledAt: '2026-12-20T09:13:00.000Z', round: 1 });
  const passed = detail(sent, { shifts: [detail().shifts[0], next] });
  assert.match(correctionMarkup(passed, { viewer: me }), /You corrected the agent at .+ A fresh one went on at .+ from the same branch/);
  assert.match(correctionMarkup(passed, { viewer: me }), /from the same branch, with:<\/p><blockquote/);
  const shownWithTheTask = correctionMarkup({ ...passed, personNotes: [{ at: asked, by: 'ann', name: 'Ann', text: sent.note }] }, { viewer: me });
  assert.match(shownWithTheTask, /from the same branch\. The words stand with the task\./);
  assert.doesNotMatch(shownWithTheTask, /<blockquote/, 'the same words do not stand on the page twice');
  assert.equal(correctionMarkup(detail(sent, { shifts: [...passed.shifts, { ...next, id: 's3' }] }), { viewer: me }), '', 'a later attempt has its own story');
});

test('a correction that did not arrive says why, and what to do when the agent did stop', () => {
  const failed = correction({ state: 'failed', settledAt: '2026-12-20T09:41:00.000Z', reason: 'The agent did not stop within half an hour.' });
  const html = correctionMarkup(detail(failed), { viewer: me });
  assert.match(html, /The correction did not reach the agent/);
  assert.match(html, /The agent did not stop within half an hour\. Send it again if it still matters\./);
  assert.match(html, /Send it again<\/span>|Send it again<\/button>/);
  const parked = detail(failed, { runs: [], takeOver: { state: 'taken_over', by: 'ann' } });
  assert.match(correctionMarkup(parked, { viewer: me }), /Hand the work back yourself/);
});

test('the alert and the take-over panel offer the correction before anything else', () => {
  const alerts = [{ problem: 'repeat', title: 'Runs the same command again and again', ask: 'Look at what the command says.', reason: 'It ran 5 times', since: '2026-12-20T09:05:00Z', endedAt: null }];
  const box = offCourseBox([{ runId: '7', alerts }], { workItemId: '42', now: Date.parse(asked), correct: '<button>Correct it</button>', actions: ['<button>Take control</button>'] });
  assert.ok(box.indexOf('Correct it') < box.indexOf('Take control'));
  assert.match(takeOverMarkup(detail(), { viewer: me, correct: '<button>Correct it</button>' }), /<button>Correct it<\/button>/);
});
