import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approveDialog, rejectDialog } from '../public/screens/proposed/dialogs.js';
import { proposedPage } from '../public/screens/proposed/page.js';
import { proposalCreator } from '../public/screens/proposed/proposal.js';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { now } from './feeds-support.mjs';
import { wordsOn } from './words-support.mjs';

const items = ploegDemo.items.filter(item => item.state === 'proposed').map(item => ({ ...item, sourceTitle: ploegDemo.items.find(entry => entry.id === item.sourceWorkItemId).title }));
const everyId = new Set(items.map(item => String(item.id)));
const draw = (view, role = 'operator') => proposedPage({ items, busy: false, demo: false, truncated: false, ...view }, { role }, now);

test('only operators and administrators see Approve and Reject; a viewer reads who decides', () => {
  for (const role of ['admin', 'operator']) {
    const html = draw({}, role);
    assert.equal(html.match(/data-action="ploeg-approve"/g).length, 2);
    assert.equal(html.match(/data-action="ploeg-reject"/g).length, 2);
    assert.match(wordsOn(html), /^2 proposals wait for your answer .*no amounts are shown\./);
  }
  const viewer = draw({}, 'viewer');
  assert.doesNotMatch(viewer, /data-action="ploeg-(approve|reject)"/);
  assert.match(wordsOn(viewer), /^2 proposals wait for an answer You can read proposed work\. An operator or administrator approves or rejects it\./);
  assert.match(wordsOn(draw({ truncated: true })), /^More than 2 proposals wait/);
  assert.match(wordsOn(draw({ items: [] })), /No proposed work waits for you/);
});

test('a proposal says what kind it is and what is missing on its line, and opens into where it came from and who pays', () => {
  const closed = wordsOn(draw({})), open = draw({ unfolded: everyId }), words = wordsOn(open);
  assert.match(closed, /Discovered work/);
  assert.match(closed, /Clarification/);
  assert.match(closed, /Needs refinement/);
  assert.doesNotMatch(closed, /Pays for it/);
  assert.match(open, /<a href="#work\/105">Round half-cent totals consistently<\/a>/);
  assert.match(words, /Proposed by An agent in Run 53/);
  assert.match(words, /Repository example\/order-service Pays for it The delivery Team’s budget/);
  assert.match(words, /Repository Not routed\. No routing rule matched a repository/);
  const unknown = wordsOn(draw({ unfolded: everyId, items: [{ ...items[0], sourceWorkItemId: undefined, createdKind: undefined, ready: undefined, sourceTitle: '', externalId: 'VIK-9' }] }));
  assert.match(unknown, /Kind not reported/);
  assert.match(unknown, /Source Work Item not reported Proposed by An agent of the delivery Team/);
  assert.doesNotMatch(unknown, /Needs refinement/);
  assert.equal(proposalCreator({ externalId: 'run-46-1', team: 'research' }), 'An agent in Run 46');
});

test('a brief is Markdown with its text escaped, and the line shows its first sentence', () => {
  const entry = { ...items[0], descriptionMarkdown: '## Why\n\nCover **negative** _totals_ in `order_total_test`. <script>alert(1)</script>\n\nSecond paragraph.' };
  const open = draw({ items: [entry], unfolded: everyId });
  assert.match(open, /<strong>negative<\/strong>/);
  assert.match(open, /<code>order_total_test<\/code>/);
  assert.doesNotMatch(open, /<script>/);
  const closed = wordsOn(draw({ items: [entry] }));
  assert.match(closed, /Cover negative totals in order_total_test\. /);
  assert.doesNotMatch(closed, /Second paragraph|Why/);
  assert.match(wordsOn(draw({ items: [{ ...entry, descriptionMarkdown: '' }], unfolded: everyId })), /No brief reported\./);
});

test('one answer at a time: while a proposal is approved the other buttons wait', () => {
  const html = draw({ busy: items[0].id }), buttons = [...html.matchAll(/<button[^>]*data-action="ploeg-(?:approve|reject)"[^>]*>/g)].map(([button]) => button);
  assert.equal(buttons.length, 4);
  assert(buttons.every(button => / disabled/.test(button)));
  assert.equal(buttons.filter(button => /aria-busy="true"/.test(button)).length, 1);
});

test('the approve question names whose budget is spent, and rejecting asks for a reason and says what really happens', () => {
  const entry = { id: '107', team: 'research', title: 'Clarify <markets>', target: null, provider: 'ploeg', ready: false };
  const approve = approveDialog(entry, false), asked = wordsOn(approve);
  assert.match(approve, /<form [^>]*method="dialog"/);
  assert.match(asked, /Approve this proposal\? Clarify <markets>/);
  assert.match(asked, /Pays for it The research Team’s budget\. Ploeg does not report that budget to Unfold yet, so Unfold cannot show the amount\./);
  assert.match(asked, /Repository Not routed\. No routing rule matched a repository/);
  assert.match(asked, /Readiness Needs refinement\./);
  assert.match(approve, /value="cancel"[^>]*>[\s\S]*Keep it proposed[\s\S]*value="confirm"[^>]*>[\s\S]*Approve and queue/);
  assert.doesNotMatch(asked, /Demo:/);
  assert.match(wordsOn(approveDialog(entry, true)), /Demo: approving changes only this demo’s sample data\. Nothing is dispatched and nothing is spent\./);
  const reject = rejectDialog(entry, false);
  assert.match(reject, /data-form="ploeg-reject" data-id="107"/);
  assert.match(wordsOn(reject), /Ploeg marks it Done without running it and keeps your reason in its history\./);
  assert.match(reject, /<label[^>]*for="proposal-reject-reason"[^>]*>Reason<\/label>/);
  assert.match(reject, /<textarea[^>]*id="proposal-reject-reason"[^>]* required/);
  assert.match(reject, /data-action="ploeg-dialog-close"[^>]*>[\s\S]*Keep it proposed/);
  assert.match(wordsOn(rejectDialog(entry, true)), /In this demo the proposal is withdrawn from the sample data\. Nothing is dispatched\./);
  const refused = rejectDialog(entry, false, { error: 'Ploeg did not answer.', reason: 'Not now' });
  assert.match(refused, /aria-invalid="true"[\s\S]*>Not now<\/textarea>/);
  assert.match(wordsOn(refused), /Ploeg did not answer\./);
});
