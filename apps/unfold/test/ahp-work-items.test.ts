import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PloegClient, nowItem, type PloegItem } from '../src/ploeg.ts';
import { listReason, waitingGroup } from '../public/core/reasons.js';
import { money } from '../public/core/format.js';
import { briefText, isPullRequestBannerPrompt, noAgentMessages, noRunMessages, ploegRunToolName, roundDiagram, sessionArtifactsMetaKey, workItemActivity, workItemArtifacts, workItemBannerReply, workItemChatState, workItemMessageRefusal, workItemRefusals, workItemSessionId, workItemTranscriptActions } from '../src/ahp/work-items.ts';
import { workItemCommandText } from '../src/ahp/work-item-commands.ts';
import { action, closed, connect, defaultChatOf, vscode1147ChatModel, vscode1147Truncation, type Json } from './ahp-support.ts';
import { commanding, fixture, minutesAgo, picked, runTemplate, workItem, world, type World, settled, workItemsOf } from './ahp-work-items-support.ts';
import { testTimeout } from './timeframes.ts';

test('every Ploeg state maps to the Agents window status and activity of ADR 0023', () => {
  const item = (id: string) => world().details.get(id)!.item as PloegItem;
  const runs = world().details.get('202')!.runs;
  const cases: Array<[string, string, string, unknown?]> = [
    ['201', 'idle', 'Queued for delivery'],
    ['202', 'inProgress', `Implementer · Round 1 · ${money(0.5)}/${money(3)}`, runs],
    ['203', 'inputNeeded', 'Waiting for approval'],
    ['204', 'inputNeeded', 'Agent is stuck'],
    ['205', 'inputNeeded', 'Ready for review · PR #42'],
    ['206', 'error', ''],
    ['207', 'idle', 'Merged'],
    ['208', 'idle', 'An operator cancelled it'],
  ];
  for (const [id, status, activity, extra] of cases) {
    const mapped = workItemActivity(item(id), (extra as PloegItem[] | undefined) as never);
    assert.equal(mapped.status, status, `Work Item ${id} (${item(id).state})`);
    if (activity) assert.equal(mapped.activity, activity, `Work Item ${id}`);
  }
  const ownWork = { by: 'anna', name: 'Anna', mine: false, branch: 'own/x', startedAt: '2026-12-30T08:00:00Z', pullRequest: null, reviewWhenOpened: false, reviewRequestedAt: null, handedOverAt: null, canReview: true };
  assert.equal(workItemActivity({ ...item('204'), ownWork }).status, 'idle', 'a person does it themselves, so it waits on nobody');
  assert.ok(workItemActivity(item('204')).reason?.chip, 'a needs-human stop carries its reason chip');
  assert.ok(workItemActivity(item('206')).reason, 'a stale item carries why');
  assert.equal(workItemActivity({ ...item('201'), state: 'ingested' }).activity, 'Queued for delivery');
  assert.equal(workItemActivity({ ...item('205'), pullRequest: undefined }).activity, 'Ready for review', 'no PR number Ploeg did not report');
  assert.equal(workItemActivity({ ...item('207'), pullRequest: undefined }).activity, 'Done', 'done without a pull request is not called merged');
});

test('a Work Item handed off from any channel joins the list on the next poll, attributed to whoever handed it off, and its chat opens with that brief', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  const admin = await f.attach('admin');
  await f.listed(op); await f.listed(admin);
  await f.host.workItems.tick();
  const admitted = workItem('212', { state: 'queued', updated: minutesAgo(0) });
  admitted.item = { ...admitted.item, provider: 'manual', externalId: '', url: '', title: 'Show the delivery window on the order summary' };
  f.state.details.set('212', admitted);
  f.state.events.push({ id: '1004', at: minutesAgo(0), actor: 'operator:unfold:op-1', action: 'operator.work_item.admitted', workItemId: '212', team: 'delivery', detail: {} });
  await f.host.workItems.tick();
  const added = await op.until(message => message.method === 'root/sessionAdded' && message.params.summary.resource === 'unfold:/wi-212');
  assert.equal(added.params.summary.title, '#212 Show the delivery window on the order summary');
  assert.equal(added.params.summary.activity, 'Queued for delivery · handed off by you', 'the person who handed it off reads "you"');
  const seenByAdmin = await admin.until(message => message.method === 'root/sessionAdded' && message.params.summary.resource === 'unfold:/wi-212');
  assert.equal(seenByAdmin.params.summary.activity, 'Queued for delivery · handed off by op-1', 'anyone else reads their name');

  const chat = (await op.rpc('subscribe', { channel: defaultChatOf('unfold:/wi-212') })).snapshot.state;
  assert.equal(chat.activeTurn, undefined);
  assert.deepEqual(chat.turns.map((turn: Json) => [turn.id, turn.message.text, turn.state]), [['wi-212-brief', 'Show the delivery window on the order summary', 'complete']], 'a queued Work Item\'s chat is not empty');
  assert.equal(chat.turns[0].responseParts.at(-1).content, 'Handed off by you. Team delivery runs it.');
  assert.equal(briefText(f.state.details.get('201')!.item as PloegItem), 'From Demo fixture task T-201. Team delivery runs it.', 'tracker work names its task');
  assert.equal(briefText({ ...(f.state.details.get('201')!.item as PloegItem), provider: 'ploeg', sourceWorkItemId: '205' }), 'Proposed by an agent while it worked on #205. Team delivery runs it.');

  f.state.details.set('212', { ...workItem('212', { state: 'leased', updated: minutesAgo(0), runs: [{ id: '312', role: 'implementer', round: 1, state: 'running' }] }), item: { ...admitted.item, state: 'leased', updatedAt: new Date().toISOString(), latestShift: workItem('212', { state: 'leased' }).item.latestShift } });
  f.state.events.push({ id: '1005', at: minutesAgo(0), actor: 'ploegd:dispatch', action: 'lease.granted', workItemId: '212', team: 'delivery', detail: {} });
  await f.host.workItems.tick();
  const running = await op.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-212');
  assert.equal(running.params.changes.activity, `Implementer · Round 1 · ${money(0)}/${money(3)}`, 'once it runs, the line shows who works and the spend so far');
  const round = await op.until(message => action(message, defaultChatOf('unfold:/wi-212'), 'chat/turnStarted'));
  assert.equal(round.params.action.message.text, 'Round 1', 'the Round follows the brief live');
});

test('a viewer lists the open and recently finished Work Items of their teams, open first', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  const work = workItemsOf(await f.listed(op));
  assert.deepEqual(work.map(item => item.resource), ['unfold:/wi-202', 'unfold:/wi-205', 'unfold:/wi-206', 'unfold:/wi-204', 'unfold:/wi-203', 'unfold:/wi-201', 'unfold:/wi-207', 'unfold:/wi-208'],
    'open by last change, then finished in the last 14 days; no research item, no operator-owned item, nothing finished 20 days ago');
  const byId = new Map(work.map(item => [item.resource.slice('unfold:/'.length), item]));
  assert.equal(byId.get('wi-205')!.title, '#205 Work Item 205');
  assert.equal(byId.get('wi-205')!.provider, 'unfold');
  assert.equal(byId.get('wi-205')!.status & 24, 24, 'awaiting review needs the person');
  assert.equal(byId.get('wi-205')!.activity, 'Ready for review · PR #42');
  assert.equal(byId.get('wi-202')!.status & 8, 8);
  assert.equal(byId.get('wi-206')!.status & 2, 2);
  assert.equal(byId.get('wi-201')!.status & 1, 1);
  assert.deepEqual(byId.get('wi-205')!._meta['unfold.workItem'].pullRequest, { url: 'https://forge.invalid/pulls/42', number: 42 });
  assert.equal(byId.get('wi-205')!._meta['unfold.workItem'].readOnly, true);

  const admin = await f.attach('admin');
  assert.ok(workItemsOf(await f.listed(admin)).some(item => item.resource === 'unfold:/wi-209'), 'an administrator sees every team');
  const viewer = await f.attach('viewer-1');
  assert.deepEqual(workItemsOf(await f.listed(viewer)), [], 'a viewer without a Ploeg team sees no Work Item');
  await assert.rejects(op.rpc('subscribe', { channel: 'unfold:/wi-209' }), (error: Json) => error.code === -32001, 'another team\'s Work Item is not found');
  await assert.rejects(viewer.rpc('subscribe', { channel: 'unfold:/wi-205' }), (error: Json) => error.code === -32001);
  await assert.rejects(op.rpc('subscribe', { channel: 'unfold:/wi-210' }), (error: Json) => error.code === -32001, 'work the removed agent engine started has no session here');
});

