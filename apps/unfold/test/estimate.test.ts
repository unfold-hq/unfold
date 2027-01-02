import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measure, measurePace, readCalibration, type Calibration, type FinishedWork } from '../src/estimate/calibration.ts';
import { estimate, type Terms } from '../src/estimate/estimate.ts';
import { daysNamed } from '../src/refinement/days.ts';
import { contractTerms } from '../src/estimate/contract.ts';
import { offer, paybackMonths } from '../src/estimate/offer.ts';
import { storyKinds, type LeftOut, type Question, type SheetStory, type StoryKind, type StorySheet } from '../src/refinement/types.ts';

const calibration: Calibration = {
  measuredAt: '2026-01-01', pieces: 100, kinds: Object.fromEntries(storyKinds.map(kind => [kind, { hours: kind === 'external-write' ? 8 : 4, pieces: 20 }])) as Calibration['kinds'],
  sizes: { small: { times: 0.5, pieces: 30 }, normal: { times: 1, pieces: 40 }, large: { times: 2, pieces: 30 } },
  byHistory: { shared: 0.2, perStory: 1 }, byPerson: { shared: 0.1, perStory: 0.7, ratio: 1 }, perCriterion: { hours: 1, pieces: 50 },
  surcharges: [{ name: 'Testing with the client', share: 0.25, spread: 0.2 }],
  comparables: [{ title: 'Invoice list', kind: 'crud', estimated: 3, spent: 4 }, { title: 'Orders overview', kind: 'crud', estimated: 5, spent: 4 }, { title: 'Send invoice', kind: 'external-write', estimated: 4, spent: 8 }],
};
const story = (id: string, more: Partial<SheetStory> = {}): SheetStory => ({
  id, epicId: 'ep-1', title: `Story ${id}`, role: '', want: '', soThat: '', value: { outcome: '', basis: 'assumed' }, kind: 'crud', worth: 'must', size: 'normal', clarity: 'clear',
  acceptance: ['a', 'b', 'c', 'd'], outOfScope: [], systems: [], covers: [], evidence: [], assumes: [], dependsOn: [], state: 'approved', version: 1, outdated: false,
  written: true, changedBy: '', approvedBy: 'po', workItemId: '', tentative: false, openQuestions: [], ...more,
});
const question = (id: string, more: Partial<Question> = {}): Question => ({ id, ask: `Ask ${id}?`, why: '', proposal: 'Yes', options: [], weight: 'high', evidence: [], state: 'assumed', answer: '', answeredBy: '', ...more });
const sheet = (stories: SheetStory[], more: Partial<StorySheet> = {}): StorySheet => ({
  refinement: { id: 'rf-1', name: 'Portal', client: 'Example', language: 'en', projectId: 'p', updatedAt: '' }, essence: null,
  epics: [{ id: 'ep-1', title: 'Orders', outcome: 'Orders arrive by themselves' }, { id: 'ep-2', title: 'Invoices', outcome: 'Invoices leave by themselves' }], stories, questions: [], heard: [], waiting: 0, wishes: [], leftOut: [], missing: [], unplaced: [], ...more,
});
const terms = (more: Partial<Terms> = {}): Terms => ({ rateCents: 10_000, roundToCents: 50_000, fixed: [], budgetCents: null, given: {}, dropped: [], excludes: ['Hosting'], pace: null, hoursPerWeek: null, startOn: null, deadlineOn: null, offerAs: null, laterPrices: false, once: [], monthly: [], sprintWeeks: null, from: '', ...more });
const twenty = Array.from({ length: 20 }, (_, at) => story(`st-${at}`));
const width = (range: { low: number; high: number }) => range.high / range.low;

test('expected hours are the kinds added up, with the surcharges and fixed hours on top', () => {
  const made = estimate(sheet(twenty), calibration, terms({ fixed: [{ name: 'Going live', hours: 10 }] }));
  assert.equal(made.build.expected, 80);
  assert.equal(made.hours.expected, 110);
  assert.equal(made.amountCents.expected, 1_100_000);
  assert.deepEqual(made.surcharges, [{ name: 'Testing with the client', hours: 20 }, { name: 'Going live', hours: 10 }]);
  assert.ok(made.amountCents.low < made.amountCents.expected && made.amountCents.expected < made.amountCents.high);
});

test('the size of a Story changes its hours', () => {
  const made = estimate(sheet([story('st-1', { size: 'small' }), story('st-2'), story('st-3', { size: 'large' })]), calibration, terms());
  assert.deepEqual(made.stories.map(one => one.hours.expected), [2, 4, 8]);
});

test('a project range is narrower than the range of one of its Stories', () => {
  const made = estimate(sheet(twenty), calibration, terms());
  assert.ok(width(made.build) < width(made.stories[0]!.hours));
});

test('hours a person gave count for the text they read, and narrow the range', () => {
  const given = Object.fromEntries(twenty.map(one => [one.id, { hours: 4, version: 1, by: 'dev' }]));
  const guessed = estimate(sheet(twenty), calibration, terms()), confirmed = estimate(sheet(twenty), calibration, terms({ given }));
  assert.equal(confirmed.amountCents.expected, guessed.amountCents.expected);
  assert.ok(width(confirmed.amountCents) < width(guessed.amountCents));
  const changed = estimate(sheet([{ ...twenty[0]!, version: 2 }, ...twenty.slice(1)]), calibration, terms({ given }));
  assert.equal(changed.stories[0]!.basis, 'history');
  assert.deepEqual(changed.attention.filter(one => one.code === 'hours_outdated'), [{ code: 'hours_outdated', storyIds: ['st-0'] }]);
});

