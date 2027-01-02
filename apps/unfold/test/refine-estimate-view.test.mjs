import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settledStory } from '../public/core/refine.js';
import { estimatePage } from '../public/screens/refine/estimate.js';
import { comparePage } from '../public/screens/refine/compare.js';
import { wordsOn } from './words-support.mjs';
import { clientSide, offerText } from '../public/core/refine-proposal.js';

const range = { low: 100_000, expected: 200_000, high: 400_000 };
const story = { id: 'st-1', epicId: 'e-1', title: 'Send <slips>', state: 'approved' };
const model = (estimate = {}, offer = {}) => ({
  refinement: { id: 'rf-1', language: 'en', epics: [{ id: 'e-1', title: 'Billing', outcome: 'Slips leave by themselves' }], stories: [story], questions: [] }, open: new Set(), admin: false, side: 'agency',
  amount: {
    ready: true, mayEdit: true, payback: null, proof: null, rateCents: 10_000, choices: { given: {}, dropped: [], budgetCents: null, yearlyWorthCents: null }, contract: { place: null, terms: null, made: null },
    offer: { name: 'Portal', client: '', from: '', purpose: '', core: [], includes: [], once: [], monthly: [], sprints: null, systems: [], unseen: [], mostUnseen: false, amountCents: { low: 300_000, high: 300_000 }, weeks: 6, startOn: null, endsOn: null, parts: [], assumes: [], open: [], postponed: [], excludes: [], ...offer },
    estimate: { stories: [], hours: range, amountCents: range, surcharges: [], narrows: { questions: [], confirm: null }, safe: { amountCents: 300_000, hours: 30, parts: { expected: 200_000, open: 0, unconfirmed: 60_000, rest: 40_000 }, past: { within: 6, of: 7 } }, done: { often: 1, of: 1, seldom: [] }, timeline: null, readiness: { say: 'agree', openShare: 0, unprovenShare: 0, findOut: [] }, budget: null, risks: [], epics: [], core: null, open: [], excludes: [], attention: [], ...estimate },
  },
});

test('the estimate names one amount to agree to, what it is made of and on how many finished projects it was enough', () => {
  const page = estimatePage(model());
  assert.match(page, /You can agree to this amount/);
  assert.match(wordsOn(page), /The amount to agree to \S* ?3.000 /);
  assert.match(page, /On 6 of your 7 finished projects this would have been enough/);
  assert.match(page, /Hours no developer looked at/);
  assert.doesNotMatch(page, /Answers that are still open/);
});

test('an uncertain assignment says so and what to find out first', () => {
  const page = estimatePage(model({
    readiness: { say: 'find_out_first', openShare: 0.4, unprovenShare: 0, findOut: [{ kind: 'unproven', storyId: 'st-1', amountCents: 90_000 }] },
    narrows: { questions: [{ ask: 'Who <cleans> the list?', storyIds: ['st-1'], byCents: 120_000, byWeeks: 2 }], confirm: { storyIds: ['st-1'], byCents: 50_000 } },
  }, { amountCents: { low: 100_000, high: 400_000 } }));
  assert.match(page, /Too uncertain to agree to yet/);
  assert.match(page, /What to do first/);
  assert.match(page, /Who &lt;cleans&gt; the list\?/);
  assert.match(page, /1.200 and 2 weeks less/);
  assert.match(wordsOn(page), /Try “Send <slips>” in a short test/);
  assert.match(wordsOn(page), /Let a developer give the hours of “Send <slips>”/);
  assert.doesNotMatch(page, /<slips>|<cleans>/);
});

test('the timeline gives a date, what fits before the deadline and until when agents may try', () => {
  const timeline = { weeks: 10, expectedWeeks: 6, roomWeeks: 4, hoursPerWeek: 20, paceBy: 'person', phases: [{ epicId: 'e-1', from: 1, to: 10, takeOverBy: 4 }], startOn: '2027-01-18', endsOn: '2027-03-29', expectedOn: '2027-03-01', deadline: { on: '2027-03-01', startBy: '2026-12-21', met: false, hoursPerWeek: 32, fits: [] } };
  const page = estimatePage(model({ timeline }));
  assert.match(page, /There are 4 weeks of room/);
  assert.match(wordsOn(page), /To make [^<]*2027 Give it 32 building hours every week Count on 32 hours a week/);
  assert.match(page, /data-action="estimate-take"[^>]*data-field="hoursPerWeek"[^>]*data-value="32"/);
  assert.match(page, /Take over by/);
});