test('a Work Item session names its pull request and tracker issue under VS Code\'s session artifacts key, with GitHub only for github.com, and offers no merge', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const onGitHub = f.state.details.get('205')!.item;
  Object.assign(onGitHub, { provider: 'github', externalId: 'acme/order-service#7', url: 'https://github.com/acme/order-service/issues/7', pullRequest: { ...onGitHub.pullRequest, url: 'https://github.com/acme/order-service/pull/42' } });
  Object.assign(f.state.details.get('207')!.item, { url: 'https://tracker.invalid/tasks/T-207' });
  const op = await f.attach('op-1');
  const work = new Map(workItemsOf(await f.listed(op)).map(item => [item.resource, item]));
  assert.deepEqual(work.get('unfold:/wi-205')!._meta[sessionArtifactsMetaKey], [
    { id: 'wi-205-issue', type: 'issue', label: 'GitHub task acme/order-service#7', isArtifact: false, link: 'https://github.com/acme/order-service/issues/7', isGitHub: true },
    { id: 'wi-205-pull-request', type: 'pullRequest', label: 'Pull request #42', isArtifact: true, link: 'https://github.com/acme/order-service/pull/42', isGitHub: true },
  ], 'a github.com pull request and issue, which VS Code polls CI for with the person\'s own sign-in');
  assert.deepEqual(work.get('unfold:/wi-207')!._meta[sessionArtifactsMetaKey].map((artifact: Json) => [artifact.type, artifact.link, artifact.isGitHub]), [['issue', 'https://tracker.invalid/tasks/T-207', false], ['pullRequest', 'https://forge.invalid/pulls/41', false]], 'another forge\'s pull request is a plain link, without CI');
  assert.equal(work.get('unfold:/wi-201')!._meta[sessionArtifactsMetaKey], undefined, 'no pull request and no tracker link, no artifacts');
  assert.deepEqual(work.get('unfold:/wi-205')!._meta['unfold.workItem'].pullRequest, { url: 'https://github.com/acme/order-service/pull/42', number: 42 }, 'Unfold\'s own key stays for other clients');
  assert.deepEqual(workItemArtifacts({ ...(onGitHub as PloegItem), provider: 'manual', url: 'https://github.com/acme/order-service/issues/7', pullRequest: undefined }), [], 'a hand-off names no tracker issue');
  assert.deepEqual(workItemArtifacts({ ...(onGitHub as PloegItem), pullRequest: { ...(onGitHub as PloegItem).pullRequest!, url: 'javascript:alert(1)' } }).map(artifact => artifact.type), ['issue'], 'only a web link becomes an artifact');

  const session = (await op.rpc('subscribe', { channel: 'unfold:/wi-205' })).snapshot.state;
  const chat = (await op.rpc('subscribe', { channel: defaultChatOf('unfold:/wi-205') })).snapshot.state;
  assert.equal(session._meta[sessionArtifactsMetaKey].length, 2, 'the subscribed session carries the same artifacts');
  assert.deepEqual([session.changesets, chat.changesets], [[], []], 'no changeset, so no pull-request operation and no Merge in VS Code\'s Inbox');
  assert.equal(work.get('unfold:/wi-205')!.changesets, undefined);

  Object.assign(f.state.details.get('201')!.item, { state: 'awaiting_review', updatedAt: new Date().toISOString(), pullRequest: { url: 'https://github.com/acme/order-service/pull/44', number: 44, mergeState: 'clean', baseBranch: 'main', headSha: 'fed', checkedAt: minutesAgo(0) } });
  f.state.events.push({ id: '1004', at: minutesAgo(0), actor: 'ploegd:writer', action: 'work_item.awaiting_review', workItemId: '201', team: 'delivery', detail: {} });
  await f.host.workItems.tick();
  const opened = await op.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-201');
  assert.equal(opened.params.changes._meta[sessionArtifactsMetaKey].at(-1).link, 'https://github.com/acme/order-service/pull/44', 'a pull request that opens later reaches the list without a new listing');
});

test('a Work Item\'s session takes no review comments, so it names no annotations channel', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  const work = workItemsOf(await f.listed(op));
  assert.ok(work.length > 0);
  assert.ok(work.every(item => item.annotations === undefined), 'no Work Item names a channel');
  assert.equal((await op.rpc('subscribe', { channel: 'unfold:/wi-205' })).snapshot.state.annotations, undefined, 'nor in its state');
});

test('a Work Item\'s chat is one turn per Round with each Run a ploeg_run subagent, and no message Ploeg did not record', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  const session = (await op.rpc('subscribe', { channel: 'unfold:/wi-205' })).snapshot.state;
  assert.equal(session.defaultChat, defaultChatOf('unfold:/wi-205'));
  assert.deepEqual(session.inputNeeded, []);
  assert.deepEqual(session.changesets, []);
  assert.equal(session.chats.length, 3, 'the default chat and one read-only chat per Run');
  const chat = (await op.rpc('subscribe', { channel: session.defaultChat })).snapshot.state;
  assert.equal(chat.activeTurn, undefined);
  assert.deepEqual(chat.turns.map((turn: Json) => turn.message.text), ['Work Item 205', 'Round 1', 'Round 2'], 'the brief comes first, then one turn per Round');
  assert.ok(chat.turns.every((turn: Json) => turn.message.origin.kind === 'systemNotification' && turn.state === 'complete'));
  assert.deepEqual(chat.turns[0].responseParts.at(-1), { kind: 'markdown', id: 'wi-205-brief-origin', content: briefText(f.state.details.get('205')!.item as PloegItem) });
  const parts = chat.turns.slice(1).flatMap((turn: Json) => turn.responseParts);
  assert.deepEqual(parts.filter((part: Json) => part.kind === 'toolCall').map((part: Json) => [part.toolCall.toolName, part.toolCall.displayName, part.toolCall.status, part.toolCall._meta.toolKind]), [[ploegRunToolName, 'Implementer', 'completed', 'subagent'], [ploegRunToolName, 'Reviewer', 'completed', 'subagent']]);
  assert.deepEqual(parts.filter((part: Json) => part.kind === 'markdown').map((part: Json) => part.content), [
    '**Implementer opened the [pull request #42](https://forge.invalid/pulls/42).** Rounded half up in the order totals. Open Implementer above for the full report.',
    '```mermaid\nflowchart LR\n  r1["Implementer#58; finished #40;pr opened#41;"]\n```',
    '**Reviewer approved.** The change is correct. Open Reviewer above for the full report.',
    '```mermaid\nflowchart LR\n  r1["Reviewer#58; approved"]\n```',
  ], 'each finished Run gets one line of what Ploeg recorded for it, and no agent message is invented');
  assert.deepEqual(parts.filter((part: Json) => part.kind === 'systemNotification').map((part: Json) => part.content), [noAgentMessages]);
  const reviewer = parts.find((part: Json) => part.kind === 'toolCall' && part.toolCall.displayName === 'Reviewer').toolCall;
  assert.equal(reviewer.pastTenseMessage, 'Reviewer approved');
  assert.deepEqual(reviewer.content[1], { type: 'text', text: 'The change is correct.' });
  const runChat = (await op.rpc('subscribe', { channel: reviewer.content[0].resource })).snapshot.state;
  assert.equal(runChat.interactivity, 'read-only');
  assert.equal(runChat.turns[0].responseParts[0].content, noRunMessages);
  assert.match(runChat.turns[0].responseParts[1].content, /The change is correct\./);
});

