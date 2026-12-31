import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setKnownModels } from '../public/core/run-profile.js';
import { nextOpenAgent, openAgent, workAgents } from '../public/core/work-agents.js';
import { workSteps } from '../public/core/work-steps.js';
import { agentBuild, readableName } from '../public/components/agent-build.js';
import { stepRows } from '../public/screens/work/steps.js';
import { fixtureEquipment, fixtureModels, scenarios } from '../public/live/fixtures.js';

const openhands = { harness: 'acp', harnessProfile: 'openhands', harnessVersion: '1.36.0', configuredModel: 'local-medium', keyAlias: 'run-builder' };
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function course(scenario, change = {}, { roles, demo = false, item = {} } = {}) {
  setKnownModels(fixtureModels);
  const { detail, now } = scenarios[scenario].input();
  const changed = { ...detail, demo, item: { ...detail.item, ...item }, runs: detail.runs.map(run => ({ ...run, ...(typeof change === 'function' ? change(run) : change) })) };
  const work = workSteps(changed, null, now);
  const agents = workAgents(work.steps, changed, roles);
  return { work, now, agents, row: open => stepRows(changed, { now, roles, openAgent: open }), card: agent => agentBuild(agent, { id: 'work-agent', now }) };
}

afterEach(() => setKnownModels([]));

test('every agent of the steps says what it is built from and what it did', () => {
  const { agents } = course('mixedAgents');
  assert.deepEqual(agents.map(agent => [agent.role, agent.harness.name, agent.model.name, agent.model.runsOn, agent.did, agent.status]), [
    ['Builder', 'OpenHands', 'Qwen4 35B', 'DGX Spark', 'Opened the pull request', 'done'],
    ['Reviewer', 'OpenCode', 'Claude Sonnet 5.6', 'Anthropic', 'Agent asked for changes', 'attention'],
    ['Builder', 'OpenHands', 'Qwen4 35B', 'DGX Spark', 'Works on the code', 'current'],
  ]);
});

test('a block shows its harness and its model, and opens the build of that agent', () => {
  const { row } = course('mixedAgents');
  const html = row('3');
  assert.match(text(html), /Reviewer , needs attention .*OpenCode .*Claude Sonnet 5\.6 .*Agent asked for changes/);
  assert.match(html, /id="work-step-3" data-action="work-agent" data-id="3" [^>]*aria-expanded="true" aria-controls="work-agent"/);
  assert.match(html, /id="work-step-2" data-action="work-agent" data-id="2" [^>]*aria-expanded="false">/);
});

test('the agent at work is open until a person opens another one or closes it', () => {
  const { agents } = course('mixedAgents');
  assert.equal(openAgent(agents).runId, '3');
  assert.equal(openAgent(agents, '2').runId, '2');
  assert.equal(openAgent(agents, nextOpenAgent('3', '3')), null, 'a second click closes it');
  assert.equal(openAgent(agents, 'a Run of another attempt').runId, '3');
  assert.equal(openAgent(course('review', openhands).agents).status, 'done', 'when nobody works, the last agent is open');
  assert.equal(openAgent([]), null);
});

test('the open agent shows its harness with its skills and tools, the gateway, the model and the machine', () => {
  const { agents, card } = course('mixedAgents');
  const shown = text(card(openAgent(agents)));
  assert.match(shown, /^Builder Changes code · Round 3 Works on the code\./);
  assert.match(shown, /Harness .*OpenHands Version 1\.36\.0 Skills Verify before handoff Test first Release notes Database migrations Tools Issue tracker Documentation search Writing LiteLLM Model \(LLM\) .*Qwen4 35B local-medium on DGX Spark Your own hardware/);
  assert.match(shown, /At work for .*Everything it was given/);
});

test('everything it was given says where each skill came from and which rules it read', () => {
  const { agents, card } = course('mixedAgents');
  const record = text(card(agents[0]).split('class="agent-build-record"')[1]);
  assert.match(record, /Verify before handoff From Ploeg Test first From House style Release notes From the plugin Writing Database migrations From the repository/);
  assert.match(record, /Issue tracker From your Team Documentation search From the model gateway/);
  assert.match(record, /Writing Version 1\.4\.0 Rules AGENTS\.md docs\/AGENTS\.md At most US\$ 1,00 for one Run/);
  const cut = { ...agents[0], equipment: { ...fixtureEquipment, omitted: 3 } };
  assert.match(text(card(cut)), /3 more items did not fit in the record\./);
});

test('a Run from before Ploeg kept this says so, and an agent that got nothing says None', () => {
  const before = course('firstTry', openhands);
  assert.match(text(before.card(before.agents[0])), /No saved list of skills or tools\. Older versions of Ploeg didn’t record it\./);
  assert.doesNotMatch(before.card(before.agents[0]), /Everything it was given/);
  const bare = course('firstTry', { ...openhands, equipment: { skills: [], tools: [], plugins: [], instructions: [], omitted: 0 } });
  assert.match(text(bare.card(bare.agents[0])), /Skills None Tools None/);
});