test('a missed budget and a missed deadline both show, beside what makes the deadline', () => {
  const timeline = { weeks: 10, expectedWeeks: 6, roomWeeks: 4, hoursPerWeek: 20, paceBy: 'person', phases: [], startOn: '2027-01-18', endsOn: '2027-03-29', expectedOn: '2027-03-01', deadline: { on: '2027-03-01', startBy: '2026-01-01', met: false, hoursPerWeek: 32, fits: ['e-1'] } };
  const page = estimatePage(model({ timeline, readiness: { say: 'above_budget', openShare: 0, unprovenShare: 0, findOut: [] }, budget: { amountCents: 100_000, holds: 0.2 } }));
  assert.match(page, /Not for this budget/);
  assert.match(page, /Not before [^<]*2027/);
  assert.match(wordsOn(page), /two steps Before that day: Billing/);
  assert.doesNotMatch(page, /Start by/);
});

test('fewer hours a week than earlier projects got still make the deadline when they are kept free, and the page says so', () => {
  const timeline = { weeks: 16, expectedWeeks: 10, roomWeeks: 6, hoursPerWeek: 14.2, paceBy: 'history', phases: [], startOn: '2027-01-18', endsOn: '2027-05-10', expectedOn: '2027-03-29', deadline: { on: '2027-05-01', startBy: '2026-01-01', met: false, hoursPerWeek: 13, fits: [] } };
  assert.match(wordsOn(estimatePage(model({ timeline }))), /Keep 13 building hours free for it every week Earlier projects got about 14, and some of them fewer\./);
  assert.match(wordsOn(estimatePage(model({ timeline: { ...timeline, deadline: { ...timeline.deadline, hoursPerWeek: 17 } } }))), /Give it 17 building hours every week Earlier projects got about 14, and some of them fewer\./);
  assert.match(wordsOn(estimatePage(model({ timeline: { ...timeline, paceBy: 'person' } }))), /Give it 13 building hours every week Count on 13/);
});

test('a start that still makes the deadline is taken over right there', () => {
  const startBy = `${new Date().getFullYear() + 2}-03-01`, on = `${new Date().getFullYear() + 2}-06-01`;
  const timeline = { weeks: 13, expectedWeeks: 10, roomWeeks: 3, hoursPerWeek: 20, paceBy: 'person', phases: [], startOn: `${startBy.slice(0, 4)}-04-01`, endsOn: `${startBy.slice(0, 4)}-07-01`, expectedOn: on, deadline: { on, startBy, met: false, hoursPerWeek: null, fits: [] } };
  assert.match(estimatePage(model({ timeline })), new RegExp(`Start by [^]*data-field="startOn"[^>]*data-value="${startBy}"[^>]*><span class="button-label">Start on `));
});

test('days the client reads that come before the promise are named once per day, and one in the summary can be changed there', () => {
  const page = (...where) => estimatePage(model({ attention: [{ code: 'earlier_date', endsOn: '2027-08-30', named: where.map(where => ({ on: '2027-05-01', where })) }] }));
  assert.match(page('', 'Billing'), /names [^<]*2027, in the summary and “Billing”, but you promise[^]*data-action="refine-summary"/);
  assert.doesNotMatch(page('Billing'), /refine-summary/);
});

test('with nothing left to settle the estimate gives no advice', () => assert.doesNotMatch(estimatePage(model()), /What to do first|What makes it safer/));

test('the client reads everything in their own language, on the page and in the copied text', () => {
  const offer = {
    client: 'Bakker', from: 'Bureau Noord', purpose: 'Bonnen raken niet meer kwijt.', core: ['Elke bon komt binnen'], includes: ['Overleg', 'Testen'], startOn: '2027-01-18', endsOn: '2027-03-01', open: ['Welk systeem?'], postponed: [{ what: 'Klantportaal', why: 'Fase twee', instead: 'De bon gaat per mail' }], excludes: ['Hosting'], assumes: [{ ask: 'Wie?', answer: 'Wij' }],
    once: [], monthly: [{ name: 'Beheer', cents: 12_550 }], sprints: { count: 3, weeks: 2 }, systems: ['het boekhoudpakket'],
    parts: [{ title: 'Facturen', outcome: 'Gaan vanzelf', from: 1, to: 3, screens: [{ name: 'Overzicht', gives: ['Alle facturen'] }], work: ['Facturen: overzicht'] }], unseen: ['Koppeling met de boekhouding'], mostUnseen: true,
  };
  const shown = { ...model({}, offer), side: 'client' };
  shown.refinement.language = 'nl';
  const page = estimatePage(shown), text = offerText(shown.amount.offer, null, 'nl'), article = page.slice(page.indexOf('<article'));
  assert.match(article, /week 1 tot 3/);
  for (const said of [article, text]) {
    for (const part of ['Bakker', 'Van Bureau Noord, ', 'Bonnen raken niet meer kwijt.', 'exclusief btw', 'inclusief overleg en testen', '1 maart 2027', 'binnen 6 weken, met een start op 18 januari 2027', 'Wat je krijgt: 1 scherm', 'Alle facturen', 'waar het meeste werk zit', 'Koppeling met de boekhouding', 'Wat we bewust later doen', 'Fase twee', 'Wat je nu wel krijgt', 'De bon gaat per mail', '3 sprints van 2 weken', 'Beheer', '125,50', 'Toegang tot het boekhoudpakket', 'dan kan de datum opschuiven', 'Wat we van jullie nodig hebben']) assert.ok(said.includes(part), part);
    assert.doesNotMatch(said, /Goes by|Not included|What you|\bto\b/);
  }
  assert.match(estimatePage({ ...shown, refinement: { ...shown.refinement, essence: { purpose: offer.purpose, core: offer.core } } }), /data-action="refine-summary"[^]*<article/);
});