const chatOf = (detail: Json) => {
  const item = detail.item as PloegItem;
  const entry = { workItemId: item.id, publicId: workItemSessionId(item.id), item, activity: workItemActivity(item, detail.runs), stale: false };
  return workItemChatState(entry, detail as never, { session: `unfold:/wi-${item.id}`, chat: `unfold:/wi-${item.id}/chat` }, { session: 0, chat: 0 });
};
const mermaidBlocks = (parts: Json[]) => parts.filter((part: Json) => part.kind === 'markdown' && part.content.startsWith('```mermaid'));
const labelsOf = (diagram: string) => [...diagram.matchAll(/^ {2}\w+\["([^"\n]*)"\]$/gm)].map(match => match[1].replace(/#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))));

test('a finished Round\'s turn ends with one diagram of its Runs in order, after their Run reports and verdict lines', () => {
  const detail = workItem('220', { state: 'needs_human', closeReason: 'run stuck: reviewer round 1', runs: [{ id: '401', role: 'implementer', round: 1, summary: 'Changed it.' }, { id: '402', role: 'reviewer', round: 1, summary: 'Looks right.' }, { id: '403', role: 'tester', round: 1, outcome: 'stuck' }] });
  const [, turn] = chatOf(detail).turns;
  const diagrams = mermaidBlocks(turn.responseParts);
  assert.equal(diagrams.length, 1, 'one diagram per finished Round');
  assert.equal(turn.responseParts.at(-1), diagrams[0], 'the diagram ends the turn');
  assert.equal(diagrams[0].id, 'wi-220-round-1-1-diagram');
  assert.deepEqual(turn.responseParts.slice(0, -1).map((part: Json) => part.kind), ['systemNotification', 'toolCall', 'markdown', 'toolCall', 'markdown', 'toolCall', 'markdown'], 'every Run report and verdict line stays before it');
  assert.match(diagrams[0].content, /^```mermaid\nflowchart LR\n[\s\S]*\n {2}r1 --> r2 --> r3\n```$/);
  assert.deepEqual(labelsOf(diagrams[0].content), ['Implementer: finished (pr opened)', 'Reviewer: approved', 'Tester: stopped (stuck)']);
});

test('a Round still running shows no diagram, and the Round that ends gets its diagram before it completes', () => {
  const running = workItem('221', { state: 'leased', runs: [{ id: '411', role: 'implementer', round: 1, summary: 'Changed it.' }, { id: '412', role: 'reviewer', round: 1, state: 'running' }] });
  const chat = chatOf(running);
  assert.ok(chat.activeTurn, 'the Round is open');
  assert.deepEqual(mermaidBlocks(chat.activeTurn.responseParts), [], 'a running Round shows no diagram');
  const finished = workItem('221', { state: 'awaiting_review', pullRequest: 9, runs: [{ id: '411', role: 'implementer', round: 1, summary: 'Changed it.' }, { id: '412', role: 'reviewer', round: 1, summary: 'Fine.' }] });
  const actions = workItemTranscriptActions(running as never, finished as never, { session: 'unfold:/wi-221', chat: 'unfold:/wi-221/chat' }).filter(({ to }) => to === 'chat').map(({ action }) => action);
  const diagram = actions.findIndex(action => action.type === 'chat/responsePart' && action.part.id === 'wi-221-round-1-1-diagram');
  assert.ok(diagram >= 0, 'the Round that ends gets its diagram');
  assert.ok(diagram > actions.findIndex(action => action.type === 'chat/toolCallComplete'), 'after the Run that finished it');
  assert.equal(actions[diagram + 1].type, 'chat/turnComplete', 'right before the turn completes');
});

test('a Role name or outcome with Mermaid syntax in it shows as text and cannot break out of the diagram', () => {
  const hostile = ['re"viewer] x["owned"]', 'a[b]{c}(d)<e>`f`|g|;h', 'x\n  click r1 "https://evil.invalid" blank\n%%{init: {"securityLevel": "loose"}}%%\n```'];
  const detail = workItem('222', { state: 'needs_human', closeReason: 'run stuck', runs: hostile.map((role, index) => ({ id: String(421 + index), role, round: 1, outcome: index === 2 ? 'stuck"] --> y["x' : undefined })) });
  const [diagram] = mermaidBlocks(chatOf(detail).turns[1].responseParts);
  const lines = diagram.content.split('\n');
  assert.deepEqual([...lines.slice(0, 2), ...lines.slice(-2)], ['```mermaid', 'flowchart LR', '  r1 --> r2 --> r3', '```'], 'the diagram keeps its own frame and edges');
  assert.equal(lines.length, 7, 'one line per node, whatever the labels hold');
  assert.ok(lines.slice(2, 5).every((line: string) => /^ {2}r\d\["[\p{L}\p{N} #;]*"\]$/u.test(line)), 'each label is one quoted string of letters, digits, spaces and entity codes');
  assert.doesNotMatch(diagram.content, /^\s*click\b|%%|https:|-->\s*y\[|"\]\s*-->/m, 'no directive, link, init block or extra edge reaches the diagram source');
  assert.equal(diagram.content.match(/```/g)?.length, 2, 'the code fence cannot be closed from a label');
  assert.deepEqual(labelsOf(diagram.content), ['Re"viewer] x["owned"]: finished (pr opened)', 'A[b]{c}(d)<e>`f`|g|;h: finished (pr opened)', `X\n  click r1 "https://evil.invalid" blank\n%%{init: {"securityLevel": "loose"}}%%\n\`\`\`: finished (stuck"] --> y["x)`], 'each label still reads as the text Ploeg sent');
});

test('a Round of more than twelve Runs draws the first twelve and a node that counts the rest', () => {
  const runs = Array.from({ length: 15 }, (_, index) => ({ ...structuredClone(runTemplate), id: String(500 + index), role: `role${index + 1}`, state: 'finished', verdict: '', outcome: 'done', failureReason: null })) as never[];
  const diagram = roundDiagram(runs);
  assert.deepEqual(labelsOf(diagram), [...Array.from({ length: 12 }, (_, index) => `Role${index + 1}: finished (done)`), '3 more Runs']);
  assert.match(diagram, /\n {2}r1 --> r2 --> r3 --> r4 --> r5 --> r6 --> r7 --> r8 --> r9 --> r10 --> r11 --> r12 --> more\n```$/);
  assert.equal(labelsOf(roundDiagram(runs.slice(0, 12))).length, 12, 'twelve Runs need no "more" node');
});

test('the fleet poller follows Ploeg\'s events in order from its cursor and tells only the viewers of the Work Item\'s team', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const admin = await f.attach('admin');
  const op = await f.attach('op-1');
  const viewer = await f.attach('viewer-1');
  await f.listed(op); await f.listed(admin); await f.listed(viewer);
  await op.rpc('subscribe', { channel: defaultChatOf('unfold:/wi-202') });
  await f.host.workItems.tick();
  assert.equal(f.host.workItems.eventCursor, '1003', 'seeded at the newest event');

  f.state.details.set('201', workItem('201', { state: 'leased', updated: minutesAgo(0), runs: [{ id: '310', role: 'implementer', round: 1, state: 'running' }] }));
  f.state.details.set('202', workItem('202', { state: 'leased', spent: 1.25, updated: minutesAgo(0), runs: [{ id: '301', role: 'implementer', round: 1 }, { id: '311', role: 'reviewer', round: 2, state: 'running' }] }));
  f.state.details.set('209', workItem('209', { team: 'research', state: 'awaiting_review', pullRequest: 7, updated: minutesAgo(0), runs: [{ id: '305', role: 'analyst', round: 1 }] }));
  f.state.events.push(
    { id: '1004', at: minutesAgo(0), actor: 'ploegd:dispatch', action: 'lease.granted', workItemId: '201', team: 'delivery', detail: {} },
    { id: '1005', at: minutesAgo(0), actor: 'team:delivery', action: 'run.finished', workItemId: '202', team: 'delivery', detail: {} },
    { id: '1006', at: minutesAgo(0), actor: 'team:research', action: 'work_item.awaiting_review', workItemId: '209', team: 'research', detail: {} },
  );
  await f.host.workItems.tick();
  await settled(op, admin, viewer);
  assert.ok(f.state.seen.includes('events?order=asc&limit=200&after=1003'), `follows ascending from the cursor; saw ${f.state.seen.filter(path => path.startsWith('events')).join(', ')}`);
  assert.equal(f.host.workItems.eventCursor, '1006');
  const changes = op.inbox.filter(message => message.method === 'root/sessionSummaryChanged').map(message => message.params.session);
  assert.deepEqual(changes, ['unfold:/wi-201', 'unfold:/wi-202'], 'in the order of their events, and nothing of the research team');
  const leased = op.inbox.find(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-201')!.params.changes;
  assert.equal(leased.status & 8, 8);
  assert.equal(leased.activity, `Implementer · Round 1 · ${money(0)}/${money(3)}`);
  const chat = defaultChatOf('unfold:/wi-202');
  const completed = await op.until(message => action(message, chat, 'chat/toolCallComplete'));
  assert.equal(completed.params.action.toolCallId, 'ploeg-run-301');
  await op.until(message => action(message, chat, 'chat/turnComplete'));
  const started = await op.until(message => action(message, chat, 'chat/turnStarted'));
  assert.equal(started.params.action.message.text, 'Round 2');
  const order = op.inbox.filter(message => message.method === 'action' && message.params.channel === chat).map(message => message.params.action.type);
  assert.ok(order.indexOf('chat/turnComplete') < order.indexOf('chat/turnStarted'), 'Round 1 ends before Round 2 starts');

  assert.ok(admin.inbox.some(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-209'), 'the administrator sees the research item change');
  assert.ok(!viewer.inbox.some(message => /wi-/.test(JSON.stringify(message.params ?? {}))), 'a viewer without a team hears of no Work Item');
  assert.ok(!op.inbox.some(message => /wi-209/.test(JSON.stringify(message.params ?? {}))), 'op-1 never hears of the research item');

  f.state.down = true;
  await f.host.workItems.tick();
  f.state.events.push({ id: '1007', at: minutesAgo(0), actor: 'ploegd:dispatch', action: 'work_item.queued', workItemId: '203', team: 'delivery', detail: {} });
  f.state.details.set('203', workItem('203', { state: 'queued', updated: minutesAgo(0) }));
  f.state.down = false;
  f.state.seen.length = 0;
  await f.host.workItems.tick();
  await settled(op);
  assert.equal(f.state.seen.find(path => path.startsWith('events')), 'events?order=asc&limit=200&after=1006', 'resumes from its cursor after an outage, without seeding again');
  assert.equal(f.host.workItems.eventCursor, '1007');
  assert.ok(op.inbox.some(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-203' && message.params.changes.activity === 'Queued for delivery'));
});

test('a Work Item keeps its modification time while only Ploeg\'s update time moves, so an acknowledged one stays out of the VS Code Inbox, and takes a new one when its state changes', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  const first = new Map(workItemsOf(await f.listed(op)).map(item => [item.resource, item.modifiedAt]));
  for (const id of ['201', '202', '205']) assert.equal(first.get(`unfold:/wi-${id}`), f.state.details.get(id)!.item.updatedAt, 'a Work Item listed for the first time shows Ploeg\'s update time');
  await f.host.workItems.tick();

  const reviewed = f.state.details.get('205')!.item.updatedAt;
  f.state.details.get('205')!.item.updatedAt = minutesAgo(0);
  f.state.details.set('202', workItem('202', { state: 'leased', spent: 1.25, round: 2, updated: minutesAgo(0), runs: [{ id: '301', role: 'implementer', round: 1 }, { id: '311', role: 'reviewer', round: 2, state: 'running' }] }));
  f.state.events.push(
    { id: '1004', at: minutesAgo(0), actor: 'ploegd:review', action: 'work_item.checked', workItemId: '205', team: 'delivery', detail: {} },
    { id: '1005', at: minutesAgo(0), actor: 'team:delivery', action: 'run.finished', workItemId: '202', team: 'delivery', detail: {} },
  );
  await f.host.workItems.tick();
  await settled(op);
  const changed = (resource: string, after = 0) => op.inbox.slice(after).filter(message => message.method === 'root/sessionSummaryChanged' && message.params.session === resource && 'modifiedAt' in message.params.changes).at(-1)?.params.changes;
  assert.equal(changed('unfold:/wi-205')?.modifiedAt, reviewed, 'the same state, reason, pull request and question keep the time shown');
  assert.equal(changed('unfold:/wi-202')?.activity, `Reviewer · Round 2 · ${money(1.25)}/${money(3)}`, 'the activity line still follows spend and Round');
  assert.equal(changed('unfold:/wi-202')?.modifiedAt, first.get('unfold:/wi-202'), 'spend and Round alone keep the time shown');
  assert.equal(workItemsOf(await f.listed(op)).find(item => item.resource === 'unfold:/wi-205')!.modifiedAt, reviewed, 'a fresh list keeps it too');

  const mark = op.inbox.length;
  const awaiting = minutesAgo(0);
  f.state.details.set('202', workItem('202', { state: 'awaiting_review', pullRequest: 43, updated: awaiting, runs: [{ id: '301', role: 'implementer', round: 1 }, { id: '311', role: 'reviewer', round: 2 }] }));
  f.state.events.push({ id: '1006', at: awaiting, actor: 'team:delivery', action: 'work_item.awaiting_review', workItemId: '202', team: 'delivery', detail: {} });
  await f.host.workItems.tick();
  await settled(op);
  assert.equal(changed('unfold:/wi-202', mark)?.modifiedAt, awaiting, 'running to ready for review takes Ploeg\'s update time');
});

test('a question to a person keeps its input request id across a reconnect, and a new question gets a new id and a new modification time', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  parkedOnQuestions(f.state);
  const opened = (await f.client.rpc('subscribe', { channel: 'unfold:/wi-204' })).snapshot.state;
  const asked = opened.inputNeeded[0].id;
  await f.host.workItems.tick();

  const again = await f.attach('op-1');
  await f.listed(again);
  const reopened = (await again.rpc('subscribe', { channel: 'unfold:/wi-204' })).snapshot.state;
  assert.equal(reopened.inputNeeded[0].id, asked, 'the same question after a reconnect keeps its id');
  assert.equal(reopened.modifiedAt, opened.modifiedAt);

  const detail = f.state.details.get('204')!;
  const moved = minutesAgo(0);
  detail.item.updatedAt = moved;
  Object.assign(detail.questions[0], { answer: 'Away from zero.', answeredBy: 'op-1', waitingForPerson: false });
  detail.questions.push({ id: 'q302-3', shiftId: '9204', runId: '302', role: 'implementer', round: 1, to: 'person', text: 'Also round the tax lines?', answer: null, answeredBy: null, waitingForPerson: true });
  detail.resume.waitingQuestionIds = ['q302-3'];
  const mark = again.inbox.length;
  f.state.events.push({ id: '1004', at: moved, actor: 'team:delivery', action: 'run.question_asked', workItemId: '204', team: 'delivery', detail: {} });
  await f.host.workItems.tick();
  await settled(again);
  const requested = (await again.until(message => action(message, 'unfold:/wi-204', 'session/inputNeededSet') && again.inbox.indexOf(message) >= mark)).params.action.request;
  assert.notEqual(requested.id, asked, 'a new question gets a new id');
  assert.equal(requested.request.questions[0].message, 'Also round the tax lines?');
  const summary = again.inbox.slice(mark).filter(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-204' && 'modifiedAt' in message.params.changes).at(-1)?.params.changes;
  assert.equal(summary?.modifiedAt, moved, 'a new waiting question takes Ploeg\'s update time');
});

test('a message from VS Code 1.147 after its connection slept through a Round is sent, and the chat keeps every Round', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const watching = await f.attach('op-1');
  await f.listed(watching);
  const operator = { id: 'op-1', name: 'op-1', role: 'operator' as const };
  const url = `${f.server.url.replace(/^http/, 'ws')}/?tkn=${f.host.issueToken(operator)}`;
  const session = 'unfold:/wi-202';
  const chat = defaultChatOf(session);
  const clientId = `vscode-1-147-${randomBytes(3).toString('hex')}`;
  const asleep = connect(url);
  t.after(() => asleep.close());
  await asleep.open;
  await asleep.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['1.2.0'], clientId, clientInfo: { name: 'vscode-agents-window' }, initialSubscriptions: ['ahp-root://'] });
  await f.listed(asleep);
  await asleep.rpc('subscribe', { channel: session });
  const opened = (await asleep.rpc('subscribe', { channel: chat })).snapshot.state;
  assert.equal(opened.activeTurn?.id, 'wi-202-round-1-1', 'Round 1 runs while the window is open');
  const known = [...opened.turns.map((turn: Json) => turn.id), opened.activeTurn.id];
  asleep.close();
  await closed(asleep.socket);

  const finished = workItem('202', { state: 'needs_human', closeReason: 'run stuck: implementer round 2', spent: 1.5, updated: minutesAgo(0), runs: [{ id: '301', role: 'implementer', round: 1 }, { id: '307', role: 'implementer', round: 2, outcome: 'stuck' }] });
  f.state.details.set('202', finished);
  f.state.events.push({ id: '1004', at: minutesAgo(0), actor: 'team:delivery', action: 'run.finished', workItemId: '202', team: 'delivery', detail: {} });
  await f.host.workItems.tick();
  await settled(watching);

  const awake = connect(url);
  t.after(() => awake.close());
  await awake.open;
  const reconnected = await awake.rpc('reconnect', { channel: 'ahp-root://', clientId, lastSeenServerSeq: 0, subscriptions: ['ahp-root://', session, chat] });
  const snapshot = reconnected.snapshots.find((entry: Json) => entry.resource === chat).state;
  const rounds = snapshot.turns.map((turn: Json) => turn.id);
  assert.equal(snapshot.activeTurn, undefined);
  assert.equal(rounds.length, known.length + 1, 'the snapshot holds the Round the window slept through');
  await settled(awake);
  const seen = vscode1147ChatModel(snapshot, awake.inbox, chat, 0, known);
  let seq = 0;
  const send = (body: Json) => { const clientSeq = ++seq; awake.notify('dispatchAction', { channel: chat, clientSeq, action: body }); return awake.until(message => message.method === 'action' && message.params.origin?.clientId === clientId && message.params.origin?.clientSeq === clientSeq); };
  const truncation = vscode1147Truncation(seen.state, seen.known);
  if (truncation) { const confirmed = await send(truncation); assert.equal(confirmed.params.rejectionReason, undefined, `Chat history could not be restored: ${confirmed.params.rejectionReason}`); }
  const sent = await send({ type: 'chat/turnStarted', turnId: 'note-1', message: { text: 'Use the decimal rounding helper in totals.ts.', origin: { kind: 'user' } } });
  assert.equal(sent.params.rejectionReason, undefined, 'the message is sent');
  await awake.until(message => action(message, chat, 'chat/inputRequested'));
  assert.equal(f.state.writes.length, 0, 'it restarts nothing without a confirmation');
  const kept = (await awake.rpc('subscribe', { channel: chat })).snapshot.state;
  assert.deepEqual([...kept.turns.map((turn: Json) => turn.id), ...(kept.activeTurn ? [kept.activeTurn.id] : [])].filter((id: string) => id !== 'note-1'), rounds, 'every Round is kept');

  const edited = await send({ type: 'chat/truncated', turnId: rounds[1] });
  assert.equal(edited.params.rejectionReason, workItemRefusals.history, 'an edit of an earlier message is refused and says the history is kept');
});

test('Ploeg events page oldest first from an after cursor, scoped to the caller\'s teams',{ timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  f.state.events.push({ id: '1004', at: minutesAgo(0), actor: 'team:research', action: 'run.started', workItemId: '209', team: 'research', detail: {} });
  const ploeg = new PloegClient(f.server.config);
  const page = await ploeg.events({ id: 'op-1', name: 'op-1', role: 'operator' }, { after: '1001' });
  assert.deepEqual(page.events.map(event => event.id), ['1002', '1003'], 'ascending, and the research event is not op-1\'s');
  assert.equal(page.nextCursor, null);
  assert.ok(f.state.seen.includes('events?order=asc&limit=25&after=1001'));
  await assert.rejects(ploeg.events({ id: 'admin', name: 'admin', role: 'admin' }, { after: '1001', before: '1003' }), /valid page cursor/);
  assert.deepEqual((await ploeg.followEvents('1002')).events.map(event => event.id), ['1003', '1004'], 'the fleet follows every team in the consumer\'s scope');
});

test('a Ploeg outage marks Work Item sessions stale and keeps them listed', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  assert.equal(workItemsOf(await f.listed(op)).length, 8);
  await f.host.workItems.tick();
  f.state.down = true;
  await f.host.workItems.tick();
  await settled(op);
  const stale = op.inbox.filter(message => message.method === 'root/sessionSummaryChanged' && /wi-/.test(message.params.session));
  assert.equal(stale.length, 8, 'each Work Item session is marked');
  assert.ok(stale.every(message => /^Ploeg is unreachable; last known state: /.test(message.params.changes.activity)));
  const items = await f.listed(op);
  assert.equal(workItemsOf(items).length, 8);
  assert.ok(workItemsOf(items).every(item => item._meta['unfold.workItem'].stale === true));

  f.state.down = false;
  op.inbox.length = 0;
  await f.host.workItems.tick();
  await settled(op);
  const recovered = op.inbox.filter(message => message.method === 'root/sessionSummaryChanged' && /wi-/.test(message.params.session));
  assert.equal(recovered.length, 8, 'recovery reads every list again');
  assert.ok(recovered.every(message => !/unreachable/.test(message.params.changes.activity)));
});

test('every change to a Work Item session is refused with what to do instead, and read and archive stay with the viewer', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  const admin = await f.attach('admin');
  await f.listed(op); await f.listed(admin);
  const session = 'unfold:/wi-202';
  const chat = defaultChatOf(session);
  await op.rpc('subscribe', { channel: session });
  await op.rpc('subscribe', { channel: chat });
  f.state.notesRoute = false;
  const dispatch = (channel: string, clientSeq: number, body: Json) => op.notify('dispatchAction', { channel, clientSeq, action: body });
  const answer = (seq: number) => op.until(message => message.method === 'action' && message.params.origin?.clientSeq === seq);
  dispatch(chat, 1, { type: 'chat/turnStarted', turnId: 't1', message: { text: 'Use the other rounding mode', origin: { kind: 'user' } } });
  dispatch(chat, 2, { type: 'chat/pendingMessageSet', kind: 'steering', id: 'p1', message: { text: 'Hurry', origin: { kind: 'user' } } });
  dispatch(chat, 3, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' });
  dispatch(chat, 4, { type: 'chat/turnResume', turnId: 'wi-202-round-1-1' });
  dispatch(session, 5, { type: 'session/titleChanged', title: 'Renamed' });
  dispatch(chat, 6, { type: 'chat/truncated', turnId: 'wi-202-round-1-1' });
  assert.equal((await answer(1)).params.rejectionReason, workItemRefusals.message);
  assert.equal((await answer(2)).params.rejectionReason, workItemRefusals.message);
  assert.equal((await answer(3)).params.rejectionReason, workItemCommandText.confirmStop('202'), 'Stop only asks');
  assert.equal((await answer(4)).params.rejectionReason, workItemRefusals.tryAgain);
  assert.equal((await answer(5)).params.rejectionReason, workItemRefusals.readOnly);
  assert.equal((await answer(6)).params.rejectionReason, workItemRefusals.history);
  await assert.rejects(op.rpc('disposeSession', { channel: session }), (error: Json) => error.code === -32009 && error.message === workItemRefusals.dispose);
  await assert.rejects(op.rpc('createSession', { channel: 'unfold:/wi-999', provider: 'unfold' }), (error: Json) => error.code === -32009, 'a client creates no Work Item');

  dispatch(session, 7, { type: 'session/isArchivedChanged', isArchived: true });
  const archived = await answer(7);
  assert.equal(archived.params.rejectionReason, undefined, 'archiving is the viewer\'s own');
  const mine = workItemsOf(await f.listed(op)).find(item => item.resource === session)!;
  assert.equal(mine.status & 64, 64);
  const theirs = workItemsOf(await f.listed(admin)).find(item => item.resource === session)!;
  assert.equal(theirs.status & 64, 0, 'another person\'s view is unchanged');
});

test('a person\'s unsent draft and half-typed answer on a Work Item reach their own windows and no other person\'s', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  const op = await f.attach('op-1');
  const sameOp = await f.attach('op-1');
  const admin = await f.attach('admin');
  await f.listed(op); await f.listed(sameOp); await f.listed(admin);
  const chat = defaultChatOf('unfold:/wi-202');
  for (const window of [op, sameOp, admin]) await window.rpc('subscribe', { channel: chat });
  const unsent = 'DRAFT-ONLY-MINE-271828';
  const halfTyped = 'ANSWER-ONLY-MINE-314159';
  op.notify('dispatchAction', { channel: chat, clientSeq: 1, action: { type: 'chat/draftChanged', draft: { text: unsent, origin: { kind: 'user' }, attachments: [{ type: 'simple', label: 'Variables', displayKind: 'debug-variable', modelRepresentation: unsent }] } } });
  op.notify('dispatchAction', { channel: chat, clientSeq: 2, action: { type: 'chat/inputAnswerChanged', requestId: 'question-1', answers: { '0': { state: 'draft', value: { kind: 'text', value: halfTyped } } } } });
  const echoed = await op.until(message => message.method === 'action' && message.params.origin?.clientSeq === 2);
  assert.equal(echoed.params.rejectionReason, undefined, 'a draft is the person\'s own to change');
  const mirrored = await sameOp.until(message => action(message, chat, 'chat/inputAnswerChanged'));
  assert.equal(mirrored.params.action.answers['0'].value.value, halfTyped, 'the same person\'s other window follows the answer');
  assert.ok(sameOp.inbox.some(message => action(message, chat, 'chat/draftChanged') && message.params.action.draft.text === unsent), 'and the draft');
  admin.notify('dispatchAction', { channel: chat, clientSeq: 3, action: { type: 'chat/draftChanged', draft: { text: 'the administrator\'s own draft', origin: { kind: 'user' } } } });
  await admin.until(message => message.method === 'action' && message.params.origin?.clientSeq === 3);
  const reached = JSON.stringify(admin.inbox);
  assert.equal(reached.includes(unsent), false, 'another person with the chat open never receives the draft or what is attached to it');
  assert.equal(reached.includes(halfTyped), false, 'nor the answer still being typed');
  assert.equal(JSON.stringify(op.inbox).includes('the administrator\'s own draft'), false, 'and it holds the other way round');
});

test('an action type that is an inherited property name is refused on a Work Item session and its chat exactly as any other unknown action type is', { timeout: testTimeout(20_000) }, async t => {
  const { dispatch, answered } = await commanding(t);
  const session = 'unfold:/wi-202';
  for (const channel of [session, defaultChatOf(session)]) for (const type of ['unfold/unknown', 'constructor', 'toString', '__proto__']) {
    assert.equal((await answered(dispatch(channel, { type }))).params.rejectionReason, workItemRefusals.readOnly, `${type} on ${channel}`);
  }
});


function parkedOnQuestions(state: World): void {
  const detail = workItem('204', { state: 'needs_human', closeReason: 'question_for_person', spent: 0.75, updated: minutesAgo(30), runs: [{ id: '302', role: 'implementer', round: 1, outcome: 'stuck' }] });
  detail.questions = [
    { id: 'q302-1', shiftId: '9204', runId: '302', role: 'implementer', round: 1, to: 'person', text: 'Round half-cent totals up or away from zero?', answer: null, answeredBy: null, waitingForPerson: true },
    { id: 'q302-2', shiftId: '9204', runId: '302', role: 'implementer', round: 1, to: 'reviewer', text: 'Is the invoice rounding in scope?', answer: null, answeredBy: null, waitingForPerson: false },
  ];
  detail.resume = { shiftId: '9204', askedRound: 1, fromRound: 1, roundCapUsd: 1, poolUsd: 2.25, ready: false, waitingQuestionIds: ['q302-1'] };
  state.details.set('204', detail);
}

const answering = (answers: string[], then: string): Json => ({ ...Object.fromEntries(answers.map((answer, index) => [String(index), { state: 'submitted', value: { kind: 'text', value: answer } }])), [String(answers.length)]: { state: 'submitted', value: { kind: 'selected', value: then } } });

test('a question an agent asked a person is an Agents window question; closing it sends nothing, and an answer is sent as that person and resumes the Round', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  parkedOnQuestions(f.state);
  const session = (await f.client.rpc('subscribe', { channel: 'unfold:/wi-204' })).snapshot.state;
  assert.equal(session.status & 24, 24, 'it needs the person');
  assert.equal(session.activity, `Question for you · ${money(0.75)} spent`, 'Now\'s reason, and what the attempt spent');
  const asked = session.inputNeeded[0].request;
  assert.equal(asked.message, workItemCommandText.questionOpening('204', 1));
  assert.deepEqual(asked.questions.map((question: Json) => [question.kind, question.title, question.message ?? '']), [
    ['text', 'Implementer asks in Round 1', 'Round half-cent totals up or away from zero?'],
    ['single-select', 'Then', 'Resuming spends from delivery\'s budget. Saving only runs nothing.'],
  ], 'only the question to a person, then what to do with the answer');
  assert.deepEqual(asked.questions[1].options.map((option: Json) => option.label), ['Answer and resume Round 1', 'Only save my answers']);
  const chat = defaultChatOf('unfold:/wi-204');
  const state = (await f.client.rpc('subscribe', { channel: chat })).snapshot.state;
  assert.ok(state.activeTurn.responseParts.find((part: Json) => part.kind === 'markdown').content.replaceAll('\\', '').includes(`this Round up to ${money(1)}, in total up to ${money(2.25)}, from delivery's budget`), 'what answering spends is said before it is spent');

  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: asked.id, response: 'cancel' });
  await f.replied(chat, /^Not answered/);
  await settled(f.client);
  assert.equal(f.state.writes.length, 0, 'a dismissed question is not an answer: nothing reaches Ploeg');
  assert.equal((await f.listed(f.client)).find(item => item.resource === 'unfold:/wi-204')!.status & 24, 24, 'it still needs the person');

  const again = (await f.client.rpc('subscribe', { channel: 'unfold:/wi-204' })).snapshot.state.inputNeeded[0].request;
  assert.notEqual(again.id, asked.id, 'opening the session asks again');
  const mark = f.client.inbox.length;
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: again.id, response: 'accept', answers: answering([' '], 'send') });
  await f.replied(chat, /^Every question needs an answer/);
  const third = (await f.requested(chat, mark)).params.action.request;
  assert.equal(f.state.writes.length, 0, 'an empty answer sends nothing');

  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: third.id, response: 'accept', answers: answering(['Away from zero, as the invoice does.'], 'send') });
  await f.replied(chat, /Resumed #204 from Round 1\.$/);
  assert.deepEqual(f.state.writes.map(write => [write.path, write.actor, JSON.parse(write.body).answer ?? null, JSON.parse(write.body).resume ?? null]), [
    ['work-items/204/questions/q302-1/answer', 'op-1', 'Away from zero, as the invoice does.', null],
    ['work-items/204/requeue', 'op-1', null, true],
  ], 'the answer is stored as the person, then the Round that asked resumes');
  assert.equal(f.state.details.get('204')!.item.state, 'queued');
});

