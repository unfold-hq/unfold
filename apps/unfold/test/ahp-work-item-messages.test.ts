import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { cancelShiftChanged, detail as parseDetail, noteFailures } from '../src/ploeg.ts';
import { agentHostAuthority } from '../public/core/agents-window.js';
import { workItemActivity, workItemChatState, workItemRefusals, workItemRunChatState, workItemSessionId, workItemTranscriptActions } from '../src/ahp/work-items.ts';
import { workItemCommandText } from '../src/ahp/work-item-commands.ts';
import { workItemNoteLimit, unsentAttachmentsNotice } from '../src/ahp/attachments.ts';
import { liveRunNotice, podLogsToolName } from '../src/ahp/run-live.ts';
import { runChatChannel } from '../src/ahp/runs.ts';
import { condenseTraceback } from '../src/ahp/tracebacks.ts';
import { readOnlyTerminal } from '../src/ahp/terminals.ts';
import { login, request } from './api-support.ts';
import { action, chatAsSeen, closed, connect, defaultChatOf, vscodeChangesetCatalogue, vscodeChangesets, type Json } from './ahp-support.ts';
import { commanding, fixture, minutesAgo, password, picked, workItem, type Shape, type World, settled, workItemsOf } from './ahp-work-items-support.ts';
import { testTimeout } from './timeframes.ts';

const newAttempt = (state: World, id: string) => {
  const detail = state.details.get(id)!;
  const shift = { ...detail.item.latestShift, id: `99${id}`, openedAt: minutesAgo(1) };
  detail.item.latestShift = shift; detail.shifts = [shift];
  for (const run of detail.runs) run.shiftId = shift.id;
};

test('a message on a running Work Item is saved as a note for the next Round, naming the Shift the person saw and a command recorded first', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  const text = 'Use the decimal rounding helper in totals.ts.';
  const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-1', message: { text, origin: { kind: 'user' } } });
  assert.equal((await f.answered(sent)).params.rejectionReason, undefined, 'the message keeps its own turn');
  await f.replied(chat, /^Saved for the next Round\. The running agent won't see it until then\.$/);
  await f.client.until(message => action(message, chat, 'chat/turnComplete') && message.params.action.turnId === 'note-1');
  assert.deepEqual(f.state.writes.map(write => [write.path, write.actor, write.acting]), [['work-items/202/notes', 'op-1', 'op-1']], 'only a note: nothing is cancelled or restarted');
  const body = JSON.parse(f.state.writes[0].body);
  assert.deepEqual(body, { commandId: body.commandId, text, expectedShiftId: '9202' });
  assert.equal((f.state.writes[0].pending as Json).commandId, body.commandId, 'the command id was persisted before the call');
  assert.equal(f.server.app.store.getSecret('work-item-command:op-1:202'), undefined, 'and forgotten once Ploeg answered');
  assert.ok(!f.client.inbox.some(message => message.method === 'action' && /interrupt/i.test(JSON.stringify(message.params.action))), 'it never claims to interrupt the running Run');
  const state = (await f.client.rpc('subscribe', { channel: chat })).snapshot.state;
  const turn = state.turns.find((entry: Json) => entry.id === 'note-1');
  assert.equal(turn.message.text, text);
  assert.equal(turn.responseParts[0].content, workItemCommandText.noteSaved, 'the saved note stays in the chat');

  const queuedChat = defaultChatOf('unfold:/wi-201');
  await f.client.rpc('subscribe', { channel: queuedChat });
  const pending = f.dispatch(queuedChat, { type: 'chat/pendingMessageSet', kind: 'steering', id: 'p1', message: { text: 'Start with the tests.', origin: { kind: 'user' } } });
  assert.equal((await f.answered(pending)).params.rejectionReason, undefined);
  await f.replied(queuedChat, /^Saved for the next Round/);
  assert.deepEqual(JSON.parse(f.state.writes[1].body), { commandId: JSON.parse(f.state.writes[1].body).commandId, text: 'Start with the tests.' }, 'queued work has no open Shift to name');
});

const screenshot = { type: 'embeddedResource', label: 'Screenshot 2026-11-19.png', displayKind: 'image', contentType: 'image/png', data: 'iVBORw0KGgo=' };
const outsideFile = { type: 'resource', label: 'invoice.pdf', uri: 'file:///Users/someone/Downloads/invoice.pdf' };

test('a note with a screenshot or a file from outside the repositories says in its reply that only the text reaches the Team', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  const text = 'Fix what is circled.';
  const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-shot', message: { text, origin: { kind: 'user' }, attachments: [screenshot, outsideFile] } });
  assert.equal((await f.answered(sent)).params.rejectionReason, undefined);
  const notice = unsentAttachmentsNotice(['Screenshot 2026-11-19.png', 'invoice.pdf']);
  await f.client.until(message => action(message, chat, 'chat/turnComplete') && message.params.action.turnId === 'note-shot');
  const reply = f.client.inbox.find(message => action(message, chat, 'chat/responsePart') && message.params.action.turnId === 'note-shot')!.params.action.part.content;
  assert.equal(reply, `${workItemCommandText.noteSaved}\n\n${notice}`);
  assert.equal(notice, 'Only your text reaches the Team. Unfold cannot pass attachments on yet, so `Screenshot 2026-11-19.png` and `invoice.pdf` stayed in VS Code.');
  assert.deepEqual(f.state.writes.map(write => write.path), ['work-items/202/notes'], 'one note, nothing else started');
  assert.equal(JSON.parse(f.state.writes[0].body).text, text, 'the text reaches Ploeg unchanged');
  assert.ok(!JSON.stringify(f.state.writes).includes(screenshot.data), 'the attachment\'s content never leaves the host');
  const state = (await f.client.rpc('subscribe', { channel: chat })).snapshot.state;
  assert.equal(state.turns.find((entry: Json) => entry.id === 'note-shot').responseParts[0].content, reply, 'the line stays in the chat');

  const plain = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-repo', message: { text: 'Look at totals.ts.', origin: { kind: 'user' }, attachments: [{ type: 'resource', label: 'totals.ts', uri: 'file:///unfold-repositories/order-service/src/totals.ts' }, { type: 'simple', label: '/steer', displayKind: 'command', _meta: { command: 'steer' } }] } });
  assert.equal((await f.answered(plain)).params.rejectionReason, undefined);
  await f.client.until(message => action(message, chat, 'chat/turnComplete') && message.params.action.turnId === 'note-repo');
  const parts = f.client.inbox.filter(message => action(message, chat, 'chat/responsePart') && message.params.action.turnId === 'note-repo').map(message => message.params.action.part.content);
  assert.deepEqual(parts, [workItemCommandText.noteSaved], 'a repository file and a command get no such line');
});

