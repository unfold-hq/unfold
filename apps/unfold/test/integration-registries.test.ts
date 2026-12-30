import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assignmentEvent, canHandOff, commentOnIssue, createIssue, describeIssueTarget, filesIssues, handoffUnsupported, readIssueState, sourceLinkProvider, validateTaskSources, type FiledIssue, type TaskSourceConfig } from '../src/tasks.ts';
import { registerTaskProvider, taskProvider, taskProviders, trackerReference, ploegTrackerReference, referencePrefixes, type TaskProviderAdapter } from '../src/task-providers/index.ts';
import { readOne, listPage } from '../src/task-providers/shared.ts';
import { descriptionMarkdown } from '../src/rich-text.ts';
import { branchReferences, trackerReferences } from '../src/linked-sessions.ts';
import { Links, LinkError, isLinkProvider, linkProviderLabel, linkProviders } from '../src/links.ts';
import { reportSettings, ReportService } from '../src/reports.ts';
import { Store } from '../src/store.ts';
import type { AppConfig, Repository } from '../src/types.ts';

const ploeg = { url: 'https://ploeg.example', tokenEnv: 'PLOEG_TOKEN' };
const repositories: Repository[] = [{ id: 'orders', name: 'Orders', description: '', url: 'https://forge.example/team/orders.git', baseBranch: 'main' }];
const sourceOf = (provider: string, overrides: Partial<TaskSourceConfig> = {}): TaskSourceConfig => ({ id: `${provider}-tasks`, name: provider, provider, baseUrl: 'https://tracker.example/api/v1', project: '42', repositoryId: 'orders', executionOwner: 'ploeg', token: 'tracker-token', ...overrides });

async function listen(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return { origin: `http://127.0.0.1:${address.port}`, close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }) };
}

const readBody = async (request: IncomingMessage): Promise<Buffer> => { const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk as Buffer); return Buffer.concat(chunks); };
const reply = (response: ServerResponse, status: number, value: unknown) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };

test('every registry refuses a provider no adapter registered', async () => {
  assert.throws(() => validateTaskSources([{ id: 'bugzilla', name: 'Bugzilla', provider: 'bugzilla', baseUrl: 'https://bugzilla.example/api/v1', project: '1', repositoryId: 'orders', executionOwner: 'interactive' }], repositories, 'live'), /Unsupported task source provider/);
  assert.throws(() => validateTaskSources([{ id: 'proto', name: 'Proto', provider: '__proto__', baseUrl: 'https://x.example/api/v1', project: '1', repositoryId: 'orders', executionOwner: 'interactive' }], repositories, 'live'), /Unsupported task source provider/);
  assert.throws(() => taskProvider('bugzilla'), /Unsupported task source provider/);
  assert.throws(() => registerTaskProvider(taskProvider('vikunja')), /already registered/);
  assert.throws(() => registerTaskProvider({ ...taskProvider('vikunja'), name: 'Not A Slug' }), /lowercase slugs/);

  const links = new Links(new Store(':memory:'), { baseUrl: 'https://unfold.example' } as AppConfig);
  assert.deepEqual(linkProviders(), ['gitlab', 'clickup']);
  assert.equal(isLinkProvider('jira'), false);
  assert.throws(() => links.describe('u1', 'jira'), (error: unknown) => error instanceof LinkError && error.status === 404);
  assert.equal(await links.token('u1', 'jira'), undefined);
});

