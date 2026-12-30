import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runsPage } from '../public/screens/runs/page.js';
import { runCost, runFacts, runMark, runSentence, runTime } from '../public/screens/runs/run.js';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { now, run } from './feeds-support.mjs';
import { wordsOn } from './words-support.mjs';

const space = '\u00a0';
const active = { state: 'running', outcome: '', settledUsd: null, durationSeconds: null, finishedAt: null };
const draw = (view, teams = []) => runsPage({ filter: {}, demo: false, ...view }, teams, now);
const linesOf = html => [...html.matchAll(/id="(run-\d+|runs-of-\d+)"/g)].map(match => match[1]);
const facts = extra => runFacts(run(extra), false).filter(Boolean).map(wordsOn);

test('what a Run cost is settled, so far or a limit, and never an invented zero', () => {
  assert.equal(runCost(run({ settledUsd: 0.4567 })), `US$${space}0,46 of US$${space}1,50`);
  assert.equal(runCost(run({ ...active, observedUsd: 0.42 })), `US$${space}0,42 of US$${space}1,50, not settled`);
  assert.equal(runCost(run(active)), `Nothing observed yet, up to US$${space}1,50`);
  assert.equal(runCost(run({ ...active, state: 'pending' })), `Up to US$${space}1,50`);
  assert.equal(runCost(run({ ...active, state: 'pending', authorizedUsd: null })), 'Not authorized yet');
  assert.equal(runCost(run({ settledUsd: null, authorizedUsd: 0 })), 'Spend not reported');
  assert.equal(runCost(run(), true), '');
});

test('a Run says what it came to and what went wrong, and an agent’s review is never “no change needed”', () => {
  assert.equal(runSentence(run()), 'Opened a pull request');
  assert.equal(runSentence(run({ role: 'reviewer', outcome: 'no_change_needed', verdict: 'request_changes' })), 'Agent asked for changes');
  assert.equal(runMark(run({ role: 'reviewer', outcome: 'no_change_needed', verdict: 'request_changes' })).tone, 'attention');
  assert.equal(runSentence(run({ outcome: 'failed', failureReason: 'lease_lost' })), 'Failed: the worker stopped responding. Not the agent’s fault. It retries automatically.');
  assert.equal(runSentence(run({ outcome: 'failed', failureReason: 'lease_lost' }), { explained: true }), 'Failed: the worker stopped responding');
  assert.equal(runSentence(run({ outcome: 'failed', failureReason: 'agent_error' })), 'Failed: the agent exited with an error. Read the log tail in the Run’s stuck reason.');
  assert.equal(runSentence(run({ ...active, state: 'pending' })), 'Waits for a worker');
});

test('a Run names its agent, harness, model and machine, each model once, and leaves out what Ploeg did not report', () => {
  assert.deepEqual(facts(), ['Run 61, writer', 'claude-sonnet, claude-haiku', '12,3 k in, 678 out', 'US$ 0,88 of US$ 1,50']);
  assert.deepEqual(facts({ usage: { inputTokens: 184_700, outputTokens: null, models: ['fireworks_ai/accounts/fireworks/models/glm-5p3-flash', 'fireworks-glm-5p3-flash', 'anthropic/claude-haiku-5-5'] } }).slice(1, 3), ['glm-5p3-flash, Claude Haiku 5.5', '184,7 k in']);
  assert.match(runFacts(run({ usage: { inputTokens: 9_057_387, outputTokens: 308_945, models: [] } })).join(''), /title="9\.057\.387 tokens in, 308\.945 tokens out">9,06 M in, 0,31 M out</);
  assert.deepEqual(facts({ harness: 'acp', harnessProfile: 'opencode', harnessVersion: '1.19.6', agent: { id: 'ag-000000000001', version: 3, name: 'House <b>builder' } }).slice(1, 3), ['House <b>builder', 'OpenCode 1.19.6']);
  assert.deepEqual(facts({ harness: 'claude-environment', configuredModel: 'local' }).slice(1, 4), ['Claude Code', 'Claude', 'Anthropic'], 'a person’s own Claude Code goes by that name');
  assert.deepEqual(runFacts(run(), true), ['Run 61, writer'], 'the demo has no model and no spend to name');
  assert.equal(wordsOn(runTime(run({ ...active, startedAt: '2026-09-10T08:54:00Z' }), now)), '6 min 00 s');
  assert.match(wordsOn(runTime(run(), now)), /, took 20 min$/);
  assert.equal(runTime(run({ startedAt: null }), now), 'Never started');
});

