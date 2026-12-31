import './trackers-support.mjs';
import { createServer } from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from '../src/auth.ts';
import type { AppConfig } from '../src/types.ts';
import { application, login, request } from './api-support.ts';
import { listening } from './own-work-support.ts';

const list = { id: 'board', name: 'Webshop backlog', provider: 'vikunja', project: '42', repositoryId: 'order-service', token: 'unused', executionOwner: 'interactive' } as const;
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200_000)]);
const at = (path: string) => `/api/task-sources/${path}/tasks`;

async function withList(t: test.TestContext, status: number, change: Record<string, unknown> = {}, { attachments = status } = {}) {
  const asked: string[] = [];
  const tracker = createServer((req, res) => { asked.push(`${req.method} ${req.url}`); res.writeHead(req.url!.endsWith('/attachments') ? attachments : status, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 31 })); });
  const baseUrl = `${await listening(t, tracker)}/api/v1`;
  const server = await application('live', config => { config.taskSources = [{ ...list, baseUrl, ...change }] as AppConfig['taskSources']; });
  t.after(() => server.close());
  const make = async (body: unknown, source = 'board', cookie?: string) => request(server.url, at(source), { cookie: cookie ?? (await login(server.url)).cookie, method: 'POST', body });
  return { server, asked, make };
}

test('a ticket needs a title of one line, and an address of a List that exists', async t => {
  const { make, asked } = await withList(t, 201);
  for (const body of [{}, { title: ' ' }, { title: 'x'.repeat(201) }, { title: 'Fine', description: 7 }]) assert.deepEqual([(await make(body)).status, (await make(body)).body.error.code], [400, 'ticket_invalid']);
  assert.equal((await make({ title: 'Fine' }, 'nowhere')).status, 404);
  assert.deepEqual(asked, []);
  const { status, body } = await make({ title: 'Show the total\non the button' });
  assert.deepEqual([status, body.task.id, asked], [201, '31', ['PUT /api/v1/projects/42/tasks']]);
});

test('a person who may only look makes no ticket', async t => {
  const { server, make, asked } = await withList(t, 201);
  server.app.store.addUser({ id: 'onlooker', name: 'onlooker', role: 'viewer', passwordHash: await hashPassword('viewer-password-271828') });
  const { cookie } = await login(server.url, 'onlooker', 'viewer-password-271828');
  assert.deepEqual([(await make({ title: 'Fine' }, 'board', cookie)).status, asked], [403, []]);
});

test('a tracker that refuses the ticket is named with the List', async t => {
  const { make } = await withList(t, 403);
  const { status, body } = await make({ title: 'Fine' });
  assert.deepEqual([status, body.error.code, body.error.message], [502, 'ticket_refused', 'Vikunja does not let your account make tickets in Webshop backlog. Ask for access there.']);
});

test('a tracker Unfold cannot write to says so before anything is sent', async t => {
  const { make, asked } = await withList(t, 201, { provider: 'demo', project: '1' });
  const { status, body } = await make({ title: 'Fine' });
  assert.deepEqual([status, body.error.code, asked], [422, 'ticket_unsupported', []]);
});

test('a picture goes along with a ticket once the ticket is there', async t => {
  const { make, asked } = await withList(t, 201);
  for (const picture of ['', 7, 'not a picture', Buffer.from('<svg/>').toString('base64'), Buffer.concat([png.subarray(0, 8), Buffer.alloc(3 * 1024 * 1024)]).toString('base64')]) assert.deepEqual([(await make({ title: 'Fine', picture })).body.error.code, asked], ['ticket_invalid', []]);
  const { status, body } = await make({ title: 'Fine', picture: png.toString('base64') });
  assert.deepEqual([status, body.warnings, asked], [201, [], ['PUT /api/v1/projects/42/tasks', 'PUT /api/v1/tasks/31/attachments']]);
});

test('a ticket stands when the tracker does not take its picture, and says so', async t => {
  const { make } = await withList(t, 201, {}, { attachments: 413 });
  const { status, body } = await make({ title: 'Fine', picture: png.toString('base64') });
  assert.deepEqual([status, body.task.id, body.warnings], [201, '31', ['Vikunja did not take the picture, so the ticket has none.']]);
});

test('words go on a ticket as a comment that says who adds them, because the account of the List writes it', async t => {
  const { server, asked } = await withList(t, 201), { cookie } = await login(server.url);
  const add = (body: unknown, id = '7') => request(server.url, `${at('board')}/${id}/comments`, { cookie, method: 'POST', body });
  for (const body of [{}, { text: ' ' }, { text: 7 }, { text: 'x'.repeat(20_001) }]) assert.deepEqual([(await add(body)).body.error.code, asked], ['ticket_invalid', []]);
  assert.deepEqual([(await add({ text: 'Fine' }, 'WEB-7')).body.error.code, asked], ['task_id_invalid', []]);
  const { status, body } = await add({ text: 'Two **customers** called.' });
  assert.deepEqual([status, body, asked], [201, { added: true }, ['PUT /api/v1/tasks/7/comments']]);
});

test('a tracker that takes no words on a ticket is named with the List', async t => {
  const { server } = await withList(t, 403), { cookie } = await login(server.url);
  const { status, body } = await request(server.url, `${at('board')}/7/comments`, { cookie, method: 'POST', body: { text: 'Fine' } });
  assert.deepEqual([status, body.error.code, body.error.message], [502, 'ticket_refused', 'Vikunja does not let your account add to tickets in Webshop backlog. Ask for access there.']);
});