test('an answer leaves the expected amount as it was and narrows the range', () => {
  const open = twenty.map((one, at) => at < 6 ? { ...one, tentative: true, openQuestions: ['Which system?'] } : one);
  const before = estimate(sheet(open), calibration, terms()), after = estimate(sheet(twenty), calibration, terms());
  assert.deepEqual([before.build.expected, before.amountCents.expected, before.safe!.parts.expected], [80, after.amountCents.expected, after.safe!.parts.expected]);
  assert.ok(before.safe!.parts.open > 0 && before.safe!.amountCents > after.safe!.amountCents);
  assert.equal(before.epics.reduce((total, epic) => total + epic.amountCents, 0), before.amountCents.expected);
  assert.equal(before.open.length, 6);
  assert.equal(before.open[0]!.amountCents, 50_000);
  assert.ok(width(after.amountCents) < width(before.amountCents));
  assert.deepEqual(offer(sheet(open), before, terms()).open, ['Which system?']);
});

test('the client is not promised hidden work that an answer moved to later', () => {
  const kept = story('st-9', { title: 'Contracts: overview with the index', covers: ['s-1', 'h-1'] }), look = story('st-8', { title: 'Books: find out how to link', kind: 'research', covers: ['h-1'] }), asked = sheet([kept, look], { essence });
  assert.deepEqual(offer(asked, estimate(asked, calibration, terms()), terms()).unseen, []);
});

test('every heavy question that holds work up stands in what to do first', () => {
  const ids = ['a', 'b', 'c', 'd'], stories = [...twenty, ...ids.map(id => held(`st-${id}`, { assumes: [id] }))];
  assert.deepEqual(estimate(sheet(stories, { questions: ids.map(open) }), calibration, terms()).narrows.questions.map(one => one.questionId).sort(), ids);
});

test('leaving out an Epic lowers the amount by what its choice says', () => {
  const stories = [...twenty.slice(0, 10), ...twenty.slice(10).map(one => ({ ...one, epicId: 'ep-2', dependsOn: ['st-0'] }))];
  const made = estimate(sheet(stories), calibration, terms()), invoices = made.epics.find(one => one.epicId === 'ep-2')!;
  const without = estimate(sheet(stories), calibration, terms({ dropped: stories.slice(10).map(one => one.id) }));
  assert.equal(made.amountCents.expected - without.amountCents.expected, invoices.amountCents);
  assert.equal(made.epics.find(one => one.epicId === 'ep-1')!.neededBy.length, 10);
  const orphaned = estimate(sheet(stories), calibration, terms({ dropped: ['st-0'] }));
  assert.equal(orphaned.attention.find(one => one.code === 'needs_dropped_story')?.code, 'needs_dropped_story');
  const { id, title, kind, worth, covers, assumes } = story('st-0'), onTheStories = sheet(stories.slice(1), { leftOut: [{ id, title, kind, worth, covers, assumes, epic: { id: 'ep-1', title: 'Orders', outcome: '' }, why: '' }] });
  assert.deepEqual(estimate(onTheStories, calibration, terms()).attention.find(one => one.code === 'needs_dropped_story'), orphaned.attention.find(one => one.code === 'needs_dropped_story'), 'also when it was left out on the Stories');
});

test('a budget is compared and never moves the amount', () => {
  const free = estimate(sheet(twenty), calibration, terms()), capped = estimate(sheet(twenty), calibration, terms({ budgetCents: 500_000 }));
  assert.deepEqual(capped.amountCents, free.amountCents);
  assert.deepEqual(capped.attention.filter(one => one.code === 'over_budget'), [{ code: 'over_budget', byCents: 500_000 }]);
});

test('more acceptance criteria never raise the amount, they only ask for a look', () => {
  const wordy = { ...twenty[0]!, acceptance: Array.from({ length: 20 }, () => 'x') };
  const made = estimate(sheet([wordy, ...twenty.slice(1)]), calibration, terms());
  assert.equal(made.build.expected, 80);
  assert.deepEqual(made.attention.filter(one => one.code === 'criteria_disagree'), [{ code: 'criteria_disagree', storyIds: ['st-0'] }]);
});

test('a Story shows finished work of its own kind, the most alike first', () => {
  const made = estimate(sheet([story('st-1', { title: 'Overview of open orders' })]), calibration, terms());
  assert.deepEqual(made.stories[0]!.comparables.map(one => one.title), ['Orders overview', 'Invoice list']);
});

test('the client sees one amount, assumptions and exclusions, and nothing about hours or the rate', () => {
  const asked = sheet([...twenty, story('st-20', { assumes: ['q1'] })], { questions: [question('q1')] });
  const shown = offer(asked, estimate(asked, calibration, terms()), terms());
  assert.deepEqual(shown.assumes, [{ ask: 'Ask q1?', answer: 'Yes' }]);
  assert.deepEqual(shown.excludes, ['Hosting']);
  assert.equal(shown.amountCents!.low, shown.amountCents!.high);
  assert.equal(shown.amountCents!.low % 50_000, 0);
  assert.equal(shown.amountCents!.high % 50_000, 0);
  assert.doesNotMatch(JSON.stringify(shown), /hour|rate|surcharge/i);
});

const essence: NonNullable<StorySheet['essence']> = {
  purpose: 'Orders no longer get lost.', people: [], core: ['Every order arrives'],
  screens: [{ id: 's-1', name: 'Orders', does: 'All orders', evidence: [] }, { id: 's-2', name: 'Invoices', does: 'All invoices', evidence: [] }],
  hidden: [{ id: 'h-1', what: 'A link to the books', why: '', evidence: [] }, { id: 'h-2', what: 'Mail', why: '', evidence: [] }],
  setAside: [{ id: 'x-1', what: 'Portal', why: 'A next phase', instead: 'A mail per order', evidence: [], keep: false }, { id: 'x-2', what: 'Search', why: '', evidence: [], keep: true }],
};
const shownWork = [story('st-1', { covers: ['s-1'], value: { outcome: 'No order gets lost', basis: 'client' } }), story('st-2', { title: 'Books: send every invoice', covers: ['h-1'] }), story('st-3', { title: 'Books: fetch the payments', covers: ['h-1'] }), story('st-4', { epicId: 'ep-2', covers: ['s-2'], worth: 'should' })];

