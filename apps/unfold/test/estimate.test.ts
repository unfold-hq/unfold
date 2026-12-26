import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measure, readCalibration, type Calibration, type FinishedWork } from '../src/estimate/calibration.ts';
import { estimate, offer, paybackMonths, type Terms } from '../src/estimate/estimate.ts';
import { storyKinds, type Question, type SheetStory, type StoryKind, type StorySheet } from '../src/refinement/types.ts';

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
  epics: [{ id: 'ep-1', title: 'Orders', outcome: 'Orders arrive by themselves' }, { id: 'ep-2', title: 'Invoices', outcome: 'Invoices leave by themselves' }], stories, questions: [], heard: [], waiting: 0, ...more,
});
const terms = (more: Partial<Terms> = {}): Terms => ({ rateCents: 10_000, roundToCents: 50_000, fixed: [], budgetCents: null, given: {}, dropped: [], excludes: ['Hosting'], ...more });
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

test('a Story on an open question stays out of the expected amount, and its answer narrows the range', () => {
  const open = twenty.map((one, at) => at < 6 ? { ...one, tentative: true, openQuestions: ['Which system?'] } : one);
  const before = estimate(sheet(open), calibration, terms()), after = estimate(sheet(twenty), calibration, terms());
  assert.equal(before.build.expected, 56);
  assert.equal(before.open.length, 6);
  assert.equal(before.open[0]!.amountCents, 50_000);
  assert.ok(width(after.amountCents) < width(before.amountCents));
  assert.deepEqual(offer(sheet(open), before, terms()).open, ['Which system?']);
});

test('leaving out an Epic lowers the amount by what its choice says', () => {
  const stories = [...twenty.slice(0, 10), ...twenty.slice(10).map(one => ({ ...one, epicId: 'ep-2', dependsOn: ['st-0'] }))];
  const made = estimate(sheet(stories), calibration, terms()), invoices = made.epics.find(one => one.epicId === 'ep-2')!;
  const without = estimate(sheet(stories), calibration, terms({ dropped: stories.slice(10).map(one => one.id) }));
  assert.equal(made.amountCents.expected - without.amountCents.expected, invoices.amountCents);
  assert.equal(made.epics.find(one => one.epicId === 'ep-1')!.neededBy.length, 10);
  const orphaned = estimate(sheet(stories), calibration, terms({ dropped: ['st-0'] }));
  assert.equal(orphaned.attention.find(one => one.code === 'needs_dropped_story')?.code, 'needs_dropped_story');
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

test('the client sees a range, assumptions and exclusions, and nothing about hours or the rate', () => {
  const asked = sheet([...twenty, story('st-20', { assumes: ['q1'] })], { questions: [question('q1'), question('q2')] });
  const shown = offer(asked, estimate(asked, calibration, terms()), terms());
  assert.deepEqual(shown.assumes, [{ ask: 'Ask q1?', answer: 'Yes' }]);
  assert.deepEqual(shown.excludes, ['Hosting']);
  assert.equal(shown.amountCents!.low % 50_000, 0);
  assert.equal(shown.amountCents!.high % 50_000, 0);
  assert.doesNotMatch(JSON.stringify(shown), /hour|rate|surcharge/i);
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
  assert.ok(made.core!.amountCents.expected < made.amountCents.expected);
  assert.equal(estimate(sheet(twenty), calibration, terms()).core, null);
});

test('a small amount is rounded on a smaller step, so the client never sees 0 for real work', () => {
  const stories = sheet([story('st-1')]), step = terms({ roundToCents: 250_000 }), made = estimate(stories, calibration, step), { amountCents } = offer(stories, made, step);
  assert.ok(amountCents && amountCents.low > 0 && amountCents.low <= made.amountCents.low && amountCents.high >= made.amountCents.high);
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

test('the questions that move the range most come first, and answering them does what was said', () => {
  const small = held('st-20', { size: 'small', assumes: ['small'] }), large = held('st-21', { size: 'large', assumes: ['large'] }), questions = [open('small'), open('large')];
  const { narrows, amountCents } = estimate(sheet([...twenty, small, large], { questions }), calibration, terms());
  assert.deepEqual(narrows.questions.map(one => one.ask), ['Ask large?', 'Ask small?']);
  const after = estimate(sheet([...twenty, small, { ...large, tentative: false }], { questions }), calibration, terms()).amountCents;
  assert.equal(amountCents.high - amountCents.low - (after.high - after.low), narrows.questions[0]!.byCents);
});

test('a question is only credited with the Stories it frees, after the questions before it', () => {
  const stories = [...twenty, held('st-20', { size: 'large', assumes: ['a'] }), held('st-21', { assumes: ['a', 'b'] }), held('st-22', { clarity: 'unclear', assumes: ['b'] })];
  const { questions } = estimate(sheet(stories, { questions: [open('a'), open('b')] }), calibration, terms()).narrows;
  assert.deepEqual(questions.map(one => one.storyIds), [['st-20'], ['st-21']]);
});

test('confirming the Stories that are named narrows the range by what was said', () => {
  const stories = [...twenty, story('st-20', { kind: 'external-write', size: 'large' })], before = estimate(sheet(stories), calibration, terms()), confirm = before.narrows.confirm!;
  assert.equal(confirm.storyIds[0], 'st-20');
  assert.equal(confirm.storyIds.length, 5);
  const given = Object.fromEntries(confirm.storyIds.map(id => [id, { hours: before.stories.find(one => one.storyId === id)!.hours.expected, version: 1, by: 'dev' }]));
  const after = estimate(sheet(stories), calibration, terms({ given })).amountCents;
  assert.equal(before.amountCents.high - before.amountCents.low - (after.high - after.low), confirm.byCents);
});

test('ordinary work that names an outside system is pointed out until a person gives its hours', () => {
  const stories = sheet([story('st-1', { kind: 'logic', systems: ['Accounting'] }), story('st-2', { kind: 'external-write', systems: ['Accounting'] })]);
  const pointed = (more = {}) => estimate(stories, calibration, terms(more)).attention.find(one => one.code === 'outside_system');
  assert.deepEqual(pointed(), { code: 'outside_system', storyIds: ['st-1'] });
  assert.equal(pointed({ given: { 'st-1': { hours: 6, version: 1, by: 'dev' } } }), undefined);
});