test('only saving an answer runs nothing, and a question someone else answered first keeps their answer', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  parkedOnQuestions(f.state);
  const asked = (await f.client.rpc('subscribe', { channel: 'unfold:/wi-204' })).snapshot.state.inputNeeded[0].request;
  const chat = defaultChatOf('unfold:/wi-204');
  await f.client.rpc('subscribe', { channel: chat });
  f.state.details.get('204')!.questions[0].answer = 'Up, as the shop always did.';
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: asked.id, response: 'accept', answers: answering(['Away from zero.'], 'save') });
  await f.replied(chat, /Nothing runs until you restart it\.$/);
  const reply = f.client.inbox.filter(message => action(message, chat, 'chat/responsePart')).at(-1)!.params.action.part.content;
  assert.match(reply, /Someone had already answered it, so Ploeg kept their answer\./);
  assert.deepEqual(f.state.writes.map(write => write.path), ['work-items/204/questions/q302-1/answer'], 'no restart');
  assert.equal(f.state.details.get('204')!.item.state, 'needs_human');
});

const failingCi = { state: 'failure', checks: [{ context: 'unit', state: 'failure' }, { context: 'lint', state: 'success' }] };
const approvedItem = (id: string) => workItem(id, { state: 'needs_human', closeReason: 'review_approved', pullRequest: Number(id) - 170, updated: minutesAgo(5) });

