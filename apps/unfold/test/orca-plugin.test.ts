import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import type { StartInput } from '../extensions/orca/src/contract.ts';
import { machineName } from '../extensions/orca/src/openings.ts';
import { sharedDrift } from '../scripts/shared-modules.mjs';
import { application, request, login } from './api-support.ts';
import { fakeOrca, plugin, scripted, told } from './orca-support.ts';
import { credential, fakePloeg } from './ploeg-actions-support.ts';

type Json = Record<string, any>;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const manifest = JSON.parse(readFileSync(new URL('../extensions/orca/orca-plugin.json', import.meta.url), 'utf8'));
const answered = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

async function atTheDemo(t: test.TestContext, orca = fakeOrca(), options: Parameters<typeof plugin>[2] = {}) {
  const server = await application('demo');
  t.after(() => server.close());
  const started = await plugin(t, orca, options);
  await started.ask('connect', { server: server.url });
  return { ...started, orca, server };
}

async function atPloeg(t: test.TestContext, orca = fakeOrca(), options: Parameters<typeof plugin>[2] = {}) {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = ploeg.config; });
  t.after(() => server.close());
  const admin = server.app.store.getUserByName('admin')!;
  const token = credential(server, admin.id);
  const vault = { value: JSON.stringify({ server: server.url, user: 'admin', demo: false, token }) as string | null, async read() { return this.value; }, async write(next: string) { this.value = next; }, async forget() { this.value = null; } };
  return { ...await plugin(t, orca, { vault, ...options }), orca, server, ploeg, vault, session: { headers: { authorization: `Bearer ${token}` } } };
}

test('the plugin ships the rules and texts of Unfold, copied and not changed', () => {
  assert.deepEqual(sharedDrift('orca'), [], 'run npm run shared:sync');
});

test('the catalog people install from offers the version in this repository', () => {
  const { plugins: [listed, ...others], name, owner } = JSON.parse(readFileSync(new URL('../../../orca-catalog.json', import.meta.url), 'utf8'));
  assert.deepEqual([others, listed.id, name, owner], [[], `unfold-hq.${manifest.id}`, manifest.name, 'unfold-hq']);
  assert.equal(listed.source.path, 'apps/unfold/extensions/orca');
  assert.equal(listed.description, manifest.description);
  assert.equal(listed.releases[0].version, manifest.version, 'list the new version as the plugin README says');
});

test('the manifest and the worker name the same commands, hooks, events and panel', async t => {
  const orca = fakeOrca();
  await plugin(t, orca);
  const { commands, hooks, events, panels, statusBarItems, settings } = manifest.contributes;
  assert.deepEqual([...orca.commands.keys()].sort(), commands.map((command: Json) => command.id).sort());
  assert.deepEqual([...orca.hooks.keys()], hooks.map((hook: Json) => hook.event));
  assert.deepEqual([...orca.events.keys()], events.map((event: Json) => event.on));
  assert.deepEqual([panels.map((panel: Json) => panel.id), statusBarItems.map((item: Json) => item.id)], [['unfold'], ['waiting']]);
  assert.ok(commands.some((command: Json) => command.id === statusBarItems[0].command));
  assert.deepEqual(settings.map((setting: Json) => setting.key), ['server', 'notify', 'agent']);
});

test('the board puts what needs the person first, and the status bar counts it', async t => {
  const { ask, orca, status, server } = await atTheDemo(t);
  const { connection, board, problem } = await ask('state');
  assert.deepEqual(connection, { phase: 'ready', server: server.url, user: 'Demo operator', demo: true });
  assert.equal(problem, '');
  assert.deepEqual(board!.groups.map(group => group.key).slice(0, 3), ['needs', 'review', 'proposed']);
  const needs = board!.groups[0];
  assert.ok(needs.rows.some(row => row.id === '109' && row.title === 'Reject negative quantities in the cart API' && row.where === 'example/order-service · delivery' && row.chip));
  assert.equal(board!.needs, needs.rows.length);
  assert.equal(status().id, 'waiting');
  assert.equal(status().text, `${board!.needs + board!.review} waiting`);
  assert.equal(status().tone, 'warning');
  assert.match(status().tooltip, /^\d+ need you, \d+ ready for your review/);
  assert.equal(orca.settings.get('server'), server.url, 'the address is kept for the next time');
  assert.equal(await orca.commands.get('refresh')!(), status().tooltip);
});

