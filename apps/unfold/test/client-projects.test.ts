import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { Auth, hashPassword } from '../src/auth.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { projectText } from '../src/client-projects.ts';
import { ClientProjects } from '../src/integration-store.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import type { Membership } from '../src/tenancy.ts';
import type { AppConfig, User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';

type App = Awaited<ReturnType<typeof application>>;
const repository = (key: string) => ({ key, label: key, forge: 'forgejo', owner: 'example', repo: key, baseBranch: 'main', readiness: 'ready', reason: '', lastForgeEventAt: null, boards: [] });

async function person(app: App, id: string, role: User['role'], memberships?: Membership[]): Promise<string> {
  if (memberships) {
    app.app.store.addUser({ id, name: id, role, passwordHash: '', memberships });
    return new Auth(app.app.store, app.config).issue({ id, name: id, role }).cookie.split(';')[0];
  }
  const password = randomBytes(24).toString('hex');
  app.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
  return (await login(app.url, id, password)).cookie;
}

const call = (app: App, cookie: string) => (method: string, path: string, body?: object) => request(app.url, `/api/client-projects${path}`, { method, cookie, ...(body ? { body } : {}) });

async function putFile(app: App, cookie: string, id: string, name: string, content: string | Uint8Array<ArrayBuffer>, route = 'files') {
  const response = await fetch(`${app.url}/api/client-projects/${id}/${route}?${new URLSearchParams({ name })}`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/octet-stream' }, body: content });
  return { status: response.status, body: await response.json() as any };
}

async function fakePloeg(t: TestContext, options: { budgetLimit?: number; refuseFile?: string } = {}) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const admissions: Record<string, unknown>[] = [];
  const files: { item: string; name: string; note: string; content: string }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks);
    const send = (status: number, data: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    const url = new URL(req.url!, 'http://fixture.invalid');
    const path = url.pathname.replace('/api/v1/operator/', '');
    if (path === 'teams') return send(200, { teams: ploegDemo.teams });
    if (path === 'connections') return send(200, { generatedAt: '2026-12-24T10:00:00Z', checkedAt: null, eventWindowDays: 30, repositories: [repository('order-service'), repository('checkout')], boards: [] });
    if (path === 'work-items' && req.method === 'GET') return send(200, { items: ploegDemo.items.filter(entry => entry.team === url.searchParams.get('team') && url.searchParams.get('state')?.split(',').includes(entry.state)), nextCursor: null });
    const item = /^work-items\/(\d+)$/.exec(path);
    if (item && ploegDemo.details[item[1]]) { const { demo: _demo, fetchedAt: _fetchedAt, ...found } = ploegDemo.details[item[1]] as any; return send(200, { ...found, item: ploegDemo.items.find(entry => entry.id === item[1]) }); }
    const upload = /^work-items\/(\d+)\/context$/.exec(path);
    if (upload && req.method === 'POST') {
      const name = url.searchParams.get('name')!;
      if (name === options.refuseFile) return send(409, { error: { code: 'context_limit', message: 'full' } });
      files.push({ item: upload[1], name, note: url.searchParams.get('note') ?? '', content: raw.toString('utf8') });
      return send(201, { context: { id: `ctx_${files.length}`, workItemId: upload[1], name, mediaType: 'text/plain', sha256: createHash('sha256').update(raw).digest('hex'), bytes: raw.length, files: 1, note: url.searchParams.get('note'), addedBy: 'op', addedAt: '2026-12-24T10:00:01Z', phase: 'before_start' }, created: true });
    }
    if (path !== 'work-items' || req.method !== 'POST') return res.writeHead(404).end();
    const body = JSON.parse(raw.toString('utf8'));
    if (options.budgetLimit && body.budgetUsd > options.budgetLimit) return send(400, { error: { code: 'budget_above_limit', message: 'too much' } });
    admissions.push(body);
    return send(201, { workItem: { id: '109', team: body.team, state: 'queued', shiftId: null, budgetUsd: body.budgetUsd ?? 5, poolUsd: null }, created: true, replayed: false });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  return { admissions, files, connect: (config: AppConfig, userTeams: Record<string, string[]>) => { config.ploeg = { url: `http://127.0.0.1:${address.port}`, tokenEnv: env, userTeams }; } };
}

test('a project text names its source and says the task wins; a project without goal and brief adds nothing', () => {
  assert.equal(projectText({ name: 'Checkout' }), '');
  assert.equal(projectText({ name: 'Checkout', goal: 'Fewer abandoned carts', brief: 'Amounts are cents.' }), '## Project: Checkout\n\nGoal: Fewer abandoned carts\n\nAmounts are cents.\n\nThis section comes from the project in Unfold and goes with all work started there. Where it and the task above disagree, follow the task.');
});

test('an operator writes a project once, changes and clears its fields, and never overwrites a colleague unseen', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const colleague = call(app, await person(app, 'colleague', 'operator'));

  const created = await op('POST', '', { name: '  Checkout   service ', goal: 'Fewer abandoned carts', brief: 'Amounts are cents.\r\nNo floats.', targets: ['order-service', 'order-service'], team: 'delivery', budgetUsd: 4.999 });
  assert.equal(created.status, 201, created.text);
  const { project } = created.body;
  assert.match(created.response.headers.get('location') ?? '', new RegExp(`/api/client-projects/${project.id}$`));
  assert.deepEqual({ name: project.name, slug: project.slug, goal: project.goal, brief: project.brief, targets: project.targets, team: project.team, budgetUsd: project.budgetUsd, files: project.files, by: project.createdBy },
    { name: 'Checkout service', slug: 'checkout-service', goal: 'Fewer abandoned carts', brief: 'Amounts are cents.\nNo floats.', targets: ['order-service'], team: 'delivery', budgetUsd: 5, files: [], by: 'op' });
  assert.deepEqual((await op('POST', '', { name: 'checkout SERVICE' })).body.error.code, 'project_name_taken');
  assert.equal((await op('POST', '', { name: 'Checkout: service' })).body.project.slug, 'checkout-service-2', 'a slug is never shared');

  await new Promise(resolve => setTimeout(resolve, 5));
  const theirs = await colleague('PATCH', `/${project.id}`, { goal: '', budgetUsd: null, updatedAt: project.updatedAt });
  assert.equal(theirs.status, 200, theirs.text);
  assert.deepEqual([theirs.body.project.goal, theirs.body.project.budgetUsd, theirs.body.project.brief, theirs.body.project.updatedBy], ['', null, 'Amounts are cents.\nNo floats.', 'colleague'], 'only the named fields change');
  const mine = await op('PATCH', `/${project.id}`, { brief: 'Mine', updatedAt: project.updatedAt });
  assert.deepEqual([mine.status, mine.body.error.code], [409, 'project_changed']);
  assert.match(mine.body.error.message, /colleague/);

  assert.equal((await op('PATCH', `/${project.id}`, { agent: 'acp/opencode' })).body.project.agent, 'acp/opencode');
  assert.equal((await op('PATCH', `/${project.id}`, { agent: '' })).body.project.agent, '');

  for (const [field, value] of [['versions', 'claude-code'], ['versions', ['Open Code']], ['versions', ['a', 'b', 'c', 'd', 'e', 'f']], ['agent', 'Open Code'], ['agent', 'a/b/c'], ['name', ' '], ['name', 'x'.repeat(81)], ['goal', 'x'.repeat(501)], ['brief', 'x'.repeat(10_001)], ['brief', 7], ['targets', ['no spaces allowed']], ['targets', 'order-service'], ['targets', Array.from({ length: 21 }, (_, index) => `r${index}`)], ['team', 'two words'], ['budgetUsd', 0], ['budgetUsd', '5']] as const) {
    const refused = await op('PATCH', `/${project.id}`, { [field]: value });
    assert.deepEqual([field, refused.status, refused.body.error.code], [field, 400, 'project_invalid']);
  }

  const listed = (await op('GET', '')).body.tenants[0];
  assert.deepEqual([listed.tenant, listed.mayEdit, listed.projects.map((entry: any) => entry.name)], ['default', true, ['Checkout service', 'Checkout: service']]);
  assert.equal((await op('DELETE', `/${project.id}`)).status, 200);
  assert.equal((await op('GET', `/${project.id}`)).status, 404);

  const audited = (app.app.store.db.prepare('SELECT tenant_id, event FROM audit_records ORDER BY seq').all() as { tenant_id: string; event: string }[]).map(row => ({ tenant: row.tenant_id, event: JSON.parse(row.event) })).filter(entry => entry.event.entity?.type === 'Client Project' && entry.event.entity.uid === project.id && entry.event.status === 'Success');
  assert.deepEqual(audited.map(entry => [entry.tenant, entry.event.activity_name, entry.event.actor.user.name]), [['default', 'Create', 'op'], ['default', 'Update', 'colleague'], ['default', 'Update', 'op'], ['default', 'Update', 'op'], ['default', 'Delete', 'op']]);
});