test('a risk says what it costs and what to do, and invents no measure', () => {
  const risk = { storyIds: ['st-1'], byCents: 500_000, byWeeks: 2, proposal: '', firstStoryId: null, lookHours: null };
  const page = estimatePage(model({ risks: [{ ...risk, kind: 'outside', what: 'The books', firstStoryId: 'st-1' }, { ...risk, kind: 'question', what: 'Which <system>?', proposal: 'The old one' }, { ...risk, kind: 'unproven', what: 'Offline', lookHours: 7 }] }));
  assert.match(page, /and 2 weeks of work stand still/);
  assert.match(page, /finds out, so build that first/);
  assert.match(page, /Which &lt;system&gt;\?/);
  assert.match(page, /build your own proposal: .*The old one/);
  assert.match(page, /Look into it first, about 7.0 h|Look into it first, about 7 h/);
  assert.doesNotMatch(estimatePage(model()), /What can go wrong/);
});

test('a chapter without anything in it is left out, and a range says why it is one', () => {
  const page = estimatePage({ ...model({}, { amountCents: { low: 200_000, high: 700_000 } }), side: 'client' });
  assert.match(page, /This is a range/);
  assert.doesNotMatch(page, /Summary|Not included|What we need from you/);
});

test('what only a developer can judge stands apart and says that it can change the amount', () => {
  const page = estimatePage(model({ attention: [{ code: 'cut_finer', checksCents: 100_000 }, { code: 'outside_system', storyIds: ['st-1'] }] }));
  assert.match(wordsOn(page), /2 things for a developer to look at They can still change the amount\. “Send <slips>” names an outside system but counts as ordinary work/);
  assert.match(page, /What makes it safer/);
  assert.doesNotMatch(page, /What to do first/);
});

test('the work that waits says how many stories it is, because one answer does not take all of it away', () => {
  const { safe } = model().amount.estimate, waiting = { storyId: 'st-1', title: 'Send', amountCents: 50_000, questions: [] };
  assert.match(estimatePage(model({ safe: { ...safe, parts: { ...safe.parts, open: 60_000 } }, open: [waiting, waiting] })), /Answers that are still open, 2 stories/);
});

test('the difference between the expected and the named amount says what it is for', () => assert.match(estimatePage(model()), /The [^<]*1.000 on top of that is for hours no developer looked at and what can still turn out differently\./));

test('what the client said about time and money is taken over with one click, and says when it is used', () => {
  const heard = [
    { about: 'budget', says: 'Forty to fifty', firm: false, date: '', fromCents: 4_000_000, toCents: 5_000_000, evidence: [{ path: 'a.md', quote: 'forty, <fifty>' }] },
    { about: 'deadline', says: 'Before May', firm: true, date: '2027-05-01', fromCents: null, toCents: null, evidence: [{ path: 'a.md', quote: 'first of May' }] },
    { about: 'worth', says: 'A lot', firm: false, date: '', fromCents: null, toCents: null, evidence: [] },
  ];
  const shown = model(); shown.refinement.heard = heard;
  const page = estimatePage(shown);
  assert.match(page, /data-action="estimate-take"[^>]*data-field="budgetCents"[^>]*data-value="5000000"/);
  assert.match(page, /data-field="deadlineOn"[^>]*data-value="2027-05-01"/);
  assert.doesNotMatch(page, /data-field="yearlyWorthCents"/);
  assert.match(page, /Budget, not settled yet/);
  assert.match(page, /forty, &lt;fifty&gt;/);
  shown.amount.choices.budgetCents = 5_000_000;
  assert.match(estimatePage(shown), /Uses [^<]*50.000/);
  assert.doesNotMatch(estimatePage(model()), /estimate-heard/);
});

