import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimatePage, offerText } from '../public/core/refine-estimate.js';

const range = { low: 100_000, expected: 200_000, high: 400_000 };
const story = { id: 'st-1', epicId: 'e-1', title: 'Send <slips>', state: 'approved' };
const model = (estimate = {}, offer = {}) => ({
  refinement: { id: 'rf-1', language: 'en', epics: [{ id: 'e-1', title: 'Billing', outcome: 'Slips leave by themselves' }], stories: [story] }, open: new Set(), admin: false, side: 'agency',
  amount: {
    ready: true, mayEdit: true, payback: null, proof: null, rateCents: 10_000, choices: { given: {}, dropped: [], budgetCents: null, yearlyWorthCents: null },
    offer: { name: 'Portal', client: '', amountCents: { low: 300_000, high: 300_000 }, weeks: 6, startOn: null, endsOn: null, parts: [], assumes: [], open: [], later: [], excludes: [], ...offer },
    estimate: { stories: [], hours: range, amountCents: range, surcharges: [], narrows: { questions: [], confirm: null }, safe: { amountCents: 300_000, hours: 30, parts: { expected: 200_000, open: 0, unconfirmed: 60_000, rest: 40_000 }, past: { within: 6, of: 7 } }, timeline: null, readiness: { say: 'agree', openShare: 0, unprovenShare: 0, findOut: [] }, budget: null, epics: [], core: null, open: [], excludes: [], attention: [], ...estimate },
  },
});

test('the estimate names one amount to agree to, what it is made of and on how many finished projects it was enough', () => {
  const page = estimatePage(model());
  assert.match(page, /You can agree to this amount/);
  assert.match(page, /The amount to agree to<\/p><p class="estimate-amount">[^<]*3.000/);
  assert.match(page, /On 6 of your 7 finished projects this would have been enough/);
  assert.match(page, /Hours no developer looked at/);
  assert.doesNotMatch(page, /Questions nobody answered yet/);
});

test('an uncertain assignment says so and what to find out first', () => {
  const page = estimatePage(model({
    readiness: { say: 'find_out_first', openShare: 0.4, unprovenShare: 0, findOut: [{ kind: 'unproven', storyId: 'st-1', amountCents: 90_000 }] },
    narrows: { questions: [{ ask: 'Who <cleans> the list?', storyIds: ['st-1'], byCents: 120_000, byWeeks: 2 }], confirm: { storyIds: ['st-1'], byCents: 50_000 } },
  }, { amountCents: { low: 100_000, high: 400_000 } }));
  assert.match(page, /Too uncertain to agree to yet/);
  assert.match(page, /Find this out first/);
  assert.match(page, /Who &lt;cleans&gt; the list\?/);
  assert.match(page, /and the time by 2 weeks/);
  assert.match(page, /Try “Send &lt;slips&gt;” in a short test first/);
  assert.match(page, /confirm the hours of “Send &lt;slips&gt;”/);
  assert.doesNotMatch(page, /<slips>|<cleans>/);
});

test('the timeline gives a date, what fits before the deadline and until when agents may try', () => {
  const timeline = { weeks: 10, expectedWeeks: 6, roomWeeks: 4, hoursPerWeek: 20, paceBy: 'person', phases: [{ epicId: 'e-1', from: 1, to: 10, takeOverBy: 4 }], startOn: '2027-01-18', endsOn: '2027-03-29', expectedOn: '2027-03-01', deadline: { on: '2027-03-01', startBy: '2026-12-21', met: false, hoursPerWeek: 32, fits: [] } };
  const page = estimatePage(model({ timeline }));
  assert.match(page, /There are 4 weeks of room/);
  assert.match(page, /To make it, give it 32 building hours a week/);
  assert.match(page, /Take over by/);
});

test('with nothing left to settle the estimate gives no advice', () => assert.doesNotMatch(estimatePage(model()), /Make it surer/));

test('the client reads everything in their own language, on the page and in the copied text', () => {
  const offer = { client: 'Bakker', startOn: '2027-01-18', endsOn: '2027-03-01', open: ['Welk systeem?'], later: ['Klantportaal'], excludes: ['Hosting'], assumes: [{ ask: 'Wie?', answer: 'Wij' }], parts: [{ title: 'Facturen', outcome: 'Gaan vanzelf', from: 1, to: 3 }] };
  const shown = { ...model({}, offer), side: 'client' };
  shown.refinement.language = 'nl';
  const page = estimatePage(shown), text = offerText(shown.amount.offer, 'nl'), article = page.slice(page.indexOf('<article'));
  for (const said of [article, text]) {
    assert.match(said, /Klaar binnen 6 weken, van 18 januari 2027 tot 1 maart 2027/);
    assert.match(said, /week 1 tot 3/);
    assert.match(said, /Bewust niet in deze versie/);
    assert.doesNotMatch(said, /Goes by|Not included|Still open|\bto\b/);
  }
});

test('ordinary work that names an outside system asks for a look at its kind', () => assert.match(estimatePage(model({ attention: [{ code: 'outside_system', storyIds: ['st-1'] }] })), /names an outside system but counts as ordinary work/));
