import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { startPermissionText } from '../public/core/start-permission.js';
import { actionContext, type ActionContext } from '../src/action-records.ts';
import type { StartProject } from '../src/client-projects.ts';
import type { ClientProject } from '../src/integration-store.ts';
import { PloegError, type PloegAdmission, type PloegTeam } from '../src/ploeg.ts';
import { StartPermissionDesk, StartPermissions, permissionConfirmation, startPermissionRoute } from '../src/start-permissions.ts';
import { StartWork } from '../src/start-work.ts';
import { TaskError } from '../src/task-providers/shared.ts';
import type { User } from '../src/types.ts';

const checkout = 'cp-00000000000a';
const robin = { id: 'robin', name: 'Robin', role: 'operator' } as User;
const kim = { id: 'kim', name: 'Kim', role: 'operator' } as User;
const sam = { id: 'sam', name: 'Sam', role: 'admin' } as User;
const limits = { perDay: 2, budgetUsd: 2, until: '2027-01-24' };
const agreed = (fields: object = {}) => ({ ...limits, statement: startPermissionText({ project: 'Checkout', team: 'delivery', repositories: ['example/order-service'], ...limits }), ...fields });
const words = { team: 'delivery', target: 'order-service', title: 'Round half up', brief: 'Make totals round half up.', project: checkout, projectRevision: 'r1' };
const code = (expected: string) => (error: unknown) => { assert.equal((error as TaskError).code, expected, String(error)); return true; };

function desk(settings: Partial<ClientProject> = {}, startable: Partial<StartProject> = {}, team: Partial<PloegTeam> = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE start_permissions (client_project_id TEXT NOT NULL, user_id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (client_project_id, user_id))');
  const time = { now: Date.parse('2026-12-25T10:00:00Z') };
  const clock = () => time.now;
  const stored: ClientProject = { id: checkout, tenant: 'default', slug: 'checkout', name: 'Checkout', isDefault: false, createdAt: '', createdBy: '', targets: ['order-service', 'checkout'], team: 'delivery', budgetUsd: 3, ...settings };
  const admitted: PloegAdmission[] = [];
  const ploeg = { refuse: undefined as PloegError | undefined };
  const permissions = new StartPermissions(db, clock);
  const start = new StartWork({
    ploeg: {
      isDemo: false,
      runsOnComputers: () => false,
      teams: async () => [{ id: 'delivery', paused: false, queueDepth: 0, roles: [], assignees: [], pinnedScopes: [], ...team }],
      connections: async () => ({ demo: false, supported: true, checkedAt: null, eventWindowDays: 30, repositories: ['order-service', 'other'].map(key => ({ key, label: key, forge: 'forgejo', owner: 'example', repo: key, baseBranch: 'main', readiness: 'ready' as const, reason: '', lastForgeEventAt: null, boards: [] })), boards: [], unrouted: [], fetchedAt: '' }) as never,
      admitWorkItem: async (_user, admission) => {
        admitted.push(admission);
        if (ploeg.refuse) throw ploeg.refuse;
        return { id: '109', team: admission.team, state: 'queued', shiftId: null, budgetUsd: admission.budgetUsd ?? 0, poolUsd: null, created: true, replayed: false };
      },
    },
    tenants: { reachesWorkItem: () => true },
    projects: { startable: () => [{ id: checkout, name: 'Checkout', gives: '', team: 'delivery', agent: '', versions: [], targets: ['order-service'], budgetUsd: stored.budgetUsd ?? null, files: [], revision: 'r1', ...startable }], started: async () => ({ stored: [], failed: [] }) },
    agents: { startable: () => [], choices: () => [] }, placements: { standing: () => ({}), trying: () => [] },
    registered: async () => [],
    permissions,
    prepared: { started: () => undefined },
  });
  const projects = { held: () => stored, editableProject: () => stored };
  const service = new StartPermissionDesk({ permissions, projects, options: user => start.options(user), clock });
  const asClient = (input: object, user = robin, fields: Partial<ActionContext> = {}) => {
    const context: ActionContext = { via: 'mcp:Claude 1.0', confirmation: null, scope: 'mcp', ...fields };
    return actionContext.run(context, async () => ({ started: await start.start(user, { ...words, ...input }), confirmation: context.confirmation }));
  };
  const given = async (user = robin, fields: object = {}) => { const shown = await service.give(user, checkout, agreed(fields)); return shown.find(entry => entry.mine)!; };
  return { permissions, start, service, admitted, ploeg, time, stored, asClient, given };
}