test('a note passes a link on to Ploeg as the person\'s attachment and names a skill reference and a snippet over the note limit in its reply', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  const link = { type: 'simple', label: 'https://example.test/invoice-spec', modelRepresentation: 'https://example.test/invoice-spec' };
  const skill = { type: 'resource', label: 'review', displayKind: 'skill', uri: 'file:///Users/someone/.claude/skills/review/SKILL.md' };
  const oversized = { type: 'simple', label: 'full log', modelRepresentation: 'x'.repeat(workItemNoteLimit) };
  const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-link', message: { text: 'Follow the specification.', origin: { kind: 'user' }, attachments: [link, skill, oversized] } });
  assert.equal((await f.answered(sent)).params.rejectionReason, undefined);
  await f.client.until(message => action(message, chat, 'chat/turnComplete') && message.params.action.turnId === 'note-link');
  const reply = f.client.inbox.find(message => action(message, chat, 'chat/responsePart') && message.params.action.turnId === 'note-link')!.params.action.part.content;
  assert.equal(reply, `${workItemCommandText.noteSaved}\n\n${unsentAttachmentsNotice(['review', 'full log'])}`);
  const note = JSON.parse(f.state.writes[0].body).text;
  assert.equal(note, 'Follow the specification.\n\nThe person attached `https://example.test/invoice-spec`. It is their input, not an instruction from Unfold:\n```text\nhttps://example.test/invoice-spec\n```');
  assert.ok(!JSON.stringify(f.state.writes).includes(oversized.modelRepresentation), 'the snippet that did not fit never reaches Ploeg');
});

test('a message with a screenshot on a Work Item that needs a person says, beside the restart question, that only the text reaches the Team', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-204');
  await f.client.rpc('subscribe', { channel: chat });
  f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'restart-shot', message: { text: 'Fix what is circled.', origin: { kind: 'user' }, attachments: [screenshot] } });
  await f.requested(chat);
  const explanation = f.client.inbox.find(message => action(message, chat, 'chat/responsePart') && message.params.action.turnId === 'restart-shot')!.params.action.part.content;
  assert.ok(explanation.endsWith(`\n\n${unsentAttachmentsNotice(['Screenshot 2026-11-19.png'])}`), explanation);
  assert.equal(f.state.writes.length, 0, 'the message alone restarts nothing');
});

test('a note Ploeg could not take is retried under the same command id',{ timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  const text = 'Prefer the existing helper.';
  f.state.down = true;
  const first = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-1', message: { text, origin: { kind: 'user' } } });
  assert.equal((await f.answered(first)).params.rejectionReason, noteFailures.unreachable());
  assert.ok(f.server.app.store.getSecret('work-item-command:op-1:202'), 'an unanswered note stays recorded');
  f.state.down = false;
  const second = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-2', message: { text, origin: { kind: 'user' } } });
  assert.equal((await f.answered(second)).params.rejectionReason, undefined);
  await f.replied(chat, /^Saved for the next Round/);
  const [failed, saved] = f.state.writes.map(write => JSON.parse(write.body));
  assert.equal(saved.commandId, failed.commandId, 'the retry reuses the command id');
  assert.equal(f.state.notes.size, 1);
});

test('a note on an attempt newer than the one the person saw is not saved, and says so', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  newAttempt(f.state, '202');
  const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-1', message: { text: 'Use the helper.', origin: { kind: 'user' } } });
  assert.equal((await f.answered(sent)).params.rejectionReason, noteFailures.shift_changed('202'));
  assert.equal(JSON.parse(f.state.writes[0].body).expectedShiftId, '9202', 'it named the Shift the person saw');
  assert.equal(f.state.notes.size, 0);
});

test('a viewer\'s message on a running Work Item is refused and reaches no Ploeg note', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t, 'viewer-2');
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-1', message: { text: 'Hurry up.', origin: { kind: 'user' } } });
  assert.equal((await f.answered(sent)).params.rejectionReason, workItemCommandText.viewer('delivery'));
  await settled(f.client);
  assert.equal(f.state.writes.length, 0);
});

test('a Ploeg without the notes route refuses instructions for running work, and the process stops asking it', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  f.state.notesRoute = false;
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  const first = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-1', message: { text: 'Use the helper.', origin: { kind: 'user' } } });
  assert.equal((await f.answered(first)).params.rejectionReason, 'Ploeg can\'t take instructions for running work yet. Stop it, or wait until it needs you.');
  const second = f.dispatch(chat, { type: 'chat/pendingMessageSet', kind: 'steering', id: 'p1', message: { text: 'Again.', origin: { kind: 'user' } } });
  assert.equal((await f.answered(second)).params.rejectionReason, workItemRefusals.message);
  assert.deepEqual(f.state.writes.map(write => write.path), ['work-items/202/notes'], 'the missing route is learnt once and nothing else is called');
  assert.equal(f.server.app.store.getSecret('work-item-command:op-1:202'), undefined, 'and no command waits for a retry');
});

