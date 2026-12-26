import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimatePage } from '../public/core/refine-estimate.js';
import { readFileSync } from 'node:fs';
import { offerText } from '../public/core/refine-proposal.js';

const range = { low: 100_000, expected: 200_000, high: 400_000 };
const story = { id: 'st-1', epicId: 'e-1', title: 'Send <slips>', state: 'approved' };
const model = (estimate = {}, offer = {}) => ({
  refinement: { id: 'rf-1', language: 'en', epics: [{ id: 'e-1', title: 'Billing', outcome: 'Slips leave by themselves' }], stories: [story] }, open: new Set(), admin: false, side: 'agency',
  amount: {
    ready: true, mayEdit: true, payback: null, proof: null, rateCents: 10_000, choices: { given: {}, dropped: [], budgetCents: null, yearlyWorthCents: null },
    offer: { name: 'Portal', client: '', purpose: '', core: [], includes: [], unseen: [], mostUnseen: false, amountCents: { low: 300_000, high: 300_000 }, weeks: 6, startOn: null, endsOn: null, parts: [], assumes: [], open: [], postponed: [], excludes: [], ...offer },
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
  const offer = {
    client: 'Bakker', purpose: 'Bonnen raken niet meer kwijt.', core: ['Elke bon komt binnen'], includes: ['Overleg', 'Testen'], startOn: '2027-01-18', endsOn: '2027-03-01', open: ['Welk systeem?'], postponed: [{ what: 'Klantportaal', why: 'Fase twee' }], excludes: ['Hosting'], assumes: [{ ask: 'Wie?', answer: 'Wij' }],
    parts: [{ title: 'Facturen', outcome: 'Gaan vanzelf', from: 1, to: 3, screens: [{ name: 'Overzicht', gives: ['Alle facturen'] }] }], unseen: ['Koppeling met de boekhouding'], mostUnseen: true,
  };
  const shown = { ...model({}, offer), side: 'client' };
  shown.refinement.language = 'nl';
  const page = estimatePage(shown), text = offerText(shown.amount.offer, null, 'nl'), article = page.slice(page.indexOf('<article'));
  assert.match(article, /week 1 tot 3/);
  for (const said of [article, text]) {
    for (const part of ['Bonnen raken niet meer kwijt.', 'exclusief btw', 'inclusief overleg en testen', '1 maart 2027', 'binnen 6 weken, met een start op 18 januari 2027', 'Wat je krijgt: 1 scherm', 'Alle facturen', 'waar het meeste werk zit', 'Koppeling met de boekhouding', 'Wat we bewust later doen', 'Fase twee', 'Wat we van jullie nodig hebben']) assert.ok(said.includes(part), part);
    assert.doesNotMatch(said, /Goes by|Not included|What you|\bto\b/);
  }
});

test('a chapter without anything in it is left out, and a range says why it is one', () => {
  const page = estimatePage({ ...model({}, { amountCents: { low: 200_000, high: 700_000 } }), side: 'client' });
  assert.match(page, /This is a range/);
  assert.doesNotMatch(page, /Summary|Not included|What we need from you/);
});

test('ordinary work that names an outside system asks for a look at its kind', () => assert.match(estimatePage(model({ attention: [{ code: 'outside_system', storyIds: ['st-1'] }] })), /names an outside system but counts as ordinary work/));

test('the proposal keeps its styles to itself, because other pages have a .proposal of their own', () => {
  const styles = readFileSync(new URL('../public/styles/refine.css', import.meta.url), 'utf8');
  assert.deepEqual(styles.split('\n').filter(line => /(?<!\.refine-option)\.proposal\b/.test(line)), []);
});