test('a person allows exactly the text they read, and changing it replaces it without a fresh count', async () => {
  const { service, given, asClient } = desk();
  assert.deepEqual(await service.offer(robin, checkout), { offer: { project: 'Checkout', team: 'delivery', repositories: ['example/order-service'], budgetUsd: 3 }, message: '' });
  const first = await given();
  assert.deepEqual([first.person, first.mine, first.mayEnd, first.repositories, first.startedToday], ['Robin', true, true, ['example/order-service'], 0]);
  assert.match(first.statement, /^AI clients I connect to Unfold, such as Claude, may start work for me in the project Checkout without asking me each time, up to and including 2027-01-24 \(UTC\)\. They start at most 2 jobs a day, each for at most \$2\.00 for one attempt: \$4\.00 a day when every job needs one attempt\. The work goes to Team delivery, in example\/order-service\./);
  await asClient({ permission: first.id });
  const statement = startPermissionText({ project: 'Checkout', team: 'delivery', repositories: ['example/order-service'], ...limits, perDay: 5 });
  const [second] = await service.give(robin, checkout, agreed({ perDay: 5, statement }));
  assert.notEqual(second.id, first.id);
  assert.equal(second.startedToday, 1);
  await assert.rejects(service.give(robin, checkout, agreed({ perDay: 5 })), code('start_permission_changed'), 'a text for other limits is not what is stored');
  await assert.rejects(service.give(robin, checkout, agreed({ statement: undefined })), code('start_permission_changed'));
  const inDutch = startPermissionText({ project: 'Checkout', team: 'delivery', repositories: ['example/order-service'], ...limits }, 'nl');
  assert.match(inDutch, /^AI-programma’s die ik aan Unfold koppel, .* Ze starten hoogstens 2 opdrachten per dag, /);
  assert.equal((await service.give(robin, checkout, agreed({ statement: inDutch })))[0].statement, inDutch, 'a person agrees in the language they read, and Unfold keeps those words');
});

test('limits outside what Unfold allows are refused, and so is a project that leaves open where work may start', async () => {
  const { service } = desk();
  for (const wrong of [{ perDay: 0 }, { perDay: 21 }, { perDay: 1.5 }, { perDay: '2' }, { budgetUsd: 0 }, { budgetUsd: Number.NaN }, { until: '2026-12-24' }, { until: '2027-03-26' }, { until: 'forever' }]) await assert.rejects(service.give(robin, checkout, agreed(wrong)), code('start_permission_invalid'), JSON.stringify(wrong));
  const messages = [
    [desk({ targets: undefined }), /^Add a repository to this project first/],
    [desk({}, { targets: [] }), /^No repository of this project is ready/],
    [desk({ team: undefined }), /^Choose a Team for this project first/],
    [desk({ team: 'silver' }), /^You are not in Team silver/],
  ] as const;
  for (const [{ service: closed }, message] of messages) {
    assert.match((await closed.offer(robin, checkout)).message, message);
    await assert.rejects(closed.give(robin, checkout, agreed()), code('start_permission_unavailable'));
  }
});

test('a start under a permission rests on what the person agreed to, and spends at most the lower of the two budgets', async () => {
  const { given, permissions, asClient, admitted } = desk();
  const { id, statement } = await given();
  const { confirmation } = await asClient({ permission: id, requestId: 'chosen-by-the-client' });
  assert.equal(confirmation, `${id}:${createHash('sha256').update(statement).digest('hex')}`);
  assert.equal(confirmation, permissionConfirmation(permissions.held(checkout, 'robin')!));
  assert.equal(admitted[0].budgetUsd, 2, 'the project allows 3, the person 2');
  assert.match(admitted[0].requestId, /^round-half-up-[0-9a-f]{8}$/, 'the client does not choose the request, and the branch opens with the words of the title');
  const lower = desk({ budgetUsd: 1 });
  await lower.asClient({ permission: (await lower.given()).id });
  assert.equal(lower.admitted[0].budgetUsd, 1);
});

test('the same words start once a day, and a permission stops at its count until the next UTC day', async () => {
  const { given, asClient, admitted, permissions, time } = desk();
  const { id } = await given();
  await asClient({ permission: id });
  await asClient({ permission: id });
  assert.equal(admitted[0].requestId, admitted[1].requestId, 'Ploeg answers a repeat with the Work Item it has');
  assert.equal(permissions.standing(checkout, 'robin')!.leftToday, 1);
  await asClient({ permission: id, title: 'Round half down' });
  await assert.rejects(asClient({ permission: id, title: 'A third' }), code('start_permission_used_up'));
  await asClient({ permission: id });
  assert.equal(admitted.length, 4, 'repeating an earlier start still answers');
  time.now += 86_400_000;
  assert.equal(permissions.standing(checkout, 'robin')!.leftToday, 2);
  await asClient({ permission: id });
  assert.notEqual(admitted[4].requestId, admitted[0].requestId, 'the next day it is new work');
});

