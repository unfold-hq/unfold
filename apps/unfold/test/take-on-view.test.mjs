import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mayTakeOn, takeOnLists } from '../public/core/take-on.js';
import { handBackDialog } from '../public/screens/take-on/hand-back.js';
import { takeOnPage } from '../public/screens/take-on/page.js';
import { wordsOn } from './words-support.mjs';

const now = Date.parse('2026-11-20T10:00:00Z');
const target = { forge: 'forgejo', owner: 'acme', repo: 'shop', baseBranch: 'main' };
const operator = { id: 'ryan', role: 'operator' };
const viewer = { id: 'sam', role: 'viewer' };

function data(extra = {}) {
  return {
    demo: false,
    teams: ['delivery', 'research'],
    errors: {},
    waiting: [
      { id: '105', team: 'delivery', state: 'awaiting_review', title: 'Round half-cent totals', createdAt: '2026-11-20T07:00:00Z', updatedAt: '2026-11-20T09:00:00Z', provider: 'vikunja', externalId: 'VIK-105', target, closeReason: 'plan_exhausted', latestShift: null, spentUsd: 1.5, pullRequestUrl: '' },
      { id: '110', team: 'delivery', state: 'needs_human', title: 'Finish the VAT rounding by hand', createdAt: '2026-11-20T07:00:00Z', updatedAt: '2026-11-20T09:30:00Z', provider: 'vikunja', externalId: 'VIK-110', target, closeReason: 'taken_over', latestShift: { round: 2, closeReason: 'taken_over', budgetUsd: 3, spentUsd: 1.25, reservedUsd: 0, closedAt: '2026-11-20T09:30:00Z' }, spentUsd: 1.25, pullRequestUrl: '' },
      { id: '108', team: 'delivery', state: 'needs_human', title: 'Show VAT per line', createdAt: '2026-11-20T07:00:00Z', updatedAt: '2026-11-20T09:30:00Z', provider: 'vikunja', externalId: 'VIK-108', target, closeReason: 'plan_exhausted', latestShift: null, spentUsd: 0, pullRequestUrl: '' },
      { id: '107', team: 'research', state: 'proposed', title: 'Clarify the research markets with a very long title that must wrap on a phone rather than be cut off', createdAt: '2026-11-20T09:50:00Z', updatedAt: '2026-11-20T09:50:00Z', provider: 'ploeg', externalId: 'run-46-1', target: null, closeReason: null, latestShift: null, spentUsd: null, pullRequestUrl: '', sourceWorkItemId: '104', sourceTitle: 'Define the research brief', createdKind: 'clarify', ready: false },
    ],
    active: [
      { id: '102', team: 'delivery', state: 'leased', title: 'Prepare a regression investigation', createdAt: '2026-11-20T08:00:00Z', updatedAt: '2026-11-20T09:55:00Z', provider: 'vikunja', externalId: 'VIK-102', target, closeReason: null, latestShift: { round: 1, closeReason: null, budgetUsd: 2.5, spentUsd: 0.4, reservedUsd: 0.1, closedAt: null }, spentUsd: 0.4, pullRequestUrl: '' },
      { id: '103', team: 'delivery', state: 'queued', title: 'Document the order verification workflow', createdAt: '2026-11-20T08:00:00Z', updatedAt: '2026-11-20T09:58:00Z', provider: 'vikunja', externalId: 'VIK-103', target, closeReason: null, latestShift: null, spentUsd: null, pullRequestUrl: '' },
    ],
    running: [],
    recent: [],
    refused: [],
    ...extra,
  };
}

test('Take on lists proposals to approve, taken-over work to hand back and running or queued work to stop, nothing else', () => {
  const lists = takeOnLists(data());
  assert.deepEqual(lists.approve.map(item => item.id), ['107']);
  assert.deepEqual(lists.handBack.map(item => item.id), ['110']);
  assert.deepEqual(lists.stop.map(item => item.id), ['102', '103']);
  assert.deepEqual(takeOnLists(null), { approve: [], handBack: [], stop: [] });
});

