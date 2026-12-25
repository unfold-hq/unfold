import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { PloegClient } from '../src/ploeg.ts';
import { application, configuration, login, request } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const findings = (by: string, text: string) => `## Findings from earlier rounds\n\n### operator note (round 2)\n\nA person (operator:unfold:${by}) left this instruction for the Work Item on 2026-10-11 10:00Z:\n\n${text}\n\n`;
const told = (text: string) => ({ schemaVersion: '1.0', runId: '51', recorded: true, sections: [], replayed: [], notes: [], missingNotes: [], concepts: [], catchUps: [], findings: { items: 1, digest: 'x', untrusted: { text } } });

async function fakePloeg(t: TestContext, briefing: () => { status: number; body?: unknown }) {
  const tokenEnv = `UNFOLD_PLOEG_NOTES_${randomBytes(8).toString('hex').toUpperCase()}`;
  const token = randomBytes(24).toString('hex');
  process.env[tokenEnv] = token;
  const asked: string[] = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://fixture.invalid').pathname;
    const send = (status: number, body?: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }).end(body === undefined ? '' : JSON.stringify(body)); };
    if (path.endsWith('/briefing')) { asked.push(path); const answer = briefing(); return send(answer.status, answer.body); }
    const detail = ploegDemo.details[/\/work-items\/([0-9]+)$/.exec(path)?.[1] ?? ''];
    if (detail) return send(200, { schemaVersion: '1.0', ...detail });
    if (path.endsWith('/work-items/102/notes')) return send(201, { schemaVersion: '1.0', note: { id: '9', workItemId: '102', commandId: 'c1', shiftId: null, createdAt: '2026-10-11T10:05:00Z', consumed: false, replayed: false } });
    send(404);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[tokenEnv]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  return { config: { url: `http://127.0.0.1:${address.port}`, tokenEnv }, asked, token };
}

test('the Work Item page gets what people asked for later, with their name and without a secret', async t => {
  let text = '';
  const ploeg = await fakePloeg(t, () => ({ status: 200, body: told(text) }));
  const server = await application('live', config => { config.ploeg = ploeg.config; });
  t.after(() => server.close());
  const { cookie, user } = await login(server.url);
  text = findings(user.id, `Leave the line out, not ${ploeg.token}`);
  const answer = await request(server.url, '/api/ploeg/work-items/102', { cookie });
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.body.personNotes, [{ at: '2026-10-11T10:00:00.000Z', by: user.id, text: 'Leave the line out, not [redacted]', name: user.name }]);
  assert.deepEqual(ploeg.asked, ['/api/v1/operator/runs/51/briefing'], 'the newest Run that started was told all of it');
});

test('a Work Item stays readable when Ploeg does not show or cannot give what a Run was told', async t => {
  let status = 404;
  const ploeg = await fakePloeg(t, () => ({ status }));
  for (status of [403, 404, 500]) {
    const unfold = new PloegClient({ ...configuration('/unused', 'live'), ploeg: ploeg.config });
    const detail = await unfold.detail(admin, '102');
    assert.deepEqual(await unfold.personNotes(detail), [], String(status));
    await unfold.note(admin, '102', { commandId: 'c1', text: 'Only the total' });
    assert.deepEqual((await unfold.personNotes(detail)).map(({ by, text, waiting }) => [by, text, waiting]), [['admin', 'Only the total', undefined]]);
  }
});

test('the progress checks read the task with what a person asked for since', async t => {
  const ploeg = await fakePloeg(t, () => ({ status: 200, body: told(findings('ann', 'Leave the line out')) }));
  const unfold = new PloegClient({ ...configuration('/unused', 'live'), ploeg: ploeg.config });
  const task = await unfold.followTask('102');
  assert.equal(task.title, ploegDemo.details['102'].item.title);
  assert.deepEqual(task.since, ['Leave the line out']);
});