test('the client finds back the screens of the prototype and what no screen shows', () => {
  const asked = sheet(shownWork, { essence }), shown = offer(asked, estimate(asked, calibration, terms()), terms());
  assert.deepEqual(shown.parts.map(part => part.screens), [[{ name: 'Orders', gives: ['No order gets lost'] }], [{ name: 'Invoices', gives: [] }]]);
  assert.deepEqual(shown.unseen, ['Books: send every invoice; fetch the payments']);
  assert.equal(shown.mostUnseen, false);
  assert.deepEqual(shown.postponed, [{ what: 'Portal', why: 'A next phase', instead: 'A mail per order' }]);
  assert.deepEqual(shown.later, ['Portal']);
  assert.deepEqual(shown.core, ['Every order arrives']);
});

test('a Story that only does what the summary tells the client does not stand under what no screen shows', () => {
  const asked = sheet([...shownWork, story('st-5', { title: 'Order form: client and goods', covers: ['c-1'] }), story('st-6', { title: 'Order log: what changed', covers: ['c-1', 'h-2'] }), story('st-7', { title: 'Export for the accountant' })], { essence });
  const shown = (dropped: string[] = []) => offer(asked, estimate(asked, calibration, terms({ dropped })), terms({ dropped })), unseen = ['Books: send every invoice; fetch the payments', 'Order log: what changed', 'Export for the accountant'];
  assert.deepEqual([shown().core, shown().unseen], [['Every order arrives'], unseen]);
  assert.deepEqual([shown(['st-1']).core, shown(['st-1']).unseen], [[], [unseen[0], 'Order form: client and goods', ...unseen.slice(1)]], 'the list names it when the summary does not');
});

const people = [{ name: 'Planner', who: ['Anna Berg'], needs: '' }, { name: 'Driver', who: ['Kim', 'Bo'], needs: '' }, { name: 'Client', needs: '' }];

test('an offer speaks of people by their part in the work, also where a Story, an answer or the client has their name', () => {
  const [first, second, ...others] = shownWork as [SheetStory, SheetStory, ...SheetStory[]];
  const stories = [{ ...first, title: 'Anna sees every order', value: { outcome: 'Anna loses no order', basis: 'client' as const } }, { ...second, title: 'Books: send every invoice to Anna' }, ...others].map(entry => ({ ...entry, assumes: ['q1', 'q2'] }));
  const asked = sheet(stories, {
    epics: [{ id: 'ep-1', title: 'Orders for Anna', outcome: 'Every order reaches Anna Berg' }, { id: 'ep-2', title: 'Invoices', outcome: 'Kim signs on the road' }],
    essence: { ...essence, people, setAside: [{ id: 'x-1', what: 'Portal for Kim', why: 'Kim named it for later. Kim: “One day. Perhaps.”', instead: 'Anna sends a mail per order', evidence: [], keep: false }] },
    questions: [question('q1', { ask: 'Who corrects an order?', proposal: 'Anna, the planner, does' }), question('q2', { ask: 'Does Bo drive at night?', state: 'for_client' })],
  });
  const shown = offer(asked, estimate(asked, calibration, terms()), terms());
  assert.doesNotMatch(JSON.stringify(shown), /Anna|Kim|Bo\b|Perhaps/);
  assert.deepEqual(shown.parts.map(({ title, outcome, work, screens }) => [title, outcome, work[0], screens[0]!.gives]), [['Orders for the planner', 'Every order reaches the planner', 'The planner sees every order', ['The planner loses no order']], ['Invoices', 'A driver signs on the road', 'Story st-4', []]]);
  assert.deepEqual(shown.unseen, ['Books: send every invoice to the planner; fetch the payments']);
  assert.deepEqual(shown.postponed, [{ what: 'Portal for a driver', why: 'A driver named it for later.', instead: 'The planner sends a mail per order' }]);
  assert.deepEqual([shown.assumes, shown.open], [[{ ask: 'Who corrects an order?', answer: 'The planner does' }], ['Does a driver drive at night?']]);
});

test('whom an offer still calls by name stands in it with their part in the work, and a contract opened without names stays the same', () => {
  const shown = (proposal: string) => { const asked = sheet(shownWork.map(entry => ({ ...entry, assumes: ['q1'] })), { essence: { ...essence, people }, questions: [question('q1', { proposal })] }); return offer(asked, estimate(asked, calibration, terms()), terms()); };
  const calling = shown('Kim and Bo drive together, and Anna plans'), silent = shown('Anna approves every order');
  assert.deepEqual([calling.assumes[0]!.answer, calling.named], ['Kim and Bo drive together, and the planner plans', [{ who: 'Kim', part: 'Driver' }, { who: 'Bo', part: 'Driver' }]]);
  assert.equal('named' in silent, false);
  assert.notEqual(contractTerms(calling)!.work, contractTerms({ ...calling, named: undefined })!.work);
  assert.equal(contractTerms(silent)!.work, contractTerms({ ...silent, named: undefined })!.work);
});

test('each result names all the work behind it, also what no screen shows, without what has to be found out first', () => {
  const asked = sheet([...shownWork, story('st-5', { title: 'Books: find out how', kind: 'research' })], { essence }), shown = offer(asked, estimate(asked, calibration, terms()), terms());
  assert.deepEqual(shown.parts.map(part => part.work), [[shownWork[0]!.title, 'Books: send every invoice', 'Books: fetch the payments'], [shownWork[3]!.title]]);
});

test('what somebody leaves out of the amount moves to later, and the summary does not promise it', () => {
  const asked = sheet(shownWork, { essence }), without = (dropped: string[]) => offer(asked, estimate(asked, calibration, terms({ dropped })), terms({ dropped }));
  assert.deepEqual(without(['st-4']).later, ['Portal', 'Invoices']);
  assert.deepEqual(without(['st-4']).core, ['Every order arrives']);
  assert.deepEqual(without(['st-1']).later, ['Portal', 'Orders']);
  assert.deepEqual(without(['st-1']).core, []);
  assert.equal(without(['st-1']).mostUnseen, true);
});

