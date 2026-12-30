import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/auth.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { detail as parseDetail } from '../src/ploeg.ts';
import { choiceRefused, versionChoice } from '../src/version-choice.ts';
import { application, login, request } from './api-support.ts';

const awaited = (id: string, fields: object = {}) => {
  const detail = structuredClone(ploegDemo.details['105']) as any;
  const renamed = JSON.parse(JSON.stringify(detail).replaceAll('"105"', `"${id}"`));
  renamed.item = { ...renamed.item, id, harness: id === '105' ? null : 'claude-code', versionOf: id === '105' ? null : '105', awaitsChoice: true, pullRequest: { ...renamed.item.pullRequest, url: `https://forge.example.org/acme/shop/pulls/${id}`, number: Number(id), draft: true }, ...fields };
  renamed.versions = ['105', '205'].map(workItemId => ({ workItemId, harness: workItemId === '105' ? null : 'claude-code', state: 'awaiting_review', roles: [], trial: null, chosenAt: null, chosenBy: null }));
  return renamed;
};

async function installation(t: TestContext, { older = false } = {}) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`, bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const details: Record<string, any> = { 105: awaited('105'), 205: awaited('205') };
  if (older) for (const { item, versions } of Object.values(details)) { delete item.awaitsChoice; for (const version of versions) { delete version.chosenAt; delete version.chosenBy; } }
  const asked: { path: string; actor: unknown; body: any }[] = [];
  const answer = { refusal: null as { status: number; code: string } | null, ready: true };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const path = new URL(req.url!, 'http://fixture.invalid').pathname.replace('/api/v1/operator/', '');
    const send = (status: number, data: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    if (req.headers.authorization !== `Bearer ${bearer}`) return res.writeHead(401).end();
    const chosen = older ? null : /^work-items\/(\d+)\/choose$/.exec(path);
    if (chosen && req.method === 'POST') {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      asked.push({ path, actor: req.headers['x-ploeg-actor'], body });
      if (answer.refusal) return send(answer.refusal.status, { error: { code: answer.refusal.code, message: 'Ploeg’s own words' } });
      for (const { item, versions } of Object.values(details)) {
        item.awaitsChoice = false;
        if (item.id !== chosen[1]) item.state = 'withdrawn';
        for (const version of versions) if (version.workItemId === chosen[1]) Object.assign(version, { chosenAt: '2026-12-30T16:00:00Z', chosenBy: 'op' });
      }
      return send(200, { choice: { workItemId: chosen[1], state: 'awaiting_review', insteadOf: '105', by: 'op', commandId: body.commandId, replayed: false, pullRequest: { repository: 'acme/shop', number: 205, url: 'https://forge.example.org/acme/shop/pulls/205', ready: answer.ready } } });
    }
    const match = /^work-items\/(\d+)$/.exec(path);
    if (match && details[match[1]]) return send(200, details[match[1]]);
    return res.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  const unfold = await application('live', config => { config.ploeg = { url: `http://127.0.0.1:${address.port}`, tokenEnv: env, userTeams: { op: ['delivery'], watcher: ['delivery'] } } as typeof config.ploeg; });
  t.after(() => unfold.close());
  const password = randomBytes(24).toString('hex');
  for (const [id, name, role] of [['op', 'Robin', 'operator'], ['watcher', 'Watcher', 'viewer']] as const) unfold.app.store.addUser({ id, name, role, passwordHash: await hashPassword(password) });
  const as = async (id: string) => login(unfold.url, id === 'op' ? 'Robin' : 'Watcher', password);
  const versions = async (who: Awaited<ReturnType<typeof as>>, id = '105') => (await request(unfold.url, `/api/ploeg/work-items/${id}/versions?refresh=1`, who)).body;
  return { url: unfold.url, op: await as('op'), watcher: await as('watcher'), asked, answer, versions };
}