test('every version of a task counts as one job, and a start with more versions than are left starts none', async () => {
  const roles = [{ id: 'implementer', queueDepth: 0, agents: ['openhands', 'claude-code', 'acp/opencode'].map(key => ({ key, standard: key === 'openhands', qualified: true })) }];
  const { given, asClient, admitted, permissions, ploeg } = desk({}, {}, { roles, maxVersions: 6 });
  const { id } = await given();
  await assert.rejects(asClient({ permission: id, versions: ['claude-code', 'acp/opencode'] }), code('start_permission_used_up'));
  assert.deepEqual([admitted.length, permissions.standing(checkout, 'robin')!.leftToday], [0, 2]);
  await asClient({ permission: id, versions: ['claude-code'] });
  await asClient({ permission: id, versions: ['claude-code'] });
  assert.deepEqual([admitted.length, new Set(admitted.map(entry => entry.requestId)).size, permissions.standing(checkout, 'robin')!.leftToday], [4, 2, 0]);
  const refused = desk({}, {}, { roles, maxVersions: 6 });
  refused.ploeg.refuse = new PloegError(400, 'budget_above_limit', 'Too much.');
  await assert.rejects(refused.asClient({ permission: (await refused.given()).id, versions: ['claude-code'] }), code('budget_above_limit'));
  assert.equal(refused.permissions.standing(checkout, 'robin')!.leftToday, 2);
  assert.equal(ploeg.refuse, undefined);
});

test('a start Ploeg refuses is given back, and one whose outcome is unknown is not', async () => {
  const { given, asClient, ploeg, permissions } = desk();
  const { id } = await given();
  ploeg.refuse = new PloegError(400, 'budget_above_limit', 'Too much.');
  await assert.rejects(asClient({ permission: id }), code('budget_above_limit'));
  assert.equal(permissions.standing(checkout, 'robin')!.leftToday, 2);
  ploeg.refuse = new PloegError(502, 'ploeg_unavailable', 'Ploeg did not answer.');
  await assert.rejects(asClient({ permission: id }), code('ploeg_unavailable'));
  assert.equal(permissions.standing(checkout, 'robin')!.leftToday, 1);
  ploeg.refuse = undefined;
  await asClient({ permission: id });
  assert.equal(permissions.standing(checkout, 'robin')!.leftToday, 1, 'trying the same start again takes no other place');
});

test('a permission counts only for the person who gave it, from an AI client, in its project, Team and repositories, until its last day', async () => {
  const { given, asClient, admitted, start, time, stored } = desk();
  const { id } = await given();
  await assert.rejects(asClient({ permission: id }, kim), code('confirmation_required'));
  await assert.rejects(asClient({ permission: id }, robin, { scope: 'editor' }), code('confirmation_required'), 'an editor credential on a machine is not covered');
  await assert.rejects(asClient({ permission: 'sp-000000000000' }), code('confirmation_required'));
  await assert.rejects(asClient({}), code('confirmation_required'));
  await assert.rejects(asClient({ permission: id, project: undefined }), code('confirmation_required'));
  await assert.rejects(asClient({ permission: id, target: 'other' }), code('project_target'));
  await assert.rejects(asClient({ permission: id, team: 'silver' }), code('start_permission_outside'));
  await assert.rejects(asClient({ permission: id, projectRevision: 'r0' }), code('project_changed'));
  await assert.rejects(asClient({ permission: id }, { ...robin, role: 'viewer' } as User), code('forbidden'), 'a person who may not start work any more cannot let a client do it');
  assert.equal(admitted.length, 0);
  assert.equal(stored.team, 'delivery');
  const reads = async (user: User) => (await start.options(user)).projects[0].permission;
  assert.deepEqual(await reads(robin), { id, team: 'delivery', targets: ['order-service'], perDay: 2, leftToday: 2, budgetUsd: 2, until: '2027-01-24' });
  assert.equal(await reads(kim), null);
  time.now = Date.parse('2027-01-24T23:59:59Z');
  await asClient({ permission: id });
  time.now += 1000;
  await assert.rejects(asClient({ permission: id }), code('confirmation_required'));
});

test('everyone who reads the project sees who allowed what; the person or an administrator ends it', async () => {
  const { service, given } = desk();
  const { id } = await given();
  await given(kim);
  assert.deepEqual(service.shown(kim, checkout).map(entry => [entry.person, entry.mine, entry.mayEnd]), [['Kim', true, true], ['Robin', false, false]]);
  assert.throws(() => service.end(kim, checkout, id), code('forbidden'));
  assert.deepEqual(service.end(sam, checkout, id).map(entry => entry.person), ['Kim']);
  assert.throws(() => service.end(robin, checkout, id), code('start_permission_not_found'));
  const route = (method: string, path: string) => startPermissionRoute(service, { method, path: `/api/client-projects/${checkout}/${path}`, user: kim, body: async () => ({}) });
  assert.equal(await route('GET', 'files'), undefined);
  await assert.rejects(route('PUT', 'start-permissions'), code('method'));
  await assert.rejects(route('GET', 'start-permissions/sp-000000000000'), code('method'));
});
