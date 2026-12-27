import test from 'node:test';
import assert from 'node:assert/strict';
import { keptAgents, startAgents } from '../src/start-agents.ts';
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
  ] });
  assert.deepEqual(offered!.choices.map(keptAgents), [' The reviewer keeps OpenHands.', '']);
});

test('a Role whose own agent is the chosen one does not count as keeping another', () => {
  const offered = startAgents(team(['builder', [own('openhands'), agent('claude-code')]], ['reviewer', [own('claude-code')]]));
  assert.deepEqual(offered, { own: ['OpenHands', 'Claude Code'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [] }] });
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
