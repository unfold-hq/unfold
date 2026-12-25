import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inShort } from '../public/core/in-short.js';

const economics = (extra = {}) => ({ merged: 7, settledUsd: 0.54, unsettled: { runs: 0, usd: 0 }, unknown: { runs: 0 }, truncated: false, scanned: 17, pace: { workItems: 7, agentSeconds: 720, personSeconds: 18_000 }, ...extra });
const said = (extra, workItems = { awaitingReview: 8, needsHuman: 1 }) => inShort({ economics: extra === null ? null : economics(extra), workItems, windowName: '7 days' }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('Insights says in sentences what was merged, what it cost, who it waited for and what waits now', () => {
  const all = said({});
  assert.match(all, /7 pieces of work were merged in the last 7 days, for US\$ 0,54 in model use, failed attempts included\./);
  assert.match(all, /Typically agents worked 12 min on one\. It waited 5 h for a person: for an answer, a review or the merge\./);
  assert.match(all, /Right now 8 wait for a review and 1 waits for an answer or a decision \./);
  assert.match(inShort({ economics: economics(), workItems: { awaitingReview: 0, needsHuman: 0 }, windowName: '7 days' }), /<a href="#settings\/notifications">Get this every Monday morning<\/a>/);
});

test('it never claims more than was measured', () => {
  assert.match(said({ unknown: { runs: 1 } }), /for at least US\$ 0,54/);
  assert.match(said({ merged: 0, pace: { workItems: 0, agentSeconds: null, personSeconds: null } }), /Nothing was merged in the last 7 days\. Right now/);
  assert.match(said({ truncated: true }), /read 17 Work Items and stopped there/);
  assert.match(said({ merged: 1, pace: { workItems: 1, agentSeconds: 90, personSeconds: 20 } }), /1 piece of work was merged.*Agents worked 1 min on it\. It hardly waited for a person\./);
  assert.match(said(null, { awaitingReview: 0, needsHuman: 0 }), /^ Right now nothing waits for a person\. Get this every Monday morning $/);
  assert.match(said({ pace: undefined }), /merged in the last 7 days.*Right now/);
});