test('what was left out is named the way the client knows it: a whole part, a whole screen, or else the piece of work', () => {
  const orders = { id: 'ep-1', title: 'Orders', outcome: '' }, planning = { id: 'ep-3', title: 'Planning', outcome: '' };
  const left = (id: string, more: Partial<LeftOut>): LeftOut => ({ id, title: `Left ${id}`, kind: 'crud', worth: 'should', covers: ['h-2'], assumes: [], epic: orders, why: '', ...more });
  const told = (leftOut: LeftOut[], dropped: string[] = []) => { const asked = sheet(shownWork, { essence, leftOut }); return offer(asked, estimate(asked, calibration, terms({ dropped })), terms({ dropped })); };
  const postponed = (leftOut: LeftOut[], dropped: string[] = []) => told(leftOut, dropped).postponed.slice(1);
  assert.deepEqual(postponed([left('st-7', { title: 'Mail: tell the client' })]), [{ what: 'Mail: tell the client', why: '' }]);
  assert.deepEqual(postponed([left('st-7', { epic: planning }), left('st-8', { epic: planning, why: 'Montage comes later' })]), [{ what: 'Planning', why: 'Montage comes later' }]);
  assert.deepEqual(postponed([left('st-7', { title: 'Mail: tell the client', covers: ['s-1', 'h-2'] })]), [{ what: 'Mail: tell the client', why: '' }], 'the screen itself is still made');
  assert.deepEqual(postponed([left('st-7', { covers: ['s-1'] })], ['st-1']), [{ what: 'Orders', why: '' }], 'the screen goes once nobody makes it');
  assert.deepEqual(postponed([], ['st-2']), [{ what: 'Books: send every invoice', why: '' }], 'so does a piece of work that no screen shows');
  assert.deepEqual(postponed([left('st-7', { kind: 'research' })]), []);
  assert.deepEqual([told([left('st-7', { worth: 'must' })]).core, told([left('st-7', {})]).core], [[], ['Every order arrives']]);
});

test('an amount cannot be agreed to while a point of the prototype is in no Story, and the client is not promised it', () => {
  const missing = [{ id: 'c-1', what: 'Every order arrives' }], asked = sheet(twenty, { essence, missing }), made = estimate(asked, calibration, terms());
  assert.equal(estimate(sheet(twenty, { essence }), calibration, terms()).readiness.say, 'agree');
  assert.equal(made.readiness.say, 'settle_first');
  assert.deepEqual(made.attention.find(({ code }) => code === 'in_no_story'), { code: 'in_no_story', points: missing });
  assert.deepEqual(offer(asked, made, terms()).core, []);
});

test('the client reads every settled answer, also one no Story goes by, but none that is only about work that was left out', () => {
  const stories = [story('st-1', { assumes: ['kept', 'told', 'both'] }), story('st-2', { assumes: ['dropped', 'both'] })];
  const leftOut: LeftOut = { ...story('st-3', { assumes: ['gone'] }), epic: { id: 'ep-1', title: 'Orders', outcome: '' }, why: '' };
  const questions = [question('kept'), question('told', { state: 'answered', answer: 'Two a day' }), question('both'), question('dropped'), question('gone'), question('nowhere'), question('client', { state: 'for_client', weight: 'normal' }), question('open', { state: 'open' })];
  const asked = sheet(stories, { questions, leftOut: [leftOut] }), made = estimate(asked, calibration, terms({ dropped: ['st-2'] }));
  assert.deepEqual(made.assumed, [{ ask: 'Ask kept?', answer: 'Yes' }, { ask: 'Ask told?', answer: 'Two a day' }, { ask: 'Ask both?', answer: 'Yes' }, { ask: 'Ask nowhere?', answer: 'Yes' }]);
  assert.deepEqual(offer(asked, made, terms({ dropped: ['st-2'] })).open, ['Ask client?', 'Ask open?']);
});

test('an amount cannot be agreed to while an answer is in no Story that nobody looked at, or a question is open', () => {
  const about = (one: Question, unplaced: string[] = []) => { const made = estimate(sheet(twenty, { questions: [one], unplaced }), calibration, terms()); return [made.readiness.say, made.attention.filter(({ code }) => ['answer_in_no_story', 'proposals_open'].includes(code)), made.narrows.questions.map(({ questionId, byCents }) => [questionId, byCents])]; };
  assert.deepEqual(about(question('q')), ['agree', [], []]);
  assert.deepEqual(about(question('q', { weight: 'normal' }), ['q']), ['settle_first', [{ code: 'answer_in_no_story', questionIds: ['q'] }], []]);
  assert.deepEqual(about(question('q', { weight: 'normal', state: 'open' }), ['q']), ['settle_first', [{ code: 'proposals_open', questionIds: ['q'] }], []]);
  assert.deepEqual(about(question('q', { state: 'open' }), ['q']), ['settle_first', [], [['q', 0]]]);
  assert.deepEqual(about(question('q', { state: 'for_client' }), ['q']), ['settle_first', [], [['q', 0]]]);
  assert.deepEqual(about(question('q', { weight: 'normal', state: 'for_client' }), ['q']), ['agree', [], []]);
});

test('a question for the client stands under what the agency needs, also when it holds nothing up', () => {
  const asked = sheet([...twenty], { questions: [question('q1', { state: 'for_client', weight: 'normal' })] });
  assert.deepEqual(offer(asked, estimate(asked, calibration, terms()), terms()).open, ['Ask q1?']);
});

test('a part that still waits for an answer stands in what the client gets', () => {
  const asked = sheet([...twenty, story('st-20', { epicId: 'ep-2', tentative: true, openQuestions: ['Which system?'] })]);
  assert.deepEqual(offer(asked, estimate(asked, calibration, terms()), terms()).parts.map(part => part.title), ['Orders', 'Invoices']);
});

