import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { actionContext } from '../src/action-records.ts';
import type { ChatAuthority, ChatTool, ChatToolbox, ToolPlan } from '../src/chat/service.ts';
import { ChatStore } from '../src/chat/store.ts';
import type { ProjectDetail, StartedWork } from '../src/client-projects.ts';
import { ProjectConversations, conversationLimits } from '../src/conversation/desk.ts';
import { outcomeOf } from '../src/conversation/offers.ts';
import type { ShownConversation, ShownPart } from '../src/conversation/types.ts';
import type { StartOptions } from '../src/start-work.ts';
import { ChatAllowanceUsedUp, type PloegChatAllowance } from '../src/ploeg.ts';
import type { User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';
import { deadlineAfter } from './timeframes.ts';

type Json = Record<string, any>;
type Reply = { content?: string; calls?: { name: string; arguments: Json }[]; before?: () => Promise<void> };

const project = 'cp-0123456789ab';
const ann: User = { id: 'ann', name: 'Ann', role: 'operator' };
const bob: User = { id: 'bob', name: 'Bob', role: 'operator' };
const viewer: User = { id: 'vic', name: 'Vic', role: 'viewer' };
const allowance: PloegChatAllowance = { scopeKind: 'team', scopeId: 'delivery', periodStart: '2026-12-01T00:00:00Z', resetAt: '2027-01-01T00:00:00Z', limitUsd: 5, settledUsd: 0.4, heldUsd: 0.05, remainingUsd: 4.55, chatCount: 9, chatBudgetUsd: 0.05, chatsEnabled: true };
const tool = (name: string, readOnly = false): ChatTool => ({ name, title: name, description: name, readOnly, inputSchema: { type: 'object', properties: { project: { type: 'string' }, title: { type: 'string' }, brief: { type: 'string' } } } });
const startOptions = { demo: false, teams: [{ id: 'delivery', roles: [] }], targets: [{ key: 'shop', repository: 'example/shop', baseBranch: 'main' }], message: '', projects: [{ id: project, name: 'Webshop', targets: ['shop'], team: 'delivery', agent: '', versions: [], budgetUsd: 5, files: [], gives: '', permission: null, standing: {}, trying: {} }], agents: [], standing: {}, trying: {} } as unknown as StartOptions;
const work = (change: Partial<StartedWork>): StartedWork => ({ id: '7', title: 'Gift wrapping', state: 'queued', waitsFor: '', team: 'delivery', repository: 'example/shop', pullRequestUrl: '', startedAt: '2026-12-30T10:05:00.000Z', startedBy: 'Ann', list: '', agent: '', versionOf: '', ...change });

function setup({ demo = false, admit, plan }: { demo?: boolean; admit?: ChatAuthority['admit']; plan?: (name: string, args: Json) => ToolPlan } = {}) {
  const chats = new ChatStore(new DatabaseSync(':memory:'));
  const replies: Reply[] = [], requests: Json[] = [], performed: [string, Json][] = [], notes: string[] = [], finished: string[] = [];
  const standing = { work: [] as StartedWork[] };
  const detail = (): ProjectDetail => ({ project: { id: project, name: 'Webshop', tenant: 'webgrip', team: 'delivery', notes: [] } as unknown as ProjectDetail['project'], mayEdit: true, gives: '## Project: Webshop\n\nAmounts are cents.', work: standing.work, waitingShown: true, started: standing.work.length, workError: '', permissions: null, audience: null });
  const tools: ChatToolbox = {
    list: async () => [tool('unfold_find_work', true), tool('unfold_start_work'), tool('unfold_answer_question'), tool('unfold_now', true), tool('unfold_ask', true)],
    confirmsFirst: () => true,
    run: async () => ({ ok: true, text: JSON.stringify({ summary: 'Two pieces of work.', result: {} }) }),
    plan: async (_user, name, args) => plan?.(name, args) ?? { kind: 'confirm', message: `Start "${args.title}"? Brief: ${args.brief}`, requestState: 'state-1' },
    perform: async (_user, name, args) => { performed.push([name, args]); return { ok: true, text: JSON.stringify({ summary: 'Started Work Item 7 "Round half up" in example/shop; it is queued. Unfold does not call back here: see how it is going with unfold_my_work.', done: true, result: { workItemId: '7' } }) }; },
  };
  const authority: ChatAuthority = {
    teams: async () => [{ id: 'delivery', name: 'delivery' }],
    admit: admit ?? (async (_user, team, chatId) => ({ chatId, runId: '900', team, budgetUsd: 0.05, key: 'sk-chat-key', models: ['chat-model'], expiresAt: '2026-12-30T12:00:00Z', allowance })),
    finish: async (_user, _team, chatId) => { finished.push(chatId); },
    allowance: async () => allowance,
  };
  const gateway = (async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    const reply = replies.shift() ?? { content: 'Ready.' };
    await reply.before?.();
    init.signal?.throwIfAborted();
    const calls = reply.calls?.map((call, index) => ({ id: `call-${requests.length}-${index}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.arguments) } }));
    return new Response(JSON.stringify({ choices: [{ message: { content: reply.content ?? null, ...(calls ? { tool_calls: calls } : {}) }, finish_reason: calls ? 'tool_calls' : 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  const make = () => new ProjectConversations({
    chats, authority, tools, startOptions: async () => startOptions, now: () => new Date('2026-12-30T10:00:00.000Z'),
    chat: { demo, gatewayUrl: 'http://gateway.test/v1', secrets: [], fetch: gateway },
    projects: { held: () => ({ id: project, name: 'Webshop', tenant: 'webgrip', team: 'delivery' }) as never, detail: async () => detail(), mayEdit: user => user.role !== 'viewer', remember: (_user, _id, text) => { notes.push(String(text)); return {} as never; } },
  });
  return { chats, replies, requests, performed, notes, finished, standing, detail, make, desk: make() };
}

async function answered(desk: ProjectConversations, user = ann): Promise<ShownConversation> {
  for (const deadline = deadlineAfter(5_000); Date.now() < deadline;) {
    const conversation = desk.shown(user, project);
    if (!conversation.answering) return conversation;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error('no answer came');
}
const offers = (conversation: ShownConversation) => conversation.turns.flatMap(turn => turn.parts).filter((part): part is Extract<ShownPart, { kind: 'offer' }> => part.kind === 'offer');
const start = (title: string, brief = `${title}. Keep the checkout as it is.`) => ({ name: 'unfold_start_work', arguments: { title, brief } });

test('a message becomes pieces of work that wait for a button, and only the pressed one starts', async () => {
  const { desk, replies, performed, finished } = setup();
  replies.push({ calls: [start('Gift wrapping'), start('Gift message')] }, { content: 'Two pieces are ready.' });
  assert.equal(desk.send(ann, project, { text: 'Let people wrap a gift and add a message' }).answering, true);
  const conversation = await answered(desk);
  const [turn] = conversation.turns;
  assert.deepEqual([turn.text, turn.state, turn.parts.map(part => part.kind)], ['Let people wrap a gift and add a message', 'complete', ['offer', 'offer', 'said']]);
  const [first, second] = offers(conversation);
  assert.deepEqual([first.title, first.label, first.state, first.facts, first.text], ['Gift wrapping', 'Start', 'open', 'example/shop · Team delivery · at most $5.00 for one attempt', 'Start "Gift wrapping"?']);
  assert.equal('args' in first || 'tool' in first, false, 'what the button does stays on the server');
  assert.deepEqual(performed, [], 'nothing started by itself');
  assert.equal(finished.length, 1);

  const pressed = await desk.decide(ann, project, first.id, { yes: true });
  assert.deepEqual(performed, [['unfold_start_work', { title: 'Gift wrapping', brief: 'Gift wrapping. Keep the checkout as it is.', project }]]);
  assert.deepEqual(offers(pressed).map(offer => [offer.state, offer.workItemId, offer.said]), [['done', '7', 'Work Item 7 started. You hear it here when it needs you.'], ['open', '', '']]);
  await assert.rejects(desk.decide(ann, project, first.id, { yes: true }), { status: 409, code: 'offer_settled' });
  const refused = await desk.decide(ann, project, second.id, { yes: false });
  assert.equal(offers(refused)[1].state, 'left');
  assert.equal(performed.length, 1);
});

test('the model reads the project, its work and what became of its offers, and gets only the tools of this conversation', async () => {
  const { desk, replies, requests, standing } = setup();
  standing.work = [work({ state: 'needs_human', waitsFor: 'Wrap in paper or in a box?' })];
  replies.push({ calls: [start('Gift wrapping')] }, { content: 'It is ready.' });
  desk.send(ann, project, { text: 'Add gift wrapping' });
  await answered(desk);
  desk.send(ann, project, { text: 'How do things stand?' });
  await answered(desk);
  const [system, ...rest] = requests.at(-1)!.messages;
  assert.match(system.content, /Amounts are cents\./);
  assert.match(system.content, /"title":"Gift wrapping","state":"[^"]+","waitsFor":"Wrap in paper or in a box\?"/);
  assert.match(system.content, /Repositories agents can work in: example\/shop\./);
  assert.deepEqual(rest.map((message: Json) => [message.role, message.content]), [['user', 'Add gift wrapping'], ['assistant', '[Offered "Gift wrapping": not pressed yet]\nIt is ready.'], ['user', 'How do things stand?']]);
  const offered = requests[0].tools.map((entry: Json) => entry.function);
  assert.deepEqual(offered.map((entry: Json) => entry.name), ['unfold_find_work', 'unfold_start_work', 'unfold_answer_question', 'keep_note']);
  assert.deepEqual(Object.keys(offered[1].parameters.properties), ['title', 'brief'], 'the model cannot name another project');
});

test('a decision for all later work is kept only when the person says so', async () => {
  const { desk, replies, notes } = setup();
  replies.push({ calls: [{ name: 'keep_note', arguments: { text: 'Prices always show VAT.' } }, { name: 'keep_note', arguments: { text: 'x'.repeat(501) } }] }, { content: 'Shall I keep that?' });
  desk.send(ann, project, { text: 'From now on prices show VAT' });
  const [offer, ...others] = offers(await answered(desk));
  assert.deepEqual([offer.label, offer.text, others.length, notes.length], ['Keep this', 'Prices always show VAT.', 0, 0]);
  await desk.decide(ann, project, offer.id, { yes: true });
  assert.deepEqual(notes, ['Prices always show VAT.']);
});

test('the same work offered again takes the place of the open card, so nobody starts it twice', async () => {
  const { desk, replies, requests } = setup();
  replies.push({ calls: [start('Round half up'), start('Gift wrapping')] }, { content: 'Ready.' });
  desk.send(ann, project, { text: 'Round half up, and wrap gifts.' });
  const [rounding] = offers(await answered(desk));
  await desk.decide(ann, project, rounding!.id, { yes: true });
  replies.push({ calls: [start('Gift wrapping', 'Wrap gifts in a box.'), start('Round half up', 'Also for refunds.')] }, { content: 'Ready.' });
  desk.send(ann, project, { text: 'In a box. And refunds too.' });
  assert.deepEqual(offers(await answered(desk)).map(({ title, state, said }) => [title, state, said]), [
    ['Round half up', 'done', 'Work Item 7 started. You hear it here when it needs you.'], ['Gift wrapping', 'left', 'A newer one took its place.'], ['Gift wrapping', 'open', ''], ['Round half up', 'open', ''],
  ]);
  desk.send(ann, project, { text: 'What is left?' });
  await answered(desk);
  assert.match(JSON.stringify(requests.at(-1)), /Offered \\"Gift wrapping\\": replaced by a newer one/);
});

test('an offer that would do something else by now shows that first instead of doing it', async () => {
  let agent = 'OpenHands';
  const { desk, replies, performed } = setup({ plan: (_name, args) => ({ kind: 'confirm', message: `Start "${args.title}" with ${agent}? Brief: ${args.brief}`, requestState: '1' }) });
  replies.push({ calls: [start('Gift wrapping')] }, {});
  desk.send(ann, project, { text: 'Gift wrapping' });
  const [offer] = offers(await answered(desk));
  agent = 'Claude Code';
  const [changed] = offers(await desk.decide(ann, project, offer.id, { yes: true }));
  assert.deepEqual([changed.state, changed.text, performed.length], ['open', 'Start "Gift wrapping" with Claude Code?', 0]);
  assert.match(changed.said, /changed since you read it/);
  assert.equal(offers(await desk.decide(ann, project, offer.id, { yes: true }))[0].state, 'done');
});

test('what a person lets start without asking is reported as done, and a refusal of Ploeg stands on the offer', async () => {
  const standing = setup({ plan: () => ({ kind: 'answer', answer: { ok: true, text: JSON.stringify({ summary: 'Work Item 9 is queued.', done: true, result: { workItemId: '9' } }) } }) });
  standing.replies.push({ calls: [start('Gift wrapping')] }, { content: 'It started.' });
  standing.desk.send(ann, project, { text: 'Gift wrapping' });
  const reported = await answered(standing.desk);
  assert.deepEqual([reported.turns[0].state, offers(reported).map(offer => [offer.state, offer.workItemId])], ['complete', [['done', '9']]]);

  const full = setup();
  full.replies.push({ calls: [start('Gift wrapping')] }, {});
  full.desk.send(ann, project, { text: 'Gift wrapping' });
  const [offer] = offers(await answered(full.desk));
  const refusing = new ProjectConversations({ ...(full.desk as any).options, tools: { ...(full.desk as any).options.tools, perform: async () => ({ ok: false, text: 'Unfold answered 409: The Team has no budget left.' }) } });
  assert.deepEqual(offers(await refusing.decide(ann, project, offer.id, { yes: true })).map(entry => [entry.state, entry.said]), [['failed', 'The Team has no budget left.']]);
});

test('without a model the words of the person are ready word for word, with the reason above them', async () => {
  const spent = setup({ admit: async () => { throw new ChatAllowanceUsedUp('2027-01-01T00:00:00Z', { ...allowance, remainingUsd: 0 }); } });
  spent.desk.send(ann, project, { text: 'Show the VAT on a refund.\nSupport computes it by hand now.' });
  const [turn] = (await answered(spent.desk)).turns;
  assert.deepEqual(turn.parts.map(part => part.kind), ['problem', 'offer']);
  assert.match((turn.parts[0] as Json).text, /^Team delivery's chat allowance is used up, so nothing was asked or charged\. It resets on /);
  assert.deepEqual([(turn.parts[1] as Json).title, (turn.parts[1] as Json).brief], ['Show the VAT on a refund', 'Show the VAT on a refund.\nSupport computes it by hand now.']);

  const demo = setup({ demo: true });
  demo.desk.send(ann, project, { text: 'Show the VAT on a refund' });
  const shown = await answered(demo.desk);
  assert.deepEqual([shown.demo, shown.turns[0].state, shown.turns[0].parts.map(part => part.kind), demo.requests.length], [true, 'complete', ['said', 'offer'], 0]);
  assert.match((shown.turns[0].parts[0] as Json).text, /^This is the demo, so no model reads along/);
});

test('what becomes of work started here comes back once per change, to the person who started it', async () => {
  const { desk, replies, detail, standing } = setup();
  const heard = () => { desk.heard(ann, detail()); desk.heard(bob, detail()); return desk.shown(ann, project).turns.flatMap(turn => turn.parts).filter(part => part.kind === 'news').map(part => [part.workItemId, part.state, part.waitsFor]); };
  assert.deepEqual(heard(), [], 'nobody hears anything before they said something');
  replies.push({ calls: [start('Gift wrapping')] }, {});
  desk.send(ann, project, { text: 'Gift wrapping' });
  await desk.decide(ann, project, offers(await answered(desk))[0].id, { yes: true });
  standing.work = [work({}), work({ id: '5', startedBy: 'Bob', state: 'awaiting_review' }), work({ id: '4', startedAt: '2026-12-01T10:00:00.000Z', state: 'awaiting_review' })];
  assert.deepEqual(heard(), [], 'a queue is no news, and neither is work of somebody else or from before');
  standing.work = [work({ state: 'needs_human', waitsFor: 'Paper or box?' })];
  assert.deepEqual(heard(), [['7', 'needs_human', 'Paper or box?']]);
  assert.deepEqual(heard(), [['7', 'needs_human', 'Paper or box?']]);
  standing.work = [work({ state: 'awaiting_review' })];
  assert.deepEqual(heard(), [['7', 'needs_human', 'Paper or box?'], ['7', 'awaiting_review', '']]);
  assert.deepEqual(desk.shown(bob, project).turns, [], 'a conversation belongs to one person');
});

test('a restart ends the answer that was being written and never repeats a press', async () => {
  const { desk, make, replies, finished, performed } = setup();
  let reached = () => {};
  const asked = new Promise<void>(resolve => { reached = resolve; });
  replies.push({ calls: [start('Gift wrapping')] }, { before: async () => { reached(); await new Promise(() => {}); } });
  desk.send(ann, project, { text: 'Gift wrapping' });
  await asked;
  const [offer] = offers(desk.shown(ann, project));
  (desk as any).options.tools.perform = () => new Promise(() => {});
  void desk.decide(ann, project, offer.id, { yes: true });
  await new Promise(resolve => setImmediate(resolve));
  const after = make().shown(ann, project);
  assert.deepEqual([after.answering, after.turns[0].state], [false, 'error']);
  assert.equal((after.turns[0].parts.at(-1) as Json).code, 'interrupted');
  assert.match(offers(after)[0].said, /Look under Work whether it happened/);
  assert.equal(offers(after)[0].state, 'failed');
  assert.deepEqual([finished.length, performed.length], [1, 0], 'the message is settled in Ploeg');
});

test('an answer cut off because Unfold stops writes nothing more, and the next start says it was interrupted', async () => {
  const { desk, make, chats, replies, requests } = setup();
  let answer = () => {};
  replies.push({ calls: [start('Gift wrapping')] }, { before: () => new Promise<void>(resolve => { answer = resolve; }) });
  desk.send(ann, project, { text: 'Gift wrapping' });
  for (const deadline = deadlineAfter(5_000); requests.length < 2 && Date.now() < deadline;) await new Promise(resolve => setTimeout(resolve, 1));
  const save = chats.saveTurn.bind(chats);
  const late: string[] = [];
  desk.close();
  chats.saveTurn = turn => { late.push(turn.state); };
  answer();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(late, [], 'the database may be closed by now');
  chats.saveTurn = save;
  const after = make().shown(ann, project);
  assert.deepEqual([after.turns[0].state, (after.turns[0].parts.at(-1) as Json).code, offers(after).length], ['error', 'interrupted', 1]);
});

test('a person can stop an answer, not send two at once, and a viewer or an agent cannot talk', async () => {
  const { desk, replies } = setup();
  replies.push({ before: () => new Promise(resolve => setTimeout(resolve, 20)) });
  desk.send(ann, project, { text: 'Gift wrapping' });
  assert.throws(() => desk.send(ann, project, { text: 'And more' }), { status: 409, code: 'conversation_answering' });
  desk.stop(ann, project);
  assert.equal((await answered(desk)).turns[0].state, 'cancelled');
  assert.throws(() => desk.send(ann, project, { text: '  ' }), { code: 'conversation_empty' });
  assert.throws(() => desk.send(ann, project, { text: 'x'.repeat(conversationLimits.message + 1) }), { code: 'conversation_long' });
  assert.throws(() => desk.send(viewer, project, { text: 'Hello' }), { status: 403, code: 'forbidden' });
  assert.equal(desk.shown(viewer, project).mayTalk, false);
  assert.throws(() => actionContext.run({ scope: 'mcp', action: '' } as never, () => desk.send(ann, project, { text: 'Hello' })), { status: 403, code: 'person_only' });
  await assert.rejects(desk.decide(ann, project, 'of-000000000000', { yes: true }), { status: 404 });
  await assert.rejects(desk.decide(ann, project, 'of-000000000000', {}), { status: 400 });
});

async function until(read: () => Promise<Json>): Promise<Json> {
  for (const deadline = deadlineAfter(10_000); Date.now() < deadline;) {
    const answer = await read();
    if (!answer.answering) return answer;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('no answer came');
}

test('the page of a project reads, sends, decides and stops over HTTP, and removing the project forgets what was said', async t => {
  const app = await application('live'); t.after(() => app.close());
  const { cookie } = await login(app.url);
  const call = (method: string, path: string, body?: object) => request(app.url, `/api/client-projects${path}`, { method, cookie, ...(body ? { body } : {}) });
  const made = (await call('POST', '', { name: 'Webshop' })).body.project;
  const at = `/${made.id}/conversation`;
  assert.deepEqual((await call('GET', at)).body, { turns: [], older: false, answering: false, mayTalk: true, demo: false });
  assert.equal((await call('POST', at, { text: 'Gift wrapping' })).status, 202);
  const shown = await until(async () => (await call('GET', at)).body);
  assert.deepEqual(shown.turns.map((turn: Json) => [turn.text, turn.state]), [['Gift wrapping', 'error']], 'this installation has no Ploeg, so no model and nowhere to start work');
  assert.ok(shown.turns[0].parts.every((part: Json) => part.kind === 'problem'));
  assert.equal((await call('POST', `${at}/stop`)).status, 200);
  assert.equal((await call('POST', `${at}/offers/of-000000000000`, { yes: true })).status, 404);
  assert.equal((await call('PUT', at, {})).status, 405);
  assert.equal((await call('GET', '/cp-000000000000/conversation')).status, 404);
  assert.equal((await request(app.url, `/api/client-projects${at}`)).status, 401);
  assert.equal((await call('DELETE', `/${made.id}`)).status, 200);
  assert.equal((app.app.store.db.prepare('SELECT count(*) AS n FROM chats').get() as Json).n + (app.app.store.db.prepare('SELECT count(*) AS n FROM chat_turns').get() as Json).n, 0);
});

test('what a change did is said to the person, without what the answer tells an AI client about its own tools', () => {
  const answered = (summary: string, result = {}) => ({ ok: true, text: JSON.stringify({ summary, done: true, result }) });
  assert.equal(outcomeOf('unfold_start_work', answered('Started Work Item 4. Follow it with unfold_my_work.', { workItemId: '4' })).said, 'Work Item 4 started. You hear it here when it needs you.');
  assert.equal(outcomeOf('unfold_answer_question', answered('The agent goes on with your answer. See how it is going with unfold_get_work.')).said, 'The agent goes on with your answer.');
  assert.deepEqual(outcomeOf('unfold_retry_work', { ok: false, text: 'Unfold answered 409: Work Item 4 runs already.' }), { done: false, said: 'Work Item 4 runs already.', workItemId: '' });
});