test('a project keeps every agent that builds its tasks once, and its revision changes with them', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { project } = (await op('POST', '', { name: 'Checkout', agent: 'claude-code' })).body;
  assert.deepEqual(project.versions, []);
  const both = (await op('PATCH', `/${project.id}`, { versions: ['acp/opencode', 'claude-code', 'acp/opencode'] })).body.project;
  assert.deepEqual([both.agent, both.versions], ['claude-code', ['acp/opencode']], 'an agent builds a task once');
  assert.deepEqual((await op('PATCH', `/${project.id}`, { agent: 'acp/opencode' })).body.project.versions, ['claude-code']);
  assert.deepEqual((await op('PATCH', `/${project.id}`, { agent: '', versions: [] })).body.project.versions, []);
});

test('a project keeps how its pull requests show their work, changes its revision with it, and refuses a proof it does not know', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const delivery = { proof: { behaviour: 'film', looks: 'pictures', bug: 'tests', other: 'none' }, choices: true };
  const { project } = (await op('POST', '', { name: 'Checkout' })).body;
  assert.equal(project.delivery, null);
  const saved = await op('PATCH', `/${project.id}`, { delivery });
  assert.deepEqual([saved.status, saved.body.project.delivery], [200, delivery], saved.text);
  assert.match((await op('GET', `/${project.id}`)).body.gives, /Choices and risks/);
  const refused = await op('PATCH', `/${project.id}`, { delivery: { ...delivery, proof: { ...delivery.proof, bug: 'song' } } });
  assert.deepEqual([refused.status, refused.body.error.code], [400, 'project_invalid']);
  assert.equal((await op('PATCH', `/${project.id}`, { delivery: null })).body.project.delivery, null);
  assert.equal((await op('GET', `/${project.id}`)).body.gives, '');
});

