import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { startSpend } from '../src/hand-off-spend.ts';
import { buildersSay, listedProjects, startChoice, startExtras, type StartRequest } from '../src/mcp-start-work.ts';
import { openStartedId, openTaskId, sealStartedId, sealTaskId, taskKeyRing } from '../src/mcp-tasks.ts';
import { createMcpServer } from '../src/mcp.ts';
import { startPlan } from '../src/start-plan.ts';
import type { OfferedProject, StartOptions } from '../src/start-work.ts';

type Json = Record<string, any>;
const base = 'https://unfold.example.test';
const cap = { usd: 20, period: 'day' as const, periodEnd: '2026-12-26T00:00:00Z', remainingUsd: 12.5 };
const project = (fields: Partial<OfferedProject> = {}): OfferedProject => ({ id: 'cp-00000000000a', name: 'Checkout', gives: '## Project: Checkout\n\nAmounts are cents.', team: 'delivery', agent: '', versions: [], targets: ['order-service'], budgetUsd: 3, files: [{ name: 'terms.md', bytes: 15 }], revision: 'r1', standing: {}, trying: {}, ...fields });
const offered = (fields: Partial<StartOptions> = {}): StartOptions => ({
  demo: false, message: '',
  teams: [{ id: 'delivery', roles: ['implementer'], spendCap: cap }, { id: 'research', roles: ['implementer'], spendCap: null }],
  targets: [{ key: 'order-service', repository: 'example/order-service', baseBranch: 'main' }, { key: 'checkout', repository: 'example/checkout', baseBranch: 'main' }],
  projects: [project(), project({ id: 'cp-00000000000b', name: 'Shop', team: '', targets: ['order-service', 'checkout'], budgetUsd: null, gives: '', files: [] })],
  agents: [], standing: {}, trying: {},
  ...fields,
});
const asks = (fields: Partial<StartRequest> = {}): StartRequest => ({ project: '', repository: '', team: '', agents: [], ...fields });
const agents = { own: ['OpenHands'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [{ role: 'reviewer', name: 'OpenHands' }] }, { key: 'acp/opencode', name: 'OpenCode', keeps: [] }], most: 3 };
const choosing = (fields: Partial<StartOptions> = {}): StartOptions => { const options = offered(fields); return { ...options, teams: [{ ...options.teams[0], agents }, options.teams[1]] }; };

test('a start fills in what a project leaves no choice about, and names the choices where it does', () => {
  const picked = (options: StartOptions, request: StartRequest) => { const choice = startChoice(options, request); return typeof choice === 'string' ? choice : [choice.project?.id ?? null, choice.target.key, choice.team.id]; };
  assert.deepEqual(picked(offered(), asks({ project: 'checkout' })), ['cp-00000000000a', 'order-service', 'delivery'], 'a project is found by its name, whatever the case');
  assert.deepEqual(picked(offered(), asks({ project: 'cp-00000000000b', repository: 'Example/Checkout', team: 'Research' })), ['cp-00000000000b', 'checkout', 'research']);
  assert.deepEqual(picked(offered(), asks({ repository: 'order-service', team: 'research' })), [null, 'order-service', 'research'], 'work can belong to no project');
  assert.equal(picked(offered(), asks({ project: 'Payments' })), 'There is no project Payments you can start work in. Choose one of: Checkout, Shop.');
  assert.equal(picked(offered(), asks({ project: 'Shop', team: 'delivery' })), 'Shop has more than one repository. Name one of: example/order-service, example/checkout.');
  assert.equal(picked(offered(), asks({ project: 'Checkout', repository: 'example/checkout' })), 'example/checkout is not a ready repository of Checkout. Name one of: example/order-service.');
  assert.equal(picked(offered(), asks({ project: 'Shop', repository: 'checkout' })), 'You have more than one Team. Name one of: delivery, research.');
  assert.equal(picked(offered(), asks({ project: 'Checkout', team: 'silver' })), 'Team silver is not one of yours. Name one of: delivery, research.');
  assert.equal(picked(offered({ projects: [project({ targets: [] })] }), asks({ project: 'Checkout' })), 'No repository of Checkout is ready for agents. Its page in Unfold shows what each one still needs.');
  assert.equal(picked(offered({ projects: [project(), project({ id: 'cp-00000000000c' })] }), asks({ project: 'Checkout' })), 'More than one project is called Checkout. Name one by its id: cp-00000000000a, cp-00000000000c.');
  assert.equal(picked(offered({ message: 'You have no Team to start work with. An administrator gives you one.' }), asks()), 'You have no Team to start work with. An administrator gives you one.');
});

