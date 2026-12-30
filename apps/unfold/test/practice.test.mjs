import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentWorks, practiceChange, practiceFollowUp, practiceMarkup, practiceNext, practiceQuestion, practiceStart } from '../public/practice.js';
import { helpFacts } from '../public/help.js';

const context = (extra = {}) => ({ demo: false, admin: false, acts: true, starts: true, hasTasks: true, tracker: 'Linear', handOver: 'button', ...extra });
const person = (extra = {}) => ({ context: context(extra), facts: helpFacts({ now: null }) });
const after = (events, from = practiceStart()) => events.reduce((round, event, index) => practiceNext(round, event, index * 5000), from);
const decided = answer => after(['give', 'ready', `answer:${answer}`, 'ready']);

test('the change follows the answer the person gave', () => {
  assert.deepEqual(practiceChange('full', true).after, { products: 120, discount: 8, shipping: 0, total: 112 });
  assert.deepEqual(practiceChange('all', true).after, { products: 120, discount: 12, shipping: 0, total: 108 });
});

test('every test passes while shipping costs money again, and the repaired change has a test for it', () => {
  for (const answer of Object.keys(practiceQuestion.answers)) {
    const first = practiceChange(answer, false);
    assert(first.checks.every(check => check.passed));
    assert.deepEqual([first.before.shipping, first.after.shipping], [0, 6.95]);
    assert.deepEqual(first.files.map(file => file.name), ['invoice.js', 'shipping.js']);
    const repaired = practiceChange(answer, true);
    assert(repaired.checks.every(check => check.passed));
    assert.equal(repaired.checks.length, first.checks.length + 1);
    assert.deepEqual(repaired.files.map(file => file.name), ['invoice.js']);
  }
});

test('the lines on screen are the lines of the code that ran', () => {
  const [, shipping] = practiceChange('full', false).files;
  assert.deepEqual(shipping.lines.map(line => [line.kind, line.text.trim()]), [
    ['context', 'shipping(products) {'], ['del', 'return products >= 50 ? 0 : 6.95;'], ['add', 'return products >= 500 ? 0 : 6.95;'], ['context', '}'],
  ]);
});

test('the round goes from a task to a decision, and only forward on what fits the moment', () => {
  assert.equal(practiceNext(practiceStart(), 'merge', 0).moment, 'give');
  assert(agentWorks(after(['give'])));
  assert.equal(after(['give', 'ready']).moment, 'ask');
  const round = decided('full');
  assert.equal(round.moment, 'decide');
  assert(!agentWorks(round));
  const wrong = practiceNext(practiceNext(round, 'send-back', 0), 'change:discount', 0);
  assert.equal(wrong.moment, 'decide');
  assert.match(wrong.hint, /^The discount is right/);
  const repaired = after(['change:shipping', 'ready'], wrong);
  assert.deepEqual([repaired.moment, repaired.repaired], ['decide', true]);
  assert.equal(practiceNext(repaired, 'send-back', 0), repaired, 'there is nothing left to send back');
  assert.equal(practiceNext(repaired, 'merge', 41_000).seconds, 41);
});

test('merging the surprise says what it did and lets the person look again', () => {
  const merged = practiceNext(decided('full'), 'merge', 30_000);
  assert.match(practiceMarkup(merged, person()), /Merged, with one surprise/);
  assert.equal(practiceNext(merged, 'look-again', 0).moment, 'decide');
  const caught = after(['send-back', 'change:shipping', 'ready', 'merge'], decided('full'));
  assert.match(practiceMarkup(caught, person()), /You caught it/);
  assert.equal(practiceNext(caught, 'look-again', 0), caught);
});

test('every moment says that nothing runs or costs money, or where the real thing is', () => {
  assert.match(practiceMarkup(practiceStart(), person()), /No agent runs and nothing costs money\./);
  assert.match(practiceMarkup(practiceStart(), person({ handOver: 'assign' })), /you assign the task in Linear\./);
  for (const round of [practiceStart(), after(['give']), after(['give', 'ready']), decided('all')]) assert.match(practiceMarkup(round, person()), /With real work/);
});

test('afterwards the person goes on with the first real thing that waits for them', () => {
  const facts = helpFacts({ now: { waiting: [{ id: '7', title: 'Prices', state: 'needs_human', question: { text: 'Which list?' } }] } });
  const nothing = helpFacts({ now: null });
  assert.equal(practiceFollowUp(facts, context()).href, '#work/7?answer=open');
  assert.equal(practiceFollowUp(nothing, context()).href, '#tasks');
  const own = { ...nothing, first: { judged: 2, tasks: [{ id: 'shop-12', title: 'Round the total', detail: '', href: '#tasks?source=shop&task=12' }] } };
  assert.deepEqual([practiceFollowUp(own, context()).href, practiceFollowUp(own, context()).text], ['#tasks?source=shop&task=12', 'Your own task “Round the total” says when it is done, so agents can start on it.']);
  assert.equal(practiceFollowUp(nothing, context({ hasTasks: false, admin: true })).href, '#projects/new');
  assert.equal(practiceFollowUp(nothing, context({ hasTasks: false })).action, 'start-work');
  assert.equal(practiceFollowUp(facts, context({ acts: false, starts: false })).href, '#now', 'a viewer is not sent to a decision');
  const before = firstStep => { const { href, action } = practiceFollowUp({ ...nothing, firstStep }, context({ hasTasks: false })); return href ?? action; };
  assert.equal(before({ stage: 'connect', offered: false, manage: false }), 'help-copy-request', 'without any code there is nothing to start work in');
  assert.equal(before({ stage: 'connect', offered: false, manage: true }), '#projects/new');
  for (const stage of ['project', 'task']) assert.equal(before({ stage, id: 'cp-1', name: 'Bakery', title: 'Choose the code', text: 'Agents work in a repository.' }), '#projects/cp-1');
});