test('risks come from open questions, large work without comparable work and systems of others, the most expensive first', () => {
  const rare: Calibration = { ...calibration, kinds: { ...calibration.kinds, engine: { hours: 12, pieces: 3 } } };
  const asked = sheet([
    ...twenty, story('st-20', { kind: 'engine', size: 'large' }), story('st-21', { kind: 'sync', systems: ['Books'] }), story('st-22', { systems: ['Books'] }),
    story('st-23', { tentative: true, assumes: ['q1'], openQuestions: ['Ask q1?'] }),
  ], { questions: [question('q1', { state: 'open', proposal: 'Once a day' })] });
  const { risks } = estimate(asked, rare, terms({ hoursPerWeek: 10 })), of = (kind: string) => risks.find(risk => risk.kind === kind)!;
  assert.deepEqual(risks.map(risk => risk.byCents), risks.map(risk => risk.byCents).sort((one, other) => other - one));
  assert.equal(of('question').proposal, 'Once a day');
  assert.deepEqual(of('unproven').storyIds, ['st-20']);
  assert.equal(of('unproven').lookHours, 4);
  assert.deepEqual([of('outside').what, of('outside').storyIds, of('outside').byCents, of('outside').byWeeks], ['Books', ['st-21'], 50_000, 1]);
  assert.deepEqual(offer(asked, estimate(asked, rare, terms()), terms()).systems, ['Books']);
});

test('a risk names the Story that already looks into a system', () => {
  const asked = sheet([...twenty, story('st-20', { kind: 'research', systems: ['Books'] }), story('st-21', { kind: 'connection', systems: ['Books'] })]);
  const [risk] = estimate(asked, calibration, terms()).risks;
  assert.deepEqual([risk!.firstStoryId, risk!.lookHours], ['st-20', null]);
});

test('payback needs a figure the client gave', () => {
  const made = estimate(sheet(twenty), calibration, terms());
  assert.equal(paybackMonths(made, null), undefined);
  const months = paybackMonths(made, 1_000_000)!;
  assert.ok(months.soonest < 12 && months.latest > 12);
});

test('an amount without a rate, or with impossible hours, is refused', () => {
  assert.throws(() => estimate(sheet(twenty), calibration, terms({ rateCents: 0 })), /hourly rate/);
  assert.throws(() => estimate(sheet(twenty), calibration, terms({ given: { 'st-1': { hours: -1, version: 1, by: 'dev' } } })), /st-1/);
});

test('an empty sheet costs nothing', () => {
  assert.deepEqual(estimate(sheet([]), calibration, terms({ fixed: [{ name: 'Going live', hours: 10 }] })).amountCents, { low: 0, expected: 0, high: 0 });
});

const finished = (group: string, month: number, count: number, slower: number): FinishedWork[] => Array.from({ length: count }, (_, at) => ({
  title: `${group} ${at}`, kind: storyKinds[at % 3] as StoryKind, size: null, group, startedAt: `2025-${String(month).padStart(2, '0')}-01`, estimated: 2 + at % 3, spent: (2 + at % 3) * slower,
}));

test('measuring estimates each group only from the work of other groups', () => {
  const { calibration: found, proof } = measure([...finished('first', 1, 60, 1), ...finished('second', 3, 40, 1.5)], '2026-01-01');
  assert.equal(found.pieces, 100);
  assert.equal(found.kinds.engine.pieces, 0);
  assert.ok(Math.abs(found.byPerson.shared - Math.log(1.5)) < 0.05);
  assert.equal(found.sizes.large.times, 1);
  assert.equal(proof.byPerson.tries, 2);
  assert.ok(proof.byPerson.middleError > 0.3);
  assert.deepEqual(readCalibration(JSON.parse(JSON.stringify(found))), found);
});

test('too little finished work, or a saved calibration that misses a figure, is refused', () => {
  assert.throws(() => measure(finished('first', 1, 10, 1), '2026-01-01'), /at least 60/);
  assert.throws(() => measure(finished('first', 1, 70, 1), '2026-01-01'), /two groups/);
  assert.throws(() => readCalibration({ ...calibration, byPerson: { shared: 0.1, perStory: 0.7 } }), /byPerson.ratio/);
});

test('the smallest version that works holds the Stories that must be there and what they need', () => {
  const made = estimate(sheet([story('st-1', { worth: 'should' }), story('st-2', { dependsOn: ['st-1'] }), story('st-3', { worth: 'could' })]), calibration, terms());
  assert.deepEqual(new Set(made.core?.storyIds), new Set(['st-1', 'st-2']));
  assert.ok(made.core!.amountCents < made.safe!.amountCents);
  assert.equal(estimate(sheet(twenty), calibration, terms()).core, null);
});

test('a Story that must be there and still waits for an answer counts in the smallest version', () => {
  const made = estimate(sheet([story('st-1'), story('st-2', { tentative: true, openQuestions: ['Which?'] }), story('st-3', { worth: 'could' })]), calibration, terms());
  assert.deepEqual(new Set(made.core?.storyIds), new Set(['st-1', 'st-2']));
});

test('the estimate says how much of the work the agency did before, and names the largest it seldom did', () => {
  const rare: Calibration = { ...calibration, kinds: { ...calibration.kinds, engine: { hours: 12, pieces: 3 }, research: { hours: 5, pieces: 2 } } };
  const made = estimate(sheet([story('st-1'), story('st-2', { kind: 'research' }), story('st-3', { kind: 'engine' })]), rare, terms());
  assert.deepEqual(made.done, { often: 1, of: 3, seldom: ['st-3', 'st-2'] });
});

test('a text for the client that names an earlier day than the promised one is pointed out', () => {
  assert.deepEqual(daysNamed('Vóór 1 mei uit, of 3 maart 2028, niet 31 februari', 'nl', '2027-01-18'), ['2027-05-01', '2028-03-03']);
  assert.deepEqual(daysNamed('Before May 1 or 2 January', 'en', '2027-01-18'), ['2027-05-01', '2028-01-02']);
  assert.deepEqual(daysNamed('Maybe 10 marches', 'en', '2027-01-18'), []);
  const live = sheet([...twenty, story('st-20', { epicId: 'ep-2', value: { outcome: 'The old tool is off before 1 February', basis: 'client' } })]);
  const found = (startOn: string | null) => estimate(live, calibration, terms({ hoursPerWeek: 5, startOn })).attention.find(one => one.code === 'earlier_date');
  assert.deepEqual(found('2027-01-18')?.named, [{ on: '2027-02-01', where: 'Invoices' }]);
  assert.equal(found(null), undefined);
});

