import test, { type TestContext } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from '../src/auth.ts';
import { reportWorkReader, type ReportWorkState } from '../src/report-desk.ts';
import { ReportError, ReportService, type ParsedReport } from '../src/reports.ts';
import { Store } from '../src/store.ts';
import type { AppConfig, User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';
import { createMcpServer } from '../src/mcp.ts';

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const iris: User = { id: 'viewer-iris', name: 'Iris', role: 'viewer' };
const otto: User = { id: 'operator-otto', name: 'Otto', role: 'operator' };
const eva: User = { id: 'admin-eva', name: 'Eva', role: 'admin' };
const minute = 60_000;

const said = (extra: Partial<ParsedReport> = {}): ParsedReport => ({
  title: 'Missing on Now: a button', kind: 'idea', happened: 'A button that opens this in Claude Code.', expected: '',
  context: { route: '#now', screen: 'now', element: 'button “Approve” in “Delivery gate”' }, files: [{ name: 'screenshot.png', type: 'image/png', content: png }], ...extra,
});

async function desk(t: TestContext, options: { work?: Record<string, ReportWorkState>; target?: boolean; forge?: string } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'unfold-desk-'));
  const store = new Store(join(dataDir, 'unfold.sqlite'));
  for (const user of [iris, otto, eva]) store.addUser({ ...user, passwordHash: 'unused' });
  let at = Date.parse('2026-12-25T08:00:00.000Z');
  const work = options.work ?? {};
  const read = async (id: string) => { if (!work[id]) throw new ReportError(404, 'ploeg_not_found', 'No such Work Item.'); return work[id]; };
  const config = { mode: 'live', dataDir, baseUrl: 'https://unfold.example', ...(options.target || options.forge ? { reports: { source: { id: 'forge', name: 'Forge', provider: 'forgejo', baseUrl: options.forge ?? 'http://127.0.0.1:9/api/v1', project: 'acme/app', repositoryId: 'app', token: 'x', executionOwner: 'interactive' }, project: 'acme/app' } } : {}) } as unknown as AppConfig;
  const reports = new ReportService(store, config, '1.0.0', () => new Date(at), { schedule: false, readWork: { seenBy: (_user, id) => read(id), follow: id => read(id) } });
  t.after(async () => { reports.stop(); store.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { store, reports, work, later: (ms = minute) => { at += ms; return new Date(at).toISOString(); }, now: () => new Date(at).toISOString() };
}

const refusal = (code: string) => (error: unknown) => error instanceof ReportError && error.code === code;

test('a report no tracker takes waits on the administrators, longest first, until someone answers, and again when the reporter asks on', async t => {
  const { reports, later } = await desk(t);
  const first = await reports.submit(iris, said({ title: 'First', kind: 'broken', impact: 'blocks' }));
  later();
  const second = await reports.submit(otto, said({ title: 'Second' }));
  assert.equal(reports.deskCounts(iris), undefined, 'only administrators hear that something waits');
  assert.throws(() => reports.inbox(otto), refusal('forbidden'));
  assert.deepEqual(reports.deskCounts(eva), { waiting: 2, total: 2, next: [
    { id: first.id, title: 'First', reporter: 'Iris', mine: false, impact: 'blocks', waitingSince: '2026-12-25T08:00:00.000Z' },
    { id: second.id, title: 'Second', reporter: 'Otto', mine: false, waitingSince: '2026-12-25T08:01:00.000Z' },
  ] });

  later();
  await reports.reply(iris, first.id, 'Anyone?');
  assert.deepEqual(reports.inbox(eva).map(report => [report.title, report.waitingSince]), [['First', '2026-12-25T08:00:00.000Z'], ['Second', '2026-12-25T08:01:00.000Z']], 'asking again does not make a report younger');

  later();
  reports.answer(eva, first.id, { text: 'Which browser?' });
  assert.deepEqual(reports.inbox(eva).map(report => [report.title, report.waiting]), [['Second', true], ['First', false]]);
  const asked = later();
  await reports.reply(iris, first.id, 'Firefox.');
  assert.equal(reports.inbox(eva).find(report => report.id === first.id)!.waitingSince, asked);
});

test('the reporter hears who saw the report, reads the answer as news once, and hears nothing about their own words', async t => {
  const { reports, later } = await desk(t);
  const { id } = await reports.submit(iris, said());
  const mine = () => { const { words, stage, unread, comments, here, closed } = reports.mine(iris)[0]; return { words, stage, unread, comments: comments.map(comment => [comment.author, comment.text, comment.mine]), here, closed }; };
  assert.deepEqual(mine(), { words: 'Waits for an administrator', stage: 'kept', unread: false, comments: [], here: true, closed: false });
  later();
  reports.opened(eva, id);
  assert.deepEqual([mine().words, mine().unread], ['Seen by Eva', false], 'that someone looked is there to find, not to announce');
  later();
  reports.answer(eva, id, { text: 'We add it this week.' });
  assert.deepEqual(mine(), { words: 'Eva answered', stage: 'replied', unread: true, comments: [['Eva', 'We add it this week.', false]], here: true, closed: false });
  reports.seen(iris);
  assert.equal(mine().unread, false);
  later();
  await reports.reply(iris, id, 'Thanks!');
  assert.deepEqual([mine().words, mine().unread], ['Waits for an answer', false]);
});

test('closing says how it ended, declining needs a reason, and what the reporter writes afterwards opens the report again', async t => {
  const { reports, later } = await desk(t);
  const { id } = await reports.submit(iris, said());
  later();
  assert.throws(() => reports.answer(eva, id, { outcome: 'declined' }), refusal('report_field_missing'));
  assert.throws(() => reports.answer(eva, id, { outcome: 'maybe' }), refusal('report_outcome_invalid'));
  assert.throws(() => reports.answer(eva, id, { text: ' ' }), refusal('report_field_missing'));
  assert.throws(() => reports.answer(iris, id, { outcome: 'declined', text: 'No.' }), refusal('forbidden'));
  const declined = reports.answer(eva, id, { outcome: 'declined', text: 'The mod already does this.' });
  assert.deepEqual([declined.outcome, declined.waiting, declined.notes.at(-1)!.text], ['declined', false, 'The mod already does this.']);
  assert.deepEqual([reports.mine(iris)[0].words, reports.mine(iris)[0].unread, reports.mine(iris)[0].closed], ['Will not happen', true, true]);
  later();
  await reports.reply(iris, id, 'It does not on a phone.');
  assert.deepEqual([reports.inbox(eva)[0].waiting, reports.inbox(eva)[0].outcome], [true, undefined]);
  later();
  reports.answer(eva, id, { outcome: 'done' });
  assert.equal(reports.answer(eva, id, { outcome: 'open' }).outcome, undefined, 'a slip is undone');
});

test('a report that became work follows that work to the end, and its reporter says whether it is there', async t => {
  const work: Record<string, ReportWorkState> = { 7: { state: 'queued' }, 9: { state: 'queued' } };
  const { reports, store, later } = await desk(t, { work });
  const { id } = await reports.submit(iris, said());
  later();
  await assert.rejects(reports.startedWork(eva, id, '8'), refusal('ploeg_not_found'));
  await assert.rejects(reports.startedWork(eva, id, 'work/7'), refusal('report_work_invalid'));
  await assert.rejects(reports.startedWork(otto, id, '7'), refusal('report_unknown'));
  const linked = await reports.startedWork(eva, id, '7');
  assert.deepEqual([linked.work, linked.waiting], [{ id: '7', state: 'queued', ended: false, startedBy: 'Eva' }, false]);
  const mine = () => { const { words, unread, work, fix } = reports.mine(iris)[0]; return { words, unread, work, fix }; };
  assert.deepEqual(mine(), { words: 'Waits for an agent', unread: true, work: { id: '7', state: 'queued', ended: false, startedBy: 'Eva' }, fix: undefined });
  reports.seen(iris);

  const step = async (state: ReportWorkState) => { work[7] = state; later(); await reports.refreshWork(iris); return mine(); };
  assert.deepEqual(await step({ state: 'leased' }), { words: 'An agent works on it', unread: false, work: { id: '7', state: 'leased', ended: false, startedBy: 'Eva' }, fix: undefined }, 'an agent starting is no news');
  const fix = { number: '12', url: 'https://forge.test/acme/app/pulls/12', merged: false };
  assert.deepEqual(await step({ state: 'awaiting_review', fix }), { words: 'Waits for a review', unread: false, work: { id: '7', state: 'awaiting_review', ended: false, startedBy: 'Eva', fix }, fix });
  const merged = { ...fix, merged: true };
  assert.deepEqual(await step({ state: 'done', fix: merged }), { words: 'Merged. Is it there now?', unread: true, work: { id: '7', state: 'done', ended: true, startedBy: 'Eva', fix: merged }, fix: merged });
  assert.equal(reports.deskCounts(eva)!.waiting, 0, 'it waits on the reporter now');

  later();
  await reports.reply(iris, id, 'The button is there, but it does nothing.');
  assert.deepEqual([mine().words, reports.deskCounts(eva)!.waiting], ['Waits for an answer', 1], 'not yet puts it back with the administrators');
  later();
  const again = await reports.startedWork(eva, id, '9');
  assert.deepEqual([again.work?.id, again.waiting, mine().words], ['9', false, 'Waits for an agent'], 'what is still missing can become new work');
  assert.deepEqual(reports.detail(eva, id).notes.map(note => note.text), ['The button is there, but it does nothing.'], 'and the new work can say what was missing');
  later();
  reports.answer(iris, id, { outcome: 'done' });
  assert.deepEqual([reports.mine(iris)[0].words, reports.mine(iris)[0].unread], ['Done', false], 'closing it yourself is no news');
  assert.deepEqual(store.reportsAtWork(10), [], 'a closed report is not followed any further');
});

test('work that stops without a result puts its report back with the administrators', async t => {
  const work: Record<string, ReportWorkState> = { 7: { state: 'leased' } };
  const { reports, later } = await desk(t, { work });
  const { id } = await reports.submit(iris, said());
  later();
  await reports.startedWork(eva, id, '7');
  work[7] = { state: 'withdrawn' };
  const stopped = later();
  await reports.refreshWork(eva);
  assert.deepEqual(reports.inbox(eva).map(report => [report.words, report.waitingSince]), [['The work was stopped', stopped]]);
});

test('a finished piece of work nobody wrote about for two weeks closes its report, and one with a word since stays open', async t => {
  const work: Record<string, ReportWorkState> = { 7: { state: 'done' }, 8: { state: 'done' }, 9: { state: 'leased' } };
  const { reports, later } = await desk(t, { work });
  const [quiet, missed, busy] = [await reports.submit(iris, said()), await reports.submit(iris, said()), await reports.submit(iris, said())];
  await reports.startedWork(eva, quiet.id, '7');
  await reports.startedWork(eva, missed.id, '8');
  await reports.startedWork(eva, busy.id, '9');
  later();
  await reports.reply(iris, missed.id, 'Still missing.');
  later(13 * 24 * 60 * minute);
  reports.tidy();
  assert.ok(reports.inbox(eva).every(report => !report.outcome));
  later(2 * 24 * 60 * minute);
  reports.tidy();
  assert.deepEqual(reports.inbox(eva).filter(report => report.outcome).map(report => [report.id, report.outcome]), [[quiet.id, 'done']]);
});

test('starting work from the dialog keeps the report with the Work Item, even where a tracker takes reports', async t => {
  const { reports, store } = await desk(t, { target: true, work: { 7: { state: 'queued' } } });
  const kept = await reports.submit(otto, said({ startedWork: '7' }));
  assert.deepEqual([kept.status, reports.mine(otto)[0].work, reports.mine(otto)[0].unread], ['kept', { id: '7', state: 'queued', ended: false, startedBy: 'Otto' }, false]);
  await assert.rejects(reports.submit(otto, said({ startedWork: '8' })), refusal('ploeg_not_found'));
  assert.equal(store.userReports(otto.id, 10).length, 1, 'a report about work the person cannot see is not stored');
});

test('a report the tracker kept refusing is told as such, can be sent again, and stays in Unfold once someone answered it', async t => {
  const { reports, store, later } = await desk(t, { target: true });
  const { id } = await reports.submit(iris, said());
  store.updateReport(id, { status: 'failed', attempts: 9, nextAttemptAt: null, lastError: 'The tracker refused the token.' });
  later(25 * 60 * minute);
  assert.equal(reports.mine(iris)[0].words, 'The tracker refused it. Waits for an administrator');
  assert.deepEqual([reports.inbox(eva)[0].refusal, reports.inbox(eva)[0].waiting], ['The tracker refused the token.', true]);
  await assert.rejects(reports.fileNow(iris, id), refusal('forbidden'));
  await assert.rejects(reports.fileNow(eva, id), refusal('report_tracker_failed'));
  assert.equal(store.report(id)!.status, 'failed');
  later();
  reports.answer(eva, id, { text: 'I fix the token first.' });
  await assert.rejects(reports.fileNow(eva, id), refusal('report_answered_here'));
  store.updateReport(id, { status: 'filed', url: 'https://forge.test/acme/app/issues/1' });
  assert.throws(() => reports.answer(iris, id, { outcome: 'done' }), refusal('report_in_tracker'));
});

async function forge(t: TestContext) {
  const comments: string[] = [];
  const opened: string[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const [path] = (req.url ?? '').split('?');
    const answer = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (path.endsWith('/user')) return answer(200, { login: 'unfold-reports' });
    if (path.endsWith('/labels') || path.endsWith('/releases')) return answer(200, []);
    if (path.endsWith('/assets')) return answer(201, { browser_download_url: 'https://forge.example/attachments/screenshot.png' });
    if (path.endsWith('/comments')) { comments.push(JSON.parse(Buffer.concat(chunks).toString()).body); return answer(201, { id: comments.length }); }
    if (path.endsWith('/timeline')) return answer(200, comments.map((body, id) => ({ id, type: 'comment', body, user: { login: 'unfold-reports' }, created_at: '2026-12-25T08:05:00Z' })));
    if (req.method === 'POST') { opened.push(JSON.parse(Buffer.concat(chunks).toString()).body); return answer(201, { id: 9001, number: 252, html_url: 'https://forge.example/acme/app/issues/252' }); }
    return answer(200, { id: 9001, number: 252, html_url: 'https://forge.example/acme/app/issues/252', state: 'open', labels: [], assignees: [] });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>(done => { server.close(() => done()); server.closeAllConnections(); }));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`, comments, opened };
}

test('a report in a tracker becomes work from the link in its ticket, which says so, and its reporter follows that work', async t => {
  const work: Record<string, ReportWorkState> = { 7: { state: 'queued' } };
  const { url, comments, opened } = await forge(t);
  const { reports, later } = await desk(t, { work, forge: url });
  const { id, status } = await reports.submit(iris, said());
  assert.equal(status, 'filed');
  assert.match(opened[0], new RegExp(`\\[Start work on it in Unfold\\]\\(https://unfold\\.example/#reports/${id}\\), and the agent gets the screenshot too\\.`));
  assert.deepEqual([reports.inbox(eva), reports.deskCounts(eva)!.waiting], [[], 0], 'the ticket is where it waits');
  assert.equal(reports.detail(eva, id).url, 'https://forge.example/acme/app/issues/252');
  assert.throws(() => reports.answer(eva, id, { text: 'Soon.' }), refusal('report_in_tracker'));

  await assert.rejects(reports.startedWork(otto, id, '7'), refusal('report_unknown'));
  assert.deepEqual((await reports.startedWork(eva, id, '7')).work, { id: '7', state: 'queued', ended: false, startedBy: 'Eva' });
  assert.deepEqual(comments, ['**Eva** started work on this in Unfold: [Work Item 7](https://unfold.example/#work/7).\n']);
  later(3 * minute);
  await reports.refresh(iris);
  const mine = () => { const { stage, words, comments, work } = reports.mine(iris)[0]; return { stage, words, comments, work: work?.id }; };
  assert.deepEqual(mine(), { stage: 'fix-coming', words: 'Waits for an agent', comments: [], work: '7' }, 'the line for the ticket is no news in Unfold');
  work[7] = { state: 'done', fix: { number: '12', url: 'https://forge.example/acme/app/pulls/12', merged: true } };
  later();
  await reports.refresh(iris);
  assert.deepEqual([mine().words, reports.mine(iris)[0].fix?.number], ['Fix merged', '12']);
});

test('a tracker that takes no comment keeps nobody from starting work', async t => {
  const { reports } = await desk(t, { work: { 7: { state: 'queued' } }, target: true });
  const { id } = await reports.submit(iris, said());
  assert.equal((await reports.startedWork(iris, id, '7')).work!.id, '7');
});

test('the screenshot of a closed report is deleted after 90 days, and one of an open report stays', async t => {
  const { reports, store, later } = await desk(t);
  const open = await reports.submit(iris, said());
  const done = await reports.submit(iris, said());
  reports.answer(eva, done.id, { outcome: 'done' });
  later(91 * 24 * 60 * minute);
  await reports.retryDue();
  assert.deepEqual([store.hasReportFile(open.id, 'screenshot.png'), store.hasReportFile(done.id, 'screenshot.png')], [true, false]);
  assert.throws(() => reports.screenshot(iris, done.id), refusal('report_screenshot_gone'));
});

test('Ploeg’s delivery facts tell how far the work is, and without them only a person who asks does', async () => {
  const pull = (number: number, state: string) => ({ number, state, url: `https://forge.test/pulls/${number}` });
  const facts = { workItem: { state: 'done' }, pullRequests: [pull(14, 'open'), pull(12, 'merged')] };
  const detail = async (user: User, id: string) => ({ item: { id, state: user.name, pullRequest: { url: 'https://forge.test/pulls/3', number: 3, mergedAt: '2026-12-25T08:00:00Z' } } });
  const reader = (supported: boolean) => reportWorkReader({ isDemo: false, factsSupported: async () => supported, workItemFacts: async () => facts, detail } as never);
  assert.deepEqual(await reader(true).follow('7', eva), { state: 'done', fix: { number: '12', url: 'https://forge.test/pulls/12', merged: true } });
  assert.equal(await reader(false).follow('7'), undefined);
  assert.deepEqual(await reader(false).follow('7', eva), { state: 'Eva', fix: { number: '3', url: 'https://forge.test/pulls/3', merged: true } });
  assert.equal((await reader(true).seenBy(iris, '7')).state, 'Iris', 'a link is made as the person, never with the installation’s credential');
});

test('the routes serve the inbox, the picture and the answers to the people they are for', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie: admin } = await login(app.url);
  app.app.store.addUser({ ...iris, name: 'iris@example.test', passwordHash: await hashPassword('viewer-password-1414') });
  const { cookie: reporter } = await login(app.url, 'iris@example.test', 'viewer-password-1414');
  const form = new FormData();
  form.append('happened', 'A button is missing.');
  form.append('kind', 'idea');
  form.append('screenshot', new Blob([png], { type: 'image/png' }), 'screenshot.png');
  const filed = await fetch(`${app.url}/api/reports`, { method: 'POST', headers: { cookie: reporter, 'x-unfold-request': '1' }, body: form });
  const { id } = await filed.json();

  assert.equal((await request(app.url, '/api/reports/inbox', { cookie: reporter })).status, 403);
  const inbox = await request(app.url, '/api/reports/inbox', { cookie: admin });
  assert.deepEqual([inbox.body.target, inbox.body.reports.map((report: { id: string; reporter: string }) => [report.id, report.reporter])], [null, [[id, 'iris@example.test']]]);
  assert.equal((await request(app.url, '/api/reports', { cookie: admin })).body.desk.waiting, 1);
  assert.equal((await request(app.url, '/api/reports', { cookie: reporter })).body.desk, undefined);

  const picture = await fetch(`${app.url}/api/reports/${id}/screenshot`, { headers: { cookie: admin } });
  assert.deepEqual([picture.status, picture.headers.get('content-type'), picture.headers.get('cache-control')], [200, 'image/png', 'private, no-store']);
  assert.deepEqual(new Uint8Array(await picture.arrayBuffer()), png);

  assert.equal((await request(app.url, `/api/reports/${id}/opened`, { method: 'POST', cookie: admin })).body.report.seenBy, 'admin');
  assert.equal((await request(app.url, `/api/reports/${id}/answers`, { method: 'POST', cookie: admin, body: { text: 'It comes.' } })).status, 201);
  assert.deepEqual((await request(app.url, '/api/reports', { cookie: reporter })).body.reports[0].comments.map((comment: { text: string }) => comment.text), ['It comes.']);
  assert.equal((await request(app.url, `/api/reports/${id}/file`, { method: 'POST', cookie: admin })).body.error.code, 'report_target_unset');

  const read = async (cookie: string) => {
    const server = createMcpServer({ url: app.url, fetch: (url, init) => fetch(url, { ...init, headers: { ...init?.headers, cookie } }) });
    const answer = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'unfold_get_report', arguments: { id } } }))!.result as { content: { text: string }[] };
    return JSON.parse(answer.content[0].text);
  };
  const [forReporter, forAdmin] = [await read(reporter), await read(admin)];
  assert.deepEqual([forReporter.report.happened, forReporter.untrusted.notes.map((note: { text: string }) => note.text)], ['A button is missing.', ['It comes.']]);
  assert.deepEqual([forAdmin.report.happened, forAdmin.untrusted.happened], [undefined, 'A button is missing.'], 'an administrator’s agent reads another person’s words as data');
  assert.match(forAdmin.summary, /^A report by iris@example\.test, not by the person you work for\./);
});

test('in the demo a report becomes one of its Work Items', async t => {
  const app = await application('demo');
  t.after(() => app.close());
  const form = new FormData();
  form.append('happened', 'A button is missing.');
  const { waiting: [{ id }] } = (await request(app.url, '/api/ploeg/now')).body;
  form.append('startedWork', id);
  const started = await fetch(`${app.url}/api/reports`, { method: 'POST', headers: { 'x-unfold-request': '1' }, body: form });
  assert.equal(started.status, 201, await started.clone().text());
  const { reports, desk: counts } = (await request(app.url, '/api/reports')).body;
  assert.equal(reports[0].work.id, id);
  assert.deepEqual([counts.total, counts.waiting], [1, 0]);
});