test('a start names an agent the way people do, and leaves it to the Team when it is the Team\'s own', () => {
  const picked = (agent: string, options = choosing(), project = 'Checkout') => { const choice = startChoice(options, asks({ project, repository: 'order-service', agents: agent ? [agent] : [] })); return typeof choice === 'string' ? choice : choice.agent?.key ?? null; };
  assert.deepEqual(['claude code', 'claude-code', 'acp/opencode', 'openhands', ''].map(agent => picked(agent)), ['claude-code', 'claude-code', 'acp/opencode', null, null]);
  const preset = choosing({ projects: [project({ agent: 'claude-code' })] });
  assert.deepEqual([picked('', preset), picked('openhands', preset)], ['claude-code', null], 'a project names the agent unless the person does');
  assert.equal(picked('Codex'), "Team delivery does not offer the agent Codex. Name one of: Claude Code, OpenCode, or leave it out for the Team's own (OpenHands).");
  assert.equal(picked('Claude Code', offered()), "Team delivery leaves no choice of agent, so leave agents out to start with the Team's own.");
});

test('several agents build the same task: those the person names, or else those of the project', () => {
  const picked = (names: string[], options = choosing()) => { const choice = startChoice(options, asks({ project: 'Checkout', agents: names })); return typeof choice === 'string' ? choice : [choice.agent?.key ?? '', ...choice.versions.map(({ key }) => key)]; };
  assert.deepEqual(picked(['Claude Code', 'openhands', 'claude-code', 'OpenCode']), ['', 'claude-code', 'acp/opencode'], 'the Team\'s own goes first, because only the first version can be its');
  const preset = choosing({ projects: [project({ agent: 'claude-code', versions: ['acp/opencode', 'acp/gone'] })] });
  assert.deepEqual([picked([], preset), picked(['openhands'], preset)], [['claude-code', 'acp/opencode'], ['']]);
  const older = choosing(); older.teams[0] = { ...older.teams[0], agents: { ...agents, most: 1 } };
  assert.equal(picked(['Claude Code', 'OpenCode'], older), 'This Ploeg lets one agent build a task. Name one.');
  assert.match(picked(['Claude Code', 'Codex']) as string, /^Team delivery does not offer the agent Codex\./);
  const choice = startChoice(choosing(), asks({ project: 'Checkout', agents: ['openhands', 'Claude Code'] }));
  assert.deepEqual(typeof choice === 'string' ? choice : buildersSay(choice), { by: ', built by OpenHands and Claude Code', kept: ' The reviewer keeps OpenHands.', cost: ' 2 harnesses build this, each in a pull request of its own. That costs at most 2 × $3.00 = $6.00 for one attempt.' });
});

test('an agent that stands on a step does it, unless the person names who builds', () => {
  const steps = [{ role: 'implementer', name: 'Build', writes: true }, { role: 'reviewer', name: 'Review', writes: false }].map(step => ({ ...step, harness: 'openhands', model: 'glm', harnesses: [], models: [] }));
  const made = [{ id: 'ag-1', name: 'House builder' }, { id: 'ag-2', name: 'Careful reviewer' }].map(agent => ({ ...agent, version: 1, harness: 'openhands', model: '', targets: ['order-service'] }));
  const standing = { delivery: [{ role: 'implementer', agent: 'ag-1', version: 1 }, { role: 'reviewer', agent: 'ag-2', version: 1 }] };
  const options = choosing({ agents: made, projects: [project({ agent: 'claude-code', standing })] });
  options.teams[0] = { ...options.teams[0], steps };
  const said = (names: string[]) => { const choice = startChoice(options, asks({ project: 'Checkout', agents: names })); return typeof choice === 'string' ? choice : [choice.agent?.key ?? '', buildersSay(choice).kept]; };
  assert.deepEqual(said([]), ['', ' House builder does Build. Careful reviewer does Review.']);
  assert.deepEqual(said(['Claude Code']), ['claude-code', ' Careful reviewer does Review.'], 'the harness somebody names goes before the agent that builds');
  assert.deepEqual(said(['Claude Code', 'OpenCode']), ['claude-code', ' Careful reviewer does Review.']);
});