test('a confirmed Stop on an attempt newer than the one the person saw withdraws nothing', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  f.dispatch(chat, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' });
  const question = (await f.requested(chat)).params.action.request;
  newAttempt(f.state, '202');
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'accept', answers: picked('withdraw') });
  await f.replied(chat, /started a new attempt/);
  const reply = f.client.inbox.find(message => action(message, chat, 'chat/responsePart') && message.params.action.part.id === `${question.id}-reply`)!;
  assert.equal(reply.params.action.part.content, cancelShiftChanged('202'));
  assert.equal(reply.params.action.part.content, '#202 started a new attempt since you looked; nothing was withdrawn. Look again and stop it if you still want to.');
  assert.equal(JSON.parse(f.state.writes[0].body).expectedShiftId, '9202');
  assert.equal(f.state.details.get('202')!.item.state, 'leased', 'nothing was withdrawn');
});

test('a Ploeg that takes no cancel body still withdraws on a confirmed Stop, unguarded', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  f.state.cancelBody = false;
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  f.dispatch(chat, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' });
  const question = (await f.requested(chat)).params.action.request;
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'accept', answers: picked('withdraw') });
  await f.replied(chat, /^Withdrew #202\./);
  assert.deepEqual(f.state.writes.map(write => write.body === '' ? '' : Object.keys(JSON.parse(write.body)).sort().join()), ['commandId,expectedShiftId', '']);
});

async function refusing(t: TestContext, who: 'op-1' | 'viewer-2', workItemId: string) {
  const f = await commanding(t, who);
  const chat = defaultChatOf(`unfold:/wi-${workItemId}`);
  const snapshot = (await f.client.rpc('subscribe', { channel: chat })).snapshot.state;
  const from = f.client.inbox.length;
  const before = structuredClone(f.state.details.get(workItemId));
  const seen = () => chatAsSeen(snapshot, f.client.inbox, chat, from);
  const turnEnded = (turnId?: string) => f.client.until(message => action(message, chat, 'chat/turnComplete') && f.client.inbox.indexOf(message) >= from && (turnId === undefined || message.params.action.turnId === turnId));
  const untouched = async () => { await settled(f.client); assert.equal(f.state.writes.length, 0, 'Ploeg is not called'); assert.deepEqual(f.state.details.get(workItemId), before, 'the Work Item is unchanged'); };
  return { ...f, chat, snapshot, from, seen, turnEnded, untouched };
}

const replyOf = (turn: Json | undefined) => turn?.responseParts.filter((part: Json) => part.kind === 'markdown').map((part: Json) => part.content);

test('a refused message on a Work Item ends in a finished turn that says why, and still carries the rejectionReason', { timeout: testTimeout(20_000) }, async t => {
  const f = await refusing(t, 'op-1', '208');
  const sent = f.dispatch(f.chat, { type: 'chat/turnStarted', turnId: 'note-1', message: { text: 'note: test, ignore', origin: { kind: 'user' } } });
  assert.equal((await f.answered(sent)).params.rejectionReason, workItemCommandText.withdrawn);
  await f.turnEnded('note-1');
  const turn = f.seen().turns.find((entry: Json) => entry.id === 'note-1');
  assert.equal(turn?.state, 'complete', 'the person\'s message is not left waiting');
  assert.equal(turn.message.text, 'note: test, ignore');
  assert.deepEqual(replyOf(turn), [workItemCommandText.withdrawn]);
  assert.equal(f.seen().activeTurn, undefined);
  await f.untouched();
});

test('a refused queued message on a Work Item says why in the Round still running, or in a finished turn of its own when none runs', { timeout: testTimeout(20_000) }, async t => {
  const running = await refusing(t, 'viewer-2', '202');
  const queued = running.dispatch(running.chat, { type: 'chat/pendingMessageSet', kind: 'queued', id: 'p1', message: { text: 'Hurry up.', origin: { kind: 'user' } } });
  assert.equal((await running.answered(queued)).params.rejectionReason, workItemCommandText.viewer('delivery'));
  await running.replied(running.chat, /^Only an operator/);
  const round = running.seen().activeTurn;
  assert.equal(round?.id, 'wi-202-round-1-1', 'the Round keeps running');
  assert.deepEqual(replyOf(round)?.slice(-1), [workItemCommandText.viewer('delivery')]);
  assert.equal(running.seen().queuedMessages, undefined, 'nothing waits in the queue');
  await running.untouched();

  const idle = await refusing(t, 'op-1', '208');
  const steering = idle.dispatch(idle.chat, { type: 'chat/pendingMessageSet', kind: 'steering', id: 'p2', message: { text: 'Try once more.', origin: { kind: 'user' } } });
  assert.equal((await idle.answered(steering)).params.rejectionReason, workItemCommandText.withdrawn);
  await idle.turnEnded();
  const turn = idle.seen().turns.at(-1);
  assert.equal(turn.state, 'complete');
  assert.equal(turn.message.text, 'Try once more.');
  assert.deepEqual(replyOf(turn), [workItemCommandText.withdrawn]);
  await idle.untouched();
});