test('a waiting Work Item reads Now\'s reason, chip and sentence for CI that did not pass or still runs, and for a pull request the agent reviewers approved', () => {
  const item = (id: string) => (id === '213' ? approvedItem('213') : world().details.get(id)!).item as PloegItem;
  const cases: Array<[string, Json, string]> = [
    ['205', { ci: failingCi }, 'CI did not pass · PR #42'],
    ['205', { ci: { state: 'pending', checks: [] } }, 'CI running · PR #42'],
    ['205', { ci: { state: 'success', checks: [] } }, 'Ready for review · PR #42'],
    ['205', { ci: null }, 'Ready for review · PR #42'],
    ['213', { pullRequestState: 'open' }, 'Approved: merge it'],
    ['213', { pullRequestState: 'merged' }, 'Merged'],
    ['213', { pullRequestState: 'closed' }, 'Pull request closed'],
    ['213', { pullRequestState: null }, 'Pull request closed'],
  ];
  for (const [id, facts, activity] of cases) {
    const mapped = workItemActivity(item(id), [], facts);
    const now = { ...nowItem(item(id)), ...facts };
    const reason = listReason(now);
    assert.equal(mapped.activity, activity, `${id} with ${JSON.stringify(facts)}`);
    assert.deepEqual(mapped.reason, reason ? { code: reason.code, chip: reason.chip, sentence: reason.sentence } : undefined, `${id} carries Now's own reason`);
    assert.equal(mapped.status, 'inputNeeded', `${id} waits on the person, as Now lists it in its ${waitingGroup(now)} group`);
  }
  assert.equal(workItemActivity(item('205'), [], { ci: failingCi }).reason?.sentence, 'CI did not pass on pull request #42, so it is not ready for review. Not passing: unit.');
  assert.equal(workItemActivity(item('213'), [], { pullRequestState: 'open' }).reason?.sentence, 'The agent reviewers approved and the pull request is still open. Ploeg leaves the merge to you.');
  assert.equal(workItemActivity(item('213')).activity, 'Pull request closed', 'without the facts Now reads, the Agents window says what Now says without them');
});