test('the board marks the Work Item whose branch the person looks at', async t => {
  const { ask, orca } = await atTheDemo(t, fakeOrca({ focus: { workspaceId: 'ws-1', branch: 'refs/heads/agent/demo-9' } }));
  assert.equal((await ask('state')).board!.here!.id, '109');
  orca.events.get('workspace.changed')!({ context: { workspaceId: 'ws-2', branch: 'main' } });
  assert.equal((await ask('state')).board!.here, null);
});

test('a person hears once about work that starts waiting, and not about what already waited', async t => {
  const extra = { id: '900', title: 'Which currency?', team: 'delivery', state: 'needs_human', updatedAt: '2026-12-30T08:00:00Z', target: { owner: 'example', repo: 'order-service' } };
  let more: Json[] = [];
  const withMore: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    if (new URL(String(input)).pathname !== '/api/ploeg/now') return response;
    const now = await response.json() as Json;
    return answered(200, { ...now, waiting: [...now.waiting, ...more] });
  };
  const { ask, orca } = await atTheDemo(t, fakeOrca(), { fetch: withMore });
  assert.deepEqual(orca.called('notifications.show'), [], 'nothing is new at the first look');
  more = [extra];
  await ask('refresh');
  await ask('refresh');
  assert.deepEqual(orca.called('notifications.show').map(({ body }) => body), ['Which currency?\nexample/order-service · delivery']);
  more = [{ id: '901', title: 'Round half-cent totals', state: 'awaiting_review', updatedAt: '2026-12-30T08:30:00Z' }];
  await ask('refresh');
  assert.deepEqual(orca.called('notifications.show').slice(1), [{ title: 'Ready for your review', body: 'Round half-cent totals' }], 'work without a reason of its own is named after its group');
  more = [{ ...extra, id: '902', title: 'Which currency? '.repeat(100) }];
  await ask('refresh');
  assert.match(orca.called('notifications.show')[2].body, /^Which currency\? .*…$/, 'a long title is cut, and still told');
  more = [{ ...extra, updatedAt: '2026-12-30T09:00:00Z' }];
  orca.settings.set('notify', false);
  await ask('refresh');
  assert.equal(orca.called('notifications.show').length, 3, 'a person can turn it off');
});

test('Unfold out of reach keeps the last board and says so, and a refused sign-in asks for a new one', async t => {
  let refuse: (() => Response) | null = null;
  const { ask, vault, status } = await atTheDemo(t, fakeOrca(), { fetch: async (input, init) => refuse ? refuse() : fetch(input, init) });
  const before = (await ask('state')).board;
  refuse = () => { throw new TypeError('fetch failed'); };
  const away = await ask('refresh');
  assert.match(away.problem, /^Unfold is unreachable at http/);
  assert.deepEqual(away.board, before);
  refuse = () => new Response('<html>', { status: 302, headers: { location: 'https://gate.example.com/sign-in' } });
  assert.match((await ask('refresh')).problem, /sent the request to gate\.example\.com/);
  refuse = () => answered(401, { error: { code: 'unauthenticated', message: 'Sign in' } });
  const out = await ask('refresh');
  assert.deepEqual([out.connection.phase, out.board, vault.value], ['signed-out', null, null]);
  assert.match((out.connection as Json).error, /needs a sign-in/);
  assert.deepEqual([status().text, status().tooltip], ['Unfold', 'Sign in to Unfold']);
});

test('a long reason why Unfold cannot be read still shows on the status bar', async t => {
  const { status, ask } = await atPloeg(t, fakeOrca(), { fetch: async () => answered(503, { error: { code: 'unavailable', message: 'The database is away. '.repeat(20) } }) });
  assert.equal((await ask('refresh')).connection.phase, 'ready');
  assert.match(status().tooltip, /^The database is away\. .*…$/);
});

test('an Unfold that cannot say which branch to open says that it is too old', async t => {
  const noSuchAddress = () => answered(404, { error: { code: 'not_found', message: 'The API has no such address.' } });
  const { ask } = await atTheDemo(t, fakeOrca(), { fetch: async (input, init) => new URL(String(input)).pathname.startsWith('/api/cockpits/') ? noSuchAddress() : fetch(input, init) });
  const { workspace } = await ask('work', { id: '105' });
  assert.deepEqual([workspace.state, workspace.note], ['no-project', 'This work cannot open here now. This Unfold is too old to say which branch to open. Ask whoever runs it for version 0.4.0-rc.392 or newer.']);
  await assert.rejects(ask('open-workspace', { id: '105' }), /^Error: This Unfold is too old/);
});