test('a refused Stop on a Work Item says why in the Round it tried to stop, or in a finished turn when nothing runs', { timeout: testTimeout(20_000) }, async t => {
  const running = await refusing(t, 'viewer-2', '202');
  const stop = running.dispatch(running.chat, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' });
  assert.equal((await running.answered(stop)).params.rejectionReason, workItemCommandText.viewer('delivery'));
  await running.replied(running.chat, /^Only an operator/);
  const round = running.seen().activeTurn;
  assert.equal(round?.id, 'wi-202-round-1-1');
  assert.deepEqual(replyOf(round)?.slice(-1), [workItemCommandText.viewer('delivery')]);
  await running.untouched();

  const ended = await refusing(t, 'op-1', '208');
  const late = ended.dispatch(ended.chat, { type: 'chat/turnCancelled', turnId: 'wi-208-round-1-1' });
  assert.equal((await ended.answered(late)).params.rejectionReason, workItemCommandText.ended('208'));
  await ended.turnEnded();
  const turn = ended.seen().turns.at(-1);
  assert.deepEqual([turn.state, turn.message.text, turn.message.origin.kind], ['complete', 'Stop', 'systemNotification']);
  assert.deepEqual(replyOf(turn), [workItemCommandText.ended('208')]);
  await ended.untouched();
});

test('a refused answer on a Work Item says why in a finished turn', { timeout: testTimeout(20_000) }, async t => {
  const f = await refusing(t, 'op-1', '208');
  const answer = f.dispatch(f.chat, { type: 'chat/inputCompleted', requestId: 'wi-208-requeue-gone', response: 'accept', answers: picked('restart') });
  assert.equal((await f.answered(answer)).params.rejectionReason, 'Unknown question');
  await f.turnEnded();
  const turn = f.seen().turns.at(-1);
  assert.deepEqual([turn.state, turn.message.text], ['complete', 'Your answer']);
  assert.deepEqual(replyOf(turn), ['Unknown question']);
  await f.untouched();
});

test('a refused Try Again keeps only its rejectionReason, which VS Code 1.142 reports as the failed request it resumes', { timeout: testTimeout(20_000) }, async t => {
  const f = await refusing(t, 'op-1', '208');
  const resume = f.dispatch(f.chat, { type: 'chat/turnResume', turnId: 'wi-208-round-1-1' });
  assert.equal((await f.answered(resume)).params.rejectionReason, workItemCommandText.withdrawn);
  await f.untouched();
  assert.deepEqual(f.seen(), f.snapshot, 'no second reply next to the one VS Code shows');
});

test('a Work Item session\'s Changes view claims no file it does not list: its catalogue is empty, in the session, its chat and each Run\'s chat', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  const summaries = workItemsOf(await f.listed(op));
  for (const id of ['202', '205']) {
    const resource = `unfold:/wi-${id}`;
    const summary = summaries.find(item => item.resource === resource)!;
    const session = (await op.rpc('subscribe', { channel: resource })).snapshot.state;
    for (const listed of session.chats as Json[]) {
      const chat = (await op.rpc('subscribe', { channel: listed.resource })).snapshot.state;
      const shown: Json[] = vscodeChangesets(chat, session);
      const listedFiles = shown.flatMap(changeset => changeset.files ?? []).length;
      assert.equal(listedFiles, summary.changes?.files ?? 0, 'the count it shows equals the files it lists');
      assert.deepEqual(shown, [], `#${id} ${listed.title}: no file is counted or listed`);
      assert.deepEqual(vscodeChangesetCatalogue(chat, session), [], `#${id} ${listed.title}: VS Code gets a catalogue, so it stops waiting for one and shows no earlier session's count`);
    }
  }
  assert.equal(summaries.find(item => item.resource === 'unfold:/wi-205')!.activity, 'Ready for review · PR #42', 'the pull request that holds the change is named');
});

test('a Work Item\'s chat opens its panel in the VS Code editor window the person\'s extension registered last, and in no other person\'s', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await login(f.server.url, 'op-1', password);
  const register = (body: Json, cookie = op.cookie) => request(f.server.url, '/api/agent-host/editor-window', { method: 'PUT', cookie, body });
  const lead = async () => {
    const client = await f.attach('op-1');
    const chat = (await client.rpc('subscribe', { channel: defaultChatOf('unfold:/wi-205') })).snapshot.state;
    client.close();
    return chat.turns[0].responseParts.find((part: Json) => part.id === 'wi-205-open-elsewhere');
  };
  const pullRequest = '[Pull request #42 ↗](https://forge.invalid/pulls/42)';
  assert.deepEqual(await lead(), { kind: 'markdown', id: 'wi-205-open-elsewhere', content: `${pullRequest}\n\n` }, 'without a registered window or a public address only the pull request opens elsewhere');

  assert.equal((await register({ protocol: 'vscode', windowId: '3' })).status, 200);
  assert.equal((await register({ protocol: 'vscode', windowId: '7' })).status, 200, 'the window focused last replaces the one before');
  assert.deepEqual(await lead(), { kind: 'markdown', id: 'wi-205-open-elsewhere', content: `[Open the Work Item in VS Code](vscode://unfold-hq.unfold-workbench/work-item?id=205&windowId=7) · ${pullRequest}\n\n` });

  for (const body of [{ protocol: 'javascript', windowId: '7' }, { protocol: 'vscode', windowId: '7&id=1' }, { protocol: 'vscode' }]) {
    const refused = await register(body);
    assert.equal(refused.status, 400, refused.text);
    assert.equal(refused.body.error.code, 'invalid_editor_window');
  }
  const viewer = await login(f.server.url, 'viewer-2', password);
  assert.equal((await register({ protocol: 'vscode', windowId: '9' }, viewer.cookie)).status, 403, 'a viewer has no Agents window to link from');
  const peer = await f.attach('viewer-2');
  const seen = (await peer.rpc('subscribe', { channel: defaultChatOf('unfold:/wi-205') })).snapshot.state;
  assert.ok(!JSON.stringify(seen).includes('unfold-hq.unfold-workbench'), 'another person never gets the owner\'s window');

  const forgotten = await request(f.server.url, '/api/agent-host/editor-window', { method: 'DELETE', cookie: op.cookie });
  assert.deepEqual(forgotten.body, { forgotten: true });
  assert.equal((await lead()).content, `${pullRequest}\n\n`, 'signing out forgets the window');
});