test('what people decided on the way goes to every agent that starts there, and only people write or remove it', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const [opCookie, viewer] = [await person(app, 'op', 'operator'), await person(app, 'watcher', 'viewer')];
  const op = call(app, opCookie);
  const { project } = (await op('POST', '', { name: 'Checkout', targets: ['order-service'], team: 'delivery' })).body;
  const before = (await request(app.url, '/api/ploeg/start-options', { cookie: opCookie })).body.projects[0].revision;
  const noted = await op('POST', `/${project.id}/notes`, { text: '  Prices always\nshow VAT. ' });
  assert.deepEqual([noted.status, noted.body.project.notes.map((note: any) => [note.text, note.by])], [201, [['Prices always show VAT.', 'op']]], noted.text);
  assert.equal((await op('POST', `/${project.id}/notes`, { text: 'Prices always show VAT.' })).body.project.notes.length, 1, 'the same words are kept once');
  assert.match((await op('GET', `/${project.id}`)).body.gives, /What people decided on the way:\n\n- Prices always show VAT\.\n\nThis section comes from the project/);
  const options = (await request(app.url, '/api/ploeg/start-options', { cookie: opCookie })).body.projects[0];
  assert.notEqual(options.revision, before, 'a start the person already had open shows the new text first');
  const started = await request(app.url, '/api/ploeg/work-items', { method: 'POST', cookie: opCookie, body: { requestId: '00000000-0000-4000-8000-000000000001', team: 'delivery', target: 'order-service', title: 'Refund once', brief: 'Refund an order once.', project: project.id, projectRevision: options.revision } });
  assert.equal(started.status, 201, started.text);
  assert.match(String(ploeg.admissions[0].description), /Refund an order once\.[\s\S]*- Prices always show VAT\./);

  for (const text of ['', ' ', 'x'.repeat(501), 5]) assert.equal((await op('POST', `/${project.id}/notes`, { text })).status, 400, String(text).slice(0, 9));
  const [note] = noted.body.project.notes;
  assert.equal((await call(app, viewer)('POST', `/${project.id}/notes`, { text: 'Mine' })).status, 403);
  assert.equal((await call(app, viewer)('DELETE', `/${project.id}/notes/${note.id}`)).status, 403);
  assert.deepEqual((await op('DELETE', `/${project.id}/notes/${note.id}`)).body.project.notes, []);
  assert.equal((await op('DELETE', `/${project.id}/notes/${note.id}`)).status, 404);
  assert.equal((await op('GET', `/${project.id}`)).body.gives, '');
  for (let index = 0; index < 50; index++) assert.equal((await op('POST', `/${project.id}/notes`, { text: `Rule ${index}` })).status, 201);
  assert.deepEqual((await op('POST', `/${project.id}/notes`, { text: 'One more' })).body.error.code, 'project_notes_full');
});