test('Runs shows what works or waits first, one line for each, and what finished by Work Item', () => {
  const runs = [
    run({ id: '70', workItemId: '300', workItemTitle: 'Fix the <login>', externalRef: 'VIK-9', round: 2, settledUsd: 0.5 }),
    run({ id: '69', round: 3, outcome: 'failed', failureReason: 'agent_error', settledUsd: 0.25 }),
    run({ id: '68', workItemId: '300', workItemTitle: 'Fix the <login>', externalRef: 'VIK-9', settledUsd: null, observedUsd: 0.1 }),
    run({ id: '67', settledUsd: 1 }),
    run({ id: '71', ...active, observedUsd: 0.2 }),
  ];
  const html = draw({ runs, nextBefore: '25' }, ['delivery']), words = wordsOn(html);
  assert.deepEqual(linesOf(html), ['run-71', 'runs-of-300', 'runs-of-205'], 'groups follow their newest Run, and older Runs stay folded');
  assert.match(html, /id="runs-active"[\s\S]*id="run-71"[\s\S]*id="runs-finished"/);
  assert.match(words, /Running and waiting 1 Show the delivery window Implementer, round 1/);
  assert.match(html, /<a [^>]*href="#work\/300"[^>]*>Fix the &lt;login&gt;<\/a>/);
  assert.match(words, /Opened a pull request VIK-9 delivery 2 Runs Rounds 1–2 US\$\s0,50 settled \+ US\$\s0,10 observed, not settled/);
  assert.match(words, /Failed: the agent exited with an error\. Read the log tail in the Run’s stuck reason\. VIK-642 delivery 2 Runs Rounds 1–3 US\$\s1,25 settled/, 'the running Run is not counted with the finished ones');
  assert.match(html, /data-action="ploeg-runs-older"/);
  assert.match(words, /Load older 5 Runs loaded/);
});

test('a Work Item opens in place into its Runs, newest first, and says which fault was the platform’s', () => {
  const runs = [run({ id: '40', outcome: 'failed', failureReason: 'lease_lost' }), run({ id: '39', outcome: 'failed', failureReason: 'infra_node' }), run({ id: '38', outcome: 'failed', failureReason: 'lease_lost' })];
  const closed = draw({ runs }), open = draw({ runs, unfolded: new Set(['205']) });
  assert.match(closed, /data-action="runs-fold" data-work-item="205"[^>]*aria-expanded="false"|aria-expanded="false"[^>]*data-action="runs-fold"/);
  assert.deepEqual(linesOf(closed), ['runs-of-205']);
  assert.deepEqual(linesOf(open), ['runs-of-205', 'run-40', 'run-39', 'run-38']);
  assert.equal(wordsOn(open).match(/Not the agent’s fault/g).length, 1, 'the Work Item says it once for all its Runs');
  assert.match(wordsOn(open), /Failed: infrastructure stopped the Run/, 'each Run keeps its own short reason');
});

test('a Run that still counts as running on stopped work says that it holds budget and what to do', () => {
  const runs = [run({ id: '395', workItemId: '245', ...active }), run({ id: '396', workItemId: '300', ...active })];
  const left = /Its Work Item stopped\. Ploeg did not close this Run, so it holds budget without working\. Open the Work Item: run it again or cancel it\./g;
  assert.equal(wordsOn(draw({ runs, stopped: new Set(['245']) })).match(left).length, 1);
  assert.doesNotMatch(wordsOn(draw({ runs })), left, 'without the stopped Work Items nothing is called left over');
});

test('the demo writes no spend and no model, and a Run cancelled before it started says so', () => {
  const html = draw({ runs: ploegDemo.runs, demo: true, unfolded: new Set(ploegDemo.runs.map(entry => String(entry.workItemId))) }, ['delivery']), words = wordsOn(html);
  assert.doesNotMatch(words, /US\$|settled|observed|Spend not reported|Model not reported/);
  assert.match(words, /the worker stopped responding/i);
  assert.match(words, /Cancelled before it started/);
  assert.match(words, /Role unknown, no attempt recorded|, no attempt recorded/);
});

test('an empty list says why it is empty and how to see more', () => {
  assert.match(wordsOn(draw({ runs: [] })), /No Runs yet/);
  const pending = draw({ runs: [], filter: { state: 'pending' } });
  assert.match(pending, /<select id="ploeg-runs-outcome"[^>]* disabled/);
  assert.match(wordsOn(pending), /Only finished Runs have an outcome\./);
  assert.match(pending, /No Runs match these filters[\s\S]*href="#runs"/);
  assert.doesNotMatch(draw({ runs: [], filter: { state: 'finished' } }), /<select id="ploeg-runs-outcome"[^>]* disabled/);
});

test('a list since a moment holds only what finished after it and says how to see the rest', () => {
  const runs = [run({ id: '63', finishedAt: '2026-09-10T08:40:00Z' }), run({ id: '62', workItemId: '1', finishedAt: '2026-09-10T08:05:00Z' })], filter = { state: 'finished', since: '2026-09-10T08:10:00.000Z' };
  const html = draw({ runs, nextBefore: '62', filter });
  assert.deepEqual(linesOf(html), ['runs-of-205']);
  assert.match(html, /Finished Runs since \d\d:\d\d[\s\S]*href="#runs\?state=finished"/);
  assert.match(wordsOn(html), /1 Run of 2 loaded/);
  const none = draw({ runs: [runs[1]], nextBefore: '62', filter });
  assert.match(wordsOn(none), /No Run finished since \d\d:\d\d/);
  assert.equal(none.match(/id="ploeg-runs-older"/g).length, 1, 'an empty list can still look further back, with one button');
});