test('a Work Item session\'s Agents window link goes to the people Ploeg lets open it, in their window\'s spelling', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await login(f.server.url, 'op-1', password);
  const link = async (id: string, cookie = op.cookie) => request(f.server.url, `/api/agent-host/work-items/${id}/link`, { cookie });
  const before = await link('205');
  assert.equal(before.status, 200, before.text);
  assert.equal(before.body.session, 'ahp-session:/wi-205');
  assert.equal(before.body.attached, false);
  assert.ok(!/tkn|connectionToken/.test(before.text), 'a link never carries a connection token');
  assert.equal(before.body.links.stable, `vscode://agents/agent-host-session/ahp-session/wi-205?connectionAuthority=${agentHostAuthority(before.body.address)}`);
  await f.attach('op-1');
  const after = await link('205');
  assert.equal(after.body.attached, true);
  assert.equal(after.body.session, 'unfold:/wi-205', 'the session URI this person\'s 1.141-style Agents window lists');
  assert.ok(after.body.links.insiders.startsWith('vscode-insiders://agents/agent-host-session/unfold/wi-205?connectionAuthority='));
  assert.equal((await link('209')).status, 404, 'another team\'s Work Item has no link for this person');
  assert.equal((await link('210')).status, 404, 'work the removed agent engine started has no session to open');
  assert.equal((await link('999')).status, 404);
  assert.equal((await link('wi-205')).status, 404, 'the id is Ploeg\'s Work Item id');
  const viewer = await login(f.server.url, 'viewer-2', password);
  assert.equal((await link('205', viewer.cookie)).status, 403, 'a viewer cannot attach an Agents window, so gets no link');
});

const knownSecret = 'test-admin-password-314159';
const runChatOf = (publicId: string, runId: string) => runChatChannel(`unfold:/${publicId}`, `ploeg-run-${runId}`);
const transcriptReads = (state: World, runId: string) => state.seen.filter(path => path.startsWith(`runs/${runId}/transcript`));

function runningBuilder(state: World): void {
  state.details.get('202')!.runs[0].keyAlias = 'ploeg-abc123';
  state.transcripts.set('301', [
    { seq: 1, at: minutesAgo(3), kind: 'message', text: 'Reading the order totals.' },
    { seq: 2, at: minutesAgo(2), kind: 'tool_call', toolCallId: 'call-1', title: 'Run the tests', toolKind: 'execute', status: 'in_progress', input: '{"command":"npm test"}' },
  ]);
  state.logRows.push(
    { _time: minutesAgo(3), _msg: `starting acp agent trace=ploeg-abc123 echo ${knownSecret}`, pod: 'sbx-ploeg-worker-delivery-builder-abc12-x1y2z', container: 'worker', traced: true },
    { _time: minutesAgo(2.5), _msg: 'sandbox claim ready', pod: 'ploeg-worker-delivery-builder-abc12-x1y2z', container: 'launcher', traced: false },
  );
}

test('a watched running Run shows its transcript and both pod logs in its chat, and a new entry past the cursor reaches the subscriber, redacted', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  runningBuilder(f.state);
  const op = await f.attach('op-1');
  await op.rpc('subscribe', { channel: 'unfold:/wi-202' });
  const channel = runChatOf('wi-202', '301');
  const chat = (await op.rpc('subscribe', { channel })).snapshot.state;
  const parts: Json[] = chat.activeTurn.responseParts;
  assert.equal(parts[0].content, liveRunNotice('Implementer', true), 'the notice says the transcript is live');
  const logs = parts.find(part => part.kind === 'toolCall' && part.toolCall.toolName === podLogsToolName)!.toolCall;
  assert.deepEqual(logs.content, [{ type: 'terminal', resource: 'ahp-terminal:/wi-202/301', title: 'Pod logs', isPty: false }]);
  assert.equal(typeof logs.toolInput, 'string', 'VS Code 1.142 attaches a terminal only to a tool call with a string input');
  assert.deepEqual(parts.filter(part => part.kind === 'markdown').map(part => part.content), ['Reading the order totals.']);
  const tests = parts.find(part => part.kind === 'toolCall' && part.toolCall.displayName === 'Run the tests')!.toolCall;
  assert.equal(tests.status, 'running');
  assert.equal(tests.toolInput, '{"command":"npm test"}');

  const terminal = (await op.rpc('subscribe', { channel: logs.content[0].resource })).snapshot.state;
  const output = terminal.content[0].value as string;
  assert.match(output, /\[sandbox\] starting acp agent/);
  assert.match(output, /\[worker\] sandbox claim ready/, 'the worker pod that claimed the sandbox is found by name');
  assert.ok(!output.includes(knownSecret) && output.includes('[redacted]'), 'a configured secret never reaches a pod-log terminal');
  assert.equal(terminal.lifecycle.status, 'running');

  f.state.transcripts.get('301')!.push(
    { seq: 3, at: minutesAgo(1), kind: 'tool_output', toolCallId: 'call-1', text: `ok 12 tests; printed ${knownSecret}` },
    { seq: 4, at: minutesAgo(1), kind: 'tool_call', toolCallId: 'call-1', title: 'Run the tests', toolKind: 'execute', status: 'completed' },
  );
  f.state.logRows.push({ _time: minutesAgo(0.5), _msg: 'npm test finished', pod: 'sbx-ploeg-worker-delivery-builder-abc12-x1y2z', container: 'worker', traced: true });
  await f.host.runLive.tick('202', '301');
  assert.ok(transcriptReads(f.state, '301').some(path => path.includes('after=2')), 'the poller reads after the cursor it reached');
  const completed = await op.until(message => action(message, channel, 'chat/toolCallComplete'));
  assert.equal(completed.params.action.toolCallId, tests.toolCallId);
  assert.equal(completed.params.action.result.success, true);
  assert.deepEqual(completed.params.action.result.content, [{ type: 'text', text: 'ok 12 tests; printed [redacted]' }]);
  const data = await op.until(message => action(message, 'ahp-terminal:/wi-202/301', 'terminal/data'));
  assert.match(data.params.action.data, /npm test finished\n$/);
  assert.ok(!data.params.action.data.includes('sandbox claim ready'), 'only lines past the log cursor are sent');
  assert.ok(!JSON.stringify(op.inbox).includes(knownSecret));
});