test('viewers read projects and change nothing; agents and editors cannot write what other agents follow', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const op = await person(app, 'op', 'operator');
  const viewer = await person(app, 'watcher', 'viewer');
  const { project } = (await call(app, op)('POST', '', { name: 'Checkout' })).body;
  const file = (await putFile(app, op, project.id, 'terms.md', 'Cart: a basket.')).body.project.files[0];
  const read = call(app, viewer);
  assert.equal((await read('GET', '')).body.tenants[0].mayEdit, false);
  assert.equal((await read('GET', `/${project.id}`)).body.mayEdit, false);
  for (const [method, path, body] of [['POST', '', { name: 'Mine' }], ['PATCH', `/${project.id}`, { goal: 'x' }], ['DELETE', `/${project.id}`], ['DELETE', `/${project.id}/files/${file.id}`]] as const) assert.equal((await read(method, path, body)).status, 403, `${method} ${path}`);
  assert.equal((await putFile(app, viewer, project.id, 'x.md', 'x')).status, 403);
  assert.equal((await putFile(app, viewer, project.id, 'x.md', 'x', 'references')).status, 403);
  assert.equal((await fetch(`${app.url}/api/client-projects`)).status, 401);
  for (const [method, path] of [['PUT', ''], ['PUT', `/${project.id}`], ['GET', `/${project.id}/files`], ['PATCH', `/${project.id}/files/${file.id}`]] as const) assert.equal((await fetch(`${app.url}/api/client-projects${path}`, { method, headers: { cookie: op, 'x-unfold-request': '1' } })).status, 405, `${method} ${path}`);
  assert.equal((await fetch(`${app.url}/api/client-projects/not-an-id`, { headers: { cookie: op } })).status, 404);
});

test('files go on a project within its limits, replace one another by name, and download as an attachment', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const cookie = await person(app, 'op', 'operator');
  const { project } = (await call(app, cookie)('POST', '', { name: 'Checkout' })).body;
  const put = (name: string, content: string | Uint8Array<ArrayBuffer>) => putFile(app, cookie, project.id, name, content);

  assert.equal((await put('terms (1).md', 'Cart')).status, 201);
  const replaced = await put('terms (1).md', '<script>alert(1)</script>');
  assert.deepEqual(replaced.body.project.files.map((file: any) => [file.name, file.bytes, file.addedBy]), [['terms (1).md', 25, 'op']]);
  const download = await fetch(`${app.url}/api/client-projects/${project.id}/files/${replaced.body.project.files[0].id}`, { headers: { cookie } });
  assert.deepEqual([download.status, download.headers.get('content-type'), download.headers.get('content-disposition'), await download.text()], [200, 'application/octet-stream', "attachment; filename*=UTF-8''terms%20%281%29.md", '<script>alert(1)</script>']);
  assert.match(download.headers.get('content-security-policy') ?? '', /sandbox/);

  assert.equal((await put('empty.md', new Uint8Array(0))).body.error.code, 'project_file_empty');
  assert.equal((await put('../up.md', 'x')).body.error.code, 'context_name');
  assert.deepEqual([(await put('big.bin', new Uint8Array(5 * 1024 * 1024 + 1))).body.error.code], ['project_file_too_large']);
  for (const index of [1, 2, 3]) assert.equal((await put(`large-${index}.bin`, new Uint8Array(5 * 1024 * 1024).fill(index))).status, 201);
  assert.equal((await put('large-4.bin', new Uint8Array(5 * 1024 * 1024).fill(4))).body.error.code, 'project_files_full', 'the files are at most 20 MiB together');
  for (let index = 0; index < 6; index += 1) assert.equal((await put(`note-${index}.md`, 'x')).status, 201);
  const eleventh = await put('note-6.md', 'x');
  assert.deepEqual([eleventh.status, eleventh.body.error.code], [409, 'project_files_full']);

  const gone = await call(app, cookie)('DELETE', `/${project.id}/files/${replaced.body.project.files[0].id}`);
  assert.equal(gone.body.project.files.length, 9);
  assert.equal((await call(app, cookie)('DELETE', `/${project.id}/files/${replaced.body.project.files[0].id}`)).body.error.code, 'project_file_not_found');
  assert.equal((await call(app, cookie)('DELETE', `/${project.id}`)).status, 200);
  assert.equal((app.app.store.db.prepare('SELECT count(*) AS n FROM client_project_files').get() as { n: number }).n, 0, 'removing a project removes its files');
});