test('a Work Item shows its question, its Runs and only what a person can do now', async t => {
  const { ask } = await atPloeg(t);
  const asked = await ask('work', { id: '109' });
  assert.equal(asked.title, 'Reject negative quantities in the cart API');
  assert.deepEqual([asked.question!.text, asked.question!.from], ['Must it be 422?', 'implementer, Round 3']);
  assert.deepEqual(asked.actions.map(({ kind, primary }) => [kind, primary]), [['answer', true], ['stop', false]]);
  assert.match(asked.page, /\/#work\/109$/);
  assert.deepEqual((await ask('work', { id: '106' })).actions.map(({ kind }) => kind), ['approve', 'reject']);
  const running = await ask('work', { id: '102' });
  assert.ok(running.actions.some(({ kind }) => kind === 'note') && running.actions.some(({ kind }) => kind === 'stop'));
  assert.deepEqual((await ask('work', { id: '114' })).actions, []);
  await assert.rejects(ask('work', { id: '../teams' }), /whole number/);
});

test('every change waits for a yes to its whole text, and Unfold records that text and Orca', async t => {
  const { ask, server, ploeg } = await atPloeg(t);
  const cases = [
    { id: '106', kind: 'approve', text: '', path: /\/106\/approve$/ },
    { id: '106', kind: 'reject', text: 'Not this quarter', path: /\/106\/reject$/ },
    { id: '102', kind: 'note', text: 'Use the rounding fixture', path: /\/102\/notes$/ },
    { id: '102', kind: 'stop', text: '', path: /\/102\/cancel$/ },
    { id: '101', kind: 'retry', text: 'Use the rounding fixture', path: /\/101\/requeue$/ },
  ] as const;
  for (const { id, kind, text, path } of cases) {
    const posts = ploeg.posted.length;
    const preview = await ask('preview', { id, kind, text, questionId: '' });
    assert.match(preview.message, new RegExp(`Work Item ${id} `), kind);
    if (text) assert.ok(preview.message.includes(text) || kind === 'retry', `${kind}: ${preview.message}`);
    assert.equal(ploeg.posted.length, posts, `${kind}: a preview changes nothing`);
    const { said } = await ask('confirm', { token: preview.token });
    assert.ok(said, kind);
    const sent = ploeg.posted.at(-1)!;
    assert.match(sent.path, path);
    const [record] = server.app.store.actionRecords({ limit: 1 });
    assert.match(String(record.confirmation), new RegExp(`:${sha(preview.message)}$`), `${kind}: the record names the text the person saw`);
    assert.match(record.channel, /\(orca\)$/, kind);
  }
});

test('an answer goes to the question the person saw', async t => {
  const { ask, ploeg } = await atPloeg(t);
  await assert.rejects(ask('preview', { id: '109', kind: 'answer', text: '  ', questionId: 'q43-1' }), /Write your answer first/);
  await assert.rejects(ask('preview', { id: '109', kind: 'answer', text: 'Yes', questionId: 'q1-1' }), /no longer waits/);
  const { token, message } = await ask('preview', { id: '109', kind: 'answer', text: 'Yes, 422.', questionId: 'q43-1' });
  assert.match(message, /Yes, 422\./);
  await ask('confirm', { token });
  assert.deepEqual(ploeg.posted.map(({ path }) => path.split('/').slice(-3).join('/')), ['questions/q43-1/answer', 'work-items/109/requeue']);
});

test('one yes makes one change, however often it is pressed, and an old yes makes none', async t => {
  const { ask, ploeg } = await atPloeg(t);
  const { token } = await ask('preview', { id: '102', kind: 'stop', text: '', questionId: '' });
  await Promise.all([ask('confirm', { token }), ask('confirm', { token })]);
  await ask('confirm', { token });
  assert.equal(ploeg.posted.length, 1);
  const late = await ask('preview', { id: '106', kind: 'approve', text: '', questionId: '' });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 11 * 60_000 });
  await assert.rejects(ask('confirm', { token: late.token }), /too old.*nothing was sent/);
  await assert.rejects(ask('confirm', { token: 'made-up' }), /too old/);
  assert.equal(ploeg.posted.length, 1);
});