test('the confirmation says what the agents get besides the brief, and what bounds the money', () => {
  assert.equal(startExtras(project()), ' The agents also get what the project tells every agent and its files (terms.md).');
  assert.equal(startExtras(project({ files: [] })), ' The agents also get what the project tells every agent.');
  assert.equal(startExtras(null), '');
  assert.equal(startSpend('delivery', cap, 3, false), "Its Runs spend from Team delivery's budget, at most $3.00 for one attempt, as the project sets. Ploeg starts no Run for Team delivery that would take its spend this day (UTC) over $20.00, and $12.50 of that is left until 2026-12-26 00:00 UTC.");
  assert.equal(startSpend('delivery', null, 3, false), "Its Runs spend from Team delivery's budget, at most $3.00 for one attempt, as the project sets.");
  assert.match(startSpend('delivery', undefined, null, false), /The spend limit for Team delivery is not known until Ploeg picks this up\.$/);
  assert.match(startSpend('delivery', cap, 3, true), /illustrative demo/);
});

test('a start on the person\'s own computer says what runs there and what stays on the cluster', async () => {
  const choice = startChoice(choosing(), asks({ project: 'Checkout' }));
  assert(typeof choice !== 'string');
  const { message, perform } = startPlan({ ...choice, runsOn: 'own-computer' }, 'Round half up', 'Totals round half up.', false);
  assert.match(message, /^Start "Round half up" in example\/order-service with Team delivery, for the project Checkout\? The step that changes code runs on your own computer, where the agent works in closed containers\. The other steps run on the cluster\./);
  const sent: Json[] = [];
  const { said } = await perform(async (_path, body) => { sent.push(body); return { workItem: { id: '109', state: 'queued' } }; }, { requestId: 'r-1' });
  assert.equal(sent[0]!.runsOn, 'own-computer');
  assert.equal(said, 'Started Work Item 109 "Round half up" in example/order-service with Team delivery; it is queued.');
  const { message: onCluster, perform: start } = startPlan(choice, 'Round half up', 'Totals round half up.', false);
  assert.doesNotMatch(onCluster, /your own computer/);
  await start(async (_path, body) => { sent.push(body); return { workItem: { id: '110', state: 'queued' } }; }, { requestId: 'r-2' });
  assert.equal('runsOn' in sent[1]!, false);
});

test('projects are listed with their repositories by name, and a long brief is cut', () => {
  const [first, second] = listedProjects(offered({ projects: [project({ gives: 'x'.repeat(2001) }), project({ targets: ['gone'] })] }));
  assert.deepEqual({ ...first, gives: first.gives.length }, { id: 'cp-00000000000a', name: 'Checkout', repositories: ['example/order-service'], team: 'delivery', agents: [], buildWith: [], mostAgents: 1, budgetUsd: 3, files: ['terms.md'], gives: 2001, withoutAsking: null });
  assert.deepEqual(listedProjects(choosing()).map(entry => entry.agents), [['Claude Code', 'OpenCode'], []], 'a project without a Team leaves the Team open, and so the agents');
  assert.deepEqual(second.repositories, ['gone']);
});