test('Own work keeps its name and place, and a project gives its repositories back when it is removed, but not while a List sends it work', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { project } = (await op('POST', '', { name: 'Checkout' })).body;
  const db = app.app.store.db;
  const at = '2026-12-24T10:00:00.000Z';
  db.prepare("INSERT INTO client_projects(id,tenant,client,slug,is_default,created_at,body) VALUES('cp-000000000001','default',NULL,'own-work',1,?,?)").run(at, JSON.stringify({ id: 'cp-000000000001', tenant: 'default', slug: 'own-work', name: 'Own work', isDefault: true, createdAt: at, createdBy: 'migration' }));
  const own = await op('PATCH', '/cp-000000000001', { goal: 'Keep the lights on', updatedAt: at });
  assert.deepEqual([own.status, own.body.project.goal, own.body.project.updatedBy], [200, 'Keep the lights on', 'op'], 'a project from before this change can be edited');
  assert.equal((await op('PATCH', '/cp-000000000001', { name: 'Ours' })).body.error.code, 'project_own_work');
  assert.equal((await op('DELETE', '/cp-000000000001')).body.error.code, 'project_own_work');
  db.prepare("INSERT INTO repositories(id,tenant,key,created_at,body) VALUES('r-shop','default','forge.example.test/shop',?,?)").run(at, JSON.stringify({ id: 'r-shop', key: 'forge.example.test/shop', url: 'https://forge.example.test/shop', tenant: 'default' }));
  db.prepare("INSERT INTO repository_grants(client_project_id,repository_id,granted_at,granted_by) VALUES(?,'r-shop',?,'op')").run(project.id, at);
  db.prepare("INSERT INTO tracker_connection_sources(id,connection_id,tenant,client,client_project_id,created_at,body) VALUES('shop-list','tc-000000000001','default',NULL,?,?,?)").run(project.id, at, JSON.stringify({ id: 'shop-list', connection: 'tc-000000000001', name: 'Shop', tenant: 'default' }));
  assert.equal((await op('DELETE', `/${project.id}`)).body.error.code, 'project_in_use');
  db.prepare("DELETE FROM tracker_connection_sources WHERE id='shop-list'").run();
  assert.equal((await op('DELETE', `/${project.id}`)).status, 200);
  assert.equal((db.prepare('SELECT count(*) AS n FROM repository_grants').get() as { n: number }).n, 0);
});

test('while tenancy is enforced another Tenant cannot tell a project exists, and only its Developers and Admins change it', async t => {
  const app = await application('live', config => { config.tenancy = { enforce: true }; });
  t.after(() => app.close());
  const developer = call(app, await person(app, 'dev', 'operator', [{ kind: 'tenant', tenant: 'agency', role: 'developer' }]));
  const reader = call(app, await person(app, 'reader', 'operator', [{ kind: 'tenant', tenant: 'agency', role: 'viewer' }]));
  const outsider = call(app, await person(app, 'otto', 'admin', [{ kind: 'tenant', tenant: 'other', role: 'admin' }]));
  assert.equal((await developer('POST', '', { name: 'Site' })).status, 400, 'the default Tenant is not theirs');
  const { project } = (await developer('POST', '', { tenant: 'agency', name: 'Site' })).body;
  assert.equal((await outsider('POST', '', { tenant: 'agency', name: 'Mine' })).status, 400);
  for (const method of ['GET', 'PATCH', 'DELETE']) assert.equal((await outsider(method, `/${project.id}`, method === 'PATCH' ? { goal: 'x' } : undefined)).status, 404, method);
  assert.equal((await reader('GET', `/${project.id}`)).status, 200);
  assert.equal((await reader('PATCH', `/${project.id}`, { goal: 'x' })).status, 403);
  assert.deepEqual((await outsider('GET', '')).body.tenants.map((entry: any) => [entry.tenant, entry.projects.length]), [['other', 0]]);
});

test('the page of a project shows what waits for a person first, however much newer work there is', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'], other: ['research'] }));
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { project } = (await op('POST', '', { name: 'Checkout' })).body;
  const old = ploegDemo.items.find(entry => entry.team === 'delivery' && entry.state === 'needs_human')!;
  const newer = ploegDemo.items.filter(entry => entry.team === 'delivery' && !['needs_human', 'awaiting_review', 'stale'].includes(entry.state)).map(entry => entry.id);
  const record = (id: string, day: string) => new ClientProjects(app.app.store.db, app.config).recordWork(project.id, id, { by: 'op', at: `2026-12-${day}T10:00:00Z` });
  record(old.id, '01');
  newer.forEach(id => record(id, '20'));
  Array.from({ length: 12 }, (_, index) => record(String(9000 + index), '22'));

  const shown = (await op('GET', `/${project.id}`)).body;
  assert.deepEqual([shown.work.map((entry: any) => entry.id), shown.waitingShown, shown.started], [[old.id], true, newer.length + 13], 'the twelve newest are gone from Ploeg, and the old one that waits is still here');
});

