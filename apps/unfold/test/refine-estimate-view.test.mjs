import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimatePage } from '../public/core/refine-estimate.js';

const range = { low: 100_000, expected: 200_000, high: 400_000 };
const story = { id: 'st-1', epicId: 'e-1', title: 'Send <slips>', state: 'approved' };
const model = (estimate = {}) => ({
  refinement: { id: 'rf-1', language: 'en', epics: [{ id: 'e-1', title: 'Billing', outcome: 'Slips leave by themselves' }], stories: [story] }, open: new Set(), admin: false, side: 'agency',
  amount: {
    ready: true, mayEdit: true, payback: null, proof: null, rateCents: 10_000, choices: { given: {}, dropped: [], budgetCents: null, yearlyWorthCents: null },
    offer: { name: 'Portal', client: '', amountCents: { low: 100_000, high: 400_000 }, parts: [], assumes: [], open: [], excludes: [] },
    estimate: { stories: [], hours: range, amountCents: range, surcharges: [], narrows: { questions: [], confirm: null }, epics: [], core: null, open: [], excludes: [], attention: [], ...estimate },
  },
});

test('the estimate says what makes the range smaller and by how much', () => {
  const page = estimatePage(model({ narrows: { questions: [{ ask: 'Who <cleans> the list?', storyIds: ['st-1'], byCents: 120_000 }], confirm: { storyIds: ['st-1'], byCents: 50_000 } } }));
  assert.match(page, /Make the range smaller/);
  assert.match(page, /Who &lt;cleans&gt; the list\?/);
  assert.match(page, /confirm the hours of “Send &lt;slips&gt;”/);
  assert.doesNotMatch(page, /<slips>|<cleans>/);
});

test('with nothing left to settle the estimate gives no advice on the range', () => assert.doesNotMatch(estimatePage(model()), /Make the range smaller/));

test('ordinary work that names an outside system asks for a look at its kind', () => assert.match(estimatePage(model({ attention: [{ code: 'outside_system', storyIds: ['st-1'] }] })), /names an outside system but counts as ordinary work/));