test('each task provider adapter declares its capabilities and the shared code honours them', () => {
  const expected: Record<string, { handoff: boolean; issues: boolean; html: boolean; reference?: string; link?: string; routes: boolean; fixture: boolean }> = {
    forgejo: { handoff: false, issues: true, html: false, routes: false, fixture: false },
    github: { handoff: false, issues: true, html: false, routes: false, fixture: false },
    gitlab: { handoff: false, issues: false, html: false, link: 'gitlab', routes: false, fixture: false },
    vikunja: { handoff: true, issues: true, html: true, reference: 'VIK-7', routes: true, fixture: false },
    clickup: { handoff: true, issues: true, html: false, link: 'clickup', routes: false, fixture: false },
    jira: { handoff: false, issues: true, html: true, routes: false, fixture: false },
    demo: { handoff: false, issues: false, html: false, routes: false, fixture: true },
  };
  assert.deepEqual(taskProviders().map(adapter => adapter.name), Object.keys(expected), 'registration order fixes the order of every generated message');
  for (const [name, want] of Object.entries(expected)) {
    const source = sourceOf(name);
    assert.equal(canHandOff(name), want.handoff, `${name} hand-off`);
    const unsupported = handoffUnsupported(source, ploeg);
    if (want.fixture) assert.equal(unsupported, 'Demo fixture tasks are not linked to Ploeg.', name);
    else if (want.handoff) assert.equal(unsupported, undefined, name);
    else assert.equal(unsupported, 'Only Vikunja and ClickUp tasks can be handed to Ploeg from the workbench.', name);
    assert.equal(filesIssues(name), want.issues, `${name} issue filing`);
    assert.equal(descriptionMarkdown(name, '<p><strong>Bold</strong></p>') !== '<p><strong>Bold</strong></p>', want.html, `${name} description format`);
    assert.equal(trackerReference(name, '7'), want.reference, `${name} reference`);
    assert.equal(sourceLinkProvider({ ...source, token: undefined }), want.link, `${name} linked account`);
    assert.equal(sourceLinkProvider(source), undefined, `${name} with its own token needs no link`);
    assert.equal(Boolean(assignmentEvent(source)), want.routes, `${name} assignment routes`);
  }
  assert.equal(describeIssueTarget(sourceOf('forgejo'), 'team/orders'), 'Forgejo · team/orders');
  assert.equal(describeIssueTarget(sourceOf('vikunja'), '30'), 'Vikunja · project 30');
  assert.equal(describeIssueTarget(sourceOf('jira'), 'OPS'), 'Jira · project OPS');
  assert.equal(describeIssueTarget(sourceOf('github'), 'team/orders'), 'GitHub · team/orders');
  assert.equal(linkProviderLabel('gitlab'), 'GitLab');
  assert.equal(linkProviderLabel('clickup'), 'ClickUp');
});

test('a tracker reference is the adapter\'s format: Vikunja keeps its prefix, Ploeg\'s empty provider means Vikunja, others have none', () => {
  assert.equal(trackerReference('vikunja', '2051'), 'VIK-2051');
  assert.equal(trackerReference('', '2051'), undefined, 'outside Ploeg records an empty provider is no tracker');
  assert.equal(ploegTrackerReference('', '2051'), 'VIK-2051');
  assert.equal(trackerReference('github', '12'), undefined);
  assert.equal(trackerReference('jira', 'OPS-12'), 'OPS-12', 'a Jira issue key is its own reference');
  assert.equal(trackerReference('jira', '12'), undefined, 'a bare number is no Jira key');
  assert.deepEqual(referencePrefixes(), { vik: 'vikunja' });
  assert.deepEqual(branchReferences('feat/vik-2051-login').map(entry => entry.ref), ['VIK-2051']);
  assert.deepEqual(branchReferences('feat/gh-12-login'), [], 'a prefix no adapter supplies names no tracker');
  assert.deepEqual(trackerReferences(['VIK-7', 'GH-7']).map(entry => entry.provider), ['vikunja']);
});

type Call = { method: string; path: string; authorization: string; body: string };