const wants = (about, more) => ({ about, says: 'What they said', firm: true, date: '', fromCents: null, toCents: null, evidence: [{ path: 'a.md', quote: 'their <words>' }], ...more });
const withWishes = (heard, choices = {}, estimate = {}) => { const shown = model(estimate); shown.refinement.heard = heard; Object.assign(shown.amount.choices, choices); return estimatePage(shown); };
const firstOf = page => /<section[^>]*id="estimate-first"[^>]*>([^]*?)<\/section>/.exec(page)?.[1] ?? '';

test('the deadline and the budget the client named come first, before anybody agrees to the amount', () => {
  const steps = firstOf(withWishes([wants('budget', { firm: false, fromCents: 4_000_000, toCents: 5_000_000 }), wants('deadline', { date: '2027-05-01' })]));
  assert.match(wordsOn(steps), /The client wants it done before [^<]*2027 their <words> a\.md When can you start\? See if it fits/);
  assert.match(steps, /data-form="estimate-start"[^>]*>[^]*type="hidden" name="deadlineOn" value="2027-05-01"[^]*name="startOn"[^>]* required/);
  assert.match(steps, /The client has [^<]*40.000 to [^<]*50.000 in mind, not settled yet[^]*data-field="budgetCents"[^>]*data-value="5000000"/);
  assert.equal(steps.match(/Not compared yet/g).length, 2);
});

test('with a start the deadline takes one click, and a deadline without a start asks only for the start', () => {
  const deadline = wants('deadline', { date: '2027-05-01' });
  const known = firstOf(withWishes([deadline], { startOn: '2027-01-18' }));
  assert.match(known, /data-action="estimate-take"[^>]*data-field="deadlineOn"[^>]*data-value="2027-05-01"/);
  assert.doesNotMatch(known, /estimate-start/);
  const waiting = firstOf(withWishes([deadline], { deadlineOn: '2027-04-01' }));
  assert.match(waiting, /It has to be done before [^<]*2027[^]*name="deadlineOn" value="2027-04-01"[^]*When can you start\?/);
  assert.doesNotMatch(waiting, /their &lt;words&gt;/);
  assert.match(firstOf(withWishes([{ ...deadline, firm: false }])), /done before [^<]*2027, not settled yet/);
});

test('what somebody looked at is asked no more, and neither is what has no day or amount', () => {
  const both = [wants('deadline', { date: '2027-05-01' }), wants('budget', { toCents: 5_000_000 })];
  assert.equal(firstOf(withWishes(both, { deadlineOn: '2027-05-01', startOn: '2027-01-18', budgetCents: 5_000_000 })), '');
  assert.equal(firstOf(withWishes([wants('deadline'), wants('budget', { fromCents: 4_000_000 }), wants('worth', { fromCents: 100_000 })])), '');
  assert.equal(firstOf(withWishes(both, {}, { safe: null })), '', 'without an amount there is nothing to compare');
});

test('of two deadlines or budgets the strictest counts, and a firm one before any other', () => {
  const steps = firstOf(withWishes([wants('deadline', { date: '2027-06-01' }), wants('deadline', { date: '2027-03-01', firm: false }), wants('deadline', { date: '2027-05-01' }), wants('budget', { toCents: 5_000_000 }), wants('budget', { toCents: 4_500_000 })]));
  assert.match(steps, /name="deadlineOn" value="2027-05-01"/);
  assert.match(steps, /data-field="budgetCents"[^>]*data-value="4500000"/);
  assert.match(steps, /The client has [^<t]*45.000 in mind/);
});

test('a deadline and a budget that hold show beside the verdict and in the bar, unless the amount is too uncertain', () => {
  const holds = { timeline: { weeks: 10, expectedWeeks: 6, roomWeeks: 4, hoursPerWeek: 20, paceBy: 'person', phases: [], startOn: '2027-01-18', endsOn: '2027-03-29', expectedOn: '2027-03-01', deadline: { on: '2027-05-01', startBy: '2027-02-20', met: true, hoursPerWeek: null, fits: [] } }, budget: { amountCents: 500_000, holds: 0.9, past: null, fit: null } };
  const page = estimatePage(model(holds));
  assert.equal(page.match(/You can agree to this amount/g).length, 2);
  assert.equal(page.match(/In time for [^<]*2027/g).length, 2);
  assert.equal(page.match(/Within [^<]*5.000/g).length, 2);
  assert.doesNotMatch(estimatePage(model({ ...holds, readiness: { say: 'find_out_first', openShare: 0.4, unprovenShare: 0, findOut: [] } })), /In time for|Within /);
  assert.doesNotMatch(estimatePage(model({ ...holds, budget: { ...holds.budget, amountCents: 250_000 } })), /Within /);
});