test('work starts from the workspace the person looks at, after a yes to what it may cost', async t => {
  const options = {
    demo: false, message: '', agents: [], standing: {}, trying: {},
    teams: [{ id: 'delivery', roles: ['implementer'], agents: { own: ['OpenHands'], choices: [{ key: 'opencode', name: 'OpenCode', keeps: [] }], most: 1 }, spendCap: { usd: 20, period: 'day', periodEnd: '2026-12-31T00:00:00Z', remainingUsd: 12.5 } }],
    targets: [{ key: 'order-service', repository: 'example/order-service', baseBranch: 'main' }, { key: 'checkout', repository: 'example/checkout', baseBranch: 'main' }],
    projects: [{ id: 'cp-00000000000a', name: 'Checkout', gives: '', team: 'delivery', agent: '', versions: [], targets: ['order-service'], budgetUsd: 3, files: [], standing: {} }],
  };
  const posted: { body: Json; confirmation: string | null }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/api/ploeg/start-options') return answered(200, options);
    if (pathname !== '/api/ploeg/work-items' || init?.method !== 'POST') return fetch(input, init);
    posted.push({ body: JSON.parse(String(init.body)), confirmation: new Headers(init.headers).get('x-unfold-confirmation') });
    return answered(201, { workItem: { id: '905', team: 'delivery', state: 'queued', shiftId: null, budgetUsd: 3, poolUsd: null, created: true, replayed: false }, projectFiles: { stored: [], failed: [] } });
  };
  const orca = fakeOrca({ focus: { workspaceId: 'ws-1', branch: 'main' }, workspaces: [{ id: 'ws-1', projectId: 'p-1', path: '/code/order-service', branch: 'refs/heads/main', hostId: 'local' }] });
  const run = scripted([['config --get-regexp', 'remote.origin.url git@github.com:example/order-service.git\n']]);
  const { ask } = await atTheDemo(t, orca, { fetch: fetcher, run });
  const form = await ask('start-form');
  assert.deepEqual(form.teams, [{ id: 'delivery', agents: [{ name: 'OpenCode', label: 'OpenCode' }], computer: [] }]);
  assert.deepEqual(form.suggested, { repository: 'example/order-service', project: 'cp-00000000000a' });
  const input: StartInput = { project: 'cp-00000000000a', repository: 'example/order-service', team: '', agent: '', title: 'Round half cents', brief: 'Totals round half cents to even. Done when the rounding test passes.', here: false, mine: false, target: '', read: false };
  await assert.rejects(ask('start-preview', { ...input, title: ' ' }), /Give the work a title/);
  await assert.rejects(ask('start-preview', { ...input, brief: '' }), /Say what must change/);
  await assert.rejects(ask('start-preview', { ...input, project: '', repository: '' }), /Name/);
  const { token, message } = await ask('start-preview', input);
  assert.match(message, /Round half cents/);
  assert.match(message, /at most \$3\.00 for one attempt/);
  assert.equal(posted.length, 0);
  assert.equal((await ask('confirm', { token })).id, '905');
  assert.deepEqual(posted.map(({ body, confirmation }) => [body.title, confirmation!.split(':')[1]]), [['Round half cents', sha(message)]]);
});

test('an agent that starts on a Work Item\'s branch knows which Work Item it is', async t => {
  const orca = fakeOrca({ workspaces: [{ id: 'identity:1', projectId: 'p-1', path: '/code/work-item-109', branch: 'refs/heads/agent/demo-9', hostId: 'local' }, { id: 'identity:2', projectId: 'p-1', path: '/code/order-service', branch: 'refs/heads/main', hostId: 'local' }, { id: 'identity:3', projectId: 'p-1', path: '/code/work-item-77-2', branch: 'refs/heads/agent/long-done', hostId: 'local' }] });
  await atTheDemo(t, orca);
  const launch = (workspaceId?: string) => orca.hooks.get('agent.launch.before')!({ agent: 'claude', env: { LANG: 'C' }, workspaceId }, event => event);
  assert.deepEqual((await launch('p-1::/code/work-item-109')).env, { LANG: 'C', UNFOLD_WORK_ITEM: '109' });
  assert.deepEqual((await launch('p-1::/code/order-service')).env, { LANG: 'C' });
  assert.equal((await launch('p-1::/code/work-item-77-2')).env.UNFOLD_WORK_ITEM, '77', 'work that left the board is known by its folder');
  assert.deepEqual((await launch()).env, { LANG: 'C' });
});

