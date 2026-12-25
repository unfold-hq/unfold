import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { application, login } from './api-support.ts';
import { hashPassword } from '../src/auth.ts';
import { createMcpServer } from '../src/mcp.ts';
import { sanitizeBuffer } from '../src/reports.ts';
import { trackerHolds } from '../src/tasks.ts';

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);

type Call = { method: string; path: string; type: string; body: Buffer };

async function tracker(answer: (call: Call) => { status: number; body: unknown }): Promise<{ url: string; calls: Call[]; close: () => Promise<void> }> {
  const calls: Call[] = [];
  const server: Server = createServer(async (req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const call = { method: req.method ?? '', path: req.url ?? '', type: String(req.headers['content-type'] ?? ''), body: Buffer.concat(chunks) };
    calls.push(call);
    const { status, body } = answer(call);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { url: `http://127.0.0.1:${address.port}/api/v1`, calls, close: () => new Promise<void>(done => { server.close(() => done()); server.closeIdleConnections(); }) };
}

function report(extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.append('title', 'The Now page shows a stale count');
  form.append('happened', 'The waiting count said 9 but only 7 rows were listed.');
  form.append('expected', 'The count matches the rows.');
  form.append('kind', 'broken');
  form.append('impact', 'blocks');
  form.append('context', JSON.stringify({ route: '#now?since=secret', screen: 'now', workItemId: 42, browser: 'Chrome 141 on Linux', viewport: '1280×900', locale: 'nl-NL', marks: ['1. button “Approve” in “Delivery gate”', '2. an empty spot', 7, ''], trail: ['#work', '#now?since=secret', 'javascript:alert(1)'], token: 'must not travel' }));
  form.append('screenshot', new Blob([png], { type: 'image/png' }), 'screenshot.png');
  form.append('console', new Blob([JSON.stringify([{ level: 'error', message: 'TypeError: x is undefined', source: '/now.js?v=1', line: 12, at: '2026-10-11T10:00:00.000Z', stack: 'secret stack' }])], { type: 'application/json' }), 'console.json');
  form.append('requests', new Blob([JSON.stringify([{ method: 'GET', path: '/api/work?token=abc', status: 500, durationMs: 120, at: '2026-10-11T10:00:00.000Z', headers: { authorization: 'Bearer secret' }, body: '{"password":"x"}' }])], { type: 'application/json' }), 'requests.json');
  for (const [key, value] of Object.entries(extra)) form.set(key, value);
  return form;
}

async function post(url: string, cookie: string, form: FormData) {
  const response = await fetch(`${url}/api/reports`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1' }, body: form });
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text), text };
}

function forgejoSource(baseUrl: string) {
  return { id: 'forge', name: 'Forgejo', provider: 'forgejo' as const, baseUrl, project: 'acme/unfold', repositoryId: 'order-service', token: 'forgejo-test-token', executionOwner: 'interactive' as const };
}

test('a report is filed as a Forgejo issue with three attachments, the screenshot in its body and its address shown', async t => {
  const forgejo = await tracker(call => {
    if (call.path.startsWith('/api/v1/repos/acme/unfold/labels')) return { status: 200, body: [{ id: 7, name: 'reported-in-app' }] };
    if (call.method === 'POST' && call.path === '/api/v1/repos/acme/unfold/issues') return { status: 201, body: { id: 9001, number: 252, html_url: 'https://forgejo.test/acme/unfold/issues/252' } };
    if (call.method === 'POST' && call.path.startsWith('/api/v1/repos/acme/unfold/issues/252/assets')) return { status: 201, body: { uuid: 'u', browser_download_url: `https://forgejo.test/attachments/${new URL(call.path, 'http://x').searchParams.get('name')}` } };
    if (call.method === 'PATCH' && call.path === '/api/v1/repos/acme/unfold/issues/252') return { status: 201, body: {} };
    return { status: 404, body: {} };
  });
  t.after(() => forgejo.close());
  const app = await application('live', config => { config.taskSources = [forgejoSource(forgejo.url)]; config.reports = { source: forgejoSource(forgejo.url), project: 'acme/unfold' }; config.baseUrl = undefined; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);

  const filed = await post(app.url, cookie, report());
  assert.equal(filed.status, 201, filed.text);
  assert.deepEqual({ status: filed.body.status, url: filed.body.url }, { status: 'filed', url: 'https://forgejo.test/acme/unfold/issues/252' });

  const created = forgejo.calls.find(call => call.method === 'POST' && call.path.endsWith('/issues'))!;
  assert.equal(created.type, 'application/json');
  const issue = JSON.parse(created.body.toString());
  assert.equal(issue.title, 'The Now page shows a stale count');
  assert.deepEqual(issue.labels, [7], 'the reported-in-app label is used when the repository has it');
  assert.match(issue.body, /## What went wrong\n\nThe waiting count said 9/);
  assert.match(issue.body, /\| Impact \| Blocks me \|/);
  assert.match(issue.body, /\| Pointed at \| 1\. button “Approve” in “Delivery gate”; 2\. an empty spot \|/);
  assert.match(issue.body, /\| Pages before \| #work → #now \|/, 'the trail keeps hash routes without their queries');
  assert.match(issue.body, /\| Page \| #now \|/, 'the query string never reaches the tracker');
  assert.match(issue.body, /\| Work Item \| 42 \|/);
  assert.doesNotMatch(issue.body, /must not travel/);

  const uploads = forgejo.calls.filter(call => call.path.includes('/assets'));
  assert.deepEqual(uploads.map(call => new URL(call.path, 'http://x').searchParams.get('name')), ['screenshot.png', 'console.json', 'requests.json']);
  for (const upload of uploads) assert.match(upload.type, /^multipart\/form-data; boundary=/);
  const requestsUpload = uploads[2].body.toString();
  assert.match(requestsUpload, /"path": "\/api\/work"/);
  assert.doesNotMatch(requestsUpload, /token=abc|authorization|Bearer secret|password/, 'no query string, header or body is kept');
  assert.doesNotMatch(uploads[1].body.toString(), /secret stack|\?v=1/);

  const patched = forgejo.calls.find(call => call.method === 'PATCH')!;
  assert.match(JSON.parse(patched.body.toString()).body, /!\[Screenshot\]\(https:\/\/forgejo\.test\/attachments\/screenshot\.png\)/);
  assert.equal(forgejo.calls.find(call => call.path.endsWith('/issues'))!.method, 'POST');
  const row = app.app.store.db.prepare('SELECT status, url FROM reports').get() as Record<string, string>;
  assert.deepEqual({ ...row }, { status: 'filed', url: 'https://forgejo.test/acme/unfold/issues/252' });
});

test('a report is filed as a Vikunja task with its files attached and its address shown', async t => {
  const vikunja = await tracker(call => {
    if (call.method === 'PUT' && call.path === '/api/v1/projects/12/tasks') return { status: 201, body: { id: 1996, identifier: '#7' } };
    if (call.method === 'PUT' && call.path === '/api/v1/tasks/1996/attachments') return { status: 200, body: { success: [{ id: 1 }] } };
    return { status: 404, body: {} };
  });
  t.after(() => vikunja.close());
  const app = await application('live', config => {
    const board = { id: 'board', name: 'Board', provider: 'vikunja' as const, baseUrl: vikunja.url, project: '12', repositoryId: 'order-service', token: 'vikunja-test-token', executionOwner: 'interactive' as const };
    config.taskSources = [board];
    config.reports = { source: board, project: '12' };
  });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const filed = await post(app.url, cookie, report());
  assert.equal(filed.status, 201, filed.text);
  assert.equal(filed.body.status, 'filed');
  assert.match(filed.body.url, /\/tasks\/1996$/);
  const task = JSON.parse(vikunja.calls[0].body.toString());
  assert.match(task.description, /^<h2>What went wrong<\/h2><p>The waiting count said 9/);
  assert.equal(vikunja.calls.filter(call => call.path === '/api/v1/tasks/1996/attachments').length, 3);
  assert(vikunja.calls.filter(call => call.path.endsWith('/attachments')).every(call => call.body.includes('name="files"')), 'Vikunja receives each file in the files field');
});

test('a report for an archived repository goes to the administrators at once, with the reason, and can be sent again; a refused token is tried for an hour', async t => {
  let answer: { status: number; body: unknown } | undefined = { status: 423, body: { message: '<Repository 1:acme/unfold> is archived' } };
  const forgejo = await tracker(call => call.method === 'POST' && call.path.endsWith('/issues') && answer ? answer : filedForgejo(() => undefined)(call));
  t.after(() => forgejo.close());
  const app = await application('live', config => { config.taskSources = [forgejoSource(forgejo.url)]; config.reports = { source: forgejoSource(forgejo.url), project: 'acme/unfold' }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const original = console.error;
  console.error = () => {};
  t.after(() => { console.error = original; });
  const inbox = async () => (await (await fetch(`${app.url}/api/reports/inbox`, { headers: { cookie, 'x-unfold-request': '1' } })).json()).reports;

  const kept = await post(app.url, cookie, report());
  assert.deepEqual([kept.body.status, kept.body.message], ['failed', 'Saved. The tracker does not take it now. It is on the Reports page, for you and the other administrators of this Unfold.']);
  assert.deepEqual((await inbox()).map((entry: { waiting: boolean; refusal: string }) => [entry.waiting, entry.refusal]), [[true, 'The tracker takes no new issues there: the repository is archived or its issues are off (HTTP 423). Point reports at another project.']]);

  answer = undefined;
  const sent = await fetch(`${app.url}/api/reports/${kept.body.id}/file`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1' } });
  assert.equal(sent.status, 201, await sent.clone().text());
  assert.equal((await inbox()).length, 0, 'the tracker has it now');

  answer = { status: 401, body: {} };
  const refused = await post(app.url, cookie, report({ title: 'Second' }));
  assert.equal(refused.body.status, 'retrying', 'a token may be on its way');
  app.app.store.db.prepare('UPDATE reports SET created_at=? WHERE id=?').run(new Date(Date.now() - 3_600_000).toISOString(), refused.body.id);
  app.app.store.db.prepare("UPDATE jobs SET run_at=? WHERE kind='report.file'").run(new Date(Date.now() - 1000).toISOString());
  await app.app.reports.retryDue();
  assert.equal(app.app.store.report(refused.body.id)!.status, 'failed', 'after an hour an administrator sees it');
});

test('a refusing tracker keeps the report, says it will retry, and the retry continues the same issue', async t => {
  let refuseAssets = true;
  const forgejo = await tracker(call => {
    if (call.path.includes('/labels')) return { status: 200, body: [] };
    if (call.method === 'POST' && call.path.endsWith('/issues')) return { status: 201, body: { id: 1, number: 5, html_url: 'https://forgejo.test/acme/unfold/issues/5' } };
    if (call.path.includes('/assets')) return refuseAssets ? { status: 503, body: { message: 'storage full' } } : { status: 201, body: { browser_download_url: 'https://forgejo.test/a.png' } };
    if (call.method === 'PATCH') return { status: 201, body: {} };
    return { status: 404, body: {} };
  });
  t.after(() => forgejo.close());
  const app = await application('live', config => { config.taskSources = [forgejoSource(forgejo.url)]; config.reports = { source: forgejoSource(forgejo.url), project: 'acme/unfold' }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { errors.push(String(args[0])); };
  t.after(() => { console.error = original; });

  const saved = await post(app.url, cookie, report());
  assert.equal(saved.status, 201, saved.text);
  assert.deepEqual({ status: saved.body.status, message: saved.body.message }, { status: 'retrying', message: 'Saved. Unfold will file it when the tracker answers.' });
  assert(errors.some(line => line.includes('report.file_failed') && line.includes('storage full')));

  refuseAssets = false;
  assert.equal((app.app.store.db.prepare("SELECT state FROM jobs WHERE kind='report.file'").get() as { state: string }).state, 'pending', 'the retry waits in the durable job queue');
  app.app.store.db.prepare("UPDATE jobs SET run_at=? WHERE kind='report.file'").run(new Date(Date.now() - 1000).toISOString());
  await app.app.reports.retryDue();
  const row = app.app.store.db.prepare('SELECT status, url, attempts FROM reports').get() as Record<string, string | number>;
  assert.equal(row.status, 'filed', 'the retry filed it once the tracker recovered');
  assert.equal(row.attempts, 2);
  assert.equal(forgejo.calls.filter(call => call.method === 'POST' && call.path.endsWith('/issues')).length, 1, 'the retry continued the issue instead of filing a second one');
});

test('a report must say what happened, carry only allowed files and stay under the size limit; viewers may report', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const missing = await post(app.url, cookie, report({ happened: ' ' }));
  assert.equal(missing.status, 422);
  assert.equal(missing.body.error.code, 'report_field_missing');
  const bad = report();
  bad.set('screenshot', new Blob(['not a png'], { type: 'image/png' }), 'screenshot.png');
  assert.equal((await post(app.url, cookie, bad)).body.error.code, 'report_screenshot_invalid');
  const extra = report();
  extra.append('replay', new Blob(['{}']), 'replay.json');
  assert.equal((await post(app.url, cookie, extra)).body.error.code, 'report_attachment_unknown');
  const huge = report();
  huge.set('screenshot', new Blob([png, new Uint8Array(9 * 1024 * 1024)], { type: 'image/png' }), 'screenshot.png');
  assert.equal((await post(app.url, cookie, huge)).status, 413);
  assert.equal((await post(app.url, cookie, report({ kind: 'rant' }))).body.error.code, 'report_kind_invalid');
  assert.equal((await post(app.url, cookie, report({ kind: 'idea' }))).body.error.code, 'report_impact_invalid', 'an idea has no impact');
  const json = await fetch(`${app.url}/api/reports`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(json.status, 415);

  app.app.store.addUser({ id: 'viewer-iris', name: 'iris@example.test', role: 'viewer', passwordHash: await hashPassword('viewer-password-1414') });
  const viewer = await login(app.url, 'iris@example.test', 'viewer-password-1414');
  const kept = await post(app.url, viewer.cookie, report());
  assert.equal(kept.status, 201, kept.text);
  assert.equal(kept.body.status, 'kept', 'with no tracker configured the report is kept in Unfold');
  assert.match(kept.body.message, /^The administrators of this Unfold see it on their Reports page\. You hear here when one of them answers\.$/, 'the reporter reads who sees it');
});

test('something missing is filed under its own heading without a second expectation, and each person lists only their own reports, newest first', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const form = report({ kind: 'idea', title: 'Idea for Runs: filter by repository' });
  form.delete('impact');
  const kept = await post(app.url, cookie, form);
  assert.equal(kept.status, 201, kept.text);
  const stored = app.app.store.report(kept.body.id)!;
  assert.deepEqual({ kind: stored.body.kind, expected: stored.body.expected, impact: stored.body.impact }, { kind: 'idea', expected: '', impact: undefined });
  const { markdownBody } = await import('../src/reports.ts');
  assert.match(markdownBody(stored, '1.0.0'), /^## What I expect here\n/);
  assert.doesNotMatch(markdownBody(stored, '1.0.0'), /What I expected/);
  await post(app.url, cookie, report({ title: 'Second' }));

  app.app.store.addUser({ id: 'viewer-iris', name: 'iris@example.test', role: 'viewer', passwordHash: await hashPassword('viewer-password-1414') });
  const viewer = await login(app.url, 'iris@example.test', 'viewer-password-1414');
  const list = async (as: string) => (await (await fetch(`${app.url}/api/reports`, { headers: { cookie: as, 'x-unfold-request': '1' } })).json()).reports;
  const mine = await list(cookie);
  assert.deepEqual(mine.map((entry: { title: string; status: string }) => [entry.title, entry.status]), [['Second', 'kept'], ['Idea for Runs: filter by repository', 'kept']]);
  assert.deepEqual(Object.keys(mine[0]).sort(), ['closed', 'comments', 'createdAt', 'elsewhere', 'here', 'id', 'joined', 'others', 'reopens', 'route', 'screenshot', 'stage', 'status', 'title', 'unread', 'words'], 'no body, context or error text in the list');
  assert.deepEqual({ stage: mine[0].stage, words: mine[0].words }, { stage: 'kept', words: 'Waits for an answer' });
  assert.deepEqual(await list(viewer.cookie), [], 'another person never sees these');
});

test('a person reads their own report in full with its screenshot, and so does an administrator, also once a tracker holds it; to anyone else it is unknown', async t => {
  const app = await application('live', config => { config.baseUrl = 'https://unfold.example.test'; });
  t.after(() => app.close());
  const { cookie: admin } = await login(app.url);
  app.app.store.addUser({ id: 'viewer-iris', name: 'iris@example.test', role: 'viewer', passwordHash: await hashPassword('viewer-password-1414') });
  const { cookie: iris } = await login(app.url, 'iris@example.test', 'viewer-password-1414');
  const { body: { id } } = await post(app.url, iris, report());
  const read = async (cookie: string, report = id) => { const response = await fetch(`${app.url}/api/reports/${report}`, { headers: { cookie } }); return { status: response.status, body: await response.json() }; };
  const own = await read(iris);
  assert.equal(own.status, 200);
  const { createdAt, screenshot, console: logged, requests, ...said } = own.body.report;
  assert.deepEqual(said, {
    id, title: 'The Now page shows a stale count', kind: 'broken', status: 'kept',
    happened: 'The waiting count said 9 but only 7 rows were listed.', expected: 'The count matches the rows.',
    page: { route: '#now', link: 'https://unfold.example.test/#now', workItemId: 42, marked: ['1. button “Approve” in “Delivery gate”', '2. an empty spot'], pointedAt: '1. button “Approve” in “Delivery gate”; 2. an empty spot' },
    reporter: 'iris@example.test', mine: true, notes: [],
  });
  assert.equal(Number.isNaN(Date.parse(createdAt)), false);
  assert.deepEqual(Buffer.from(screenshot, 'base64'), Buffer.from(png));
  assert.equal(logged[0].message, 'TypeError: x is undefined');
  assert.equal(requests[0].path, '/api/work');
  assert.equal((await read(admin)).body.report.happened, own.body.report.happened);
  app.app.store.addUser({ id: 'operator-otto', name: 'otto@example.test', role: 'operator', passwordHash: await hashPassword('operator-password-1414') });
  const { cookie: otto } = await login(app.url, 'otto@example.test', 'operator-password-1414');
  app.app.store.db.exec("UPDATE reports SET status='filed'");
  assert.deepEqual([await read(otto), await read(iris, '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b')].map(answer => [answer.status, answer.body.error.code]), [[404, 'report_unknown'], [404, 'report_unknown']]);
  assert.equal((await read(admin)).body.report.happened, own.body.report.happened, 'the ticket links here, so that an agent gets the screenshot');

  app.app.store.db.exec('DELETE FROM report_files');
  const later = (await read(iris)).body.report;
  assert.deepEqual([later.screenshot, later.console, later.requests, later.happened], [null, [], [], own.body.report.happened], 'without its files the words are still there');
});

test('unfold_get_report hands the newest own report to an AI client with the marked-up screenshot as a picture, and nothing a client would prefer over it', async t => {
  const demo = await application('demo');
  t.after(() => demo.close());
  const server = createMcpServer({ url: demo.url });
  const call = async (args: Record<string, unknown> = {}) => (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'unfold_get_report', arguments: args } }))!.result as Record<string, any>;
  const none = await call();
  assert.equal(none.isError, true);
  assert.match(none.content[0].text, /You have made no report yet/);

  const first = await post(demo.url, '', report({ title: 'First' }));
  const missing = report({ title: 'Missing on Now: a button for Claude Code', kind: 'idea', happened: 'A button that opens this in Claude Code.' });
  missing.delete('impact');
  await setTimeout(5);
  assert.equal((await post(demo.url, '', missing)).status, 201);
  const newest = await call();
  assert.deepEqual(Object.keys(newest).filter(key => key !== 'resultType'), ['content'], 'a client that prefers structuredContent would drop the picture');
  assert.deepEqual(newest.content[1], { type: 'image', data: Buffer.from(png).toString('base64'), mimeType: 'image/png' });
  const facts = JSON.parse(newest.content[0].text);
  assert.deepEqual([facts.report.title, facts.report.happened, facts.report.screenshot], ['Missing on Now: a button for Claude Code', 'A button that opens this in Claude Code.', undefined]);
  assert.equal(facts.untrusted.console[0].message, 'TypeError: x is undefined', 'what the page logged is marked as untrusted');
  assert.equal(JSON.parse((await call({ id: first.body.id })).content[0].text).report.title, 'First');

  const bare = report({ title: 'No picture' });
  bare.delete('screenshot');
  await setTimeout(5);
  await post(demo.url, '', bare);
  const wordsOnly = await call();
  assert.equal(wordsOnly.content.length, 1);
  assert.match(JSON.parse(wordsOnly.content[0].text).summary, /It has no screenshot\./);
});

test('the demo says it is one and files nothing', async t => {
  const app = await application('demo');
  t.after(() => app.close());
  const kept = await post(app.url, '', report());
  assert.equal(kept.status, 201, kept.text);
  assert.deepEqual({ status: kept.body.status, message: kept.body.message }, { status: 'kept', message: 'This is the demo, so nothing leaves this computer. It is on the Reports page, for you and the other administrators of this Unfold.' });
});

test('the browser buffers are reduced to their allowed fields whatever the page sent', () => {
  assert.deepEqual(sanitizeBuffer('requests', [{ method: 'POST', path: '/api/reports?x=1#y', status: 502, durationMs: 9, headers: { cookie: 'c' }, body: 'b', at: '2026-10-11T10:00:00Z' }, { method: 'get', path: 'https://evil.test/' }]), [{ method: 'POST', path: '/api/reports', status: 502, durationMs: 9, at: '2026-10-11T10:00:00.000Z' }]);
  assert.deepEqual(sanitizeBuffer('console', [{ level: 'log', message: 'x'.repeat(600), source: 'https://unfold.test/app.js?token=1', line: 3, args: [{ password: 'p' }] }]), [{ level: 'error', message: 'x'.repeat(500), source: 'https://unfold.test/app.js', line: 3 }]);
  assert.equal(sanitizeBuffer('requests', Array.from({ length: 80 }, () => ({ method: 'GET', path: '/a', status: 200 }))).length, 50, 'every request of the last 50 travels, not only the failed ones');
  assert.deepEqual(sanitizeBuffer('console', 'not a list'), []);
});

test('reports never default to, or land in, a project Ploeg dispatches work from', async () => {
  const { reportSettings } = await import('../src/reports.ts');
  const dispatch = { id: 'ploeg-board', name: 'Ploeg board', provider: 'vikunja' as const, baseUrl: 'https://vikunja.test/api/v1', project: '11', repositoryId: 'ploeg', token: 't', executionOwner: 'ploeg' as const };
  const own = { ...dispatch, id: 'feedback', name: 'Feedback', project: '30', executionOwner: 'interactive' as const };
  assert.equal(reportSettings(undefined, [dispatch], 'live'), null, 'a dispatch board is never the default target');
  assert.deepEqual(reportSettings(undefined, [dispatch, own], 'live'), { source: own, project: '30' });
  assert.throws(() => reportSettings({ source: 'ploeg-board' }, [dispatch], 'live'), /Ploeg dispatches the tasks there/);
  assert.deepEqual(reportSettings({ source: 'ploeg-board', project: '30' }, [dispatch], 'live'), { source: dispatch, project: '30' }, 'the same tracker in another project is fine');
  assert.equal(reportSettings(false, [own], 'live'), null);
  assert.equal(reportSettings(undefined, [own], 'demo'), null, 'the demo never files');
  assert.throws(() => reportSettings({ source: 'nope' }, [own], 'live'), /must name a Forgejo, GitHub, Vikunja, ClickUp or Jira task source/);
});

test('reports can have a connection of their own, which is not a task source, and a missing token turns filing off instead of stopping Unfold', async t => {
  const { reportSettings } = await import('../src/reports.ts');
  const previous = process.env.UNFOLD_REPORTS_TEST_TOKEN;
  t.after(() => { if (previous === undefined) delete process.env.UNFOLD_REPORTS_TEST_TOKEN; else process.env.UNFOLD_REPORTS_TEST_TOKEN = previous; });
  const sources = [{ id: 'ploeg-board', name: 'Ploeg board', provider: 'vikunja' as const, baseUrl: 'https://vikunja.test/api/v1', project: '11', repositoryId: 'ploeg', token: 't', executionOwner: 'ploeg' as const }];
  const raw = { provider: 'forgejo', baseUrl: 'https://forgejo.test/api/v1', project: 'Acme/Unfold', tokenEnv: 'UNFOLD_REPORTS_TEST_TOKEN' };
  process.env.UNFOLD_REPORTS_TEST_TOKEN = 'reports-token';
  const target = reportSettings(raw, sources, 'live');
  assert.equal(target?.project, 'acme/unfold');
  assert.deepEqual({ provider: target?.source.provider, baseUrl: target?.source.baseUrl, token: target?.source.token, executionOwner: target?.source.executionOwner }, { provider: 'forgejo', baseUrl: 'https://forgejo.test/api/v1', token: 'reports-token', executionOwner: 'interactive' });
  assert.equal(sources.length, 1, 'the connection is not added to the task sources, so the Tasks page never lists it');

  delete process.env.UNFOLD_REPORTS_TEST_TOKEN;
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { errors.push(String(args[0])); };
  t.after(() => { console.error = original; });
  assert.equal(reportSettings(raw, sources, 'live'), null, 'Unfold starts and keeps reports');
  assert(errors.some(line => line.includes('reports.token_missing') && line.includes('UNFOLD_REPORTS_TEST_TOKEN')));

  assert.throws(() => reportSettings({ ...raw, provider: 'gitlab' }, sources, 'live'), /reports.provider must be forgejo, github, vikunja, clickup or jira/);
  assert.throws(() => reportSettings({ ...raw, baseUrl: 'http://forgejo.test/api/v1' }, sources, 'live'), /HTTPS/);
  assert.throws(() => reportSettings({ ...raw, project: 'not a repo' }, sources, 'live'), /owner\/repository/);
  assert.throws(() => reportSettings({ ...raw, source: 'ploeg-board' }, sources, 'live'), /provider, baseUrl, project, tokenEnv or githubApp and acknowledgement only/);
});

test('a configuration with its own report connection loads, keeps the task sources as they were, and the server files with it', async t => {
  const forgejo = await tracker(call => {
    if (call.path.includes('/labels')) return { status: 200, body: [] };
    if (call.method === 'POST' && call.path.endsWith('/issues')) return { status: 201, body: { id: 3, number: 9, html_url: 'https://forgejo.test/acme/unfold/issues/9' } };
    if (call.path.includes('/assets')) return { status: 201, body: { browser_download_url: 'https://forgejo.test/a.png' } };
    return { status: 201, body: {} };
  });
  t.after(() => forgejo.close());
  const { reportSettings } = await import('../src/reports.ts');
  process.env.UNFOLD_REPORTS_SERVER_TOKEN = 'server-token';
  t.after(() => { delete process.env.UNFOLD_REPORTS_SERVER_TOKEN; });
  const app = await application('live', config => { config.reports = reportSettings({ provider: 'forgejo', baseUrl: forgejo.url, project: 'acme/unfold', tokenEnv: 'UNFOLD_REPORTS_SERVER_TOKEN' }, config.taskSources, 'live'); });
  t.after(() => app.close());
  assert(!app.config.taskSources?.some(source => source.id === 'reports'), 'no task source was added');
  const { cookie } = await login(app.url);
  const filed = await post(app.url, cookie, report());
  assert.equal(filed.body.status, 'filed', filed.text);
  assert.equal(filed.body.url, 'https://forgejo.test/acme/unfold/issues/9');
});

const runningVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string;

function filedForgejo(extra: (call: Call) => { status: number; body: unknown } | undefined) {
  return (call: Call) => {
    const answered = extra(call);
    if (answered) return answered;
    if (call.path.startsWith('/api/v1/repos/acme/unfold/labels')) return { status: 200, body: [] };
    if (call.method === 'POST' && call.path === '/api/v1/repos/acme/unfold/issues') return { status: 201, body: { id: 9001, number: 252, html_url: 'https://forgejo.test/acme/unfold/issues/252' } };
    if (call.method === 'POST' && call.path.includes('/issues/252/assets')) return { status: 201, body: { browser_download_url: `https://forgejo.test/attachments/${new URL(call.path, 'http://x').searchParams.get('name')}` } };
    if (call.method === 'PATCH') return { status: 201, body: {} };
    if (call.path === '/api/v1/user') return { status: 200, body: { login: 'unfold-reports' } };
    return { status: 404, body: {} };
  };
}

async function reportsOf(url: string, cookie: string) {
  return (await fetch(`${url}/api/reports`, { headers: { cookie, 'x-unfold-request': '1' } })).json();
}

test('a filed report follows its issue: the team’s comment, the merged fix and the release that carries it, with a notice until the reporter looks', async t => {
  let closed = false;
  const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const forgejo = await tracker(filedForgejo(call => {
    if (call.method === 'GET' && call.path === '/api/v1/repos/acme/unfold/issues/252') return { status: 200, body: { number: 252, state: closed ? 'closed' : 'open', closed_at: closed ? later(60) : null, labels: [], assignees: [] } };
    if (call.path.startsWith('/api/v1/repos/acme/unfold/issues/252/timeline')) return { status: 200, body: closed ? [
      { id: 1, type: 'comment', body: 'Thanks! I can see it, **looking**. ![x](https://forgejo.test/x.png)', user: { login: 'ryangr0' }, created_at: later(10) },
      { id: 2, type: 'pull_ref', ref_issue: { number: 351, html_url: 'https://forgejo.test/acme/unfold/pulls/351' }, created_at: later(20) },
      { id: 3, type: 'close', created_at: later(60) },
    ] : [] };
    if (call.path === '/api/v1/repos/acme/unfold/pulls/351') return { status: 200, body: { number: 351, html_url: 'https://forgejo.test/acme/unfold/pulls/351', merged: true, merged_at: later(50) } };
    if (call.path.startsWith('/api/v1/repos/acme/unfold/releases')) return { status: 200, body: [
      { tag_name: `unfold-v${runningVersion}`, html_url: 'https://forgejo.test/r/running', created_at: later(90) },
      { tag_name: 'unfold-v0.0.1-rc.2', html_url: 'https://forgejo.test/r/first', created_at: later(70) },
      { tag_name: 'ploeg-v9.9.9', html_url: 'https://forgejo.test/r/other', created_at: later(55) },
      { tag_name: 'unfold-v0.0.1-rc.1', html_url: 'https://forgejo.test/r/old', created_at: later(-60) },
    ] };
    return undefined;
  }));
  t.after(() => forgejo.close());
  const app = await application('live', config => { config.taskSources = [forgejoSource(forgejo.url)]; config.reports = { source: forgejoSource(forgejo.url), project: 'acme/unfold' }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  assert.equal((await post(app.url, cookie, report())).body.status, 'filed');

  const fresh = await reportsOf(app.url, cookie);
  assert.deepEqual({ stage: fresh.reports[0].stage, words: fresh.reports[0].words, unread: fresh.reports[0].unread, updates: fresh.updates }, { stage: 'got-it', words: 'Got it', unread: false, updates: 0 }, 'filed and nobody has looked yet');

  closed = true;
  app.app.store.db.prepare('UPDATE report_follow SET checked_at=?').run('2000-01-01T00:00:00.000Z');
  const shipped = await reportsOf(app.url, cookie);
  const entry = shipped.reports[0];
  assert.deepEqual({ stage: entry.stage, words: entry.words, unread: entry.unread, updates: shipped.updates }, { stage: 'shipped', words: 'Fixed in 0.0.1-rc.2', unread: true, updates: 1 }, 'the first release of the running line after the merge, never another product’s tag');
  assert.deepEqual(entry.fix, { number: '351', url: 'https://forgejo.test/acme/unfold/pulls/351', merged: true });
  assert.deepEqual(entry.release, { tag: '0.0.1-rc.2', url: 'https://forgejo.test/r/first', live: true });
  assert.deepEqual(entry.comments.map((comment: { author: string; text: string; mine: boolean }) => [comment.author, comment.text, comment.mine]), [['ryangr0', 'Thanks! I can see it, looking. [image]', false]], 'comments travel as plain text without images or Markdown marks');

  assert.equal((await fetch(`${app.url}/api/reports/seen`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1' } })).status, 200);
  const looked = await reportsOf(app.url, cookie);
  assert.deepEqual({ unread: looked.reports[0].unread, updates: looked.updates }, { unread: false, updates: 0 });
});

test('a reporter reads their own replies under their name, and says that a closed issue is not fixed, which opens it again', async t => {
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const timeline: Record<string, unknown>[] = [
    { id: 1, type: 'pull_ref', ref_issue: { number: 351, html_url: 'https://forgejo.test/acme/unfold/pulls/351' }, created_at: at(-20) },
    { id: 2, type: 'close', created_at: at(-10) },
  ];
  let open = false;
  let refuses = true;
  const forgejo = await tracker(filedForgejo(call => {
    if (call.path === '/api/v1/repos/acme/unfold/issues/252' && call.method === 'PATCH') {
      if (JSON.parse(call.body.toString()).state !== 'open') return undefined;
      if (refuses) return { status: 403, body: { message: 'no' } };
      open = true;
      timeline.push({ id: 10 + timeline.length, type: 'reopen', created_at: at(0) });
      return { status: 201, body: { number: 252 } };
    }
    if (call.path === '/api/v1/repos/acme/unfold/issues/252') return { status: 200, body: { number: 252, state: open ? 'open' : 'closed', closed_at: open ? null : at(-10), labels: [], assignees: [] } };
    if (call.path.startsWith('/api/v1/repos/acme/unfold/issues/252/timeline')) return { status: 200, body: timeline };
    if (call.path === '/api/v1/repos/acme/unfold/issues/252/comments') {
      timeline.push({ id: 10 + timeline.length, type: 'comment', body: JSON.parse(call.body.toString()).body, user: { login: 'unfold-reports' }, created_at: at(0) });
      return { status: 201, body: { id: 77 } };
    }
    if (call.path === '/api/v1/repos/acme/unfold/pulls/351') return { status: 200, body: { number: 351, html_url: 'https://forgejo.test/acme/unfold/pulls/351', merged: true, merged_at: at(-10) } };
    return undefined;
  }));
  t.after(() => forgejo.close());
  const app = await application('live', config => { config.taskSources = [forgejoSource(forgejo.url)]; config.reports = { source: forgejoSource(forgejo.url), project: 'acme/unfold' }; });
  t.after(() => app.close());
  const { cookie, user } = await login(app.url);
  const filed = await post(app.url, cookie, report());
  const reply = async (body: object) => (await (await fetch(`${app.url}/api/reports/${filed.body.id}/replies`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()).report;

  const fixed = (await reportsOf(app.url, cookie)).reports[0];
  assert.deepEqual([fixed.stage, fixed.closed, fixed.reopens], ['fixed', true, true]);

  const thanked = await reply({ text: 'Thanks, 1 < 2 & fast' });
  assert.deepEqual([thanked.stage, thanked.closed], ['fixed', true], 'a reply alone leaves a closed issue closed');
  assert.deepEqual(thanked.comments.map(({ author, text, mine }: { author: string; text: string; mine: boolean }) => ({ author, text, mine })), [{ author: user.name, text: 'Thanks, 1 < 2 & fast', mine: true }], 'as typed, without the line and the escapes the tracker got');

  assert.equal((await reply({ text: 'Not for me', reopen: true })).closed, true, 'a tracker that refuses keeps the comment and stays closed');

  refuses = false;
  const again = await reply({ text: 'Still nothing happens', reopen: true });
  assert.deepEqual([again.stage, again.closed, again.reopens, again.fix], ['got-it', false, false, undefined], 'open again, and the fix from before no longer counts');
  assert.equal(again.comments.at(-1).text, 'Still nothing happens');
});

test('the reporter adds details from Unfold as a comment under their name; nobody else can', async t => {
  const forgejo = await tracker(filedForgejo(call => {
    if (call.method === 'POST' && call.path === '/api/v1/repos/acme/unfold/issues/252/comments') return { status: 201, body: { id: 77 } };
    return undefined;
  }));
  t.after(() => forgejo.close());
  const app = await application('live', config => { config.taskSources = [forgejoSource(forgejo.url)]; config.reports = { source: forgejoSource(forgejo.url), project: 'acme/unfold' }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const filed = await post(app.url, cookie, report());
  const reply = (as: string, id: string, text: unknown) => fetch(`${app.url}/api/reports/${id}/replies`, { method: 'POST', headers: { cookie: as, 'x-unfold-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ text }) });

  const added = await reply(cookie, filed.body.id, 'It also happens on <b>Firefox</b> @everyone');
  assert.equal(added.status, 201, await added.clone().text());
  const comment = JSON.parse(forgejo.calls.find(call => call.path.endsWith('/issues/252/comments'))!.body.toString());
  assert.match(comment.body, /^\*\*.+\*\* adds, from Unfold:\n\nIt also happens on &lt;b&gt;Firefox&lt;\/b&gt; @​everyone\n$/, 'escaped, and a mention cannot ping anyone');
  assert.equal((await reply(cookie, filed.body.id, '  ')).status, 422);

  app.app.store.addUser({ id: 'viewer-iris', name: 'iris@example.test', role: 'viewer', passwordHash: await hashPassword('viewer-password-1414') });
  const viewer = await login(app.url, 'iris@example.test', 'viewer-password-1414');
  assert.equal((await reply(viewer.cookie, filed.body.id, 'not mine')).status, 404, 'another person’s report is unknown to them');
  assert.equal((await reply(cookie, 'not-a-report', 'x')).status, 404);
});

test('a report that repeats an open one is suggested while typing and joins that issue as a comment instead of a second issue', async t => {
  const forgejo = await tracker(filedForgejo(call => {
    if (call.method === 'POST' && call.path === '/api/v1/repos/acme/unfold/issues/252/comments') return { status: 201, body: { id: 78 } };
    return undefined;
  }));
  t.after(() => forgejo.close());
  const app = await application('live', config => { config.taskSources = [forgejoSource(forgejo.url)]; config.reports = { source: forgejoSource(forgejo.url), project: 'acme/unfold', acknowledgement: 'We read every report on weekdays.' }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const first = await post(app.url, cookie, report());
  assert.equal(first.body.acknowledgement, 'We read every report on weekdays.');

  app.app.store.addUser({ id: 'viewer-iris', name: 'iris@example.test', role: 'viewer', passwordHash: await hashPassword('viewer-password-1414') });
  const other = await login(app.url, 'iris@example.test', 'viewer-password-1414');
  const similar = async (q: string) => (await (await fetch(`${app.url}/api/reports/similar?q=${encodeURIComponent(q)}&route=%23now`, { headers: { cookie: other.cookie, 'x-unfold-request': '1' } })).json()).reports;
  const found = await similar('The waiting count is wrong, more rows than listed');
  assert.deepEqual(found.map((entry: Record<string, unknown>) => ({ ...entry })), [{ id: first.body.id, title: 'The Now page shows a stale count', words: 'Got it', people: 1, mine: false }], 'only the title and where it stands, never what was written');
  assert.deepEqual(await similar('Dark mode please'), []);

  const joined = await post(app.url, other.cookie, report({ duplicateOf: first.body.id, happened: 'Same here, the waiting count is off.' }));
  assert.equal(joined.status, 201, joined.text);
  assert.deepEqual({ status: joined.body.status, url: joined.body.url, joined: joined.body.joined, others: joined.body.others }, { status: 'filed', url: 'https://forgejo.test/acme/unfold/issues/252', joined: true, others: 1 });
  assert.equal(forgejo.calls.filter(call => call.method === 'POST' && call.path.endsWith('/issues')).length, 1, 'no second issue');
  const comment = JSON.parse(forgejo.calls.find(call => call.path.endsWith('/issues/252/comments'))!.body.toString());
  assert.match(comment.body, /^\*\*Someone else hit this too\.\*\*\n\n## What went wrong\n\nSame here/);
  assert.match(comment.body, /!\[Screenshot\]\(https:\/\/forgejo\.test\/attachments\/screenshot\.png\)/);
  const mine = (await reportsOf(app.url, cookie)).reports[0];
  assert.equal(mine.others, 1, 'the first reporter sees that someone else hit it too');
  assert.equal((await post(app.url, cookie, report({ duplicateOf: 'nope' }))).body.error.code, 'report_duplicate_invalid');
});

test('after reports go somewhere else, an earlier one is neither read from nor written on the issue that has its number there', async t => {
  let refuses = false;
  const forgejo = await tracker(filedForgejo(call => {
    if (refuses && call.path.includes('/assets')) return { status: 503, body: { message: 'storage full' } };
    if (call.method === 'GET' && call.path === '/api/v1/repos/acme/unfold/issues/252') return { status: 200, body: { id: 9001, number: 252, state: 'open', labels: [], assignees: [] } };
    if (call.path.startsWith('/api/v1/repos/acme/unfold/issues/252/timeline')) return { status: 200, body: [{ id: 1, type: 'comment', body: 'Salaries of the whole team', user: { login: 'stranger' }, created_at: new Date().toISOString() }] };
    if (call.path === '/api/v1/repos/acme/unfold/issues/252/comments') return { status: 201, body: { id: 78 } };
    return undefined;
  }));
  t.after(() => forgejo.close());
  const app = await application('live', config => { config.taskSources = [forgejoSource(forgejo.url)]; config.reports = { source: forgejoSource(forgejo.url), project: 'acme/unfold' }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const filed = await post(app.url, cookie, report());
  const earlier = 'https://earlier.test/acme/shop/issues/252';
  const issue = JSON.stringify({ id: '44', number: '252', url: earlier, attached: [] });
  app.app.store.db.prepare('UPDATE reports SET url=?, issue=? WHERE id=?').run(earlier, issue, filed.body.id);

  app.app.store.saveReportFollow(filed.body.id, { open: true, labels: [], assigned: true, comments: [{ id: '1', author: 'stranger', text: 'Read before Unfold checked whose issue it was', at: new Date().toISOString(), mine: false }] }, '2000-01-01T00:00:00.000Z');

  const mine = (await reportsOf(app.url, cookie)).reports[0];
  assert.deepEqual({ words: mine.words, url: mine.url, elsewhere: mine.elsewhere, comments: mine.comments, unread: mine.unread }, { words: 'In the earlier tracker', url: earlier, elsewhere: true, comments: [], unread: false });

  const reply = await fetch(`${app.url}/api/reports/${filed.body.id}/replies`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Any news?' }) });
  assert.deepEqual([reply.status, (await reply.json()).error], [409, { code: 'report_elsewhere', message: `Reports go to Forgejo · acme/unfold now, and this one stayed in the earlier tracker. Reply there: ${earlier}` }]);
  const similar = await (await fetch(`${app.url}/api/reports/similar?q=${encodeURIComponent('The waiting count is wrong, more rows than listed')}&route=%23now`, { headers: { cookie, 'x-unfold-request': '1' } })).json();
  assert.deepEqual(similar.reports, [], 'nobody is asked to join a report nobody follows');

  const answered = { open: true, labels: [], assigned: true, comments: [{ id: '1', author: 'team', text: 'We are on it', at: '2026-10-12T08:00:00.000Z', mine: false }], own: true } as const;
  app.app.store.saveReportFollow(filed.body.id, { ...answered, labels: [], comments: [...answered.comments] }, '2000-01-01T00:00:00.000Z');
  assert.deepEqual((await reportsOf(app.url, cookie)).reports[0].comments.map((entry: { text: string }) => entry.text), ['We are on it'], 'an answer that was about this issue stays');

  refuses = true;
  const repeated = await post(app.url, cookie, report({ duplicateOf: filed.body.id }));
  const created = () => forgejo.calls.filter(call => call.method === 'POST' && call.path.endsWith('/issues')).length;
  assert.deepEqual([repeated.body.status, created()], ['retrying', 2], 'who still picks it gets an issue of their own');

  refuses = false;
  app.app.store.db.prepare('UPDATE reports SET url=?, issue=? WHERE id=?').run(earlier, issue, repeated.body.id);
  app.app.store.db.prepare("UPDATE jobs SET run_at=? WHERE kind='report.file'").run(new Date(Date.now() - 1000).toISOString());
  await app.app.reports.retryDue();
  assert.equal(created(), 3);
  assert.equal(app.app.store.report(repeated.body.id)?.url, 'https://forgejo.test/acme/unfold/issues/252', 'a report half filed in the earlier tracker is filed whole in the new one');
  assert(!forgejo.calls.some(call => call.path.endsWith('/issues/252/comments')), 'nothing was written on an issue that is not the report’s');
});

test('each tracker knows its own issues from one that only shares the number', async t => {
  const server = await tracker(call => /\/(issues|issue)\/(252|OPS-12)(\?|$)/.test(call.path) ? { status: 200, body: { id: 9001, number: 252 } } : { status: 404, body: {} });
  t.after(() => server.close());
  const held = (provider: string, project: string, id: string, number: string, url: string) => trackerHolds({ id: 'reports', name: 'Reports', provider, baseUrl: server.url, project, repositoryId: '', executionOwner: 'interactive', token: 'test-token-of-the-tracker' }, project, { id, number, url });
  const site = new URL(server.url).origin;
  for (const provider of ['forgejo', 'github']) {
    assert.equal(await held(provider, 'acme/unfold', '9001', '252', 'https://forge.test/acme/before-the-rename/issues/252'), true, `${provider}: a renamed repository keeps its issues`);
    assert.equal(await held(provider, 'acme/unfold', '44', '252', 'https://forge.test/acme/shop/issues/252'), false);
    assert.equal(await held(provider, 'acme/unfold', '7', '7', 'https://forge.test/acme/shop/issues/7'), false, `${provider}: no issue has that number`);
    assert.equal(await held(provider, 'acme/unfold', '9001', '9001', 'https://vikunja.test/tasks/9001'), false);
  }
  assert.equal(await held('vikunja', '3', '387', '387', `${site}/tasks/387`), true);
  assert.equal(await held('vikunja', '3', '4123', '387', 'https://forge.test/acme/shop/issues/387'), false);
  assert.equal(await held('clickup', '901', '86abc1x2y', '86abc1x2y', 'https://app.clickup.com/t/86abc1x2y'), true);
  assert.equal(await held('clickup', '901', '387', '387', `${site}/tasks/387`), false);
  assert.equal(await held('jira', 'OPS', '9001', 'OPS-12', 'https://acme.atlassian.net/browse/OPS-12'), true);
  assert.equal(await held('jira', 'OPS', '10001', 'OPS-12', 'https://before.atlassian.net/browse/OPS-12'), false);
  assert.equal(await held('jira', 'OPS', '9001', '252', 'https://forge.test/acme/shop/issues/252'), false);
});

test('where a report stands reads the tracker the way a reporter would', async () => {
  const { reportProgress } = await import('../src/reports.ts');
  const filed = { id: 'r', userId: 'u', status: 'filed' as const, title: 't', body: {}, createdAt: '2026-10-12T08:00:00.000Z', filedAt: '2026-10-12T08:00:01.000Z', attempts: 1 };
  const state = { open: true, labels: [] as string[], assigned: false, comments: [] as { id: string; author: string; text: string; at: string; mine: boolean }[] };
  const words = (change: Partial<typeof state> & Record<string, unknown>) => reportProgress(filed, { ...state, ...change }).words;
  assert.equal(words({}), 'Got it');
  assert.equal(words({ assigned: true }), 'Looking into it');
  assert.equal(words({ comments: [{ id: '1', author: 'team', text: 'Which browser?', at: '2026-10-12T09:00:00.000Z', mine: false }] }), 'The team replied');
  assert.equal(words({ comments: [{ id: '1', author: 'team', text: 'Which browser?', at: '2026-10-12T09:00:00.000Z', mine: false }, { id: '2', author: 'bot', text: 'Firefox', at: '2026-10-12T10:00:00.000Z', mine: true }] }), 'Looking into it', 'after the reporter answered, the ball is with the team');
  assert.equal(words({ labels: ['needs-info'] }), 'Needs more info');
  assert.equal(words({ fix: { number: '3', url: 'u', merged: false } }), 'Fix in progress');
  assert.equal(words({ fix: { number: '3', url: 'u', merged: true, mergedAt: '2026-10-12T11:00:00.000Z' } }), 'Fix merged');
  assert.equal(words({ open: false, fix: { number: '3', url: 'u', merged: true, mergedAt: '2026-10-12T11:00:00.000Z' } }), 'Fixed', 'fixed, but no release of the running line carries it yet');
  assert.equal(words({ open: false, labels: ['duplicate'] }), 'Closed as a duplicate');
  assert.equal(words({ open: false, labels: ["won't fix"] }), 'Closed: not planned');
  assert.equal(words({ open: false }), 'Closed', 'closed without a fix is never called fixed');
  assert.equal(reportProgress({ ...filed, status: 'retrying' }).words, 'Waiting for the tracker');
  assert.equal(reportProgress(filed).words, 'Got it', 'before the first read');
});

test('the acknowledgement line is one short line of configuration', async () => {
  const { reportSettings } = await import('../src/reports.ts');
  const own = { id: 'feedback', name: 'Feedback', provider: 'vikunja' as const, baseUrl: 'https://vikunja.test/api/v1', project: '30', repositoryId: 'x', token: 't', executionOwner: 'interactive' as const };
  assert.equal(reportSettings({ source: 'feedback', acknowledgement: ' We look within a day. ' }, [own], 'live')?.acknowledgement, 'We look within a day.');
  assert.throws(() => reportSettings({ source: 'feedback', acknowledgement: 'x'.repeat(281) }, [own], 'live'), /acknowledgement must be one line/);
  assert.throws(() => reportSettings({ source: 'feedback', acknowledgement: 'two\nlines' }, [own], 'live'), /acknowledgement must be one line/);
});