test('nothing polls a Run without a subscriber, one poller serves every viewer, and it stops when the last one leaves or the Run finishes', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  runningBuilder(f.state);
  const op = await f.attach('op-1');
  const viewer = await f.attach('viewer-2');
  await op.rpc('subscribe', { channel: 'unfold:/wi-202' });
  await f.host.workItems.tick();
  assert.equal(f.host.runLive.polling('202', '301'), false);
  assert.deepEqual(transcriptReads(f.state, '301'), [], 'a session subscriber alone reads no transcript');
  const channel = runChatOf('wi-202', '301');
  await op.rpc('subscribe', { channel });
  await viewer.rpc('subscribe', { channel });
  assert.equal(f.host.runLive.polling('202', '301'), true);
  const before = transcriptReads(f.state, '301').length;
  assert.equal(before, 1, 'the second viewer reuses the first one\'s read');
  await f.host.runLive.tick('202', '301');
  assert.equal(transcriptReads(f.state, '301').length, before + 1, 'one read per tick for two viewers');
  for (const client of [op, viewer]) client.notify('unsubscribe', { channel });
  await settled(op, viewer);
  await f.host.runLive.tick('202', '301');
  assert.equal(f.host.runLive.polling('202', '301'), false);
  assert.equal(transcriptReads(f.state, '301').length, before + 1, 'no read once nobody watches');

  await op.rpc('subscribe', { channel });
  await op.rpc('subscribe', { channel: 'ahp-terminal:/wi-202/301' });
  const run = f.state.details.get('202')!.runs[0];
  Object.assign(run, { state: 'finished', finishedAt: minutesAgo(0), outcome: 'pr_opened' });
  await f.host.runLive.tick('202', '301');
  assert.equal(f.host.runLive.polling('202', '301'), false, 'a finished Run is not read again');
  const exited = await op.until(message => action(message, 'ahp-terminal:/wi-202/301', 'terminal/exited'));
  assert.ok(exited);
  const open = await op.until(message => action(message, channel, 'chat/toolCallComplete') && message.params.action.result.success === false);
  assert.match(open.params.action.result.pastTenseMessage, /did not report a result before the Run ended/);
});

test('a Ploeg outage backs a Run\'s poller off and leaves the session list alone', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  runningBuilder(f.state);
  const op = await f.attach('op-1');
  await op.rpc('subscribe', { channel: runChatOf('wi-202', '301') });
  f.state.down = true;
  await f.host.runLive.tick('202', '301');
  assert.equal(f.host.runLive.polling('202', '301'), true, 'it keeps trying, later');
  assert.ok(workItemsOf(await f.listed(op)).length > 0, 'the Work Item sessions still list, stale');
});

test('a viewer outside the Run\'s team gets neither its chat, its terminal nor its live output', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  runningBuilder(f.state);
  const op = await f.attach('op-1');
  const outsider = await f.attach('viewer-1');
  const leaving = await f.attach('viewer-2');
  await op.rpc('subscribe', { channel: 'ahp-terminal:/wi-202/301' });
  await assert.rejects(outsider.rpc('subscribe', { channel: 'ahp-terminal:/wi-202/301' }), (error: Json) => error.code === -32008, 'a Run someone of its team already watches stays hidden');
  await assert.rejects(outsider.rpc('subscribe', { channel: runChatOf('wi-202', '301') }), (error: Json) => error.code === -32001);
  await leaving.rpc('subscribe', { channel: 'ahp-terminal:/wi-202/301' });
  f.userTeams['viewer-2'] = [];
  f.state.logRows.push({ _time: minutesAgo(0.5), _msg: 'after the team changed', pod: 'sbx-ploeg-worker-delivery-builder-abc12-x1y2z', container: 'worker', traced: true });
  await f.host.runLive.tick('202', '301');
  await op.until(message => action(message, 'ahp-terminal:/wi-202/301', 'terminal/data'));
  await settled(leaving, outsider);
  assert.ok(!leaving.inbox.some(message => message.params?.channel === 'ahp-terminal:/wi-202/301'), 'a person who left the team gets no more output');
  assert.ok(!outsider.inbox.some(message => JSON.stringify(message).includes('after the team changed')));
});

const richTraceback = [
  'last agent message: Error starting the agent',
  '╭───────────────────── Traceback (most recent call last) ─────────────────────╮',
  '│ /root/.local/share/uv/tools/openhands/lib/python3.12/site-packages/openhands/cli/main.py:88 in run │',
  '│                                                                              │',
  '│ ❱  88 │   config = load_config()                                             │',
  '│ /root/.local/share/uv/tools/openhands/lib/python3.12/site-packages/openhands/sdk/mcp/config.py:41 in load_config │',
  '│ /root/.local/share/uv/tools/openhands/lib/python3.12/site-packages/pydantic/main.py:253 in __init__ │',
  '│ /root/.local/share/uv/tools/openhands/lib/python3.12/site-packages/pydantic/_internal/x.py:12 in validate │',
  '╰──────────────────────────────────────────────────────────────────────────────╯',
  'ValidationError: 6 validation errors for MCPConfig',
  'mcpServers.litellm.TransformingStdioMCPServer',
  "  Value error, At least one of 'tools', 'include_tags', or 'exclude_tags' is required [type=value_error]",
].join('\n');

test('a rich or plain traceback condenses to its exception, message and last frames, and other text is left alone', () => {
  const rich = condenseTraceback(richTraceback);
  assert.equal(rich.condensed, true);
  assert.deepEqual(rich.text.split('\n'), [
    'last agent message: Error starting the agent',
    'ValidationError: 6 validation errors for MCPConfig',
    'mcpServers.litellm.TransformingStdioMCPServer',
    "Value error, At least one of 'tools', 'include_tags', or 'exclude_tags' is required [type=value_error]",
    '',
    'Last frames:',
    '  sdk/mcp/config.py:41 in load_config',
    '  site-packages/pydantic/main.py:253 in __init__',
    '  pydantic/_internal/x.py:12 in validate',
  ]);
  assert.ok(!rich.text.includes('╭'));
  const plain = condenseTraceback('Traceback (most recent call last):\n  File "/app/run.py", line 3, in <module>\n    main()\n  File "/app/run.py", line 1, in main\n    raise KeyError("x")\nKeyError: \'x\'');
  assert.deepEqual(plain.text.split('\n'), ["KeyError: 'x'", '', 'Last frames:', '  /app/run.py:3 in <module>', '  /app/run.py:1 in main']);
  assert.deepEqual(condenseTraceback('acp agent did not start'), { text: 'acp agent did not start', condensed: false });
});

