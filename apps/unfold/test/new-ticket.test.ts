import './trackers-support.mjs';
import { createServer } from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from '../src/auth.ts';
import type { AppConfig } from '../src/types.ts';
import { application, login, request } from './api-support.ts';
import { listening } from './own-work-support.ts';

const list = { id: 'board', name: 'Webshop backlog', provider: 'vikunja', project: '42', repositoryId: 'order-service', token: 'unused', executionOwner: 'interactive' } as const;
const at = (path: string) => `/api/task-sources/${path}/tasks`;

async function withList(t: test.TestContext, status: number, change: Record<string, unknown> = {}) {
  const asked: string[] = [];
  const tracker = createServer((req, res) => { asked.push(`${req.method} ${req.url}`); res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 31 })); });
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