const asked = { id: 'q-1', ask: 'Who cleans the list?', why: 'It decides the import.', state: 'open', answer: '', proposal: 'You do', options: ['You do', 'We <do>'] };
const withQuestion = question => {
  const page = model({ readiness: { say: 'find_out_first', openShare: 0.4, unprovenShare: 0, findOut: [] }, narrows: { questions: [{ questionId: 'q-1', ask: asked.ask, storyIds: ['st-1'], byCents: 120_000, byWeeks: 2 }], confirm: null } });
  page.refinement.questions = [question];
  return page;
};

test('a question that lowers the amount can be answered beside it', () => {
  const page = estimatePage(withQuestion(asked));
  assert.match(page, /<details id="answer-q-1"/);
  assert.match(page, /data-action="refine-settle" data-id="q-1" data-state="assumed"/);
  assert.match(page, /data-answer="We &lt;do&gt;"/);
  assert.match(page, /data-form="refine-answer"/);
  assert.match(estimatePage({ ...withQuestion(asked), open: new Set(['answer-q-1']) }), /<details id="answer-q-1"[^>]* open>/);
});

test('an answered question offers no answers again while the amount is counted', () => {
  const page = estimatePage(withQuestion({ ...asked, state: 'answered' }));
  assert.match(page, /Counting/);
  assert.doesNotMatch(page, /data-form="refine-answer"/);
});

test('after a change the amount and the time show what they were, also in the bar', () => {
  const now = model({}, { amountCents: { low: 250_000, high: 250_000 } }), page = estimatePage({ ...now, was: model().amount });
  assert.equal(page.match(/was <s>[^<]*3.000<\/s>/gi).length, 2);
  assert.match(page, /id="estimate-bar" data-covered/);
  assert.match(estimatePage({ ...now, barShown: true }), /id="estimate-bar"><p>/);
  assert.doesNotMatch(estimatePage(now), /was <s>/i);
});

test('a start that turns the weeks into a day changes no time, and fewer weeks do', () => {
  const timeline = { weeks: 20, expectedWeeks: 15, roomWeeks: 5, hoursPerWeek: 14, paceBy: 'person', phases: [], startOn: '2027-01-18', endsOn: '2027-06-07', expectedOn: '2027-05-03', deadline: null };
  const before = { ...model().amount, offer: { ...model().amount.offer, weeks: 20 } }, after = weeks => estimatePage({ ...model({ timeline: { ...timeline, weeks } }, { weeks, startOn: '2027-01-18', endsOn: '2027-06-07' }), was: before });
  assert.match(after(20), /[^<>]*jun[^<>]*2027</i);
  assert.doesNotMatch(after(20), /<s>/);
  assert.match(after(18), /Was <s>20 weeks<\/s>\./);
});

test('a part that many stories need names three of them', () => {
  const others = ['Visits', 'Invoices', 'Stock', 'Map', 'Mail'].map((title, at) => ({ id: `st-${at + 2}`, epicId: 'e-2', title, state: 'approved' }));
  const shown = count => { const made = model({ epics: [{ epicId: 'e-1', amountCents: 100_000, share: 0.5, neededBy: others.slice(0, count).map(({ id }) => id) }] }); made.refinement.stories = [story, ...others]; return estimatePage(made); };
  assert.match(shown(5), /Also needed by “Visits”, “Invoices”, “Stock” and 2 more</);
  assert.match(shown(3), /Also needed by “Visits”, “Invoices” and “Stock”</);
});

test('screens that give the same share one line for the client', () => {
  const screens = ['Installaties', 'Installatie'].map(name => ({ name, gives: ['Alles van een pand'] }));
  const { offer } = model({}, { parts: [{ title: 'Panden', outcome: 'Op orde', from: 1, to: 2, screens }] }).amount;
  assert.match(offerText(offer, null, 'nl'), /  Installaties en Installatie: Alles van een pand/);
});