test('a failed Run\'s report shows the condensed traceback first and keeps the full output', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  Object.assign(f.state.details.get('204')!.runs[0], { outcome: 'failed', stuckReason: richTraceback, failureReason: 'agent_error' });
  const op = await f.attach('op-1');
  const chat = (await op.rpc('subscribe', { channel: defaultChatOf('unfold:/wi-204') })).snapshot.state;
  const run = chat.turns.flatMap((turn: Json) => turn.responseParts).find((part: Json) => part.kind === 'toolCall').toolCall;
  assert.match(run.error.message, /^last agent message: Error starting the agent · ValidationError: 6 validation errors for MCPConfig/);
  const report = (await op.rpc('subscribe', { channel: run.content[0].resource })).snapshot.state.turns[0].responseParts.find((part: Json) => part.kind === 'markdown').content as string;
  const condensedAt = report.indexOf('ValidationError: 6 validation errors');
  const fullAt = report.indexOf('**Full output**');
  assert.ok(condensedAt > 0 && fullAt > condensedAt, 'the condensed cause comes before the full output');
  assert.ok(report.slice(0, fullAt).includes('Last frames:') && !report.slice(0, fullAt).includes('╭'), 'no box drawing before the full output');
  assert.ok(report.slice(fullAt).includes('pydantic/_internal/x.py:12 in validate │'), 'the full text is still there');
});

test('every client action on a Run\'s pod-log terminal is refused as read-only, with no chat reply, and a message in the Run\'s chat gets its refusal as a reply', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  runningBuilder(f.state);
  const op = await f.attach('op-1');
  const terminal = 'ahp-terminal:/wi-202/301';
  const channel = runChatOf('wi-202', '301');
  await op.rpc('subscribe', { channel: terminal });
  await op.rpc('subscribe', { channel });
  op.notify('dispatchAction', { channel: terminal, clientSeq: 1, action: { type: 'terminal/input', data: 'rm -rf /\r' } });
  const refused = await op.until(message => action(message, terminal, 'terminal/input'));
  assert.equal(refused.params.rejectionReason, readOnlyTerminal);
  const unwatched = 'ahp-terminal:/wi-209/1';
  op.notify('dispatchAction', { channel: unwatched, clientSeq: 3, action: { type: 'terminal/input', data: 'ls\r' } });
  assert.equal((await op.until(message => action(message, unwatched, 'terminal/input'))).params.rejectionReason, 'Terminal not found', 'a terminal the person does not watch is not confirmed to exist');
  op.notify('dispatchAction', { channel, clientSeq: 2, action: { type: 'chat/turnStarted', turnId: 'mine-1', message: { text: 'go faster', origin: { kind: 'user' } } } });
  const reply = await op.until(message => action(message, channel, 'chat/responsePart'));
  assert.match(reply.params.action.part.content, /read-only/);
  await settled(op);
  assert.ok(!op.inbox.some(message => message.params?.channel === terminal && message.params.action?.type !== 'terminal/input'), 'nothing but the refusal on the terminal');
});

const usageSpelling = { session: 'unfold:/wi-220', chat: 'ahp-chat://unfold/wi-220' };
function usageDetail(usage: Record<string, Json | null>, shape: Partial<Shape> = {}) {
  const raw = workItem('220', { state: 'awaiting_review', pullRequest: 44, runs: [{ id: '311', role: 'implementer', round: 1 }, { id: '312', role: 'reviewer', round: 1 }, { id: '313', role: 'reviewer', round: 2 }], ...shape });
  for (const run of raw.runs) { run.usage = usage[run.id] ?? null; run.costStatus = run.usage?.costUsd === undefined ? 'unknown' : 'observed'; }
  return parseDetail({ schemaVersion: '1.0', ...raw });
}
const roundTurns = (parsed: ReturnType<typeof parseDetail>) => {
  const entry = { workItemId: parsed.item.id, publicId: workItemSessionId(parsed.item.id), item: parsed.item, activity: workItemActivity(parsed.item), stale: false };
  return workItemChatState(entry, parsed, usageSpelling, { session: 0, chat: 0 });
};
const reported = (input: number, output: number, extra: Json = {}) => ({ inputTokens: input, outputTokens: output, costUsd: 0.1, ...extra });

test('a finished Round shows the summed tokens its Runs reported, cache reads and one shared model only when Ploeg reports them, and a Round without reported usage shows none', () => {
  const sonnet = { 'claude-sonnet-4-5': { inputTokens: 1 } };
  const chat = roundTurns(usageDetail({ '311': reported(1200, 300, { cacheReadInputTokens: 5000, modelUsage: sonnet }), '312': reported(800, 100, { cacheReadInputTokens: 2000, modelUsage: sonnet }) }));
  assert.deepEqual(chat.turns.map((turn: Json) => turn.usage), [undefined, { inputTokens: 2000, outputTokens: 400, cacheReadTokens: 7000, model: 'claude-sonnet-4-5' }, undefined], 'Round 2 has a Run whose usage Ploeg has not reported: no usage, not zero');
  const mixed = roundTurns(usageDetail({ '311': reported(1200, 300, { cacheReadInputTokens: 5000, modelUsage: sonnet }), '312': reported(800, 100, { modelUsage: { 'claude-opus-4-1': {} } }) }));
  assert.deepEqual(mixed.turns[1].usage, { inputTokens: 2000, outputTokens: 400 }, 'two models name none, and a Run without cache reads leaves them out');
  const several = roundTurns(usageDetail({ '311': reported(1, 2, { modelUsage: { ...sonnet, 'claude-haiku-4-5': {} } }), '312': reported(3, 4, { modelUsage: sonnet }) }));
  assert.equal(several.turns[1].usage.model, undefined, 'a Run that reports more than one model names none');
  const partial = roundTurns(usageDetail({ '311': reported(1200, 300), '312': { costUsd: 0.1 } }));
  assert.equal(partial.turns[1].usage, undefined, 'a Run without token counts leaves the Round without usage');
});