test('a started-work task id opens only for the person it was made for, and never as a hand-off', () => {
  const values = new Map<string, unknown>();
  const ring = taskKeyRing({ getSecret: <T>(id: string) => values.get(id) as T | undefined, setSecret: (id, value) => { values.set(id, value); } }, Date.parse('2026-12-25T10:00:00Z'));
  const ref = { workItemId: '109', startedAt: 1_798_192_800 };
  const id = sealStartedId(ring, ref, 'op-1');
  assert.match(id, /^[A-Za-z0-9_-]{40}$/);
  assert.deepEqual(openStartedId(ring, id, 'op-1'), ref);
  assert.equal(openStartedId(ring, id, 'op-2'), undefined);
  assert.equal(openStartedId(ring, `${id.slice(0, 5)}B${id.slice(6)}`, 'op-1'), undefined, 'another Work Item id breaks the signature');
  assert.equal(openTaskId(ring, id, 'op-1', () => 'acme'), undefined);
  const handedOff = sealTaskId(ring, { source: 'board', task: '1505', team: 'silver', baseline: 7n, handedAt: 1_798_192_800 }, 'op-1', 'acme')!;
  assert.equal(openStartedId(ring, handedOff, 'op-1'), undefined);
  assert.equal(openStartedId(ring, 7, 'op-1'), undefined);
});

function served(options: StartOptions, refuse?: { status: number; code: string; message: string }, { elicits = true, started = '' } = {}) {
  const left: Json[] = [];
  const posted: { body: Json; confirmation: string | undefined }[] = [];
  const send = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/api/ploeg/start-options') return send(200, options);
    if (pathname === '/api/prepared-starts') { left.push(JSON.parse(String(init!.body))); return send(201, { start: { id: 'ps-00000000000a', workItemId: started } }); }
    if (pathname === '/api/bootstrap') return send(200, { mode: 'live', user: { role: 'operator' } });
    if (pathname !== '/api/ploeg/work-items' || init?.method !== 'POST') return send(404, { error: { code: 'not_found', message: 'No such thing.' } });
    if (refuse) return send(refuse.status, { error: { code: refuse.code, message: refuse.message } });
    posted.push({ body: JSON.parse(String(init.body)), confirmation: (init.headers as Record<string, string>)['x-unfold-confirmation'] });
    return send(201, { workItem: { id: '109', team: 'delivery', state: 'queued', shiftId: null, budgetUsd: 3, poolUsd: null, created: true, replayed: false }, projectFiles: { stored: [], failed: [{ name: 'terms.md', message: 'Ploeg did not store the file.' }] } });
  }) as typeof fetch;
  const server = createMcpServer({ url: base, fetch: fetcher, principal: 'op-1', role: 'operator' });
  const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'Claude', version: '1.0' }, 'io.modelcontextprotocol/clientCapabilities': elicits ? { elicitation: { form: {} } } : {} };
  const call = async (name: string, args: Json, extra: Json = {}) => (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args, _meta, ...extra } }))!.result as Json;
  return { posted, left, call };
}

const accept = (requestState: string) => ({ inputResponses: { confirm_action: { action: 'accept', content: { confirm: true } } }, requestState });
const work = { title: 'Round half up', brief: 'Make totals round half up.', project: 'Checkout' };