test('an answer in no story and the smaller open questions stand in what to do first, each with what settles it', () => {
  const questions = [{ id: 'q-7', ask: 'Who gets <mail>?', proposal: 'The client', answer: 'Nobody', state: 'answered', weight: 'normal', options: [] }, { id: 'q-8', ask: 'How often?', proposal: 'Every <night>', answer: '', state: 'open', weight: 'normal', options: [] }];
  const shown = model({ readiness: { say: 'settle_first', openShare: 0, unprovenShare: 0, findOut: [] }, attention: [{ code: 'answer_in_no_story', questionIds: ['q-7'] }, { code: 'proposals_open', questionIds: ['q-8'] }] });
  const page = estimatePage({ ...shown, refinement: { ...shown.refinement, questions } });
  assert.match(wordsOn(page), /1 answer is named in no story [^<]*Who gets <mail>\? Nobody Add a story Nothing to add Maybe not in the amount/);
  assert.match(page, /data-action="refine-add" data-answer="q-7"[^]*data-action="refine-checked" data-id="q-7"/);
  const looked = estimatePage({ ...shown, refinement: { ...shown.refinement, questions: [{ ...questions[0], finding: 'Nothing sends <mail>' }, questions[1]] } });
  assert.match(wordsOn(looked), /1 answer asks for work that is in no story [^]*Nobody Nothing sends <mail> [^]*Not in the amount/);
  assert.match(wordsOn(page), /1 smaller question is still open\. The stories go by our proposal How often\? Every <night> Agree with the proposal/);
  assert.match(page, /data-action="refine-assume" data-light="1"/);
});

test('a point of the prototype in no story stands in what to do first, to add or to leave out', () => {
  const page = estimatePage(model({ readiness: { say: 'settle_first', openShare: 0, unprovenShare: 0, findOut: [] }, attention: [{ code: 'in_no_story', points: [{ id: 'c-1', what: 'Every <order> arrives' }, { id: 's-4', what: 'Planning' }] }] }));
  assert.match(page, /2 points of the prototype are in no story/);
  assert.match(page, /Every &lt;order&gt; arrives/);
  assert.equal(page.match(/data-action="refine-add"/g).length, 2);
  assert.deepEqual(page.match(/data-action="refine-keep"[^>]*/g).map(found => /data-id="([^"]*)"/.exec(found)[1]), ['s-4'], 'the goal cannot do without the core');
  assert.match(page, /Not in the amount/);
});

const changedModel = (code, more, work = null) => {
  const page = model({ readiness: { say: 'settle_first', openShare: 0, unprovenShare: 0, findOut: [] }, attention: [{ code, storyIds: ['st-1'] }] });
  page.refinement = { ...page.refinement, work, stories: [{ ...story, ...more }] };
  return page;
};

test('a story that goes by an old answer can be brought up to date beside the amount', () => {
  const page = estimatePage(changedModel('answer_changed', { outdated: true }));
  assert.match(page, /1 story still goes by the old answer/);
  assert.match(page, /data-action="refine-refresh"/);
  assert.doesNotMatch(page, /You can agree to this amount/);
  assert.doesNotMatch(estimatePage(changedModel('answer_changed', { outdated: true }, { kind: 'revise' })), /data-action="refine-refresh"/);
});

test('a story written again shows what changed and is approved beside the amount', () => {
  const page = estimatePage(changedModel('approve_again', { state: 'proposed', size: 'large', kind: 'crud', acceptance: ['Same', 'We <clean> it'], lastApproved: { title: 'Send', kind: 'crud', size: 'normal', acceptance: ['Same', 'You clean it'] } }));
  assert.match(page, /Its size went from normal to large/);
  assert.match(page, /New: We &lt;clean&gt; it/);
  assert.match(page, /Gone: <s>You clean it/);
  assert.doesNotMatch(page, /New: Same/);
  assert.match(page, /data-action="refine-decide"[^>]*data-id="st-1"/);
  assert.match(estimatePage(changedModel('approve_again', { state: 'proposed', acceptance: ['One'], lastApproved: null })), /split off from a story you approved/);
});

test('a budget is proven on the same finished projects, and without them in ten comparable ones', () => {
  const budget = { amountCents: 250_000, holds: 0.7 };
  assert.match(estimatePage(model({ budget: { ...budget, past: { within: 5, of: 7 } } })), /With [^<]*2.500 it would have been enough on 5 of them, with [^<]*500 less room for what turns out differently\./);
  assert.match(estimatePage(model({ budget: { ...budget, past: { within: 6, of: 7 } } })), /enough on 6 of them too, with/);
  assert.match(estimatePage(model({ budget: { ...budget, amountCents: 350_000, past: { within: 7, of: 7 } } })), /enough on all 7 of them\./);
  assert.match(estimatePage(model({ budget: { ...budget, past: { within: 0, of: 7 } } })), /enough on none of them/);
  assert.match(estimatePage(model({ budget: { ...budget, past: null } })), /about 7 in 10 comparable projects/);
});

