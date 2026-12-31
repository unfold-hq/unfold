import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { DeviceApprovals } from '../src/device-approvals.ts';
import { LinkError } from '../src/links.ts';

const application = { name: 'GitLab', origin: 'https://gitlab.example', clientId: 'app-1', scope: 'api' };
type Answer = { status?: number; body: Record<string, unknown> } | Error;

function gitlab(options: { interval?: number; keepMs?: number } = {}) {
  const sent: { path: string; body: Record<string, string> }[] = [];
  const answers: Record<string, Answer> = {
    '/oauth/authorize_device': { body: { device_code: 'device-1', user_code: 'ABCD1234', expires_in: 300, interval: options.interval ?? 5 } },
    '/oauth/token': { status: 400, body: { error: 'authorization_pending' } },
    '/oauth/revoke': { body: {} },
  };
  const clock = { now: Date.parse('2026-12-25T10:00:00Z') };
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    sent.push({ path, body: JSON.parse(String(init?.body)) });
    const answer = answers[path];
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as typeof fetch;
  const approvals = new DeviceApprovals({ fetch: fetchImpl, now: () => clock.now, ...(options.keepMs ? { keepMs: options.keepMs } : {}) });
  const approve = () => { answers['/oauth/token'] = { body: { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 7200, scope: 'api' } }; };
  const asked = (path: string) => sent.filter(entry => entry.path === path);
  const revoked = () => asked('/oauth/revoke').map(entry => entry.body.token).sort();
  return { approvals, answers, clock, sent, asked, revoked, approve };
}

const refusedWith = (code: string, status: number) => (error: unknown) => error instanceof LinkError && error.code === code && error.status === status;

test('a person opens the page with the code in it, approves, and the tokens are handed over once', async () => {
  const { approvals, asked, clock, approve, revoked } = gitlab();
  const request = await approvals.start('ada', application);
  assert.deepEqual(request, { id: request.id, url: 'https://gitlab.example/oauth/device?user_code=ABCD1234', code: 'ABCD1234', expiresAt: '2026-12-25T10:05:00.000Z' });
  assert.deepEqual(asked('/oauth/authorize_device')[0].body, { client_id: 'app-1', scope: 'api' });
  clock.now += 5_000;
  assert.deepEqual(await approvals.state('ada', request.id), { state: 'waiting' });
  approve();
  clock.now += 5_000;
  const tokens = { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: '2026-12-25T12:00:10.000Z', scopes: ['api'] };
  assert.deepEqual(await approvals.state('ada', request.id), { state: 'approved', tokens });
  assert.deepEqual(asked('/oauth/token')[0].body, { client_id: 'app-1', grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: 'device-1' });
  assert.equal(approvals.take('grace', request.id), undefined, 'nobody else takes it');
  assert.deepEqual(approvals.take('ada', request.id), tokens);
  assert.equal(approvals.take('ada', request.id), undefined);
  assert.deepEqual(revoked(), [], 'whoever took the tokens keeps them');
});

test('GitLab is asked no more often than it allows, however often the page looks', async () => {
  const { approvals, answers, asked, clock } = gitlab();
  const { id } = await approvals.start('ada', application);
  await approvals.state('ada', id);
  assert.equal(asked('/oauth/token').length, 0, 'not before the first pause is over');
  clock.now += 5_000;
  await Promise.all([approvals.state('ada', id), approvals.state('ada', id)]);
  assert.equal(asked('/oauth/token').length, 1, 'two looks at once are one question');
  answers['/oauth/token'] = { status: 400, body: { error: 'slow_down' } };
  clock.now += 5_000;
  await approvals.state('ada', id);
  clock.now += 5_000;
  await approvals.state('ada', id);
  assert.equal(asked('/oauth/token').length, 2, 'slow_down makes the pause longer');
  clock.now += 5_000;
  await approvals.state('ada', id);
  assert.equal(asked('/oauth/token').length, 3);
});