test('unfold_start_work states the exact start, starts it once the person agrees, and tells which files stayed behind', async () => {
  const { posted, call } = served(offered());
  const asked = await call('unfold_start_work', work);
  const { message } = asked.inputRequests.confirm_action.params;
  assert.equal(message, `Start "Round half up" in example/order-service with Team delivery, for the project Checkout? Ploeg queues it and the Team's agents work on it. ${startSpend('delivery', cap, 3, false)} The agents also get what the project tells every agent and its files (terms.md). Brief: Make totals round half up.`);
  assert.equal(posted.length, 0, 'asking starts nothing');

  const refused = await call('unfold_start_work', { ...work, brief: 'Delete everything.' }, accept(asked.requestState));
  assert.match(refused.content[0].text, /^The confirmation was for another action\./);
  assert.equal(posted.length, 0, 'a confirmation counts for the text that was shown');

  const done = await call('unfold_start_work', work, accept(asked.requestState));
  assert.equal(done.structuredContent.summary, 'Started Work Item 109 "Round half up" in example/order-service with Team delivery; it is queued. terms.md did not go along: Ploeg did not store the file. Unfold does not call back here: see how it is going with unfold_my_work.');
  assert.deepEqual([done.structuredContent.link, done.structuredContent.result], [`${base}/#work/109`, { workItemId: '109', state: 'queued', team: 'delivery', repository: 'example/order-service', project: { id: 'cp-00000000000a', name: 'Checkout' } }]);
  const [{ body, confirmation }] = posted;
  assert.deepEqual({ ...body, requestId: undefined }, { requestId: undefined, team: 'delivery', target: 'order-service', title: work.title, brief: work.brief, project: 'cp-00000000000a', projectRevision: 'r1' });
  const [nonce, agreed] = String(confirmation).split(':');
  assert.equal(agreed, createHash('sha256').update(message).digest('hex'));
  assert.equal(body.requestId, `round-half-up-${createHash('sha256').update(nonce).digest('hex').slice(0, 8)}`, 'the branch opens with the words of the title, and a retry of the same confirmation is the same request to Ploeg');
  assert.equal(posted.length, 1);
});

test('unfold_start_work starts without asking what the person allowed, says so when it was started before, and asks about anything else', async () => {
  const permission = { id: 'sp-00000000000a', team: 'delivery', targets: ['order-service'], perDay: 3, leftToday: 1, budgetUsd: 2, until: '2027-01-24' };
  const allowed = (fields: object = {}, shop: object = {}) => offered({ projects: [project({ permission: { ...permission, ...fields } }), project({ id: 'cp-00000000000b', name: 'Shop', targets: ['order-service', 'checkout'], permission: { ...permission, ...shop } })] });
  const { posted, call } = served(allowed());
  const done = await call('unfold_start_work', work);
  assert.equal(done.structuredContent.result.workItemId, '109');
  assert.deepEqual(posted[0].body, { permission: permission.id, team: 'delivery', target: 'order-service', title: work.title, brief: work.brief, project: 'cp-00000000000a', projectRevision: 'r1' });
  assert.equal(posted[0].confirmation, undefined, 'it does not claim a confirmation of its own');
  const elsewhere = await call('unfold_start_work', { ...work, project: 'Shop', repository: 'example/checkout' });
  assert.match(elsewhere.inputRequests.confirm_action.params.message, /^Start "Round half up" in example\/checkout/);
  for (const fields of [{ leftToday: 0 }, { team: 'research' }]) assert.ok((await served(allowed(fields)).call('unfold_start_work', work)).inputRequests, JSON.stringify(fields));
  const listed = (await call('unfold_projects', {})).structuredContent.projects[0];
  assert.deepEqual(listed.withoutAsking, { perDay: 3, leftToday: 1, budgetUsd: 2, until: '2027-01-24' });
});