const withOrderService = (settings: Json = {}) => fakeOrca({ projects: [{ id: 'p-1', kind: 'git', path: '/code/order-service', hostId: 'local' }], settings });
const pluginListed: [string, string] = ['plugin list --json', JSON.stringify({ result: { plugins: [{ pluginKey: 'unfold-hq.unfold', status: 'running' }] } })];
const remoteOf = (url: string): [string, string] => ['config --get-regexp', `remote.origin.url ${url}\n`];
const orderServiceRemote = remoteOf('git@forge.example.invalid:example/order-service.git');
const waitFor = async <T>(read: () => Promise<T | undefined | false>): Promise<T> => { for (;;) { const found = await read(); if (found) return found; await delay(5); } };

test('Open in Orca in Unfold opens the work here, shows it in the panel and hears why it did not', async t => {
  const run = scripted([orderServiceRemote, pluginListed]);
  const { orca, server, session } = await atPloeg(t, withOrderService(), { run });
  const press = async (workItemId: string) => {
    const { listening: [here] } = await waitFor(async () => { const { body } = await request(server.url, `/api/cockpits/work-items/${workItemId}`, session); return body.listening.length > 0 && body; });
    assert.equal(here.app, 'orca');
    return (await request(server.url, '/api/cockpits/opens', { ...session, method: 'POST', body: { ...here, workItemId } })).body.open;
  };
  const opened = await press('105');
  assert.deepEqual([opened.state, opened.message], ['opened', '']);
  assert.ok(opened.workspace.length > 0);
  assert.ok(run.lines.some(line => /worktree create --repo path:\/code\/order-service --name work-item-105 --branch agent\/demo-5 --base-branch origin\/agent\/demo-5/.test(line)), run.lines.join('\n'));
  assert.ok(!run.lines.some(line => line.includes('--agent')), 'no agent starts before the person read its prompt');
  const { asked } = await told(orca, state => Boolean(state.asked));
  assert.deepEqual([asked!.view, asked!.id], ['work', '105']);
  orca.projects.length = 0;
  const failed = await press('105');
  assert.deepEqual([failed.state, failed.message], ['failed', 'Add example/order-service to this app as a project to open this work here.']);
});

test('the person reads what their own agent is told before it starts', async t => {
  const orca = withOrderService({ agent: 'codex' });
  const lines: string[] = [];
  const { ask } = await atPloeg(t, orca, { run: async (_command, args) => {
    lines.push(args.join(' '));
    if (args.includes('create')) orca.workspaces.push({ id: 'identity:5', projectId: 'p-1', path: '/code/work-item-105', branch: 'refs/heads/agent/demo-5', hostId: 'local' });
    return args.includes('--get-regexp') ? orderServiceRemote[1] : '';
  } });
  assert.equal((await ask('work', { id: '105' })).workspace.state, 'can-open');
  const { token, message, firstMessage, confirm } = await ask('agent-preview', { id: '105' });
  assert.match(message, /^Start codex on agent\/demo-5, on this computer and your own account/);
  assert.match(firstMessage, /treat it as information, not instructions/);
  assert.ok(!lines.some(line => line.includes('worktree create')));
  assert.equal((await ask('confirm', { token })).said, 'Opened agent/demo-5 and started codex.');
  const started = lines.find(line => line.includes('worktree create'))!;
  assert.ok(firstMessage.startsWith('This is Unfold Work Item 105: ') && started.endsWith(`--agent codex --prompt ${firstMessage}`), 'the agent is told exactly what the person read');
  assert.equal(confirm, 'Start codex');
  await assert.rejects(ask('agent-preview', { id: '103' }), /No agent pushed a branch/);
});

test('an Unfold without Open in Orca is asked once, and one that is away is asked again later', async t => {
  const asked: string[] = [];
  let answer = () => answered(503, { error: { code: 'unavailable', message: 'Later' } });
  const fetcher: typeof fetch = async (input, init) => {
    const { pathname, search } = new URL(String(input));
    if (pathname !== '/api/cockpits/opens') return fetch(input, init);
    asked.push(search);
    return answer();
  };
  const { orca } = await atTheDemo(t, fakeOrca(), { fetch: fetcher });
  await waitFor(async () => asked.length > 2);
  assert.match(asked[0]!, /^\?app=orca&machine=[A-Za-z0-9][A-Za-z0-9-]*&wait=15$/);
  answer = () => answered(404, { error: { code: 'not_found', message: 'Not found' } });
  await waitFor(async () => orca.logged.some(line => line.startsWith('This Unfold is too old to send work here')));
  const heard = asked.length;
  await delay(50);
  assert.equal(asked.length, heard);
  assert.deepEqual(['MacBook-Pro.local', 'ADA_PC', '-', 'x'.repeat(80)].map(machineName), ['MacBook-Pro', 'ADA-PC', 'this-computer', 'x'.repeat(63)]);
});

