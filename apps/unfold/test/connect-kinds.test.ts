import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connectKinds } from '../src/connect-kinds.ts';
import { validatePloeg } from '../src/ploeg.ts';
import { connectedPloeg } from './project-setup-support.ts';
import { application, login, request } from './api-support.ts';

const configured = (connects?: unknown) => validatePloeg({ url: 'http://ploeg.invalid', tokenEnv: 'PLOEG_TOKEN', ...(connects === undefined ? {} : { connects }) }, 'live')?.connects;

test('ploeg.connects lists forges and trackers Unfold can connect, and leaving it out offers every one', () => {
  assert.equal(configured(), undefined);
  assert.deepEqual(configured([]), []);
  assert.deepEqual(configured(['clickup', 'gitlab', 'gitlab']), ['gitlab', 'clickup']);
  for (const wrong of ['gitlab', ['forgejo'], [1], {}]) assert.throws(() => configured(wrong), /ploeg\.connects must list forges and trackers from github, gitlab, clickup/);
});

test('the configuration schema names every forge and tracker Unfold has a page to connect', () => {
  const schema = JSON.parse(readFileSync(new URL('../docs/contracts/config.v1.schema.json', import.meta.url), 'utf8'));
  assert.deepEqual(schema.properties.ploeg.properties.connects.items.enum, connectKinds());
});

async function administrator(t: TestContext, connects?: string[]) {
  const { url } = await connectedPloeg(t);
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const app = await application('live', config => {
    config.ploeg = { url, tokenEnv: env, ...(connects ? { connects } : {}) };
    config.repositories = [];
  });
  t.after(async () => { await app.close(); delete process.env[env]; });
  const { cookie } = await login(app.url);
  return async (path: string) => (await request(app.url, path, { cookie })).body;
}

const stageOf = (checklist: { stages: { id: string; title: string; status: string; action?: { href: string } }[] }, id: string) => checklist.stages.find(entry => entry.id === id)!;

test('an administrator is offered only what this installation lets people connect', async t => {
  const read = await administrator(t, ['gitlab']);
  assert.deepEqual((await read('/api/bootstrap')).connects, ['gitlab']);
  const options = await read('/api/client-projects/options');
  assert.deepEqual([options.forges, options.trackers].map(tools => tools.map((tool: { kind: string }) => tool.kind)), [['gitlab'], []]);
  const checklist = await read('/api/onboarding');
  assert.deepEqual(checklist.tools.map((tool: { kind: string }) => tool.kind), ['gitlab']);
  const code = stageOf(checklist, 'connect-github');
  assert.deepEqual([code.title, code.status, code.action?.href], ['Connect GitLab', 'pending', '#settings/connections/gitlab']);
  assert.equal(stageOf(checklist, 'connect-clickup').status, 'unavailable');
  assert.deepEqual(await Promise.all(['github', 'gitlab', 'clickup'].map(async kind => (await read(`/api/onboarding/${kind}`)).offered)), [false, true, false]);
});

test('without the setting an administrator is offered every forge and tracker', async t => {
  const read = await administrator(t);
  assert.deepEqual((await read('/api/bootstrap')).connects, ['github', 'gitlab', 'clickup']);
  assert.deepEqual((await read('/api/onboarding')).tools.map((tool: { kind: string }) => tool.kind), ['github', 'gitlab', 'clickup']);
});

test('an installation that offers no forge says so instead of asking for one', async t => {
  const read = await administrator(t, ['clickup']);
  const code = stageOf(await read('/api/onboarding'), 'connect-github');
  assert.deepEqual([code.title, code.status, code.action], ['Connect GitHub or GitLab', 'unavailable', undefined]);
  assert.deepEqual((await read('/api/client-projects/options')).forges, []);
});