test('Now names the projects at hand, the newest work first, and the project of what waits there', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const cookie = await person(app, 'op', 'operator');
  const made = async (name: string) => (await call(app, cookie)('POST', '', { name })).body.project.id as string;
  const quiet = await made('Quiet'), busy = await made('Busy');
  const projects = new ClientProjects(app.app.store.db, app.config);
  const waits = ploegDemo.items.find(entry => entry.team === 'delivery' && entry.state === 'needs_human')!;
  projects.recordWork(busy, waits.id, { by: 'op', at: '2099-01-01T00:00:00.000Z' });
  const now = async () => (await request(app.url, '/api/ploeg/now?refresh=1', { cookie })).body as any;

  const shown = await now();
  assert.deepEqual(shown.projects, [{ id: busy, name: 'Busy' }, { id: quiet, name: 'Quiet' }]);
  assert.deepEqual(shown.waiting.filter((row: any) => row.project).map((row: any) => [row.id, row.project]), [[waits.id, busy]]);

  Array.from({ length: 6 }, (_, index) => projects.create('default', `Newer ${index}`, {}, 'op', `2100-01-0${index + 1}T00:00:00.000Z`));
  assert.deepEqual((await now()).projects.map((project: any) => project.name), ['Newer 5', 'Newer 4', 'Newer 3', 'Newer 2', 'Newer 1', 'Newer 0', 'Busy'], 'a project where something waits is never left out');
});

test('whoever may edit a project reads who hears that its work waits, of the Teams they share', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => { ploeg.connect(config, { op: ['delivery'], sam: ['delivery'], kim: ['research'], guest: ['delivery'] }); config.notifications = notificationSettings({ ntfy: { server: 'https://ntfy.example.org' } }); });
  t.after(() => app.close());
  const [op, guest] = [call(app, await person(app, 'op', 'operator')), call(app, await person(app, 'guest', 'viewer'))];
  const [sam, kim] = [await person(app, 'sam', 'operator'), await person(app, 'kim', 'operator')];
  const follow = (cookie: string) => request(app.url, '/api/me/notifications', { method: 'PUT', cookie, body: { channels: ['ntfy'], triggers: ['question', 'needs_you'] } });
  const { project } = (await op('POST', '', { name: 'Checkout', team: 'delivery' })).body;
  const audience = async (as: typeof op) => (await as('GET', `/${project.id}`)).body.audience;
  assert.equal(await audience(op), null, 'there is no work yet');

  const waiting = ploegDemo.items.find(entry => entry.team === 'delivery' && entry.state === 'needs_human')!;
  new ClientProjects(app.app.store.db, app.config).recordWork(project.id, waiting.id, { by: 'op', at: '2026-12-01T10:00:00Z' });
  assert.equal((await follow(kim)).status, 200);
  assert.deepEqual(await audience(op), { you: false, others: [], untold: ['question', 'needs_you', 'review'], possible: true }, 'Kim cannot see the work of this Team');
  assert.equal((await follow(sam)).status, 200);
  assert.deepEqual(await audience(op), { you: false, others: ['sam'], untold: ['review'], possible: true });
  assert.equal(await audience(guest), null, 'a viewer can be a client');
});