test('the Agents window lists a waiting Work Item with the reason Now gives it, from the same delivery facts read, and follows a pull request that merged', { timeout: testTimeout(20_000) }, async t => {
  const f = await fixture(t);
  f.state.details.set('213', approvedItem('213'));
  const pulls = new Map<string, Json>([
    ['205', { number: 42, url: 'https://forge.invalid/pulls/42', state: 'open', headSha: 'abc', commitStatus: { ...failingCi, headSha: 'abc' } }],
    ['213', { number: 43, url: 'https://forge.invalid/pulls/43', state: 'open', headSha: 'def', commitStatus: null }],
  ]);
  const facts = (id: string) => ({ runs: [], pullRequests: pulls.has(id) ? [pulls.get(id)] : [] });
  const read: string[] = [];
  const [connected] = (f.host.workItems.client as unknown as { members(): { client: PloegClient }[] }).members();
  Object.assign(connected!.client, {
    factsSupported: async () => true,
    workItemFacts: async (id: string) => { read.push(id); return facts(id); },
  });
  const op = await f.attach('op-1');
  const work = new Map(workItemsOf(await f.listed(op)).map(item => [item.resource, item]));
  assert.deepEqual([...new Set(read)].sort(), ['205', '213'], 'only the Work Items Now reads facts for: one ready for review and one the agent reviewers approved');
  const failed = work.get('unfold:/wi-205')!;
  assert.equal(failed.activity, 'CI did not pass · PR #42');
  assert.equal(failed.status & 24, 24, 'CI that did not pass needs the person');
  assert.deepEqual(failed._meta['unfold.workItem'].reason, { code: 'ci_failed', chip: 'CI did not pass', sentence: 'CI did not pass on pull request #42, so it is not ready for review. Not passing: unit.' });
  const approved = work.get('unfold:/wi-213')!;
  assert.equal(approved.activity, 'Approved: merge it');
  assert.equal(approved.status & 24, 24);
  assert.equal(approved._meta['unfold.workItem'].reason.code, 'approved_to_merge');

  const ploeg = new PloegClient(f.server.config);
  Object.assign(ploeg, { factsSupported: async () => true, workItemFacts: async (id: string) => facts(id) });
  const now = await ploeg.now({ id: 'op-1', name: 'op-1', role: 'operator' });
  for (const id of ['205', '213']) {
    const row = now.waiting.find(entry => entry.id === id)!;
    assert.equal(work.get(`unfold:/wi-${id}`)!._meta['unfold.workItem'].reason.chip, listReason(row)!.chip, `Now and the Agents window agree on #${id}`);
  }

  pulls.set('213', { ...pulls.get('213'), state: 'merged' });
  f.host.workItems.reconcileMs = 0;
  await f.host.workItems.tick();
  const merged = await op.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-213');
  assert.equal(merged.params.changes.activity, 'Merged', 'a merge on the forge reaches the list on the next reconcile, with no Ploeg event');
});

test('a Work Item waiting for review points a message at its pull request, and a stopped or finished one shows what its attempt spent', { timeout: testTimeout(20_000) }, async t => {
  const item = (id: string) => world().details.get(id)!.item as PloegItem;
  const spent = (id: string, amount: number): PloegItem => ({ ...item(id), latestShift: { ...item(id).latestShift!, spentUsd: amount } });
  assert.equal(workItemActivity(spent('205', 1.25)).activity, `Ready for review · PR #42 · ${money(1.25)} spent`);
  assert.equal(workItemActivity(spent('207', 0.5)).activity, `Merged · ${money(0.5)} spent`);
  assert.equal(workItemActivity(spent('208', 0.2)).activity, `An operator cancelled it · ${money(0.2)} spent`);
  assert.equal(workItemActivity(spent('205', 0)).activity, 'Ready for review · PR #42', 'nothing spent, nothing said');
  assert.equal(workItemMessageRefusal(item('205')), 'Review pull request #42 on the forge: merge it, or ask for changes there.');
  assert.equal(workItemMessageRefusal(item('203')), '#203 waits for approval. Answer the question above to approve or reject it.');
  assert.equal(workItemMessageRefusal(item('207')), '#207 is done, so nothing more runs. Hand off a new Work Item for further changes.');
  assert.equal(workItemMessageRefusal(item('202')), workItemRefusals.message);

  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-205');
  await f.client.rpc('subscribe', { channel: 'unfold:/wi-205' });
  await f.client.rpc('subscribe', { channel: chat });
  const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'review-1', message: { text: 'Looks good, ship it', origin: { kind: 'user' } } });
  assert.equal((await f.answered(sent)).params.rejectionReason, workItemMessageRefusal(item('205')));
  assert.equal(f.state.writes.length, 0);
});

