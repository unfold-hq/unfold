import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inShort } from '../public/core/in-short.js';
import { shortStanding } from '../public/screens/insights/short.js';
import { wordsOn } from './words-support.mjs';

const economics = (extra = {}) => ({ merged: 7, settledUsd: 0.54, unsettled: { runs: 0, usd: 0 }, unknown: { runs: 0 }, truncated: false, scanned: 17, pace: { workItems: 7, agentSeconds: 720, personSeconds: 18_000 }, ...extra });
const said = (extra, workItems = { awaitingReview: 8, needsHuman: 1 }) => {
  const { head, lines } = inShort({ economics: extra === null ? null : economics(extra), workItems, windowName: '7 days' });
  return wordsOn([head, ...lines].filter(Boolean).join(' | '));
};

test('Insights says in sentences what was merged, what it cost, who it waited for and what waits now', () => {
  const all = said({});
  assert.match(all, /^7 pieces of work were merged in the last 7 days, for US\$ 0,54 \| That is what the models cost, failed attempts included\./);
  assert.match(all, /Typically agents worked 12 min on one\. It waited 5 h for a person: for an answer, a review or the merge\./);
  assert.match(all, /Right now 8 wait for a review and 1 waits for an answer or a decision\.$/);
});

test('it says how much of what was merged was undone later', () => {
  assert.match(said({ undone: 1 }), /failed attempts included\. 1 of them was undone later\./);
  assert.match(said({ undone: 2 }), /2 of them were undone later\./);
  assert.match(said({ merged: 1, undone: 1 }), /1 piece of work was merged.* It was undone later\./);
  assert.doesNotMatch(said({ undone: 0 }), /undone/);
});

test('it never claims more than was measured', () => {
  assert.match(said({ unknown: { runs: 1 } }), /for at least US\$ 0,54/);
  assert.match(said({ merged: 0, pace: { workItems: 0, agentSeconds: null, personSeconds: null } }), /Nothing was merged in the last 7 days \| Right now/);
  assert.match(said({ truncated: true }), /read 17 Work Items and stopped there/);
  assert.match(said({ merged: 1, pace: { workItems: 1, agentSeconds: 90, personSeconds: 20 } }), /1 piece of work was merged.*Agents worked 1 min on it\. It hardly waited for a person\./);
  assert.match(said(null, { awaitingReview: 0, needsHuman: 0 }), /^Right now nothing waits for a person\.$/);
  assert.match(said({ pace: undefined }), /merged in the last 7 days.*Right now/);
});

test('it says what people did themselves, apart from the figures about agents, and that nobody waits for it', () => {
  const people = (ownWork, workItems) => said({ ownWork: { merged: 0, working: 0, settledUsd: 0, ...ownWork } }, workItems);
  assert.match(people({ merged: 2 }), /People finished 2 themselves\. Those are not in the figures about agents\./);
  assert.match(said({ merged: 0, pace: undefined, ownWork: { merged: 1, working: 0, settledUsd: 0 } }), /Nothing agents made was merged in the last 7 days \| People finished 1 themselves\./);
  assert.match(people({ merged: 2, working: 1 }), /People finished 2 themselves and work on 1 now\./);
  assert.match(people({ working: 1 }), /People themselves work on 1 now\./);
  assert.doesNotMatch(people({}), /People/);
  assert.match(people({ working: 1 }, { awaitingReview: 0, needsHuman: 1 }), /Right now nothing waits for a person\./);
});

test('it names work that failed again and again beside a review and a decision, and nothing about agents that still work', () => {
  const now = extra => said(null, { awaitingReview: 0, needsHuman: 0, ...extra });
  assert.equal(now({ stale: 1 }), 'Right now 1 stopped after failing again and again.');
  assert.equal(now({ awaitingReview: 2, needsHuman: 1, stale: 1 }), 'Right now 2 wait for a review, 1 waits for an answer or a decision and 1 stopped after failing again and again.');
  assert.equal(now({ leased: 2, queued: 3 }), 'Right now nothing waits for a person.');
});

test('the first line of Insights says what is known while the costs are read, when they cannot be, and in the demo', () => {
  const workItems = { awaitingReview: 0, needsHuman: 0, done: 21, withdrawn: 1 }, head = (view, demo = false) => wordsOn(shortStanding({ data: { demo, totals: { workItems } }, ...view }, '7 days'));
  assert.match(head({ economics: economics() }), /^7 pieces of work were merged/);
  assert.match(head({}), /^Adding up the last 7 days Right now nothing waits for a person\. Get this every Monday$/);
  assert.match(head({ economicsError: { code: 'ploeg_unavailable' } }), /^What was merged could not be read /);
  assert.match(head({}, true), /^21 of 22 pull requests merged Right now nothing waits for a person\.$/);
});