test('an agent that waits shows what its Team gives its Role, and what a person chose for it wins', () => {
  const waiting = run => run.state === 'pending' ? {} : openhands;
  const roles = [{ id: 'builder', harness: 'claude-code', model: 'local-medium', agents: [{ key: 'claude-code' }, { key: 'acp/opencode' }] }];
  const last = (item = {}) => course('timeoutRetry', waiting, { roles, item }).agents.at(-1);
  assert.deepEqual([last().harness.name, last().model.name, last().waiting, last().gateway], ['Claude Code', 'Qwen4 35B', true, true]);
  assert.equal(last({ harness: 'acp/opencode' }).harness.name, 'OpenCode');
  assert.equal(last({ harness: 'acp/pi' }).harness.name, 'Claude Code', 'a harness its Role may not use is not promised');
  const chosen = last({ roles: [{ role: 'builder', harness: 'acp/openhands', model: 'claude-sonnet-5-6', agent: { id: 'ag-000000000001', version: 1, name: 'House builder' } }] });
  assert.deepEqual([chosen.harness.name, chosen.model.name, chosen.made.name], ['OpenHands', 'Claude Sonnet 5.6', 'House builder']);
  const { card } = course('timeoutRetry', waiting, { roles });
  assert.doesNotMatch(text(card(last())), /recorded|See what it did|At work for/);
});

test('without the Team the build of an agent that waits is not guessed', () => {
  const { agents, row } = course('timeoutRetry', run => run.state === 'pending' ? {} : openhands);
  assert.deepEqual(agents, []);
  assert.match(row(null), /id="work-step-2" data-action="work-run"/);
});

test('the agent people made is named in its block and leads to its page, with every name escaped', () => {
  const { agents, row, card } = course('firstTry', { ...openhands, configuredModel: '<img src=x>', agent: { id: 'ag-000000000001', version: 2, name: 'Careful <b>builder' }, equipment: { ...fixtureEquipment, skills: [{ name: '<script>', source: 'repository' }], instructions: ['<svg onload=x>'] } });
  assert.match(row(null), /<span class="timed-steps-by">Careful &lt;b&gt;builder<\/span>/);
  assert.match(card(agents[0]), /<a href="#agents\/ag-000000000001">Careful &lt;b&gt;builder<\/a>/);
  assert.doesNotMatch(`${row(null)}${card(agents[0])}`, /<img|<script|<svg onload|<b>/);
});

test('a Run in a person’s own Claude Code goes through no gateway', () => {
  const { agents, card } = course('firstTry', { harness: 'claude-environment', configuredModel: 'local-medium' });
  assert.equal(agents[0].gateway, false);
  assert.doesNotMatch(card(agents[0]), /LiteLLM/);
});

test('a Run that got no key from LiteLLM shows no gateway', () => {
  assert.equal(course('firstTry', { ...openhands, keyAlias: null }).agents[0].gateway, false);
});

test('the demo and Runs that say nothing about their agent keep the plain blocks that open the Run', () => {
  for (const { agents, row } of [course('review', openhands, { demo: true }), course('review')]) {
    assert.deepEqual(agents, []);
    assert.match(row(null), /data-action="work-run"/);
    assert.doesNotMatch(row(null), /work-agent|timed-steps-parts/);
  }
});

test('a name for a machine reads as words', () => {
  assert.deepEqual(['ploeg-verify-before-handoff', 'house_style', 'WCAG', '--'].map(readableName), ['Verify before handoff', 'House style', 'WCAG', '--']);
});

test('statistics show reported calls, exact tokens and versions independently of equipment', () => {
  const { agents, card } = course('firstTry', {
    ...openhands, usage: { toolCalls: 8, toolCallsByKind: { execute: 5, read: 3 }, turns: 4, inputTokens: 111, outputTokens: 42, cacheReadInputTokens: 0, costUsd: 0 },
    harnessAgent: { name: 'OpenHands ACP', version: '2.3.4' }, ploegdVersion: '0.2.0-rc.100', agent: { id: 'ag-000000000001', name: 'Builder', version: 7 },
  });
  const html = card(agents[0]);
  assert.match(text(html), /Tool calls 8 Turns 4 Tokens 153/);
  assert.match(text(html), /Run statistics Tool calls by kind execute 5 read 3 Token counts Input tokens 111 Output tokens 42 Cached input 0/);
  assert.match(text(html), /Reported versions Builder 7 OpenHands 1.36.0 OpenHands ACP 2.3.4 Ploeg 0.2.0-rc.100/);
  assert.doesNotMatch(html, /Everything it was given/);
  assert.doesNotMatch(card({ ...agents[0], harnessVersion: '<b>', ploegdVersion: '<img>', usage: { toolCallsByKind: { '<svg>': 1 } } }), /<b>|<img>|<svg>/);
});

test('missing tool counts stay unknown and an explicit zero wins over log observations', () => {
  const { agents, card } = course('firstTry', { ...openhands, usage: null });
  assert.doesNotMatch(text(card(agents[0])), /Tool calls|Calls in log|Turns/);
  const known = text(card({ ...agents[0], observedCalls: 3, usage: { toolCalls: 0, turns: 0 } }));
  assert.match(known, /Tool calls 0 Turns 0/);
  assert.doesNotMatch(known, /Calls in log/);
});