test('a budget that is too small shows what to leave for later, by part where a whole part can wait', () => {
  const budget = fit => ({ amountCents: 200_000, holds: 0.2, past: null, fit: { fits: true, storyIds: ['st-1'], amountCents: 190_000, weeks: 5, ...fit } });
  const page = estimatePage(model({ readiness: { say: 'above_budget', openShare: 0, unprovenShare: 0, findOut: [] }, budget: budget({}) }));
  assert.match(wordsOn(page), /To stay within [^<]*2.000, leave this for later Billing /);
  assert.match(page, /Then [^<]*1.900, 5 weeks/);
  assert.match(page, /data-action="estimate-fit"/);
  assert.match(estimatePage(model({ budget: budget({ fits: false }) })), /Even the smallest version that works costs [^<]*1.900\. It leaves/);
  assert.match(estimatePage(model({ budget: budget({ fits: false, storyIds: [] }) })), /Nothing can be left for later/);
});

test('a wish says what it adds to the amount and the time, to take in or leave for later', () => {
  const shown = model({ wishes: [{ id: 'w-1', amountCents: 950_000, byCents: 650_000, byWeeks: 2, endsOn: '2027-05-10', uncertain: true }] });
  const wish = { id: 'w-1', ask: 'A portal', title: 'Client <portal>', question: '', options: [], epic: { id: 'e-2', title: 'Portal' }, stories: [story], took: [], changes: [{ storyId: 'st-1', check: 'x' }], already: [], state: 'open' };
  Object.assign(shown, { mayEdit: true, reads: true });
  shown.refinement.wishes = [wish];
  const page = estimatePage(shown);
  assert.match(page, /Client &lt;portal&gt;/);
  assert.match(page, /6.500 more, 2 weeks later<\/strong>/);
  assert.match(page, /Then [^<]*9.500 and done by [^<]*2027\. Not certain yet[^<]*Without the extra checks on 1 story you have/);
  assert.match(page, /data-action="refine-wish-decide" data-id="w-1" data-state="taken"[\s\S]*Leave it for later/);
  shown.amount.estimate.wishes[0].byWeeks = null;
  assert.match(estimatePage(shown), /6.500 more<\/strong>/);
});

test('open questions come before leaving something out, which is only proposed when their answers are not enough', () => {
  const page = (answeredCents, say = 'above_budget') => estimatePage(model({
    readiness: { say, openShare: 0.2, unprovenShare: 0, findOut: [] },
    narrows: { questions: [{ questionId: 'q-1', ask: 'Who cleans the list?', storyIds: ['st-1'], byCents: 60_000, byWeeks: 1 }], answeredCents, confirm: null },
    budget: { amountCents: 250_000, holds: 0.2, past: null, fit: { fits: true, storyIds: ['st-1'], amountCents: 240_000, weeks: 5 } },
  }));
  assert.match(page(240_000), /Answer the question below and it is [^<]*2.400, within the budget of [^<]*2.500\.[\s\S]*Who cleans the list/);
  assert.match(page(240_000), /Not for this budget yet/);
  assert.doesNotMatch(page(240_000), /leave this for later/);
  assert.match(page(260_000), /Not for this budget<[\s\S]*Who cleans the list[\s\S]*leave this for later/);
});

test('two models side by side each name one amount to agree to, with the day and the expected hours', () => {
  const run = id => ({ id, reader: id, epics: [{ id: 'e-1', title: 'Billing', stories: ['Slips'] }], approved: 1, screens: [], hidden: [], setAside: [], questions: [], missing: [], unread: 0, checks: 1, use: { seconds: 0, inputTokens: 0, outputTokens: 0 }, readAt: 'x' });
  const { refinement, amount } = model({}, { endsOn: '2027-04-19' });
  const page = comparePage({ refinement, runs: [run('One'), run('Two')], amounts: { One: amount, Two: { ready: false, missing: 'stories' } }, open: new Set() });
  assert.match(page, /Amount to agree to[\s\S]*<strong>[^<]*3.000<\/strong>[\s\S]*expected[\s\S]*Approve stories first[\s\S]*Done by[\s\S]*19 Apr 2027|Apr 19, 2027/);
  assert.doesNotMatch(page, /Expected amount/);
});

