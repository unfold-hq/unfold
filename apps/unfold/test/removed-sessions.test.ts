import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { application, login, request } from './api-support.ts';

let workbench: Awaited<ReturnType<typeof application>>;
let cookie: string;
before(async () => { workbench = await application('live'); ({ cookie } = await login(workbench.url)); });
after(() => workbench.close());

test('a job that reads the sessions to clean up after them finds none left', async () => {
  const { status, body } = await request(workbench.url, '/api/sessions', { cookie });
  assert.deepEqual({ status, body }, { status: 200, body: [] });
});

for (const [method, path] of [['POST', '/api/sessions'], ['GET', '/api/sessions/s1'], ['GET', '/api/sessions/s1/events'], ['POST', '/api/sessions/s1/start'], ['POST', '/api/task-imports']] as const) {
  test(`${method} ${path} says that Ploeg runs the agents now`, async () => {
    const { status, body } = await request(workbench.url, path, { method, cookie });
    assert.equal(status, 410);
    assert.equal(body.error.code, 'sessions_removed');
    assert.match(body.error.message, /Choose Start work: Ploeg runs the agents/);
  });
}