test('Fix Checks and Address Comments on a Work Item session start no Run: the reply names a steer or Try Again and what it spends', { timeout: testTimeout(20_000) }, async t => {
  const item = (id: string) => world().details.get(id)!.item as PloegItem;
  assert.ok(isPullRequestBannerPrompt('/fix-ci\nPull request: https://github.com/acme/order-service/pull/42\nFailed CI checks:'));
  assert.ok(isPullRequestBannerPrompt('/act-on-feedback for #42'));
  assert.ok(isPullRequestBannerPrompt('/fix-ci and /act-on-feedback'));
  assert.ok(!isPullRequestBannerPrompt('/fix-cid'), 'only the banner\'s own commands');
  assert.ok(!isPullRequestBannerPrompt('Please fix the checks'));
  assert.equal(workItemBannerReply(item('205')), `Ploeg runs #205, so Fix Checks and Address Comments start nothing here. Ask for changes on pull request #42 on the forge. Ploeg restarts it only once it stops and needs you; then Try Again restarts it from Round 1 once you confirm, and spends from Team delivery's budget, up to ${money(3)} like its last attempt.`);
  assert.equal(workItemBannerReply(item('204')), `Ploeg runs #204, so Fix Checks and Address Comments start nothing here. Try Again restarts it from Round 1 once you confirm, and spends from Team delivery's budget, up to ${money(3)} like its last attempt. Type what it should fix to restart it with that note instead; that asks you first too.`);
  assert.equal(workItemBannerReply(item('202')), `Ploeg runs #202, so Fix Checks and Address Comments start nothing here. Type what it should fix instead: your message is saved as a steer for its next Round, which spends from the attempt already open (${money(0.5)} of ${money(3)} spent), and nothing more.`);
  assert.equal(workItemBannerReply(item('207')), workItemMessageRefusal(item('207')));

  const f = await commanding(t);
  for (const [id, text] of [['205', '/fix-ci\nPull request: https://forge.invalid/pulls/42\nFailed CI checks:\n\nCheck: unit'], ['204', '/act-on-feedback'], ['202', '/fix-ci and /act-on-feedback']] as const) {
    const chat = defaultChatOf(`unfold:/wi-${id}`);
    await f.client.rpc('subscribe', { channel: `unfold:/wi-${id}` });
    await f.client.rpc('subscribe', { channel: chat });
    const mark = f.client.inbox.length;
    const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: `banner-${id}`, message: { text, origin: { kind: 'user' } } });
    assert.equal((await f.answered(sent)).params.rejectionReason, workItemBannerReply(item(id)), `#${id} answers the banner`);
    await settled(f.client);
    assert.ok(!f.client.inbox.slice(mark).some(message => action(message, chat, 'chat/inputRequested')), `#${id} asks no restart from the banner's message alone`);
  }
  assert.deepEqual(f.state.writes, [], 'nothing reached Ploeg: no note, no requeue');
});

test('a proposed Work Item asks its operator to approve or reject it, a rejection needs a reason, and an approval queues it as that person', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const session = (await f.client.rpc('subscribe', { channel: 'unfold:/wi-203' })).snapshot.state;
  assert.equal(session.inputNeeded.length, 1);
  const asked = session.inputNeeded[0];
  assert.equal(asked.kind, 'chatInput');
  assert.equal(asked.request.message, workItemCommandText.decideQuestion('203'));
  assert.deepEqual(asked.request.questions[0].options.map((option: Json) => option.id), ['approve', 'reject']);
  const chat = defaultChatOf('unfold:/wi-203');
  const state = (await f.client.rpc('subscribe', { channel: chat })).snapshot.state;
  assert.ok(state.activeTurn.responseParts.some((part: Json) => part.kind === 'inputRequest' && part.request.id === asked.id), 'the question is the open turn of the chat');

  const mark = f.client.inbox.length;
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: asked.id, response: 'accept', answers: picked('reject', ' ') });
  await f.replied(chat, /needs a reason/);
  assert.equal(f.state.writes.length, 0, 'a rejection without a reason calls nothing');
  const again = (await f.requested(chat, mark)).params.action.request;
  assert.notEqual(again.id, asked.id, 'the question is asked again');

  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: again.id, response: 'accept', answers: picked('approve') });
  await f.replied(chat, /^Approved\. #203 is queued for delivery\.$/);
  assert.deepEqual(f.state.writes.map(write => [write.path, write.actor, write.acting]), [['work-items/203/approve', 'op-1', 'op-1']]);
  assert.equal((f.state.writes[0].pending as Json).actingUser, 'op-1', 'the command was recorded before Ploeg was called');
  assert.match((f.state.writes[0].pending as Json).commandId, /^[0-9a-f-]{36}$/);
  await f.client.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-203' && message.params.changes.activity === 'Queued for delivery');
  const after = (await f.client.rpc('subscribe', { channel: 'unfold:/wi-203' })).snapshot.state;
  assert.deepEqual(after.inputNeeded, [], 'nothing waits on the person once it is decided');
});

test('rejecting a proposed Work Item sends the reason to Ploeg', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const asked = (await f.client.rpc('subscribe', { channel: 'unfold:/wi-203' })).snapshot.state.inputNeeded[0];
  const chat = defaultChatOf('unfold:/wi-203');
  await f.client.rpc('subscribe', { channel: chat });
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: asked.id, response: 'accept', answers: picked('reject', 'Out of scope for this quarter.') });
  await f.replied(chat, /^Rejected #203: Out of scope for this quarter\.$/);
  assert.deepEqual(f.state.writes.map(write => [write.path, JSON.parse(write.body)]), [['work-items/203/reject', { reason: 'Out of scope for this quarter.' }]]);
});

const fortyFiveMinutes = 45 * 60_000;
const finishedTurn = async (f: Awaited<ReturnType<typeof commanding>>, chat: string, turnId: string): Promise<Json> => (await f.client.rpc('subscribe', { channel: chat })).snapshot.state.turns.find((turn: Json) => turn.id === turnId);
const turnCompleted = (f: Awaited<ReturnType<typeof commanding>>, chat: string, turnId: string) => f.client.until(message => action(message, chat, 'chat/turnComplete') && message.params.action.turnId === turnId);

test('an approval a person gives 45 minutes after the host asked reports no working time, in its finished turn and in its chat/turnComplete', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const chat = defaultChatOf('unfold:/wi-203');
  const asked = (await f.client.rpc('subscribe', { channel: chat })).snapshot.state.activeTurn;
  t.mock.timers.tick(fortyFiveMinutes);
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: asked.responseParts.find((part: Json) => part.kind === 'inputRequest').request.id, response: 'accept', answers: picked('approve') });
  assert.equal((await turnCompleted(f, chat, asked.id)).params.action.duration, 0, 'the 45 minutes the question waited are not working time');
  const answered = await finishedTurn(f, chat, asked.id);
  assert.deepEqual([answered.state, answered.duration, answered.startedAt], ['complete', 0, asked.startedAt], 'the finished turn still starts when the host asked');
});

test('a restart a person confirms 45 minutes after the host asked reports no working time, in its finished turn and in its chat/turnComplete', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const chat = defaultChatOf('unfold:/wi-206');
  await f.client.rpc('subscribe', { channel: chat });
  f.dispatch(chat, { type: 'chat/turnResume', turnId: 'wi-206-round-0-1' });
  const question = (await f.requested(chat)).params.action.request;
  const asked = f.client.inbox.find(message => action(message, chat, 'chat/turnStarted'))!.params.action;
  t.mock.timers.tick(fortyFiveMinutes);
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'accept', answers: picked('restart') });
  assert.equal((await turnCompleted(f, chat, asked.turnId)).params.action.duration, 0, 'the 45 minutes the question waited are not working time');
  const answered = await finishedTurn(f, chat, asked.turnId);
  assert.deepEqual([answered.state, answered.duration, answered.startedAt], ['complete', 0, asked.startedAt], 'the finished turn still starts when the host asked');
});

test('a question a person dismisses with Stop 45 minutes after the host asked reports no working time in its cancelled turn', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const chat = defaultChatOf('unfold:/wi-203');
  const asked = (await f.client.rpc('subscribe', { channel: chat })).snapshot.state.activeTurn;
  t.mock.timers.tick(fortyFiveMinutes);
  assert.equal((await f.answered(f.dispatch(chat, { type: 'chat/turnCancelled', turnId: asked.id }))).params.rejectionReason, undefined, 'Stop on the question\'s own turn dismisses the question');
  const dismissed = await finishedTurn(f, chat, asked.id);
  assert.deepEqual([dismissed.state, dismissed.duration, dismissed.startedAt], ['cancelled', 0, asked.startedAt], 'the dismissed turn still starts when the host asked');
});

test('Stop on a running Work Item only asks whether to withdraw it, and nothing happens without a confirmation', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: 'unfold:/wi-202' });
  await f.client.rpc('subscribe', { channel: chat });
  const stop = f.dispatch(chat, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' });
  assert.equal((await f.answered(stop)).params.rejectionReason, workItemCommandText.confirmStop('202'), 'the click is refused, not carried out');
  const question = (await f.requested(chat)).params.action.request;
  assert.equal(question.message, 'Withdraw #202? This stops the running Run, blocks its keys and comments on the tracker. It can\'t be resumed.');
  const part = f.client.inbox.find(message => action(message, chat, 'chat/responsePart'))!.params.action;
  assert.equal(part.turnId, 'wi-202-round-1-1', 'asked in the running Round\'s turn');
  await settled(f.client);
  assert.equal(f.state.writes.length, 0, 'Stop alone calls nothing');

  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'cancel' });
  await f.replied(chat, /^Nothing changed\.$/);
  const second = f.dispatch(chat, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' });
  await f.answered(second);
  const keep = (await f.requested(chat, f.client.inbox.findIndex(message => message.params?.origin?.clientSeq === second))).params.action.request;
  assert.notEqual(keep.id, question.id);
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: keep.id, response: 'accept', answers: picked('keep') });
  await settled(f.client);
  await f.client.until(message => action(message, chat, 'chat/responsePart') && message.params.action.part.id === `${keep.id}-reply`);
  assert.equal(f.state.writes.length, 0, 'keeping it running calls nothing');
});

