import test from 'node:test';
import assert from 'node:assert/strict';
import { builderNames, buildersOf, keptAgents, startAgents, versionsCost } from '../src/start-agents.ts';
import type { PloegRoleAgent } from '../src/ploeg.ts';
import { agentName, runAgent } from '../public/core/agents.js';

const agent = (key: string, fields: Partial<PloegRoleAgent> = {}): PloegRoleAgent => ({ key, standard: false, qualified: true, ...fields });
const own = (key: string) => agent(key, { standard: true });
const team = (...roles: [string, PloegRoleAgent[]?][]) => ({ roles: roles.map(([id, agents]) => ({ id, queueDepth: 0, ...(agents ? { agents } : {}) })) });

test('a person chooses among the agents a Role may use besides its own, and hears which Role keeps its own', () => {
  const offered = startAgents(team(['builder', [own('openhands'), agent('claude-code'), agent('acp/opencode')]], ['reviewer', [own('openhands'), agent('acp/opencode')]]));
  assert.deepEqual(offered, { own: ['OpenHands'], choices: [
    { key: 'claude-code', name: 'Claude Code', keeps: [{ role: 'reviewer', name: 'OpenHands' }] },
    { key: 'acp/opencode', name: 'OpenCode', keeps: [] },
  ], most: 1 });
  assert.deepEqual(offered!.choices.map(keptAgents), [' The reviewer keeps OpenHands.', '']);
});

test('a Role whose own agent is the chosen one does not count as keeping another', () => {
  const offered = startAgents(team(['builder', [own('openhands'), agent('claude-code')]], ['reviewer', [own('claude-code')]]));
  assert.deepEqual(offered, { own: ['OpenHands', 'Claude Code'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [] }], most: 1 });
});

test('as many agents build one task as the Team offers, up to what Ploeg takes', () => {
  const roles = team(['builder', [own('openhands'), agent('claude-code'), agent('acp/opencode'), agent('acp/pi')]]);
  assert.deepEqual([undefined, 1, 2, 6].map(maxVersions => startAgents({ ...roles, ...(maxVersions === undefined ? {} : { maxVersions }) })!.most), [1, 1, 2, 4]);
});

test('several agents on one task are named once each, the first one first, with what they cost together', () => {
  assert.deepEqual(buildersOf({}), ['']);
  assert.deepEqual(buildersOf({ agent: 'claude-code', versions: ['acp/opencode', 'claude-code'] }), ['claude-code', 'acp/opencode']);
  assert.equal(builderNames(['', 'claude-code', 'acp/opencode'], ['OpenHands']), 'OpenHands, Claude Code, and OpenCode');
  assert.equal(builderNames(['']), 'the Team’s own agent');
  const usd = (value: number) => `$${value.toFixed(2)}`;
  assert.equal(versionsCost(3, 2.5, usd), '3 harnesses build this, each in a pull request of its own. That costs at most 3 × $2.50 = $7.50 for one attempt.');
  assert.equal(versionsCost(2, null, usd), '2 harnesses build this, each in a pull request of its own. That costs about 2 times as much as one.');
  assert.equal(versionsCost(2, null, usd, 1), '2 harnesses build this, each in a pull request of its own. That costs as much as one.', 'what a person does with their own subscription is not in it');
  assert.equal(versionsCost(2, 2.5, usd, 1), '2 harnesses build this, each in a pull request of its own. That costs at most $2.50 for one attempt.');
});

test('there is nothing to choose without another agent, for an agent Ploeg calls unqualified, or from a Ploeg that lists none', () => {
  assert.equal(startAgents(team(['builder', [own('openhands')]], ['reviewer', [own('claude-code')]])), undefined);
  assert.equal(startAgents(team(['builder', [own('openhands'), agent('acp/goose', { qualified: false })]])), undefined);
  assert.equal(startAgents(team(['builder']), ), undefined);
});

test('an agent goes by the name people know, with the version its Run recorded', () => {
  assert.deepEqual(['openhands', 'acp/openhands', 'acp/opencode', 'acp/custom', 'pi'].map(agentName), ['OpenHands', 'OpenHands', 'OpenCode', 'custom', 'pi']);
  assert.equal(runAgent({ harness: 'claude-code', harnessVersion: '2.1.296 (Claude Code)' }), 'Claude Code 2.1.296');
  assert.equal(runAgent({ harness: 'acp', harnessProfile: 'opencode', harnessVersion: '1.0.0-beta.2' }), 'OpenCode 1.0.0-beta.2');
  assert.equal(runAgent({ harness: 'openhands', harnessVersion: 'unknown' }), 'OpenHands');
  assert.equal(runAgent({ harness: null }), '');
  assert.equal(runAgent({}), '', 'a Ploeg that does not say leaves it out');
});