test('a small amount is rounded on a smaller step, so the client never sees 0 for real work', () => {
  const stories = sheet([story('st-1')]), step = terms({ roundToCents: 250_000, offerAs: 'range' }), made = estimate(stories, calibration, step), { amountCents } = offer(stories, made, step);
  assert.ok(amountCents && amountCents.low >= made.amountCents.expected && amountCents.high === made.safe!.amountCents);
});

test('a range for the client starts at what is expected, open work included, and ends at the amount to agree to', () => {
  const stories = sheet([...twenty, held('st-20', { size: 'large', assumes: ['a'] })], { questions: [open('a')] }), step = terms({ offerAs: 'range' }), made = estimate(stories, calibration, step), { amountCents } = offer(stories, made, step);
  assert.ok(amountCents!.low >= made.amountCents.expected);
  assert.equal(amountCents!.high, made.safe!.amountCents);
});

test('there is no amount for the client while every Story waits for an answer', () => {
  const stories = sheet([story('st-1', { tentative: true, openQuestions: ['Which system?'] })]), made = estimate(stories, calibration, terms());
  assert.equal(offer(stories, made, terms()).amountCents, null);
  assert.ok(made.attention.some(one => one.code === 'every_story_open'));
});

test('groundwork such as setting up and hosting counts while it is unclear, and its question stays visible to the client', () => {
  const stories = sheet([...twenty, story('st-20', { kind: 'foundation', clarity: 'unclear', tentative: true, openQuestions: ['Who hosts it?'] })]), made = estimate(stories, calibration, terms());
  assert.equal(made.build.expected, 84);
  assert.deepEqual(made.open, []);
  assert.deepEqual(offer(stories, made, terms()).open, ['Who hosts it?']);
});

const held = (id: string, more: Partial<SheetStory>) => story(id, { tentative: true, ...more });
const open = (id: string) => question(id, { state: 'open' });

test('the questions that lower the amount to agree to most come first, and answering them does what was said', () => {
  const small = held('st-20', { size: 'small', assumes: ['small'] }), large = held('st-21', { size: 'large', assumes: ['large'] }), questions = [open('small'), open('large')];
  const { narrows, safe } = estimate(sheet([...twenty, small, large], { questions }), calibration, terms());
  assert.deepEqual(narrows.questions.map(one => one.ask), ['Ask large?', 'Ask small?']);
  const after = estimate(sheet([...twenty, small, { ...large, tentative: false }], { questions }), calibration, terms()).safe!;
  assert.ok(Math.abs((safe!.hours - after.hours) * 10_000 - narrows.questions[0]!.byCents) <= 1);
  assert.ok(narrows.questions[0]!.byCents > 0);
});

test('a question is only credited with the Stories it frees, after the questions before it', () => {
  const stories = [...twenty, held('st-20', { size: 'large', assumes: ['a'] }), held('st-21', { assumes: ['a', 'b'] }), held('st-22', { clarity: 'unclear', assumes: ['b'] })];
  const { questions } = estimate(sheet(stories, { questions: [open('a'), open('b')] }), calibration, terms()).narrows;
  assert.deepEqual(questions.map(one => one.storyIds), [['st-20'], ['st-21']]);
});

test('confirming the Stories that are named lowers the amount to agree to by what was said', () => {
  const stories = [...twenty, story('st-20', { kind: 'external-write', size: 'large' })], before = estimate(sheet(stories), calibration, terms()), confirm = before.narrows.confirm!;
  assert.equal(confirm.storyIds[0], 'st-20');
  assert.equal(confirm.storyIds.length, 5);
  const given = Object.fromEntries(confirm.storyIds.map(id => [id, { hours: before.stories.find(one => one.storyId === id)!.hours.expected, version: 1, by: 'dev' }]));
  const after = estimate(sheet(stories), calibration, terms({ given })).safe!;
  assert.ok(Math.abs((before.safe!.hours - after.hours) * 10_000 - confirm.byCents) <= 1);
});

test('ordinary work that names an outside system is pointed out until a person gives its hours', () => {
  const stories = sheet([story('st-1', { kind: 'logic', systems: ['Accounting'] }), story('st-2', { kind: 'external-write', systems: ['Accounting'] })]);
  const pointed = (more = {}) => estimate(stories, calibration, terms(more)).attention.find(one => one.code === 'outside_system');
  assert.deepEqual(pointed(), { code: 'outside_system', storyIds: ['st-1'] });
  assert.equal(pointed({ given: { 'st-1': { hours: 6, version: 1, by: 'dev' } } }), undefined);
});

test('the amount to agree to lies between expected and high, adds up, and counts the finished projects it would have covered', () => {
  const stories = sheet([...twenty, held('st-20', { size: 'large', assumes: ['a'] })], { questions: [open('a')] }), made = estimate(stories, calibration, terms(), [0.8, 1, 1.2, 9]), { amountCents, parts, past } = made.safe!;
  assert.ok(amountCents > made.amountCents.expected);
  assert.equal(parts.expected + parts.open + parts.unconfirmed + parts.rest, amountCents);
  assert.equal(parts.expected, made.amountCents.expected);
  assert.ok(Object.values(parts).every(part => part > 0));
  assert.deepEqual(past, { within: 3, of: 4 });
  assert.equal(amountCents % 50_000, 0);
});

test('an assignment that hangs on open questions is too uncertain, and answering them makes it one to agree to', () => {
  const waiting = twenty.map((one, at) => at < 10 ? { ...one, tentative: true, assumes: ['a'] } : one), questions = [open('a')];
  const before = estimate(sheet(waiting, { questions }), calibration, terms()), shown = offer(sheet(waiting, { questions }), before, terms());
  assert.equal(before.readiness.say, 'find_out_first');
  assert.notEqual(shown.amountCents!.low, shown.amountCents!.high);
  const few = estimate(sheet(waiting.map((one, at) => at < 8 ? { ...one, tentative: false } : one), { questions }), calibration, terms());
  assert.equal(few.readiness.say, 'settle_first');
  const after = estimate(sheet(twenty), calibration, terms());
  assert.equal(after.readiness.say, 'agree');
  assert.ok(after.safe!.amountCents < before.safe!.amountCents);
});