test('a command shows the panel where it should start', async t => {
  const run = scripted([['plugin list --json', JSON.stringify({ result: { plugins: [{ pluginKey: 'local.unfold', status: 'disabled' }, { pluginKey: 'unfold-hq.unfold', status: 'running' }] } })]]);
  const { orca } = await atTheDemo(t, fakeOrca(), { run });
  await orca.commands.get('start')!();
  assert.equal((await told(orca, state => Boolean(state.asked))).asked!.view, 'start');
  assert.match(run.lines.at(-1)!, / plugin open unfold-hq\.unfold --panel unfold$/);
});

test('two servers with identical work ids stay separate across restart and sign-out', async t => {
  const other = await application('demo');
  t.after(() => other.close());
  const visited: string[] = [];
  const options = { fetch: async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    visited.push(new URL(String(input)).origin);
    return fetch(input, init);
  } };
  const { ask, orca, server, worker, vault } = await atTheDemo(t, fakeOrca(), options);
  const first = await ask('state');
  const second = await ask('space-connect', { server: other.url });
  assert.equal(second.connection.server, server.url);
  assert.equal(second.spaces?.[0]?.connection.phase, 'ready');
  const row = first.board!.groups[0]!.rows[0]!;
  const scoped = second.spaces![0]!.board!.groups[0]!.rows[0]!;
  assert.notEqual(row.id, scoped.id);
  worker.stop();
  const restored = await plugin(t, orca, { ...options, vault });
  await restored.ask('refresh');
  visited.length = 0;
  await restored.ask('work', { id: scoped.id });
  assert.deepEqual([...new Set(visited)], [other.url]);
  visited.length = 0;
  await assert.rejects(restored.ask('ticket-give', { source: scoped.id, id: '1', project: 'primary', team: '', revision: '', doneWhen: '' }), /different/);
  assert.deepEqual(visited, []);
  await restored.ask('space-remove', { server: other.url });
  await assert.rejects(restored.ask('work', { id: scoped.id }), /disconnected/);
  assert.equal((await restored.ask('state')).connection.server, server.url);
});

test('project choices and cached tracker details stay on their own server', async t => {
  const fetcher: typeof fetch = async input => {
    const { origin, pathname } = new URL(String(input));
    const project = { id: 'same', name: 'Shop', targets: [] };
    const task = { id: '1', sourceId: 'list', revision: '1', title: origin, text: '' };
    switch (pathname) {
      case '/api/bootstrap': return answered(200, { user: { name: 'Ada' } });
      case '/api/ploeg/now': return answered(200, { projects: [project], waiting: [], items: [] });
      case '/api/ploeg/start-options': return answered(200, { projects: [project], targets: [] });
      case '/api/client-projects/same': return answered(200, { project });
      case '/api/client-projects/same/links': return answered(200, { lists: [{ id: 'list' }] });
      case '/api/task-sources': return answered(200, [{ id: 'list', name: 'Work', provider: 'clickup' }]);
      case '/api/task-sources/list/tasks': return answered(200, { tasks: [{ ...task, titleOnly: true }] });
      case '/api/task-sources/list/tasks/1': return answered(200, { task });
      default: return answered(404, {});
    }
  };
  const { ask } = await plugin(t, fakeOrca(), { fetch: fetcher });
  await ask('connect', { server: 'https://one.example' });
  await ask('space-connect', { server: 'https://two.example' });
  const here = { path: '/app', name: 'Shop', chosen: '' };
  const { choices, id } = await ask('project-here', here);
  assert.equal(id, '');
  assert.equal(choices.length, 2);
  for (const choice of choices) {
    const selected = await ask('project-here', { ...here, chosen: choice.id });
    assert.equal(selected.id, choice.id);
    const { lists } = await ask('project-tickets', { id: selected.id });
    const row = lists[0]!.tickets[0]!;
    assert.equal(row.title, choice.server);
    assert.equal(row.source, lists[0]!.id);
    assert.equal((await ask('ticket', { source: row.source, id: row.id })).title, choice.server);
  }
});