test('Report a problem files into a third registered tracker that declares issue filing', async t => {
  const calls: { method: string; path: string; body: string }[] = [];
  const server = await listen(async (request, response) => {
    const body = (await readBody(request)).toString();
    calls.push({ method: request.method ?? 'GET', path: request.url ?? '', body });
    if (request.url === '/rest/user') return reply(response, 200, { handle: 'unfold-bot' });
    if (request.method === 'POST' && request.url === '/rest/boards/ops/items') return reply(response, 201, { key: 'OPS-5', link: 'https://desk.example/items/OPS-5' });
    if (request.method === 'POST' && request.url?.endsWith('/files')) return reply(response, 201, { download: 'https://desk.example/files/screenshot.png' });
    if (request.method === 'GET' && request.url === '/rest/items/OPS-5') return reply(response, 200, { open: true, tags: ['triage'], owner: null, notes: [{ id: 1, by: 'unfold-bot', text: 'From Unfold', at: '2026-10-30T10:00:00Z' }] });
    if (request.method === 'POST' && request.url === '/rest/items/OPS-5/notes') return reply(response, 201, {});
    reply(response, 404, {});
  });
  t.after(() => server.close());
  const desk: TaskProviderAdapter = {
    ...taskProvider('forgejo'),
    name: 'desk',
    label: 'Desk',
    issues: {
      bodyFormat: 'markdown',
      loginField: 'handle',
      describe: project => `Desk · board ${project}`,
      async create(_source, project, title, body, call) {
        const item = await call('POST', `/boards/${project}/items`, { title, body }) as { key: string; link: string };
        return { id: item.key, number: item.key, url: item.link };
      },
      async attach(_source, _project, issue, file, call) {
        const form = new FormData();
        form.append('file', new Blob([file.bytes], { type: file.type }), file.name);
        return (await call('POST', `/items/${issue.id}/files`, form) as { download: string }).download;
      },
      holds: async (_source, _project, issue) => /^[A-Z]+-\d+$/.test(issue.id),
      async state(_source, _project, issue, _version, login, call) {
        const item = await call('GET', `/items/${issue.id}`) as { open: boolean; tags: string[]; owner: string | null; notes: { id: number; by: string; text: string; at: string }[] };
        return { open: item.open, labels: item.tags, assigned: Boolean(item.owner), comments: item.notes.map(note => ({ id: String(note.id), author: note.by, text: note.text, at: note.at, mine: note.by === login })) };
      },
      async comment(_source, _project, issue, body, call) { await call('POST', `/items/${issue.id}/notes`, { body }); },
    },
    taskId: /^[A-Z]+-\d+$/,
    apiRoot: () => undefined,
    project: value => { if (!/^[a-z]+$/.test(value)) throw new Error('Task source project must be a Desk board'); return value; },
    list: (_source, page, reading) => listPage(page, reading, { path: '/items', query: {}, pageSize: 50 }),
    read: (_source, id, truncate, reading) => readOne(id, truncate, reading, `/items/${id}`),
  };
  registerTaskProvider(desk);

  const source: TaskSourceConfig = { id: 'desk-feedback', name: 'Feedback', provider: 'desk', baseUrl: `${server.origin}/rest`, project: 'ops', repositoryId: 'orders', executionOwner: 'interactive', token: 'desk-token' };
  assert.deepEqual(reportSettings(undefined, [source], 'live'), { source, project: 'ops' }, 'a registered tracker that files issues can be the default target');
  assert.throws(() => reportSettings({ source: 'nope' }, [source], 'live'), /must name a Forgejo, GitHub, Vikunja, ClickUp, Jira or Desk task source/);
  assert.throws(() => reportSettings({ provider: 'gitlab', baseUrl: 'https://gitlab.example/api/v4', project: 'a/b', tokenEnv: 'X' }, [], 'live'), /reports.provider must be forgejo, github, vikunja, clickup, jira or desk/);

  const store = new Store(':memory:');
  t.after(() => store.close());
  const reports = new ReportService(store, { mode: 'live', baseUrl: 'https://unfold.example', reports: { source, project: 'ops' } } as unknown as AppConfig, '1.2.3', undefined, { schedule: false });
  t.after(() => reports.stop());
  assert.equal(reports.publicTarget(), 'Desk · board ops');
  const user = { id: 'u1', name: 'Ada', role: 'operator' as const };
  const outcome = await reports.submit(user, { title: 'The Save button does nothing', kind: 'broken', happened: 'I pressed Save.', expected: 'It saves.', context: { route: '/#tasks' }, files: [{ name: 'screenshot.png', type: 'image/png', content: new Uint8Array([137, 80, 78, 71]) }] });
  assert.equal(outcome.status, 'filed');
  assert.equal(outcome.url, 'https://desk.example/items/OPS-5');
  const created = calls.find(call => call.method === 'POST' && call.path === '/rest/boards/ops/items')!;
  assert.match(JSON.parse(created.body).body, /I pressed Save/, 'the body is Markdown, as the adapter declares');
  assert.ok(calls.some(call => call.path === '/rest/items/OPS-5/files'), 'the screenshot is attached through the adapter');

  const issue: FiledIssue = { id: 'OPS-5', number: 'OPS-5', url: 'https://desk.example/items/OPS-5' };
  const state = await readIssueState(source, 'ops', issue, '1.2.3');
  assert.deepEqual(state.labels, ['triage']);
  assert.equal(state.comments[0].mine, true, 'the token\'s own login comes from the adapter\'s login field');
  await commentOnIssue(source, 'ops', issue, 'More detail.');
  assert.ok(calls.some(call => call.path === '/rest/items/OPS-5/notes' && JSON.parse(call.body).body === 'More detail.'));
  assert.equal((await createIssue(source, 'ops', 'Again', 'Body')).id, 'OPS-5');
});