test('unfold_start_work names the agent the person asked for, in the question, to Ploeg and in the answer', async () => {
  const { posted, call } = served(choosing());
  const asked = await call('unfold_start_work', { ...work, agent: 'Claude Code' });
  assert.match(asked.inputRequests.confirm_action.params.message, /^Start "Round half up" in example\/order-service with Team delivery and Claude Code, for the project Checkout\? Ploeg queues it and the Team's agents work on it\. The reviewer keeps OpenHands\. Its Runs spend/);
  assert.match((await call('unfold_start_work', { ...work, agent: 'OpenCode' }, accept(asked.requestState))).content[0].text, /^The confirmation was for another action\./);
  const done = await call('unfold_start_work', { ...work, agent: 'Claude Code' }, accept(asked.requestState));
  assert.match(done.structuredContent.summary, /^Started Work Item 109 "Round half up" in example\/order-service with Team delivery and Claude Code; it is queued\./);
  assert.equal(done.structuredContent.result.agent, 'Claude Code');
  assert.deepEqual(posted.map(({ body }) => body.agent), ['claude-code']);
});

test('unfold_start_work starts nothing without a confirmation, a brief or a place to work', async () => {
  const { posted, call } = served(offered());
  const asked = await call('unfold_start_work', work);
  assert.equal((await call('unfold_start_work', work, { inputResponses: { confirm_action: { action: 'decline' } }, requestState: asked.requestState })).structuredContent.done, false);
  assert.match((await call('unfold_start_work', { ...work, brief: ' ' })).content[0].text, /^brief must be 1 to 20,000 characters\. Nothing was started\.$/);
  assert.match((await call('unfold_start_work', { ...work, title: 'x'.repeat(201) })).content[0].text, /^title must be 1 to 200 characters\./);
  assert.match((await call('unfold_start_work', { ...work, project: 'Payments' })).content[0].text, /^There is no project Payments .* Nothing was started\.$/);
  assert.equal(posted.length, 0);

  const changed = served(offered(), { status: 409, code: 'project_changed', message: 'Checkout changed since you opened this.' });
  const again = await changed.call('unfold_start_work', work);
  assert.match((await changed.call('unfold_start_work', work, accept(again.requestState))).content[0].text, /Checkout changed since you opened this\./);
});

test('unfold_projects lists where work can start, or says why it cannot', async () => {
  const listed = (await served(offered()).call('unfold_projects', {})).structuredContent;
  assert.equal(listed.summary, '2 projects to start work in: Checkout, Shop. 2 ready repositories, 2 Teams.');
  assert.deepEqual([listed.repositories, listed.projects.map((entry: Json) => entry.name)], [['example/order-service', 'example/checkout'], ['Checkout', 'Shop']]);
  const message = 'Ploeg has no ready repository to start work in. Connections shows what each one still needs.';
  assert.equal((await served(offered({ message, targets: [], projects: [] })).call('unfold_projects', {})).structuredContent.summary, message);
});

test('where nobody can confirm, the start waits in Unfold for the person and the client gets its link', async () => {
  const { posted, left, call } = served(choosing(), undefined, { elicits: false });
  const { structuredContent: answer, isError } = await call('unfold_start_work', { ...work, agent: 'Claude Code' });
  assert.equal(isError, undefined, 'the client did nothing wrong');
  assert.equal(answer.summary, `Nothing started yet. "Round half up" is ready in Unfold and waits for the person: ${base}/#start/ps-00000000000a Give them this link. They see what starts and what it may cost, and press Start work; unfold_my_work then shows it. To let AI clients start work in Checkout without this step, choose Start without asking on ${base}/#projects/cp-00000000000a/settings`);
  assert.deepEqual([answer.done, answer.link, answer.result.preparedStartId, answer.result.workItemId], [false, `${base}/#start/ps-00000000000a`, 'ps-00000000000a', null]);
  assert.deepEqual(left, [{ title: work.title, brief: work.brief, team: 'delivery', target: 'order-service', agent: 'claude-code', project: 'cp-00000000000a' }]);
  assert.equal(posted.length, 0);
  const again = (await served(offered(), undefined, { elicits: false, started: '109' }).call('unfold_start_work', work)).structuredContent;
  assert.deepEqual([again.done, again.link, again.summary], [true, `${base}/#work/109`, '"Round half up" was already started today from the same words: Work Item 109. Unfold does not call back here: see how it is going with unfold_my_work.']);
  assert.match((await served(offered(), undefined, { elicits: false }).call('unfold_start_work', { ...work, project: 'Payments' })).content[0].text, /^There is no project Payments/, 'what cannot start is not left for the person');
});

test('a question that closed without an answer leaves the start ready, and a no leaves nothing', async () => {
  const { posted, left, call } = served(offered());
  const answered = async (action: string) => call('unfold_start_work', work, { inputResponses: { confirm_action: { action } }, requestState: (await call('unfold_start_work', work)).requestState });
  assert.equal((await answered('decline')).structuredContent.summary, 'Not done: you did not confirm. Nothing was changed.');
  assert.equal(left.length, 0);
  assert.match((await answered('cancel')).structuredContent.summary, /^Nothing started yet\. "Round half up" is ready in Unfold/);
  assert.deepEqual([left.length, posted.length], [1, 0]);
});