test('work the agency hardly did before makes an assignment uncertain, and names what to try first', () => {
  const rare = { ...calibration, kinds: { ...calibration.kinds, engine: { hours: 12, pieces: 3 } } }, stories = [...twenty.slice(0, 5), story('st-20', { kind: 'engine', size: 'large' })];
  const { readiness } = estimate(sheet(stories), rare, terms());
  assert.equal(readiness.say, 'find_out_first');
  assert.deepEqual(readiness.findOut.map(one => [one.kind, one.storyId]), [['unproven', 'st-20']]);
});

test('a budget below the amount to agree to is refused, and says how many projects would cost less', () => {
  const free = estimate(sheet(twenty), calibration, terms()), tight = estimate(sheet(twenty), calibration, terms({ budgetCents: free.amountCents.expected })), wide = estimate(sheet(twenty), calibration, terms({ budgetCents: free.safe!.amountCents }));
  assert.equal(tight.readiness.say, 'above_budget');
  assert.ok(Math.abs(tight.budget!.holds - 0.5) < 0.001);
  assert.equal(wide.readiness.say, 'agree');
  assert.ok(wide.budget!.holds >= 0.8);
  assert.equal(tight.budget!.past, null);
});

test('a budget is weighed against the same finished projects as the amount to agree to', () => {
  const past = [0.8, 0.95, 1.2, 9], within = (budgetCents: number) => estimate(sheet(twenty), calibration, terms({ budgetCents }), past);
  const { amountCents: { expected }, safe } = within(1);
  assert.deepEqual(within(1).budget!.past, { within: 0, of: 4 });
  assert.deepEqual(within(expected).budget!.past, { within: 2, of: 4 });
  assert.deepEqual(within(safe!.amountCents).budget!.past, safe!.past);
});

const pace = { hoursPerWeek: 10, spread: 0.4, projects: 5 };
const twoEpics = twenty.map((one, at) => at < 10 ? one : { ...one, epicId: 'ep-2' });

test('there is no timeline without a pace, and hours a person can give it leave less to chance', () => {
  assert.equal(estimate(sheet(twenty), calibration, terms()).timeline, null);
  const earlier = estimate(sheet(twenty), calibration, terms({ pace })).timeline!, planned = estimate(sheet(twenty), calibration, terms({ pace, hoursPerWeek: 10 })).timeline!;
  assert.equal(earlier.expectedWeeks, 8);
  assert.equal(earlier.paceBy, 'history');
  assert.ok(planned.weeks > planned.expectedWeeks && planned.weeks < earlier.weeks);
});

test('the parts follow each other within the promised weeks, and taking the last one over in time still makes the promise', () => {
  const { weeks, expectedWeeks, roomWeeks, phases } = estimate(sheet(twoEpics), calibration, terms({ pace })).timeline!;
  assert.deepEqual(phases.map(phase => phase.epicId), ['ep-1', 'ep-2']);
  assert.equal(phases[0]!.from, 1);
  assert.equal(phases[1]!.to, weeks);
  assert.equal(roomWeeks, weeks - expectedWeeks);
  assert.equal(phases[0]!.takeOverBy, roomWeeks);
  assert.ok(phases[1]!.takeOverBy + expectedWeeks / 2 <= weeks);
});

test('a deadline says when to start, what fits before it and the hours a week that would make it', () => {
  const at = (deadlineOn: string, more: Partial<Terms> = {}) => estimate(sheet(twoEpics), calibration, terms({ hoursPerWeek: 10, startOn: '2027-01-04', deadlineOn, ...more }));
  const { timeline, readiness, attention } = at('2027-03-01'), deadline = timeline!.deadline!;
  assert.equal(deadline.met, false);
  assert.deepEqual(deadline.fits, ['ep-1']);
  assert.equal(readiness.say, 'after_deadline');
  assert.ok(attention.some(one => one.code === 'after_deadline'));
  assert.equal(at('2027-03-01', { hoursPerWeek: deadline.hoursPerWeek }).timeline!.deadline!.met, true);
  assert.equal(at('2027-03-01', { startOn: deadline.startBy }).timeline!.deadline!.met, true);
  assert.equal(at('2027-03-01', { startOn: null }).timeline!.deadline!.met, null);
});

test('stories cut much finer than their checks suggest are pointed out', () => {
  const thin = twenty.map(one => ({ ...one, acceptance: ['a', 'b'] })), found = estimate(sheet(thin), calibration, terms()).attention.find(one => one.code === 'cut_finer');
  assert.deepEqual(found, { code: 'cut_finer', checksCents: 500_000 });
  assert.equal(estimate(sheet(twenty), calibration, terms()).attention.some(one => one.code === 'cut_finer'), false);
});

test('the pace is measured from when finished work ended, and needs several projects', () => {
  const dated = (group: string, spent: number): FinishedWork[] => Array.from({ length: 11 }, (_, at) => ({ title: `${group} ${at}`, kind: 'crud', size: null, group, startedAt: '2025-01-01', finishedAt: new Date(Date.UTC(2025, 0, 6 + at * 7)).toISOString(), estimated: 4, spent }));
  assert.equal(measurePace([...dated('a', 10), ...dated('b', 20)]), null);
  const found = measurePace([...dated('a', 10), ...dated('b', 20), ...dated('c', 40)])!;
  assert.equal(found.hoursPerWeek, 22);
  assert.equal(found.projects, 3);
});

test('a kind with little finished work already counts for what it took', () => {
  const work = [...finished('first', 1, 60, 1), ...finished('second', 3, 40, 1), ...Array.from({ length: 5 }, (_, at): FinishedWork => ({ title: `Engine ${at}`, kind: 'engine', size: null, group: 'second', startedAt: '2025-04-01', estimated: 20, spent: 20 }))];
  const { kinds } = measure(work, '2026-01-01').calibration;
  assert.ok(kinds.engine.hours > 10 && kinds.engine.hours < 20);
  assert.ok(kinds.research.hours < 5);
});