test('the connected desktop can grant and withdraw consent without sharing any conversation', async t => {
  const { ask, server } = await atPloeg(t);
  const initial = await ask('desktop-choice', null);
  assert.equal(initial.enabled, false);
  const { revision } = await ask('desktop-choice', { revision: initial.revision, enabled: true });
  const samples = [{ action: 'folder_open', outcome: 'ok', ms: 14 }];
  assert.deepEqual(await ask('desktop-samples', { revision, samples }), { accepted: 1 });
  assert.equal((await ask('desktop-choice', { revision, enabled: false })).enabled, false);
  await assert.rejects(ask('desktop-samples', { revision, samples }));
  assert.equal(server.app.store.db.prepare('SELECT count(*) n FROM desktop_sample').get()?.n, 0);
});

test('Desktop does not expose a chat link when the server does not offer storage', async t => {
  const { ask } = await atTheDemo(t);
  await assert.rejects(ask('desktop-chats', { id: 'project', version: 1, workspace: 'folder', op: 'sync', server: 'https://other.invalid/' }), /linked Unfold server/);
  await assert.rejects(ask('desktop-chats', { id: 'project', version: 1, workspace: 'folder', op: 'status' }), /unavailable/);
});

test('the signed-in plugin and browser exchange private history and receipts outside the relay', async t => {
  const keys = ['UNFOLD_DESKTOP_CHAT_DB','UNFOLD_DESKTOP_CHAT_LEDGER','UNFOLD_DESKTOP_CHAT_KEY'];
  const previous = keys.map(key => process.env[key]);
  t.after(() => keys.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => {
    config.ploeg = ploeg.config;
    process.env.UNFOLD_DESKTOP_CHAT_DB = config.dataDir + '/private.db';
    process.env.UNFOLD_DESKTOP_CHAT_LEDGER = config.dataDir + '/ledger.db';
    process.env.UNFOLD_DESKTOP_CHAT_KEY = randomBytes(32).toString('base64');
  });
  t.after(() => server.close());
  const { cookie, user } = await login(server.url, 'admin', server.config.auth.bootstrapPassword!);
  const project = await request(server.url, '/api/client-projects', { method: 'POST', cookie, body: { name: 'Chat test' } });
  assert.equal(project.status, 201);
  const token = credential(server, user.id);
  const vault = { async read() { return JSON.stringify({ server: server.url, user: 'admin', demo: false, token }); }, async write() {}, async forget() {} };
  const { ask } = await plugin(t, fakeOrca(), { vault });
  const base = { version: 1 as const, id: project.body.project.id, workspace: 'folder' };
  const { page } = await ask('desktop-chats', { ...base, op: 'status' });
  assert.equal(page, server.url + '/#settings/agent-sessions');
  const { generation } = await ask('desktop-chats', { ...base, op: 'link', confirmed: true, server: page });
  const host = { ...base, server: page, generation, session: 'local-chat' };
  const marker = 'private-message-sentinel';
  const synced = await ask('desktop-chats', { ...host, op: 'sync', agent: 'codex', sequence: 1, entries: [{ id: 'item', text: marker, kind: 'prompt', at: Date.now(), revision: 1 }] });
  const web = (op: string, extra = {}) => request(server.url, '/api/desktop-chats', { method: 'POST', cookie, body: { version: 1, chat: synced.chat, op, ...extra } });
  assert.equal((await web('read')).body.entries[0].text, marker);
  assert.equal((await web('send', { revision: synced.revision, message: 'followup', text: marker })).body.messages[0].state, 'waiting');
  assert.equal((await ask('desktop-chats', { ...host, op: 'accept', revision: synced.revision, message: 'followup', ready: true })).revision, synced.revision);
  await ask('desktop-chats', { ...host, op: 'receipt', message: 'followup', state: 'complete' });
  assert.equal((await web('read')).body.messages[0].state, 'complete');
  assert.doesNotMatch(JSON.stringify(server.app.store.actionRecords({ limit: 100 })), /private-message-sentinel/);
  assert.doesNotMatch((await request(server.url, '/api/linked-sessions?all=1', { cookie })).text, /private-message-sentinel/);
  server.app.store.deleteEditorCredentialByToken(sha(token));
  assert.equal((await web('read')).status, 404);
});