test('work started from a project carries its text, budget and files, shows on its page, and is refused when the project changed', async t => {
  const ploeg = await fakePloeg(t, { refuseFile: 'refused.pdf' });
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'], other: ['research'] }));
  t.after(() => app.close());
  const cookie = await person(app, 'op', 'operator');
  const op = call(app, cookie);
  const { project } = (await op('POST', '', { name: 'Checkout', brief: 'Amounts are cents.', targets: ['order-service', 'not-registered'], team: 'delivery', budgetUsd: 3 })).body;
  await putFile(app, cookie, project.id, 'terms.md', 'Cart: a basket.');
  await putFile(app, cookie, project.id, 'refused.pdf', 'x');
  const reference = await putFile(app, cookie, project.id, 'private.pdf', 'on request', 'references');
  assert.equal(reference.status, 201);
  const stored = reference.body.project.files.find((file: any) => file.name === 'private.pdf');
  assert.equal(stored.onDemand, true);
  assert.equal((await putFile(app, cookie, project.id, 'private.pdf', 'replace')).status, 409);
  assert.equal((await putFile(app, cookie, project.id, 'terms.md', 'replace', 'references')).status, 409);
  assert.equal(await (await fetch(`${app.url}/api/client-projects/${project.id}/files/${stored.id}`, { headers: { cookie } })).text(), 'on request');
  const offered = async () => (await request(app.url, '/api/ploeg/start-options', { cookie })).body.projects;
  const [offer] = await offered();
  assert.deepEqual({ ...offer, revision: undefined }, { id: project.id, name: 'Checkout', gives: projectText({ name: 'Checkout', brief: 'Amounts are cents.' }), team: 'delivery', agent: '', versions: [], targets: ['order-service'], budgetUsd: 3, files: [{ name: 'refused.pdf', bytes: 1 }, { name: 'terms.md', bytes: 15 }], revision: undefined, standing: {}, trying: {}, permission: null });
  const start = (fields: object) => request(app.url, '/api/ploeg/work-items', { method: 'POST', cookie, body: { team: 'delivery', target: 'order-service', title: 'Round half up', brief: 'Make totals round half up.', requestId: 'unfold-start-test-1', project: project.id, projectRevision: offer.revision, ...fields } });

  assert.deepEqual([(await start({ target: 'checkout' })).body.error.code, (await start({ project: 'cp-ffffffffffff' })).body.error.code, (await start({ projectRevision: 'older' })).body.error.code, (await start({ projectRevision: undefined })).body.error.code], ['project_target', 'project_not_found', 'project_changed', 'project_changed']);
  assert.equal(ploeg.admissions.length, 0, 'a refused start reaches Ploeg');

  const started = await start({});
  assert.equal(started.status, 201, started.text);
  assert.deepEqual(ploeg.admissions, [{ requestId: 'unfold-start-test-1', team: 'delivery', target: 'order-service', title: 'Round half up', description: `Make totals round half up.\n\n${offer.gives}`, budgetUsd: 3 }]);
  assert.deepEqual(ploeg.files, [{ item: '109', name: 'terms.md', note: 'From the project Checkout in Unfold.', content: 'Cart: a basket.' }]);
  assert.deepEqual(started.body.projectFiles.stored, [{ name: 'terms.md', addedAt: '2026-12-24T10:00:01Z' }]);
  assert.deepEqual(started.body.projectFiles.failed.map((file: any) => file.name), ['refused.pdf'], 'a file Ploeg refuses never undoes the start');
  assert.ok(started.body.projectFiles.failed[0].message);

  const shown = (await op('GET', `/${project.id}`)).body;
  assert.deepEqual([shown.started, shown.work.map((entry: any) => [entry.id, entry.team, entry.repository, entry.startedBy]), shown.workError], [1, [['109', 'delivery', 'example/order-service', 'op']], '']);
  assert.equal(shown.gives, offer.gives);
  const other = (await call(app, await person(app, 'other', 'operator'))('GET', `/${project.id}`)).body;
  assert.deepEqual([other.started, other.work], [1, []], 'work of a Team they are not in is left out');

  await op('PATCH', `/${project.id}`, { brief: 'Amounts are whole cents.' });
  assert.equal((await start({ requestId: 'unfold-start-test-2' })).body.error.code, 'project_changed');
  assert.notEqual((await offered())[0].revision, offer.revision);
});

test('a project budget above what Ploeg allows names the project, and work without a project still goes as before', async t => {
  const ploeg = await fakePloeg(t, { budgetLimit: 10 });
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const cookie = await person(app, 'op', 'operator');
  const { project } = (await call(app, cookie)('POST', '', { name: 'Checkout', budgetUsd: 50 })).body;
  const [offer] = (await request(app.url, '/api/ploeg/start-options', { cookie })).body.projects;
  assert.deepEqual([offer.gives, offer.targets], ['', ['order-service', 'checkout']], 'a project that names no repository leaves them all');
  const body = { team: 'delivery', target: 'order-service', title: 'Round half up', brief: 'Make totals round half up.' };
  const refused = await request(app.url, '/api/ploeg/work-items', { method: 'POST', cookie, body: { ...body, project: project.id, projectRevision: offer.revision } });
  assert.deepEqual([refused.status, refused.body.error.code], [400, 'budget_above_limit']);
  assert.match(refused.body.error.message, /Checkout, \$50/);
  assert.equal((await call(app, cookie)('GET', `/${project.id}`)).body.started, 0);
  const plain = await request(app.url, '/api/ploeg/work-items', { method: 'POST', cookie, body });
  assert.deepEqual([plain.status, plain.body.projectFiles, ploeg.admissions[0].description, ploeg.admissions[0].budgetUsd], [201, undefined, 'Make totals round half up.', undefined]);
});