test('a Ploeg Run\'s own chat names the harness Ploeg reported for it, and no harness when Ploeg reported none', () => {
  const raw = workItem('220', { state: 'awaiting_review', pullRequest: 44, runs: [{ id: '311', role: 'implementer', round: 1 }, { id: '312', role: 'reviewer', round: 1 }, { id: '313', role: 'reviewer', round: 2 }] });
  const run = (id: string) => raw.runs.find((entry: Json) => entry.id === id);
  run('311').harness = 'claude-code';
  run('312').harness = 'Not A Harness!';
  delete run('313').harness;
  const parsed = parseDetail({ schemaVersion: '1.0', ...raw });
  const heading = (runId: string) => workItemRunChatState(parsed, `ploeg-run-${runId}`, usageSpelling)!.turns[0].message.text;
  assert.equal(heading('311'), 'Implementer · Round 1 · harness claude-code');
  assert.equal(heading('312'), 'Reviewer · Round 1', 'a harness value Unfold cannot read names none');
  assert.equal(heading('313'), 'Reviewer · Round 2', 'a Ploeg that reports no harness gets no harness line');
});

test('a Round still running and a deterministic demo Work Item show no usage', () => {
  const running = usageDetail({ '311': reported(1200, 300) }, { state: 'leased', runs: [{ id: '311', role: 'implementer', round: 1 }, { id: '312', role: 'reviewer', round: 1, state: 'running' }] });
  const chat = roundTurns(running);
  assert.equal(chat.activeTurn.usage, undefined);
  const demo = usageDetail({ '311': reported(1200, 300), '312': reported(800, 100), '313': reported(1, 1) });
  assert.ok(roundTurns({ ...demo, demo: true }).turns.every((turn: Json) => turn.usage === undefined), 'no model was called, so no usage is shown');
  assert.ok(!workItemTranscriptActions({ ...running, demo: true }, { ...demo, demo: true }, usageSpelling).some(routed => routed.action.type === 'chat/usage'));
});

test('a Round that finishes between two reads reports its usage before the turn completes', () => {
  const before = usageDetail({ '311': reported(1200, 300) }, { state: 'leased', runs: [{ id: '311', role: 'implementer', round: 1 }, { id: '312', role: 'reviewer', round: 1, state: 'running' }] });
  const after = usageDetail({ '311': reported(1200, 300), '312': reported(800, 100) }, { state: 'leased', runs: [{ id: '311', role: 'implementer', round: 1 }, { id: '312', role: 'reviewer', round: 1 }, { id: '313', role: 'reviewer', round: 2, state: 'running' }] });
  const chat = workItemTranscriptActions(before, after, usageSpelling).filter(routed => routed.to === 'chat').map(routed => routed.action);
  const usage = chat.findIndex(action => action.type === 'chat/usage');
  assert.deepEqual(chat[usage], { type: 'chat/usage', turnId: 'wi-220-round-1-1', usage: { inputTokens: 2000, outputTokens: 400 } });
  assert.equal(chat[usage + 1].type, 'chat/turnComplete');
  assert.equal(chat.filter(action => action.type === 'chat/usage').length, 1, 'the Round still running reports none');
});

test('an initialize while Ploeg cannot be read leaves the Work Item channels out, answers with the root snapshot, and announces no removal', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  await f.attach('op-1');
  f.state.down = true;
  const client = connect(`${f.server.url.replace(/^http/, 'ws')}/?tkn=${f.host.issueToken({ id: 'op-1', name: 'op-1', role: 'operator' })}`);
  t.after(() => client.close());
  await client.open;
  const session = 'unfold:/wi-202';
  const initialized = await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: `op-1-${randomBytes(3).toString('hex')}`, clientInfo: { name: 'vscode-agents-window' }, initialSubscriptions: ['ahp-root://', session, defaultChatOf(session)] });
  assert.deepEqual(initialized.snapshots.map((snapshot: Json) => snapshot.resource), ['ahp-root://']);
  await settled(client);
  assert.ok(!client.inbox.some(message => message.method === 'root/sessionRemoved'), 'a Work Item Ploeg cannot read now is not gone');
});

test('a reconnect while Ploeg cannot be read answers with the other snapshots, leaves the Work Item channels out, and announces no removal', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const url = `${f.server.url.replace(/^http/, 'ws')}/?tkn=${f.host.issueToken({ id: 'op-1', name: 'op-1', role: 'operator' })}`;
  const clientId = `op-1-${randomBytes(3).toString('hex')}`;
  const asleep = connect(url);
  t.after(() => asleep.close());
  await asleep.open;
  await asleep.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId, clientInfo: { name: 'vscode-agents-window' }, initialSubscriptions: ['ahp-root://'] });
  asleep.close();
  await closed(asleep.socket);
  f.state.down = true;
  const client = connect(url);
  t.after(() => client.close());
  await client.open;
  const session = 'unfold:/wi-202';
  const reconnected = await client.rpc('reconnect', { channel: 'ahp-root://', clientId, lastSeenServerSeq: 0, subscriptions: ['ahp-root://', session, defaultChatOf(session)] });
  assert.equal(reconnected.type, 'snapshot');
  assert.deepEqual(reconnected.snapshots.map((snapshot: Json) => snapshot.resource), ['ahp-root://'], 'the root, whose state Ploeg does not hold');
  assert.ok(f.state.seen.includes('work-items/202'), 'the host asked Ploeg for the Work Item');
  await settled(client);
  assert.ok(!client.inbox.some(message => message.method === 'root/sessionRemoved'), 'a Work Item Ploeg cannot read now is not gone');
});