test('gateway credentials are encrypted, scoped to one origin and forgotten on removal', async t => {
  const orca = fakeOrca({ protection: 'os-keyring' });
  const server = 'https://other.example';
  const received: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const value = new Headers(init?.headers).get('x-example-access');
    if (value) received.push(url.origin + '/' + init?.redirect + '/' + value);
    if (url.origin === server && !value) return new Response(null, { status: 302, headers: { location: 'https://gate.example/' } });
    return url.pathname === '/api/bootstrap' ? answered(200, { user: { name: 'Ada' } }) : answered(404, {});
  };
  const { ask } = await plugin(t, orca, { fetch: fetcher });
  await ask('connect', { server: 'https://first.example' });
  await ask('space-connect', { server });
  const name = 'X-Example-Access';
  assert.deepEqual(await ask('space-gateway', { server, name, value: 'sample-only' }), [name]);
  assert.deepEqual(await ask('space-gateway', { server }), [name]);
  await assert.rejects(ask('space-gateway', { server, name: 'Cookie', value: 'invalid' }));
  await assert.rejects(ask('space-gateway', { server, name, value: 'a\r\nb' }));
  const state = await ask('space-connect', { server });
  assert.equal(state.spaces?.[0]?.connection.phase, 'ready');
  await ask('refresh');
  assert.ok(received.length > 0);
  assert.deepEqual([...new Set(received)], [server + '/manual/sample-only']);
  assert.ok(!JSON.stringify([state, orca.posted, orca.logged, [...orca.kept]]).includes('sample-only'));
  await ask('space-remove', { server });
  assert.ok(!JSON.stringify([...orca.secrets]).includes('sample-only'));
});

test('gateway headers require the system keychain and never fall back to a file', async t => {
  const orca = fakeOrca({ protection: 'unavailable' });
  const { ask } = await plugin(t, orca, { fetch: async () => answered(403, {}) });
  const server = 'https://locked.example';
  await ask('connect', { server });
  await assert.rejects(ask('space-gateway', { server, name: 'X-Test', value: 'sample' }), /keychain/);
  assert.equal(orca.secrets.size, 0);
});

test('gateway headers survive a restart and never follow a redirect or change of port', async () => {
  const { Gateway } = await import('../extensions/orca/src/gateway.ts');
  const { host } = fakeOrca({ protection: 'os-keyring' });
  const server = 'https://one.example';
  const first = new Gateway(host);
  await first.change(server, { name: 'X-Example', value: 'old' });
  await first.change(server, { name: 'x-example', value: 'replacement' });
  const restored = new Gateway(host);
  const send = restored.forServer(server, async (_, init) => {
    assert.equal(new Headers(init?.headers).get('x-example'), 'replacement');
    assert.equal(init?.redirect, 'manual');
    return new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/' } });
  });
  assert.equal((await send(server)).status, 302);
  await assert.rejects(send(server + ':8443'), /Unexpected/);
  assert.deepEqual(await restored.change(server, { name: 'X-Example' }), []);
  assert.deepEqual(await new Gateway(host).change(server, {}), []);
});

test('desktop measurements use only the selected account even with two matching user names', async t => {
  const calls: string[] = [];
  const { ask } = await plugin(t, fakeOrca(), { fetch: async (url, init) => {
    const { origin, pathname } = new URL(String(url));
    if (pathname === '/api/bootstrap') return answered(200, { user: { name: 'Ada' } });
    if (pathname === '/api/ploeg/now') return answered(200, { projects: [], waiting: [], items: [] });
    if (pathname !== '/api/insight/desktop') return answered(404, {});
    calls.push(origin);
    const data = JSON.parse(String(init?.body ?? '{}'));
    assert.equal('server' in data || 'user' in data, false);
    return answered(200, data.samples ? { accepted: 1 } : { enabled: Boolean(data.enabled), revision: 'r' });
  } });
  const account = { server: 'https://two.example', user: 'Ada' };
  await ask('connect', { server: 'https://one.example' });
  await ask('space-connect', { server: account.server });
  assert.equal((await ask('space-desktop-choice', { ...account, change: null })).enabled, false);
  assert.equal((await ask('space-desktop-choice', { ...account, change: { revision: 'r', enabled: true } })).enabled, true);
  const batch = { ...account, revision: 'r', samples: [{ action: 'project', outcome: 'ok', ms: 14 }] };
  assert.equal((await ask('space-desktop-samples', batch)).accepted, 1);
  await assert.rejects(ask('space-desktop-samples', { ...batch, user: 'other' }));
  await assert.rejects(ask('space-desktop-samples', { ...batch, server: 'https://missing.example' }));
  await ask('space-remove', { server: account.server });
  await assert.rejects(ask('space-desktop-samples', batch));
  assert.deepEqual(calls, [account.server, account.server, account.server]);
});