test('a person chooses the version to go on with, as themselves, and everyone reads who chose it', async t => {
  const { url, op, watcher, asked, versions } = await installation(t);
  const before = await versions(op);
  assert.deepEqual([before.canChoose, before.versions.map((version: any) => [version.workItemId, version.choosable, version.chosen])], [true, [['105', true, null], ['205', true, null]]]);
  const chosen = await request(url, '/api/ploeg/work-items/205/choose', { ...op, method: 'POST', body: { commandId: 'choose-1' } });
  assert.equal(chosen.status, 200, chosen.text);
  assert.deepEqual(chosen.body, { choice: { workItemId: '205', state: 'awaiting_review', insteadOf: '105', pullRequest: { url: 'https://forge.example.org/acme/shop/pulls/205', number: 205, ready: true }, commandId: 'choose-1', replayed: false } });
  assert.deepEqual(asked, [{ path: 'work-items/205/choose', actor: 'op', body: { commandId: 'choose-1' } }]);
  const after = await versions(watcher, '205');
  assert.deepEqual([after.canChoose, after.versions[1].chosen, after.versions.map((version: any) => version.choosable)], [false, { at: '2026-12-30T16:00:00Z', by: 'Robin' }, [false, false]]);
  const actions = await request(url, '/api/actions', op);
  assert.ok(actions.body.actions.some((record: any) => record.action === 'POST /api/ploeg/work-items/:id/choose' && record.target?.id === '205'));
});

test('a viewer cannot choose, and Unfold makes a command id when the caller sends none', async t => {
  const { url, op, watcher, asked } = await installation(t);
  assert.equal((await request(url, '/api/ploeg/work-items/205/choose', { ...watcher, method: 'POST', body: {} })).status, 403);
  assert.equal(asked.length, 0, 'a viewer reaches nothing');
  assert.equal((await request(url, '/api/ploeg/work-items/205/choose', op)).status, 405);
  assert.equal((await request(url, '/api/ploeg/work-items/205/choose', { ...op, method: 'POST', body: {} })).status, 200);
  assert.match(asked[0].body.commandId, /^[0-9a-f-]{36}$/);
});

test('a choice Ploeg or the forge refuses says why, and an older Ploeg says to merge', async t => {
  const { url, op, answer } = await installation(t);
  const refused = async (status: number, code: string) => { answer.refusal = { status, code }; const { status: given, body } = await request(url, '/api/ploeg/work-items/205/choose', { ...op, method: 'POST', body: {} }); return [given, body.error.code, body.error.message]; };
  assert.deepEqual(await refused(409, 'version_merged'), [409, 'version_merged', 'A version of this task is merged already, so the choice is made.']);
  assert.deepEqual(await refused(502, 'pull_request_not_open'), [502, 'version_not_opened', 'The forge did not let Ploeg open the pull request of this version again, so nothing changed. Look at it on the forge, then try once more.']);
  assert.equal((await refused(404, 'not_found'))[1], 'ploeg_not_found');
  for (const code of ['nothing_to_choose', 'version_without_pull_request', 'version_taken_back', 'choice_replaced', 'command_conflict', 'operator_owned']) {
    const words = choiceRefused(409, code);
    assert.ok(words?.code === code && /^[A-Z].*\.$/.test(words.message) && !words.message.includes('_'), code);
  }
  assert.equal(choiceRefused(503, 'unavailable'), null);
  const old = await installation(t, { older: true });
  const unsupported = await request(old.url, '/api/ploeg/work-items/205/choose', { ...old.op, method: 'POST', body: {} });
  assert.deepEqual([unsupported.status, unsupported.body.error.code], [501, 'ploeg_choice_unsupported']);
  const { canChoose, versions } = await old.versions(old.op);
  assert.deepEqual([canChoose, versions.map((version: any) => version.choosable)], [null, [false, false]]);
});

test('a detail says that its version waits for a choice and who chose one, and drops what it cannot read', () => {
  const parsed = parseDetail({ schemaVersion: '1.0', ...awaited('105') });
  assert.equal(parsed.item.awaitsChoice, true);
  assert.deepEqual(parsed.versions?.map(version => version.choice), [null, null]);
  assert.equal('awaitsChoice' in parseDetail({ schemaVersion: '1.0', ...awaited('105', { awaitsChoice: 'yes' }) }).item, false);
  assert.deepEqual(versionChoice({ chosenAt: '2026-12-30T16:00:00Z', chosenBy: 'op' }), { at: '2026-12-30T16:00:00Z', by: 'op' });
  for (const odd of [{}, { chosenAt: 'yesterday', chosenBy: 'op' }, { chosenAt: '2026-12-30T16:00:00Z' }, { chosenAt: '2026-12-30T16:00:00Z', chosenBy: 7 }]) assert.equal(versionChoice(odd), null);
});