test('the demo comes with one labelled example project and keeps what a person changes in it', async t => {
  const app = await application('demo');
  t.after(() => app.close());
  const projects = async () => (await request(app.url, '/api/client-projects')).body.tenants[0].projects;
  const [example, ...rest] = await projects();
  assert.deepEqual([example.name, example.createdBy, example.files.map((file: any) => file.name), rest.length], ['Order service (example)', 'Unfold demo', ['terms.md'], 0]);
  assert.match(example.brief, /illustrative/);
  await request(app.url, `/api/client-projects/${example.id}`, { method: 'PATCH', body: { name: 'Mine' } });
  await app.restart();
  assert.deepEqual((await projects()).map((entry: any) => entry.name), ['Mine']);
});

test('an update on a project is for whoever sees the project, over a period of at most a month', async t => {
  const fake = await fakePloeg(t);
  const app = await application('live', config => fake.connect(config, { op: ['bronze'], outsider: [] }));
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { id } = (await op('POST', '', { name: 'Checkout' })).body.project;
  const told = await op('GET', `/${id}/update`);
  assert.equal(told.status, 200);
  assert.deepEqual([told.body.name, told.body.days, told.body.done, told.body.truncated, told.body.unread], ['Checkout', 7, [], false, 0]);
  for (const days of ['0', '32', '1.5', 'week']) assert.equal((await op('GET', `/${id}/update?days=${days}`)).body.error.code, 'project_update_days', days);
  assert.equal((await op('POST', `/${id}/update`, {})).status, 405);
  assert.equal((await op('GET', '/cp-ffffffffffff/update')).status, 404);
});

test('only an administrator can pick up configured interactive Lists without assigning a Team', async t => {
  const app = await application('live', config => {
    config.repositories = ['editor', 'server', 'fixture', 'other'].map(id => ({
      id, name: id, description: '', url: 'https://example.invalid/tools/code', baseBranch: 'main',
    }));
    config.taskSources = config.repositories.map(({ id }, index) => ({
      id, repositoryId: id, project: String(index + 1), name: id + ' tasks', provider: 'clickup', baseUrl: 'https://api.clickup.com/api/v2',
      executionOwner: id === 'fixture' ? 'ploeg' : 'interactive', ...(id === 'other' ? { connection: 'private' } : {}),
    }));
  });
  t.after(() => app.close());
  const admin = call(app, await person(app, 'admin-projects', 'admin'));
  const viewer = call(app, await person(app, 'read-projects', 'viewer'));
  const suggested = async (ask: ReturnType<typeof call>) => (await ask('GET', '')).body.tenants[0].suggested;
  assert.equal(await suggested(viewer), undefined);
  const choices = await suggested(admin);
  assert.deepEqual(choices, [{ name: 'editor', targets: ['editor'], lists: ['editor tasks'] }, { name: 'server', targets: ['server'], lists: ['server tasks'] }]);
  const { name, targets } = choices[0];
  const made = await admin('POST', '', { name, targets });
  assert.equal(made.status, 201);
  assert.equal(made.body.project.team, '');
  assert.deepEqual(made.body.project.targets, ['editor']);
  assert.deepEqual(await suggested(admin), [choices[1]]);
  assert.equal((await admin('POST', '', { name, targets })).status, 409);
});

test('the configured project offer stays inside a Tenant even for an administrator of another Tenant', async t => {
  const app = await application('live', config => {
    config.tenancy = { enforce: true };
    config.repositories = [{ id: 'editor', name: 'Editor', description: '', url: 'https://example.invalid/tools/editor', baseBranch: 'main', tenant: 'tools' }];
    config.taskSources = [{ id: 'bugs', name: 'Issues', repositoryId: 'editor', project: '1', provider: 'clickup', baseUrl: 'https://api.clickup.com/api/v2', executionOwner: 'interactive', tenant: 'tools' }];
  });
  t.after(() => app.close());
  const projects = async (id: string, tenant: string, role: 'viewer' | 'admin') => {
    const ask = call(app, await person(app, id, 'admin', [{ kind: 'tenant', tenant, role }]));
    return (await ask('GET', '')).body.tenants[0];
  };
  assert.equal((await projects('outsider', 'other', 'admin')).suggested, undefined);
  assert.equal((await projects('reader', 'tools', 'viewer')).suggested, undefined);
  assert.deepEqual((await projects('owner', 'tools', 'admin')).suggested, [{ name: 'Editor', targets: ['editor'], lists: ['Issues'] }]);
});