test('each row names its Team, what it is and its cost, with one action wired to the existing confirmations', () => {
  const html = takeOnPage({ data: data(), error: null }, operator, now), words = wordsOn(html);
  assert.match(words, /^2 Work Items wait for you 2 Work Items run or wait for an agent\. You can stop each of them\./);
  assert.match(words, /Needs refinement/);
  assert.match(words, /research .*found while working on “Define the research brief”/);
  assert.match(html, /id="take-on-approve-107"[^>]*data-action="take-on-approve"[^>]*data-id="107"/);
  assert.match(html, /id="take-on-hand-back-110"[^>]*data-action="take-on-hand-back"[^>]*data-id="110"/);
  assert.match(html, /id="take-on-stop-102"[^>]*data-action="take-on-stop"[^>]*data-id="102"/);
  assert.match(html, /id="take-on-stop-103"[^>]*data-action="take-on-stop"[^>]*data-id="103"/);
  assert.match(words, /An agent works on it now delivery Vikunja VIK-102 US\$ 0,40 of US\$ 2,50/);
  assert.match(words, /Waits for a worker delivery Vikunja VIK-103 [^U]*Stop/, 'a queued row that spent nothing names no amount');
  assert.doesNotMatch(html, /take-on-[a-z-]+-105|take-on-[a-z-]+-108/, 'review and other Needs you rows are not work to take on here');
  assert.match(html, /href="#work\/107"/);
});

test('a viewer reads the list without buttons and is told who decides', () => {
  const html = takeOnPage({ data: data(), error: null }, viewer, now);
  assert.doesNotMatch(html, /data-action="take-on-/);
  assert.match(wordsOn(html), /^You can read this work An operator or administrator approves it, hands it back or stops it\./);
  assert.equal(mayTakeOn(viewer), false);
  assert.equal(mayTakeOn({ role: 'admin' }), true);
  assert.equal(mayTakeOn(null), false);
});

test('the demo shows no spend', () => {
  assert.doesNotMatch(wordsOn(takeOnPage({ data: data({ demo: true }), error: null }, operator, now)), /US\$/);
});

test('nothing to take on, a failed first read and a failed part each say so', () => {
  assert.match(takeOnPage({ data: data({ waiting: [], active: [] }), error: null }, operator, now), /Nothing to take on/);
  const failed = takeOnPage({ data: null, error: { message: 'Ploeg did not answer.' } }, operator, now);
  assert.match(failed, /Could not load the work you can take on/);
  assert.match(failed, /data-action="ploeg-reload"/);
  const partial = takeOnPage({ data: data({ active: [], errors: { active: 'Ploeg timed out.' } }), error: null }, operator, now);
  assert.match(wordsOn(partial), /Could not read this part Ploeg timed out\./);
  assert.match(takeOnPage({ data: null, error: null }, operator, now), /aria-busy="true"/);
});

test('labels are escaped', () => {
  const html = takeOnPage({ data: data({ waiting: [{ ...data().waiting[3], title: '<img src=x onerror=alert(1)>', team: '<b>x</b>' }], active: [] }), error: null }, operator, now);
  assert.doesNotMatch(html, /<img src=x|<b>x<\/b>/);
  assert.match(wordsOn(html), /<img src=x onerror=alert\(1\)>/);
});

test('the hand-back dialog says what resumes and on which budget, and refuses without a live button when Ploeg would', () => {
  const detail = { demo: false, item: { id: '110', title: 'Finish the VAT rounding by hand', provider: 'vikunja', externalId: 'VIK-110', latestShift: { budgetUsd: 3, spentUsd: 1.25, reservedUsd: 0 } }, shifts: [] };
  const submit = html => html.match(/<button[^>]*type="submit"[^>]*>/)[0];
  const open = handBackDialog(detail, { enabled: true, reason: '', actFor: null });
  assert.match(open, /data-form="take-on-hand-back" data-id="110"/);
  assert.match(wordsOn(open), /Ploeg resumes the Round that stopped on the same branch, from your latest commit, with the budget the attempt had left\./);
  assert.match(wordsOn(open), /Spend so far US\$ 1,25/);
  assert.doesNotMatch(submit(open), / disabled/);
  const refused = handBackDialog(detail, { enabled: false, reason: 'sam took this over.', actFor: null });
  assert.match(wordsOn(refused), /You cannot hand this back sam took this over\./);
  assert.match(submit(refused), / disabled/);
  assert.match(wordsOn(handBackDialog({ ...detail, demo: true }, { enabled: false, reason: 'The demo restarts nothing.', actFor: null })), /Not available in the demo The demo restarts nothing\./);
  assert.match(wordsOn(handBackDialog(detail, { enabled: true, reason: '', actFor: 'sam' })), /Hand back for sam\?/);
});
