import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSendBack } from '../public/screens/work/review.js';
import { detailMarkup } from '../public/screens/work/detail.js';
import { sendBackMarkup, sendBackNotice } from '../public/screens/now/start.js';

const at = '2026-09-20T10:00:00Z';
const pullRequestUrl = 'https://forge.test/acme/shop/pulls/9';

function reviewed({ state = 'awaiting_review', closedAt = at, links = [pullRequestUrl] } = {}) {
  const shift = { id: '7', workItemId: '50', team: 'delivery', branch: 'agent/50', round: 2, budgetUsd: 2.5, spentUsd: 1, reservedUsd: 0, openedAt: at, closedAt, closeReason: 'review_approved' };
  const item = { id: '50', provider: 'clickup', externalId: '86abc', revision: 'r1', team: 'delivery', state, title: 'Fix rounding', description: '', descriptionMarkdown: '', url: '', priority: 1, attempts: 1, infraFailures: 0, nextEligibleAt: null, target: { forge: 'gitlab', owner: 'acme', repo: 'shop', baseBranch: 'main' }, createdAt: at, updatedAt: at, latestShift: shift };
  const run = { id: '13', shiftId: '7', workItemId: '50', team: 'delivery', role: 'builder', round: 1, writes: true, state: 'finished', outcome: 'pr_opened', links, startedAt: at, finishedAt: at, expiresAt: null, summary: '', stuckReason: '', findings: '', verdict: '', failureReason: null, authorizedUsd: 1, usage: null, costStatus: 'unknown' };
  return { item, shifts: [shift], runs: [run], checkpoints: [], events: [], truncated: { shifts: false, runs: false, checkpoints: false, events: false }, demo: false };
}

const model = extra => ({ lane: 'awaiting_review', team: 'delivery', detailId: '50', listHref: '#work', canCancel: true, canWrite: true, canAddContext: true, sessions: [], ...extra });
const button = /<button[^>]*data-action="work-send-back"/;

test('a person who may write sends work that waits for review back from its page', () => {
  assert.match(detailMarkup(reviewed(), model()), button);
  assert.match(detailMarkup(reviewed(), model()), /Not what you meant\? Say what is missing, and the agents continue on the same pull request\./);
  assert.doesNotMatch(detailMarkup(reviewed(), model({ canWrite: false })), button, 'a viewer cannot');
});

test('Send back is offered only where Ploeg takes the work back', () => {
  const writer = { canWrite: true };
  assert.equal(canSendBack(reviewed(), writer), true);
  assert.equal(canSendBack(reviewed({ closedAt: null }), writer), false, 'an attempt is still open');
  assert.equal(canSendBack(reviewed({ state: 'done' }), writer), false, 'the pull request is merged');
  assert.equal(canSendBack(reviewed({ links: [] }), writer), false, 'there is no pull request to continue on');
  assert.equal(canSendBack(reviewed(), { ...writer, sessions: [{ id: 's1', execution: { workItemId: '50' } }] }), false, 'an Unfold session drives it');
});

test('work the agents approved and handed back for the merge can be sent back too', () => {
  const approved = reviewed({ state: 'needs_human' });
  approved.item = { ...approved.item, latestShift: approved.shifts[0], pullRequestState: 'open' };
  assert.equal(canSendBack(approved, { canWrite: true }), true);
  assert.match(detailMarkup(approved, model({ lane: 'needs_human' })), button);
  approved.item.pullRequestState = 'closed';
  assert.equal(canSendBack(approved, { canWrite: true }), false, 'its pull request is closed');
});

test('an attempt that changed nothing says that the pull request does not hold what you asked for', () => {
  const approved = reviewed({ state: 'needs_human' });
  approved.item = { ...approved.item, latestShift: approved.shifts[0], pullRequestState: 'open' };
  assert.doesNotMatch(detailMarkup(approved, model({ lane: 'needs_human' })), /changed nothing/);
  approved.runs[0].outcome = 'no_change_needed';
  assert.match(detailMarkup(approved, model({ lane: 'needs_human' })), /The last attempt changed nothing, and the agent reviewers approved the pull request as it already was\. Changes you asked for are not in it\./);
});

test('the Send back dialog names the pull request and the cost and asks what is not right yet', () => {
  const { item } = reviewed();
  const html = sendBackMarkup(item, { pullRequest: '#9' });
  assert.match(html, /^<form data-form="work-send-back" /);
  assert.match(html, /<h2 id="confirm-title">Send “Fix rounding” back\?<\/h2>/);
  assert.match(html, /The agents of Team delivery read what you write here and continue on pull request #9\. A new attempt spends from Team delivery’s budget, up to US\$\s2,50 like the last one\./);
  assert.match(html, /<textarea id="work-send-back-note" name="note" maxlength="4096" rows="4" required /);
  assert.match(sendBackMarkup(item, { note: 'Look at </textarea><b>#7' }), />Look at &lt;\/textarea&gt;&lt;b&gt;#7<\/textarea>/, 'the dialog can open with a text, escaped');
  assert.match(sendBackMarkup(item), /id="work-send-back-note"[^>]* rows="4"/);
  assert.match(sendBackMarkup(item, { note: `This differs:\n${'- A line about one text\n'.repeat(5)}${'long '.repeat(40)}` }), /id="work-send-back-note"[^>]* rows="10"/, 'the box shows the whole text it opens with');
  assert.match(sendBackMarkup(item, { missing: 'Write what is not right yet.' }), /aria-invalid="true" aria-describedby="work-send-back-missing"[^]*id="work-send-back-missing" role="alert">Write what is not right yet\.</);
  assert.match(sendBackMarkup(item, { error: 'Conflict' }), /<div role="alert">[^]*Ploeg did not take it back[^]*Conflict/);
  assert.match(sendBackMarkup(item, { demo: true }), /This is the demo: nothing restarts and nothing is spent\./);
});

test('text from the tracker, Ploeg and the forge is escaped in the Send back dialog', () => {
  const hostile = '<img src=x onerror=alert(1)>';
  const html = sendBackMarkup({ ...reviewed().item, title: hostile, team: hostile }, { pullRequest: hostile, error: hostile, missing: hostile });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

test('the notice says the work went back, or that the demo sent nothing', () => {
  const { item } = reviewed();
  assert.equal(sendBackNotice(item, { fromRound: 1 }), 'Sent “Fix rounding” back. The agents continue with what you wrote.');
  assert.equal(sendBackNotice(item, { demo: true }), 'This is the demo: nothing was sent back and nothing was spent.');
});