test('Stories that go by an answer that changed count as open work, and written again they count as they are, but neither can be agreed to', () => {
  const changed = (more: Partial<SheetStory>) => [...twenty, story('st-20', { size: 'normal', ...more })], made = (more: Partial<SheetStory>) => estimate(sheet(changed(more)), calibration, terms());
  const agreed = made({}), behind = made({ outdated: true, tentative: true }), again = made({ state: 'proposed', size: 'large', lastApproved: { title: '', kind: 'crud', size: 'normal', acceptance: [] } });
  assert.equal(agreed.readiness.say, 'agree');
  assert.equal(behind.readiness.say, 'settle_first');
  assert.ok(behind.safe!.amountCents >= agreed.safe!.amountCents);
  assert.deepEqual(behind.attention.find(one => one.code === 'answer_changed'), { code: 'answer_changed', storyIds: ['st-20'] });
  assert.equal(again.readiness.say, 'settle_first');
  assert.ok(again.safe!.amountCents > agreed.safe!.amountCents);
  assert.deepEqual(again.attention.find(one => one.code === 'approve_again'), { code: 'approve_again', storyIds: ['st-20'] });
});

test('groundwork that goes by an answer that changed cannot be agreed to either', () => assert.equal(estimate(sheet([...twenty, story('st-20', { kind: 'foundation', outdated: true, tentative: true })]), calibration, terms()).readiness.say, 'settle_first'));

test('a budget that is too small names what can wait: the least important first, never what something else needs, and no more than it takes', () => {
  const must = twenty.slice(0, 8).map(one => ({ ...one, worth: 'must' as const })), could = story('st-30', { worth: 'could', size: 'small' }), needed = story('st-31', { worth: 'could' }), should = [story('st-32', { worth: 'should', dependsOn: ['st-31'] }), story('st-33', { worth: 'should' })];
  const all = sheet([...must, could, needed, ...should]), at = (budgetCents: number | null) => estimate(all, calibration, terms({ budgetCents, roundToCents: 1000 })), full = at(null).safe!.amountCents;
  assert.equal(at(full).budget!.fit, null);
  const little = at(full - 1000).budget!.fit!;
  assert.deepEqual([little.fits, little.storyIds], [true, ['st-30']]);
  const more = at(Math.round(full * 0.85)).budget!.fit!;
  assert.ok(more.fits && more.amountCents <= full * 0.85);
  assert.ok(!more.storyIds.includes('st-31') || more.storyIds.includes('st-32'));
  assert.equal(estimate(all, calibration, terms({ dropped: more.storyIds, roundToCents: 1000 })).safe!.amountCents, more.amountCents);
  const least = at(1000).budget!.fit!;
  assert.deepEqual([least.fits, least.storyIds], [false, ['st-30', 'st-31', 'st-32', 'st-33']]);
});

test('the amount once every question is answered is the amount without open work', () => {
  const question = { id: 'q-1', ask: 'Which system?', why: '', options: [], proposal: '', evidence: [], weight: 'high' as const, state: 'open' as const, answer: '', answeredBy: '' };
  const open = story('st-50', { assumes: ['q-1'], tentative: true, openQuestions: ['Which system?'] }), stories = [...twenty, open];
  const asked = estimate(sheet(stories, { questions: [question as never] }), calibration, terms());
  const answered = estimate(sheet([...twenty, { ...open, tentative: false, openQuestions: [] }]), calibration, terms());
  assert.equal(asked.narrows.answeredCents, answered.safe!.amountCents);
  assert.equal(answered.narrows.answeredCents, null);
  const both = estimate(sheet([...twenty, { ...open, assumes: ['q-1', 'q-2'] }], { questions: [question, { ...question, id: 'q-2' }] as never[] }), calibration, terms());
  assert.deepEqual([both.narrows.questions.map(({ questionId, byCents }) => [questionId, byCents]), both.narrows.answeredCents], [[['q-1', 0], ['q-2', 0]], answered.safe!.amountCents], 'a Story that waits for two answers');
});

test('when most Stories are called groundwork the amount is too uncertain and open questions count again', () => {
  const groundwork = twenty.map((one, at) => ({ ...one, kind: at < 15 ? 'foundation' as const : one.kind, tentative: at === 0 }));
  const doubted = estimate(sheet(groundwork), calibration, terms()), few = estimate(sheet(groundwork.map((one, at) => at < 4 ? one : { ...one, kind: 'crud' as const })), calibration, terms());
  assert.deepEqual([doubted.readiness.say, doubted.open.map(one => one.storyId), doubted.attention.find(one => one.code === 'mostly_groundwork')], ['find_out_first', ['st-0'], { code: 'mostly_groundwork', count: 15, of: 20 }]);
  assert.deepEqual([few.open, few.attention.some(one => one.code === 'mostly_groundwork')], [[], false]);
});

test('a wish costs exactly what the amount and the time move by when it is taken in, and stays out of both until then', () => {
  const extra = [story('st-40', { epicId: 'ep-9' }), story('st-41', { epicId: 'ep-9', dependsOn: ['st-0'] })], epic = { id: 'ep-9', title: 'Map', outcome: '' }, plan = terms({ hoursPerWeek: 10, startOn: '2027-01-18' });
  const wish = { id: 'w-1', title: 'A map', state: 'later' as const, asideId: '', why: '', changes: [], epic, stories: extra }, wished = sheet(twenty, { wishes: [wish] });
  const now = estimate(wished, calibration, plan), without = estimate(sheet(twenty), calibration, plan), [price] = now.wishes;
  const taken = estimate(sheet([...twenty, ...extra], { epics: [...sheet([]).epics, epic] }), calibration, plan);
  assert.equal(now.safe!.amountCents, without.safe!.amountCents);
  assert.deepEqual(price, { id: 'w-1', amountCents: taken.safe!.amountCents, byCents: taken.safe!.amountCents - now.safe!.amountCents, byWeeks: taken.timeline!.weeks - now.timeline!.weeks, endsOn: taken.timeline!.endsOn, uncertain: false });
  assert.ok(price!.byCents > 0);
  assert.deepEqual(offer(wished, now, plan).postponed, [{ what: 'A map', why: '', askedFor: true }]);
});