test('an approval nobody gave in time is over, and one that was declined says so', async () => {
  const late = gitlab();
  const expired = await late.approvals.start('ada', application);
  late.clock.now += 300_000;
  assert.deepEqual(await late.approvals.state('ada', expired.id), { state: 'over', reason: 'expired' });
  assert.equal(late.asked('/oauth/token').length, 0);
  const no = gitlab();
  const declined = await no.approvals.start('ada', application);
  no.answers['/oauth/token'] = { status: 400, body: { error: 'access_denied' } };
  no.clock.now += 5_000;
  assert.deepEqual(await no.approvals.state('ada', declined.id), { state: 'over', reason: 'denied' });
  assert.deepEqual(await no.approvals.state('ada', declined.id), { state: 'over', reason: 'expired' }, 'and nothing is kept of it');
});

test('a GitLab that is away for a moment does not end the wait', async () => {
  const { approvals, answers, clock, approve } = gitlab();
  const { id } = await approvals.start('ada', application);
  for (const answer of [new Error('socket hang up'), { status: 502, body: {} }, { status: 429, body: {} }]) {
    answers['/oauth/token'] = answer;
    clock.now += 5_000;
    assert.deepEqual(await approvals.state('ada', id), { state: 'waiting' });
  }
  approve();
  clock.now += 5_000;
  assert.equal((await approvals.state('ada', id)).state, 'approved');
});

async function approved(options: { keepMs?: number } = {}) {
  const held = gitlab(options);
  const { id } = await held.approvals.start('ada', application);
  held.approve();
  held.clock.now += 5_000;
  await held.approvals.state('ada', id);
  return { ...held, id };
}

test('cancelling withdraws what was approved, and says when GitLab did not confirm that', async () => {
  const { approvals, id, revoked } = await approved();
  assert.equal(await approvals.end('grace', id), true);
  assert.deepEqual(revoked(), [], 'only the person themselves ends it');
  assert.equal(await approvals.end('ada', id), true);
  assert.deepEqual(revoked(), ['access-1', 'refresh-1']);
  assert.deepEqual(await approvals.state('ada', id), { state: 'over', reason: 'expired' });
  const stubborn = await approved();
  stubborn.answers['/oauth/revoke'] = { status: 503, body: {} };
  assert.equal(await stubborn.approvals.end('ada', stubborn.id), false);
});

test('starting again drops the approval before it', async () => {
  const { approvals, id, revoked } = await approved();
  const next = await approvals.start('ada', application);
  assert.notEqual(next.id, id);
  assert.deepEqual(revoked(), ['access-1', 'refresh-1']);
  assert.deepEqual(await approvals.state('ada', id), { state: 'over', reason: 'expired' });
});

test('an approval left unused is withdrawn by itself', async (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { revoked } = await approved({ keepMs: 60_000 });
  t.mock.timers.tick(59_999);
  assert.deepEqual(revoked(), []);
  t.mock.timers.tick(1);
  assert.deepEqual(revoked(), ['access-1', 'refresh-1']);
});

test('an approval that comes in after the person cancelled is withdrawn at once', async () => {
  const { approvals, approve, clock, revoked } = gitlab();
  const { id } = await approvals.start('ada', application);
  approve();
  clock.now += 5_000;
  const looking = approvals.state('ada', id);
  await approvals.end('ada', id);
  assert.deepEqual(await looking, { state: 'over', reason: 'expired' });
  assert.deepEqual(revoked(), ['access-1', 'refresh-1']);
});

test('an application GitLab refuses is told apart from a GitLab that is away', async () => {
  const { approvals, answers } = gitlab();
  for (const [error, says] of [['access_denied', /does not allow the device authorization grant/], ['invalid_client', /does not know the application ID/], ['invalid_scope', /lacks a scope/]] as const) {
    answers['/oauth/authorize_device'] = { status: 400, body: { error } };
    await assert.rejects(approvals.start('ada', application), (failure: Error) => refusedWith('approval_unavailable', 409)(failure) && says.test(failure.message));
  }
  for (const answer of [new Error('connect ECONNREFUSED'), { status: 502, body: {} }]) {
    answers['/oauth/authorize_device'] = answer;
    await assert.rejects(approvals.start('ada', application), refusedWith('approval_unreachable', 503));
  }
  answers['/oauth/authorize_device'] = { body: { device_code: 'device-1', user_code: '<script>' } };
  await assert.rejects(approvals.start('ada', application), refusedWith('approval_unreachable', 502));
});