test('beside the amount a wish that needs an answer asks it there, and points that were left out can be priced', () => {
  const shown = model({ wishes: [] });
  Object.assign(shown, { mayEdit: true, reads: true });
  shown.refinement.essence = { setAside: [{ id: 'a-1', what: 'Dark <mode>', why: '' }, { id: 'a-2', what: 'Kept', why: '', keep: true }] };
  shown.refinement.wishes = [{ id: 'w-1', ask: 'Maps', title: 'Maps', question: 'Live or once a day?', options: ['Live'], epic: null, stories: [], took: [], changes: [], already: [], state: 'open' }];
  const page = estimatePage(shown);
  assert.match(page, /Live or once a day\?[\s\S]*data-action="refine-wish-choose"[\s\S]*1 point left out of the first version[\s\S]*Dark &lt;mode&gt;[\s\S]*What would it cost\?/);
  assert.doesNotMatch(page, /Kept/);
  Object.assign(shown.refinement, { failure: { kind: 'wish', storyId: 'w-1', message: 'Say it <differently>.' }, wishes: [{ ...shown.refinement.wishes[0], question: '', options: [] }] });
  assert.match(estimatePage(shown), /Maps[^]*Say it &lt;differently&gt;\.[^]*data-action="refine-wish-again"/);
  shown.refinement.failure.storyId = 'w-2';
  assert.match(estimatePage(shown), /Maps[^]*Not worked out yet/);
});

test('the client reads what a later wish costs only when it is given', () => {
  const { offer } = model({}, { postponed: [{ what: 'Portal', why: 'Next phase', cents: 300_000 }, { what: 'Map', why: '' }] }).amount;
  assert.match(offerText(offer, null, 'en'), /Portal \([^)]*3,000 extra\): Next phase\n- Map\n/);
});

test('in the client view one button shows or hides what a later wish costs', () => {
  const page = laterPrices => {
    const shown = model({ wishes: [{ id: 'w-1', amountCents: 400_000, byCents: 100_000, byWeeks: 1, endsOn: null, uncertain: false }] });
    shown.side = 'client';
    shown.amount.choices.laterPrices = laterPrices;
    shown.refinement.wishes = [{ id: 'w-1', state: 'later' }];
    return estimatePage(shown);
  };
  assert.match(page(false), /data-show="true"[^>]*>[\s\S]*Show what a later wish costs/);
  assert.match(page(true), /data-show="false"[^>]*>[\s\S]*Hide what a later wish costs/);
});

test('a wish nobody gave a reason for says that it came up in the talks', () => {
  const { offer } = model({}, { postponed: [{ what: 'Kaart', why: '', askedFor: true }] }).amount;
  assert.match(offerText(offer, null, 'nl'), /- Kaart: Kwam er in het gesprek bij\./);
});

test('without a start the client reads within how many weeks it is done, and with one the day', () => {
  const { offer } = model({}, { weeks: 14, startOn: null, endsOn: null }).amount, started = { ...offer, startOn: '2027-01-11', endsOn: '2027-04-19' };
  assert.match(offerText(offer, null, 'nl'), /Klaar: binnen 14 weken\./);
  assert.match(clientSide(offer, null, 'en'), />Done<[\s\S]*>within 14 weeks</);
  assert.match(offerText(started, null, 'nl'), /Klaar op: 19 april 2027, binnen 14 weken, met een start op 11 januari 2027/);
});

test('a story nobody could say yet what it has to do is written down and approved beside the amount', () => {
  const unclear = { say: 'settle_first', openShare: 0.1, unprovenShare: 0, findOut: [{ kind: 'unclear', storyId: 'st-1', amountCents: 90_000 }] };
  const page = more => { const shown = model({ readiness: unclear }); return estimatePage({ ...shown, refinement: { ...shown.refinement, stories: [{ ...story, written: true, outdated: false, acceptance: ['A <slip> is sent', 'Who wins is not agreed yet'], ...more }] } }); };
  assert.match(wordsOn(page()), /Write it down here Now counted as [^A-Z]* What you agreed Done when\. Untick what no longer holds\. A <slip> is sent Who wins is not agreed yet Save and approve/);
  assert.match(page(), /data-form="estimate-settle-story"[\s\S]*name="holds"[^>]*value="0" checked/);
  for (const more of [{ outdated: true }, { written: false }]) assert.doesNotMatch(page(more), /estimate-settle-story/);
});

test('what was agreed becomes a check of the story, and checks that no longer hold go', () => {
  const data = new FormData();
  data.append('holds', '0');
  data.append('what', ' The planner wins. \n\nThe mechanic is told.');
  assert.deepEqual(settledStory({ version: 3, acceptance: ['Sent', 'Not agreed yet'] }, data), { version: 3, clarity: 'clear', acceptance: ['Sent', 'The planner wins.', 'The mechanic is told.'] });
});