test('while the host asks about a Work Item, its session and chat need input, which VS Code 1.142 shows as "Needs attention"', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const session = 'unfold:/wi-202';
  const chat = defaultChatOf(session);
  assert.notEqual((await f.client.rpc('subscribe', { channel: session })).snapshot.state.status & 24, 24, 'running work needs nobody');
  await f.client.rpc('subscribe', { channel: chat });
  const mark = f.client.inbox.length;
  await f.answered(f.dispatch(chat, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' }));
  const question = (await f.requested(chat)).params.action.request;
  const summary = await f.client.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === session && f.client.inbox.indexOf(message) >= mark);
  assert.equal(summary.params.changes.status & 24, 24);
  assert.equal((await f.client.until(message => action(message, session, 'session/chatUpdated') && f.client.inbox.indexOf(message) >= mark)).params.action.changes.status & 24, 24);
  const asked = (await f.client.rpc('subscribe', { channel: session })).snapshot.state;
  assert.equal(asked.status & 24, 24);
  assert.equal(asked.chats[0].status & 24, 24);
  assert.equal((await f.client.rpc('subscribe', { channel: chat })).snapshot.state.status & 24, 24);
  assert.equal((await f.listed(f.client)).find(item => item.resource === session)!.status & 24, 24);

  const answered = f.client.inbox.length;
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'cancel' });
  const cleared = await f.client.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === session && f.client.inbox.indexOf(message) >= answered);
  assert.notEqual(cleared.params.changes.status & 24, 24, 'answering clears it');
});

test('confirming Stop withdraws the Work Item once, as the person, with a command recorded first', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  f.dispatch(chat, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' });
  const question = (await f.requested(chat)).params.action.request;
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'accept', answers: picked('withdraw') });
  await f.replied(chat, /^Withdrew #202\. Ploeg stopped 1 Run and blocked their keys/);
  assert.equal(f.state.writes.length, 1, 'exactly one cancel');
  const [write] = f.state.writes;
  assert.deepEqual([write.path, write.actor, write.acting], ['work-items/202/cancel', 'op-1', 'op-1']);
  assert.match((write.pending as Json).commandId, /^[0-9a-f-]{36}$/, 'the command id was persisted before the call');
  assert.deepEqual(JSON.parse(write.body), { commandId: (write.pending as Json).commandId, expectedShiftId: '9202' }, 'the cancel names the Shift the person saw');
  assert.equal(f.server.app.store.getSecret('work-item-command:op-1:202'), undefined, 'and forgotten once Ploeg answered');
  await f.client.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === 'unfold:/wi-202' && message.params.changes.status === 1);
});

test('a viewer of the team is refused every command and asked nothing', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t, 'viewer-2');
  assert.deepEqual((await f.client.rpc('subscribe', { channel: 'unfold:/wi-203' })).snapshot.state.inputNeeded, [], 'no approval question for a viewer');
  const chat = defaultChatOf('unfold:/wi-202');
  await f.client.rpc('subscribe', { channel: chat });
  const stop = f.dispatch(chat, { type: 'chat/turnCancelled', turnId: 'wi-202-round-1-1' });
  assert.equal((await f.answered(stop)).params.rejectionReason, workItemCommandText.viewer('delivery'));
  await settled(f.client);
  assert.ok(!f.client.inbox.some(message => message.method === 'action' && message.params.action.type === 'chat/inputRequested'), 'no question is raised');
  assert.equal(f.state.writes.length, 0);
});

test('a message on a Work Item that needs a person restarts it from Round 1 with that note only after a confirmation, and a retry reuses the command', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-204');
  await f.client.rpc('subscribe', { channel: 'unfold:/wi-204' });
  await f.client.rpc('subscribe', { channel: chat });
  const note = 'Use the decimal rounding helper in totals.ts.';
  const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-1', message: { text: note, origin: { kind: 'user' } } });
  const echoed = await f.answered(sent);
  assert.equal(echoed.params.rejectionReason, undefined, 'the message keeps its own turn');
  const question = (await f.requested(chat)).params.action.request;
  assert.equal(question.message, 'Restart from Round 1 with this note? This spends from delivery\'s pool.');
  assert.deepEqual(question.questions[0].options.map((option: Json) => option.id), ['restart', 'keep']);
  await settled(f.client);
  assert.equal(f.state.writes.length, 0, 'the message alone restarts nothing');

  f.state.down = true;
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'accept', answers: picked('restart') });
  await f.client.until(message => action(message, chat, 'chat/responsePart') && message.params.action.part.id === `${question.id}-reply`);
  const first = JSON.parse(f.state.writes[0].body);
  assert.ok(f.server.app.store.getSecret('work-item-command:op-1:204'), 'an unanswered command stays recorded');

  f.state.down = false;
  const mark = f.client.inbox.length;
  f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-2', message: { text: note, origin: { kind: 'user' } } });
  const retry = (await f.requested(chat, mark)).params.action.request;
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: retry.id, response: 'accept', answers: picked('restart') });
  await f.replied(chat, /^Restarted #204 from Round 1 with a .+ pool\.$/);
  assert.deepEqual(f.state.writes.map(write => [write.path, write.actor, write.acting]), [['work-items/204/requeue', 'op-1', 'op-1'], ['work-items/204/requeue', 'op-1', 'op-1']]);
  const second = JSON.parse(f.state.writes[1].body);
  assert.deepEqual(second, { commandId: first.commandId, expectedState: 'needs_human', note }, 'the retry reuses the command id, with the note and the state the person saw');
  assert.equal((f.state.writes[1].pending as Json).commandId, second.commandId, 'recorded before the call');
  assert.equal(f.server.app.store.getSecret('work-item-command:op-1:204'), undefined);
});

test('Try Again on a stale Work Item asks the same question without a note and restarts it on confirmation', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-206');
  await f.client.rpc('subscribe', { channel: chat });
  const resume = f.dispatch(chat, { type: 'chat/turnResume', turnId: 'wi-206-round-0-1' });
  assert.equal((await f.answered(resume)).params.rejectionReason, workItemCommandText.confirmTryAgain('206'));
  const question = (await f.requested(chat)).params.action.request;
  assert.equal(question.message, 'Restart from Round 1? This spends from delivery\'s pool.');
  await settled(f.client);
  assert.equal(f.state.writes.length, 0, 'Try Again alone restarts nothing');
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'accept', answers: picked('restart') });
  await f.replied(chat, /^Restarted #206 from Round 1/);
  assert.equal(f.state.writes.length, 1);
  const body = JSON.parse(f.state.writes[0].body);
  assert.deepEqual(Object.keys(body).sort(), ['commandId', 'expectedState']);
  assert.equal(body.expectedState, 'stale');
});

test('a withdrawn Work Item is restarted only by assigning its task again', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  const chat = defaultChatOf('unfold:/wi-208');
  await f.client.rpc('subscribe', { channel: chat });
  const sent = f.dispatch(chat, { type: 'chat/turnStarted', turnId: 'note-1', message: { text: 'Try once more.', origin: { kind: 'user' } } });
  const resume = f.dispatch(chat, { type: 'chat/turnResume', turnId: 'x' });
  assert.equal((await f.answered(sent)).params.rejectionReason, 'Ploeg restarts a withdrawn Work Item only when its task is assigned to the team again.');
  assert.equal((await f.answered(resume)).params.rejectionReason, workItemCommandText.withdrawn);
  await settled(f.client);
  assert.ok(!f.client.inbox.some(message => message.method === 'action' && message.params.action.type === 'chat/inputRequested'));
  assert.equal(f.state.writes.length, 0);
});

test('when the budget ran out a restart offers a raised pool, and a pool above Ploeg\'s limit asks to raise the Team\'s budget', { timeout: testTimeout(20_000) }, async t => {
  const f = await commanding(t);
  f.state.details.set('204', workItem('204', { state: 'needs_human', closeReason: 'budget exhausted', updated: minutesAgo(30), runs: [{ id: '302', role: 'implementer', round: 1, outcome: 'pr_opened' }] }));
  const chat = defaultChatOf('unfold:/wi-204');
  await f.client.rpc('subscribe', { channel: chat });
  f.dispatch(chat, { type: 'chat/turnResume', turnId: 'x' });
  const question = (await f.requested(chat)).params.action.request;
  const max = f.server.config.maxBudgetUsd;
  assert.deepEqual(question.questions[0].options, [{ id: 'restart', label: 'Restart from Round 1' }, { id: 'restart_raised', label: `Restart with a ${money(max)} pool` }, { id: 'keep', label: 'Leave it stopped' }]);
  f.dispatch(chat, { type: 'chat/inputCompleted', requestId: question.id, response: 'accept', answers: picked('restart_raised') });
  await f.replied(chat, /^This restart may cost more than Unfold may ask of Ploeg\. An administrator raises maxBudgetUsd of Unfold's consumer in Ploeg\.$/);
  assert.equal(JSON.parse(f.state.writes[0].body).poolUsd, max);
  assert.equal(f.state.details.get('204')!.item.state, 'needs_human', 'nothing restarted');
});
