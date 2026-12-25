import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeciderError, type Decider } from '../src/decider/decider.ts';
import { progressChecks } from '../public/core/checks.js';
import { alertRule } from '../public/core/course-alert.js';
import { deciderCases, judgeRun, paced, summary } from '../scripts/decider-check.ts';
import { askedSinceWords } from '../src/person-notes.ts';

const cases = deciderCases();
const wrong = cases.filter(run => run.calls).length;
const fine = cases.length - wrong;
const identity = { name: 'test', model: 'test' };
const meaningOf = (text: string) => cases.filter(run => Boolean(run.since) === text.includes(askedSinceWords)).flatMap(run => run.said).find(said => text.endsWith(said.text.slice(-200)))?.means ?? [];
const scoring = (score: (key: string, text: string) => number): Decider => ({ identity, ask: async text => ({ decider: identity, scores: Object.fromEntries(progressChecks.map(({ key }) => [key, score(key, text)])) }) });
const over = async (decider: Decider) => summary(await Promise.all(cases.map(run => judgeRun(decider, run))));

test('the made-up Runs cover every check, in two languages, and at least half of them are fine', () => {
  assert.equal(new Set(cases.map(run => run.name)).size, cases.length);
  for (const { key } of progressChecks) assert.deepEqual([...new Set(cases.filter(run => run.calls === key).map(run => run.language))].sort(), ['en', 'nl'], key);
  assert.ok(cases.filter(run => !run.calls).length * 2 >= cases.length);
  for (const run of cases) {
    const said = run.said.flatMap(message => message.means);
    assert.ok(run.calls ? said.filter(key => key === run.calls).length >= alertRule(run.calls)!.hits : said.length === 0, run.name);
    assert.ok(run.said.every(message => message.text.length >= 40), `${run.name}: the reader skips a shorter message`);
  }
});

test('a decider that reads well calls a person for every Run that went wrong and for no other', async () => {
  const total = await over(scoring((key, text) => meaningOf(text).includes(key) ? 3 : 0));
  assert.deepEqual([total.calledRight, total.astray, total.calledForNothing, total.fine, total.unanswered], [wrong, wrong, 0, fine, 0]);
  assert.ok(total.checks.every(check => check.found === check.meant && check.wrong === 0));
});

test('a decider that says yes to everything, or never, or does not answer, is told apart', async () => {
  assert.equal((await over(scoring(() => 3))).calledForNothing, fine);
  assert.equal((await over(scoring(() => 2))).calledRight, 0, 'likely is not enough to call a person');
  const silent = await over({ identity, ask: async () => { throw new DeciderError('no_json_object'); } });
  assert.deepEqual([silent.calledRight, silent.calledForNothing, silent.unanswered], [0, 0, silent.messages]);
});

test('a paced decider waits out the rest of its share of the minute', async () => {
  let now = 0;
  const waited: number[] = [];
  const decider = paced(scoring(() => 0), 8, () => now, async ms => { waited.push(ms); now += ms; });
  await decider.ask('one', [], 'message');
  now += 5000;
  await decider.ask('two', [], 'message');
  now += 9000;
  await decider.ask('three', [], 'message');
  assert.deepEqual(waited, [2500]);
});