test('no closed provider union, provider comparison or Vikunja reference appears outside an adapter', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const adapters = ['src/task-providers/', 'src/link-providers/', 'src/delivery-publishers/'];
  const vendor = '(?:forgejo|github|gitlab|clickup|vikunja|jira)';
  const rules: [string, RegExp][] = [
    ['a union of provider names', new RegExp(`'${vendor}'\\s*\\|\\s*'[a-z-]+'|'[a-z-]+'\\s*\\|\\s*'${vendor}'`)],
    ['a comparison with a provider name', new RegExp(`(?:===|!==)\\s*'${vendor}'|'${vendor}'\\s*(?:===|!==)`)],
    ['a list of provider names', new RegExp(`\\[\\s*'${vendor}'\\s*[,\\]]`)],
    ['a pattern alternation of provider names', new RegExp(`\\((?:\\?:)?${vendor}\\|`)],
    ['a hardcoded Vikunja reference', /VIK-(?:\$\{|['"`])/i],
    ['a reference prefix table', /\bvik\s*:\s*['"]/],
  ];
  const files: string[] = [];
  const walk = async (directory: string) => { for (const name of await readdir(directory)) { const path = join(directory, name); if ((await stat(path)).isDirectory()) await walk(path); else if (path.endsWith('.ts')) files.push(path); } };
  await walk(join(root, 'src'));
  files.push(join(root, 'extensions/vscode/src/types.ts'));
  const blank = (text: string) => text.replace(/[^\n]/g, '');
  const found: string[] = [];
  for (const file of files) {
    const path = relative(root, file);
    if (adapters.some(prefix => path.startsWith(prefix))) continue;
    const code = (await readFile(file, 'utf8')).replace(/^\s*\/\*\*[\s\S]*?\*\//gm, blank).replace(/\/\*\*.*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    code.split('\n').forEach((line, index) => { for (const [name, rule] of rules) if (rule.test(line)) found.push(`${path}:${index + 1} has ${name}: ${line.trim().slice(0, 120)}`); });
  }
  assert.ok(files.length > 100, 'the scan reads the source tree');
  assert.deepEqual(found, [], 'register an adapter in src/task-providers/, src/link-providers/ or src/delivery-publishers/ and ask it for the capability instead (system ADR-0050 rule 1)');

  const probe = (line: string) => rules.some(([, rule]) => rule.test(line));
  assert.ok(probe("export type TaskProvider = 'forgejo' | 'jira';"), 'the guard sees a new closed union');
  assert.ok(probe("if (source.provider === 'vikunja') return x;"), 'the guard sees a provider switch');
  assert.ok(probe('const ref = `VIK-${id}`;'), 'the guard sees a hardcoded reference');
  assert.ok(!probe("const example = 'such as VIK-123';"), 'an example reference in prose is not a builder');
});
