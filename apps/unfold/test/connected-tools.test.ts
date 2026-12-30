import test from 'node:test';
import assert from 'node:assert/strict';
import { connectedTools, lostAccounts, toolState, type ScreenTool } from '../src/connected-tools.ts';
import type { PloegConnections } from '../src/ploeg.ts';

const screen = (extra: Partial<ScreenTool>[] = []): ScreenTool[] => [
  { kind: 'github', offered: true, role: 'code', state: 'absent', reaches: [], lost: [], stopped: [], ...extra[0] },
  { kind: 'gitlab', offered: true, role: 'code', state: 'absent', reaches: [], lost: [], stopped: [], ...extra[1] },
  { kind: 'clickup', offered: true, role: 'tasks', state: 'absent', reaches: [], lost: [], stopped: [], ...extra[2] },
];
const configured = (repositories: [string, string][], boards: [string, string][]) => ({
  repositories: repositories.map(([forge, repo]) => ({ forge, owner: 'acme', repo })),
  boards: boards.map(([tracker, name]) => ({ tracker, name })),
}) as unknown as Pick<PloegConnections, 'repositories' | 'boards'>;

test('a tool needs a repair as soon as one of its connections does, and waits only while none works', () => {
  assert.equal(toolState([]), 'absent');
  assert.equal(toolState(['active', 'awaiting_consent']), 'works');
  assert.equal(toolState(['awaiting_consent']), 'waiting');
  for (const state of ['invalid', 'token_missing', 'removed']) assert.equal(toolState(['active', state]), 'broken', state);
  assert.equal(toolState(['unknown']), 'unknown', 'Ploeg did not answer, so Unfold does not call it working');
});

test('a broken account is named only while another account of the tool works', () => {
  const old = { account: 'unfold-old', state: 'invalid' };
  assert.deepEqual(lostAccounts([old, { account: 'unfold-acme', state: 'active' }]), ['unfold-old']);
  assert.deepEqual(lostAccounts([old]), []);
  assert.deepEqual(lostAccounts([old, { account: 'unfold-acme', state: 'awaiting_consent' }]), []);
  assert.deepEqual(lostAccounts([{ account: 'unfold-acme', state: 'active' }]), []);
});

test('a tool only the installation configures is listed without a state Unfold did not check', () => {
  const tools = connectedTools(screen(), configured([['forgejo', 'infra'], ['gitlab', 'shop']], [['vikunja', 'Roadmap'], ['clickup', 'Sprint 12']]));
  assert.deepEqual(tools.map(tool => [tool.name, tool.role, tool.state, tool.configured, tool.reaches, tool.href]), [
    ['GitHub', 'code', 'absent', false, [], '#settings/connections/github'],
    ['GitLab', 'code', 'unknown', true, ['acme/shop'], '#settings/connections/gitlab'],
    ['ClickUp', 'tasks', 'unknown', true, ['Sprint 12'], '#settings/connect-clickup'],
    ['Forgejo', 'code', 'unknown', true, ['acme/infra'], null],
    ['Vikunja', 'tasks', 'unknown', true, ['Roadmap'], null],
  ]);
});

test('a forge that is also the tracker is two tools, and one connected twice names each repository once', () => {
  const tools = connectedTools(screen([{ state: 'works', reaches: ['acme/shop', 'acme/docs'] }]), configured([['github', 'shop']], [['github', 'acme/shop issues']]));
  assert.deepEqual(tools.filter(tool => tool.kind === 'github').map(tool => [tool.role, tool.state, tool.reaches]), [['code', 'works', ['acme/shop', 'acme/docs']], ['tasks', 'unknown', ['acme/shop issues']]]);
  assert.equal(connectedTools(screen(), null).length, 3, 'the tools to connect show even when Ploeg did not answer');
});

test('a forge that says nothing about any of its repositories does not count as working, one that answers for a single one does', () => {
  const repositories = (...readiness: string[]) => ({ repositories: readiness.map((state, index) => ({ forge: 'gitlab', owner: 'acme', repo: `shop-${index}`, readiness: state })), boards: [] }) as unknown as Pick<PloegConnections, 'repositories' | 'boards'>;
  const stateOf = (state: ScreenTool['state'], connections: Pick<PloegConnections, 'repositories' | 'boards'>) => connectedTools(screen([{}, { state }]), connections).find(tool => tool.kind === 'gitlab')?.state;
  assert.equal(stateOf('works', repositories('unknown', 'unknown')), 'silent');
  assert.equal(stateOf('works', repositories('unknown', 'ready')), 'works');
  assert.equal(stateOf('works', repositories()), 'works', 'nothing was asked of it yet');
  assert.equal(stateOf('broken', repositories('unknown')), 'broken', 'what a person can repair comes first');
});

test('a tool this installation does not offer is left out, until an account of it is connected or the installation configures it', () => {
  const kinds = (tools: ReturnType<typeof connectedTools>) => tools.map(tool => [tool.kind, tool.state, tool.href]);
  const gitlabOnly = [{ offered: false }, {}, {}];
  assert.deepEqual(kinds(connectedTools(screen(gitlabOnly), null)), [['gitlab', 'absent', '#settings/connections/gitlab'], ['clickup', 'absent', '#settings/connect-clickup']]);
  assert.deepEqual(kinds(connectedTools(screen([{ offered: false, state: 'broken' }]), null))[0], ['github', 'broken', '#settings/connections/github'], 'an account from before still gets its repair');
  assert.deepEqual(kinds(connectedTools(screen(gitlabOnly), configured([['github', 'shop']], []))).at(-1), ['github', 'unknown', null], 'nothing to press for a forge only the configuration connects');
  assert(!connectedTools(screen(), null).some(tool => 'offered' in tool));
});
