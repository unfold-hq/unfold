import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labelledTeam, pendingHandoffs, priorityOf, readiness, reviewRoom, roomOf, routeOf, startQueue, suggestedTeam, taskKey, whyHere } from '../public/core/start-queue.js';
import { retryMarkup, retryNotice } from '../public/screens/now/again.js';
import { sheetMarkup } from '../public/screens/now/hand-off.js';
import { startBody, startLimit } from '../public/screens/now/up-next.js';
import { namedDate } from '../public/core/format.js';
import { failures, loopCounts } from '../public/screens/now/reading.js';
import { infraLine, lastRunLine } from '../public/screens/now/words.js';
import { retryHere, waitingButtons } from '../public/screens/now/buttons.js';
import { listReason, retryCaution } from '../public/core/reasons.js';
import { countsFromNow } from '../public/core/counts.js';
import { nowPage } from '../public/screens/now/page.js';
import { byId as part, words } from './markup-support.mjs';

const task = (id, extra = {}) => ({ provider: 'vikunja', id: String(id), revision: `r${id}`, title: `Task ${id}`, description: 'Make the totals round half up.\n\nAcceptance criteria:\n- the order page shows 2 decimals', url: `https://tracker.test/tasks/${id}`, status: 'open', updatedAt: `2026-10-18T0${id % 9}:00:00Z`, labels: [], ...extra });
const source = { id: 'unfold', name: 'Unfold board', provider: 'vikunja', repositoryId: 'unfold', executionOwner: 'ploeg', handoff: true };
const teams = [{ id: 'bronze', assignee: 'bronze', queueDepth: 2, paused: null, roles: ['writer', 'reviewer'] }, { id: 'pewter', assignee: 'pewter', queueDepth: 0, paused: null, roles: ['writer'] }];
const status = (extra = {}) => ({ available: true, demo: false, handoff: { allowed: true }, teams, assignedTeams: [], workItems: [], fetchedAt: '2026-10-18T12:00:00Z', ...extra });
const week = { teams: [{ team: 'bronze', runs: { finished: 33, failed: 21, stuck: 4 }, spend: { settledUsd: 1.48, reservedUsd: 0 } }] };

const handOffs = html => html.match(/data-now-row data-action="start-open"/g).length;
const chosenBoard = board => new RegExp(`data-action="start-board"[^>]*data-id="${board}"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-action="start-board"[^>]*data-id="${board}"`);

test('readiness reads the task alone: a label, a brief and acceptance conditions', () => {
  assert.equal(readiness(task(1)).state, 'check', 'a good brief is not ready until a person labels it so');
  assert.equal(readiness(task(1)).facts[0].text, 'Not labelled ready in the tracker');
  assert.equal(readiness(task(1, { labels: [{ name: 'Ready' }] })).state, 'ready');
  assert.deepEqual(readiness(task(1, { labels: [{ name: 'Ready' }] })).facts.map(fact => fact.text), ['Labelled ready', 'Brief of 15 words', 'Names acceptance conditions']);
  const bare = readiness(task(2, { description: '  ' }));
  assert.equal(bare.state, 'blocked');
  assert.deepEqual(bare.facts.map(fact => fact.ok), [false]);
  const refined = readiness(task(3, { labels: [{ name: 'ready' }, { name: 'needs-refinement' }] }));
  assert.equal(refined.state, 'blocked', 'a not-ready label wins over a ready one');
  assert.equal(refined.label, 'Not ready');
  const vague = readiness(task(4, { description: 'Fix it', labels: [{ name: 'do-next' }] }));
  assert.equal(vague.state, 'check');
  assert.deepEqual(vague.facts.map(fact => fact.ok), [true, true, null]);
  assert.equal(vague.state, 'check');
});

test('native tracker readiness beats stale positive labels and still requires a brief without blockers', () => {
  const ready = task(1, { provider: 'clickup', boardReadiness: 'ready' });
  assert.equal(readiness(ready).state, 'ready');
  assert.equal(readiness({ ...ready, description: '' }).state, 'blocked');
  assert.equal(readiness({ ...ready, description: 'Fix totals.' }).state, 'check');
  assert.equal(readiness({ ...ready, labels: [{ name: 'needs-refinement' }] }).state, 'blocked');
  for (const name of ['ready', 'agent-ready', 'do-next']) {
    const held = { ...ready, boardReadiness: 'hold', labels: [{ name }] };
    assert.equal(readiness(held).state, 'blocked');
    const [entry] = startQueue([{ sourceId: source.id, tasks: [held] }], new Map(), [], { sources: [source] });
    assert.ok(entry.blocker);
    assert.equal(readiness({ ...held, boardReadiness: undefined }).state, 'ready');
  }
});

const connections = {
  supported: true,
  repositories: [{ key: 'unfold', label: 'unfold', repo: 'unfold', readiness: 'ready', reason: '' }, { key: 'ploeg', label: 'ploeg', repo: 'ploeg', readiness: 'ready', reason: '' }, { key: 'infra', label: 'infra', repo: 'infra', readiness: 'not_ready', reason: 'acme/infra has no AGENTS.md on branch "main".' }, { key: 'site', label: 'site', repo: 'site', readiness: 'ready', reason: '' }],
  boards: [{ name: 'Unfold', repository: null, default: 'unfold', allow: ['ploeg', 'infra'], teams: [{ team: 'bronze', assignees: [] }], sources: [{ id: 'unfold', name: 'Unfold board', target: '', routed: true }] }],
};
const entryOf = (value, sourceId = 'unfold', position = 0) => ({ task: value, sourceId, position, readiness: readiness(value), blocker: '' });

test('the Start queue leaves out closed tasks and tasks Ploeg holds, and keeps the tracker order: priority, then due date, then list place', () => {
  const standings = new Map([[taskKey(task(5)), { id: '90', state: 'leased', team: 'bronze' }]]);
  const lists = [{ sourceId: 'unfold', tasks: [task(1), task(2, { description: '' }), task(3, { labels: [{ name: 'ready' }], priority: 1 }), task(4, { status: 'closed' }), task(5), task(6, { labels: [{ name: 'ready' }], priority: 3, dueAt: '2026-11-20T00:00:00Z' }), task(7, { title: 'Epic: rebalance the cluster' }), task(8, { labels: [{ name: 'epic' }] }), task(9, { priority: 3, dueAt: '2026-10-30T00:00:00Z' }), task(10), task(11, { priority: 3 })] }];
  const queue = startQueue(lists, standings, [{ sourceId: 'unfold', taskId: '1' }], { sources: [source], connections });
  assert.deepEqual(queue.map(entry => entry.task.id), ['9', '6', '11', '3', '2', '10'], 'highest priority first, the earlier due date breaks a tie, then the tracker list; a ready label does not jump the order');
  assert.deepEqual(queue.map(entry => entry.position), [8, 5, 10, 2, 1, 9], 'each entry keeps its place in the list the tracker returned');
  assert.equal(queue.find(entry => entry.task.id === '2').blocker, 'No brief: an agent would start from the title alone');
  assert.equal(queue.filter(entry => entry.blocker).length, 1);
});

test('a ClickUp priority counts down from urgent, a Vikunja one up to do now', () => {
  assert.deepEqual(priorityOf({ provider: 'vikunja', priority: 4 }), { rank: 4, name: 'urgent' });
  assert.deepEqual(priorityOf({ provider: 'vikunja', priority: 5 }), { rank: 5, name: 'do now' });
  assert.deepEqual(priorityOf({ provider: 'clickup', priority: 1 }), { rank: 4, name: 'urgent' });
  assert.deepEqual(priorityOf({ provider: 'clickup', priority: 4 }), { rank: 1, name: 'low' });
  assert.equal(priorityOf({ provider: 'vikunja' }), null);
  assert.deepEqual(priorityOf({ provider: 'demo', priority: 4 }), { rank: 4, name: 'urgent' }, 'the demo fixture reads its tasks as Vikunja does, priority words included');
  const lists = [{ sourceId: 'list', tasks: [{ ...task(1, { provider: 'clickup' }), priority: 4 }, { ...task(2, { provider: 'clickup' }), priority: 1 }] }];
  assert.deepEqual(startQueue(lists, new Map()).map(entry => entry.task.id), ['2', '1'], 'ClickUp urgent comes before ClickUp low');
});

test('a task is agent-ready only when its board routes it to a ready repository with a Team of yours on it', () => {
  const route = (labels, conn = connections, src = source) => routeOf(task(1, { labels: labels.map(name => ({ name })) }), src, conn);
  assert.deepEqual(route([]), { ok: true, repository: 'unfold' }, 'no repo/ label takes the board default');
  assert.deepEqual(route(['repo/ploeg']), { ok: true, repository: 'ploeg' });
  assert.deepEqual(route(['repo/site']), { ok: false, reason: 'repo/site is not allowed on the Unfold board' });
  assert.deepEqual(route(['repo/mailboxes']), { ok: false, reason: 'repo/mailboxes names no repository Ploeg knows' });
  assert.deepEqual(route(['repo/ploeg', 'repo/unfold']), { ok: false, reason: 'More than one repo/ label (repo/ploeg, repo/unfold): keep exactly one' });
  assert.deepEqual(route(['repo/infra']), { ok: false, reason: 'infra is not ready for agents: acme/infra has no AGENTS.md on branch "main"' });
  const noDefault = { ...connections, boards: [{ ...connections.boards[0], default: null }] };
  assert.deepEqual(route([], noDefault), { ok: false, reason: 'The Unfold board needs a repo/ label on this task' });
  const noTeam = { ...connections, boards: [{ ...connections.boards[0], teams: [] }] };
  assert.deepEqual(route([], noTeam), { ok: false, reason: 'No Team of yours takes work from the Unfold board' });
  assert.deepEqual(route([], { ...connections, boards: [] }), { ok: false, reason: 'Ploeg routes no board for Unfold board' });
  const unrouted = { ...connections, boards: [{ ...connections.boards[0], sources: [{ id: 'unfold', routed: false }] }] };
  assert.equal(route([], unrouted).ok, false);
  assert.deepEqual(route(['repo/site'], null), { ok: true, repository: 'unfold' }, 'without the connections read, a connection that names a repository routes');
  assert.deepEqual(route([], null, { ...source, repositoryId: '' }), { ok: false, reason: 'This connection names no repository for agents to work in' });
  const refused = new Map([['vikunja:3', 'The Unfold board needs a repo/ label on this task.']]);
  const queue = startQueue([{ sourceId: 'unfold', tasks: [task(3), task(4, { labels: [{ name: 'repo/site' }] })] }], new Map(), [], { sources: [source], connections, refused });
  assert.deepEqual(queue.map(entry => entry.blocker), ['The Unfold board needs a repo/ label on this task.', 'repo/site is not allowed on the Unfold board'], 'Ploeg’s own refusal wins over the routing read');
});

test('each Up next row says why it is there, in the tracker’s words', () => {
  assert.equal(whyHere(entryOf(task(1, { priority: 4, dueAt: '2026-10-30T09:00:00Z' }))), `Priority urgent · due ${namedDate('2026-10-30T09:00:00Z')}`);
  assert.equal(whyHere(entryOf(task(1, { priority: 3 }))), 'Priority high');
  assert.equal(whyHere(entryOf(task(1, { dueAt: '2026-10-30T09:00:00Z' }))), `Due ${namedDate('2026-10-30T09:00:00Z')}`);
  assert.equal(whyHere(entryOf(task(1), 'unfold', 2)), 'Tracker order #3');
});

test('review room reads as a sentence and is full at the limit', () => {
  const waiting = n => ({ waiting: Array.from({ length: n }, (_, index) => ({ id: String(index), state: 'awaiting_review' })).concat({ id: 'x', state: 'needs_human' }) });
  assert.deepEqual(roomOf(waiting(1)), { used: 1, size: reviewRoom, full: false });
  assert.equal(roomOf(waiting(reviewRoom)).full, true);
  assert.equal(roomOf({ waiting: [], errors: { waiting: 'down' } }), null);
  assert.match(startBody({ queue: [entryOf(task(1))], sources: [source], room: roomOf(waiting(reviewRoom)) }), /Decide on what waits first/);
});

test('Up next lists the first five tasks agents can take in the tracker’s order, then Show all and Include', () => {
  assert.match(startBody({ queue: [], sources: [], room: null }), /No task connection hands work to Ploeg/);
  assert.doesNotMatch(startBody({ queue: [], sources: [], room: null }), /start-projects/, 'only an Admin can connect one');
  assert.match(startBody({ queue: [], sources: [], room: null, manage: true }), /No task connection hands work to Ploeg[\s\S]*href="#projects" id="start-projects"/);
  assert.match(startBody({ queue: null, sources: [source], error: 'Vikunja is down', room: null }), /Could not list your tasks[\s\S]*Vikunja is down[\s\S]*start-reload/);
  const closed = manage => startBody({ queue: null, sources: [source], error: 'No tracker connection by that id is readable by this consumer.', errorCode: 'unknown_connection', room: null, manage });
  assert.match(closed(false), /Your open tasks are not shown here yet[\s\S]*Assign a task to its Team in Vikunja and it starts\. An administrator can turn this on\./);
  assert.match(closed(true), /readTrackers/);
  assert.doesNotMatch(closed(false), /readable by this consumer|Error code|start-reload|readTrackers/);
  assert.match(startBody({ queue: [], sources: [source], room: null }), /Nothing left to start/);
  const ready = Array.from({ length: startLimit + 3 }, (_, index) => entryOf(task(index + 1, { labels: [{ name: 'ready' }] }), 'unfold', index));
  const held = [{ ...entryOf(task(20, { title: 'Create the hello@ mailbox', labels: [{ name: 'repo/mailboxes' }] }), 'unfold', 20), blocker: 'repo/mailboxes names no repository Ploeg knows' }];
  const queue = [...ready, ...held];
  const html = startBody({ queue, sources: [source], room: roomOf({ waiting: [] }) });
  assert.equal(handOffs(html), startLimit);
  assert.match(words(html), /^In your tracker’s order, all marked ready\./);
  assert.doesNotMatch(html, /Marked ready/, 'what every row would say stands once above them');
  assert.match(html, /Tracker order #1[\s\S]*Tracker order #5/);
  assert.doesNotMatch(html, /hello@ mailbox/, 'a task agents cannot take is left out by default');
  assert.match(html, /data-action="start-all">[^]*?Show all 8</);
  assert.match(html, /data-action="start-include">[^]*?Include tasks agents cannot take \(1\)</);
  assert.match(html, /data-now-row/, 'Start rows take part in j and k');
  const all = startBody({ queue, sources: [source], room: null, all: true });
  assert.equal(handOffs(all), startLimit + 3);
  assert.match(all, /Show the first 5</);
  const included = startBody({ queue, sources: [source], room: null, all: true, include: true });
  assert.equal(handOffs(included), startLimit + 4);
  assert.match(words(included), /Create the hello@ mailbox #20 · repo\/mailboxes names no repository Ploeg knows Look/);
  assert.match(included, /Hide tasks agents cannot take</);
  const mixed = startBody({ queue: [entryOf(task(1, { labels: [{ name: 'ready' }] })), entryOf(task(2), 'unfold', 1)], sources: [source], room: null });
  assert.match(mixed, /Marked ready/, 'when some rows are not marked ready, the rows tell it');
  assert.doesNotMatch(mixed, /Not marked ready/, 'the usual case says nothing');
  const none = startBody({ queue: held, sources: [source], room: null });
  assert.match(none, /No task agents can take right now[\s\S]*1 open task needs something first/);
  assert.match(none, /Include tasks agents cannot take \(1\)/);
});

test('Up next rows show the board, size and Team label, and Show all adds a board switch that narrows them', () => {
  const other = { ...source, id: 'infra', name: 'Infra Roadmap' };
  const queue = [
    entryOf(task(1, { labels: [{ name: 'effort/S' }, { name: 'team/bronze' }, { name: 'spike' }], priority: 3 })),
    entryOf(task(2), 'infra', 0),
  ];
  const top = startBody({ queue, sources: [source, other], room: null });
  assert.match(top, /#1 · Unfold board · Spike · size S · for bronze · Priority high/);
  assert.doesNotMatch(top, /start-board/, 'the first five carry no board switch');
  const all = startBody({ queue, sources: [source, other], room: null, all: true });
  assert.match(words(all), /All 2 Unfold board 1 Infra Roadmap 1/);
  assert.match(all, chosenBoard(''));
  const narrowed = startBody({ queue, sources: [source, other], room: null, all: true, board: 'infra' });
  assert.equal(handOffs(narrowed), 1);
  assert.match(narrowed, chosenBoard('infra'));
  assert.equal(handOffs(startBody({ queue, sources: [source, other], room: null, board: 'infra' })), 2, 'a chosen board applies only while every task shows');
  assert.match(startBody({ queue, sources: [source, other], room: null, all: true, board: 'gone' }), chosenBoard(''), 'an unknown board falls back to all');
  assert.equal(labelledTeam(task(1, { labels: [{ name: 'team/pewter' }] })), 'pewter');
});

test('a hand-off stays pending until Ploeg runs it', () => {
  const handed = [{ key: 'vikunja:1', sourceId: 'unfold', taskId: '1', title: 'Task 1', team: 'bronze', at: 0 }, { key: 'vikunja:2', sourceId: 'unfold', taskId: '2', title: 'Task 2', team: 'bronze', at: 0 }, { key: 'vikunja:3', sourceId: 'unfold', taskId: '3', title: 'Task 3', team: 'pewter', at: 0 }];
  const standings = new Map([['vikunja:2', { id: '41', state: 'queued', team: 'bronze' }], ['vikunja:3', { id: '42', state: 'leased', team: 'pewter' }]]);
  const pending = pendingHandoffs(handed, standings);
  assert.deepEqual(pending.map(entry => entry.taskId), ['1', '2']);
});

test('the sheet shows readiness, each Team with its last 7 days, the terms and one button', () => {
  const html = sheetMarkup({ task: task(1), source, repository: 'acme/unfold', status: status(), summary: week, team: 'pewter', remembered: 'bronze', singleKeys: true });
  assert.match(html, /data-form="start-handoff"/);
  assert.match(html, /Names acceptance conditions/);
  assert.match(html, /id="sheet-team-pewter"[^>]*checked/);
  assert.match(words(html), /bronze last used here · writer, reviewer/);
  assert.match(html, /writer, reviewer/);
  assert.match(html, /58 Runs in 7 d: 21 failed, 4 stuck/);
  assert.match(html, /A branch of acme\/unfold, then a pull request for your review/);
  assert.match(html, /<dt>In Vikunja<\/dt><dd>Assigns “pewter” to #1 in Vikunja and leaves a comment there/);
  assert.match(html, /<dt>Next<\/dt><dd>Ploeg queues it for the Team/);
  assert.match(html, /<dt>Take back<\/dt><dd>Free until a worker starts it: Take back on Now or Tasks, which removes “pewter” in Vikunja again\. After a worker starts it, Cancel on its Work Item page stops it\./);
  assert.match(html, /Hand to pewter/);
  assert.doesNotMatch(html, /id="sheet-submit"[^>]*disabled/);
});

test('the sheet states each Team\'s spend cap from Ploeg, and says when Ploeg reports none or the cap is unknown', () => {
  const capped = { usd: 20, period: 'day', periodEnd: '2026-10-31T00:00:00.000Z', remainingUsd: 12.349 };
  const offered = status({ teams: [{ ...teams[0], spendCap: capped }, { ...teams[1], spendCap: null }] });
  const html = sheetMarkup({ task: task(1), source, status: offered, team: teams[0].id }).replace(/ /g, ' ');
  assert.match(html, /US\$ 12,34 left/);
  assert.match(html, /no spend cap/);
  assert.match(html, /<dt>Budget<\/dt><dd>US\$ 12,34 of US\$ 20,00 left today \(UTC\), resets 2026-10-31 00:00 UTC\. What this task alone may spend/);
  assert.match(sheetMarkup({ task: task(1), source, status: offered, team: teams[1].id }), /<dd>No spend limit: Ploeg reports no cap for this Team\./);
  assert.match(sheetMarkup({ task: task(1), source, status: status() }), /<dd>Spend limit not known: Ploeg did not report one for this Team\./);
});

test('the sheet refuses honestly: loading, Ploeg down, already handed, demo fixture', () => {
  assert.match(sheetMarkup({ task: task(1), source, status: null }), /skeleton[\s\S]*id="sheet-submit"[^>]*disabled/);
  assert.match(sheetMarkup({ task: task(1), source, status: null, statusError: 'Ploeg did not answer.' }), /Could not ask Ploeg[\s\S]*Nothing was handed over/);
  assert.match(sheetMarkup({ task: task(1), source, status: status({ assignedTeams: ['bronze'] }) }), /Already handed to bronze[\s\S]*id="sheet-submit"[^>]*disabled/);
  const demo = sheetMarkup({ task: task(1), source: { ...source, provider: 'demo' }, status: { available: false, handoff: { allowed: false, reason: 'Demo fixture tasks are not linked to Ploeg.' }, teams: [], assignedTeams: [] } });
  assert.match(demo, /Fixture task · Ploeg cannot receive it/);
  assert.match(demo, /Demo fixture tasks are not linked to Ploeg/);
  assert.match(demo, /id="sheet-submit"[^>]*disabled/);
  assert.match(sheetMarkup({ task: task(1), source, status: status(), room: { used: 4, size: 4, full: true } }), /4 pull requests already wait for you/);
});

test('the suggested Team is the one last used for the board when it is still on offer', () => {
  assert.equal(suggestedTeam(teams, 'pewter'), 'pewter');
  assert.equal(suggestedTeam(teams, 'silver'), 'bronze');
  assert.equal(suggestedTeam([], 'bronze'), '');
  assert.equal(suggestedTeam(teams, 'bronze', 'pewter'), 'pewter', 'the task\'s own team label wins');
  assert.equal(suggestedTeam(teams, 'bronze', 'gold'), 'bronze', 'a label for a Team not on offer is ignored');
});

test('Try again says what it costs and takes a note for the next attempt', () => {
  const entry = { id: '7', team: 'bronze', state: 'needs_human', title: 'Stuck one', latestShift: { budgetUsd: 9.2 } };
  const html = retryMarkup(entry);
  assert.match(html, /data-form="loop-retry"/);
  assert.match(html, /starts it over from Round 1 with Team bronze/);
  assert.match(html, /up to US\$\s9,20 like the last one/);
  assert.match(html, /name="note"/);
  assert.match(retryMarkup(entry, { demo: true }), /nothing restarts and nothing is spent/);
  assert.match(retryMarkup(entry, { error: 'Conflict' }), /Ploeg did not restart it[\s\S]*Conflict/);
});

test('sending the agents on after an answer asks what it misses, and that is required', () => {
  const html = retryMarkup({ id: '7', team: 'bronze', state: 'needs_human', title: 'Which checks run?', latestShift: { budgetUsd: 9.2 } }, { form: 'work-retry', answered: true });
  assert.match(html, /What does the answer miss\?/);
  assert.match(html, /<textarea[^>]*name="note"[^>]*required/);
  assert.match(html, /read what you write and start again\.[^]*up to US\$\s9,20/);
  assert.match(html, /Send and start again/);
  assert.doesNotMatch(html, /Round 1|Try “/);
});

test('the Try again dialog is one confirmation for Now and the Work Item page', () => {
  const entry = { id: '7', team: 'bronze', state: 'needs_human', title: 'Stuck one', latestShift: { budgetUsd: 9.2 } };
  assert.match(retryMarkup(entry), /<p>Ploeg starts it over from Round 1 with Team bronze, as a new attempt of the same Work Item\. Its history stays\. A new attempt spends from Team bronze’s budget, up to US\$\s9,20 like the last one\.<\/p><div class="field">/, 'what restarts, what stays and what it costs, with no caution by default');
  const page = retryMarkup(entry, { form: 'work-retry', caution: 'The Run fails again if the cluster still cannot reach the repository’s host.' });
  assert.match(page, /^<form [^>]*data-form="work-retry"/, 'the page that opens it names its own submit handler');
  assert.doesNotMatch(page, /data-form="loop-retry"/);
  assert.match(page, /like the last one\.<\/p><p>The Run fails again if the cluster still cannot reach the repository’s host\.<\/p><div class="field">/, 'the caution is one plain sentence under the cost');
  assert.match(page, /<button type="submit" class="button primary" id="loop-retry-submit">[^]*<span class="button-label">Try again<\/span>/, 'a caution never disables the restart');
  const demo = retryMarkup(entry, { demo: true, form: 'work-retry', caution: 'The Run fails again.' });
  assert.match(demo, /This is the demo: nothing restarts and nothing is spent\./);
  assert.match(demo, /This is the demo: nothing restarts and nothing is spent\.<\/p><p>The Run fails again\.<\/p>/, 'the demo shows the caution the live dialog shows');
  assert.match(retryMarkup(entry, { error: 'Conflict' }), /<div role="alert"><div class="callout" data-tone="danger">/, 'a refusal is announced');
  assert.equal(retryNotice(entry, { fromRound: 1, demo: false }), 'Started “Stuck one” again from Round 1.');
  assert.equal(retryNotice({ id: '7' }, {}), 'Started “Work Item 7” again from Round 1.');
  assert.equal(retryNotice(entry, { demo: true, fromRound: 1 }), 'This is the demo: nothing restarted and nothing was spent.');
});

test('every count comes from one place, the same as the Now badge', () => {
  const run = (id, workItemId, extra = {}) => ({ id, workItemId, workItemTitle: `Item ${workItemId}`, team: 'bronze', role: 'builder', round: 1, state: 'finished', startedAt: '2026-10-18T09:00:00Z', finishedAt: `2026-10-18T1${id}:00:00Z`, outcome: 'failed', failureReason: 'agent_error', verdict: '', ...extra });
  const data = {
    demo: false, teams: ['bronze'], fetchedAt: '2026-10-18T12:00:00Z', errors: {}, running: [], active: [],
    waiting: [{ id: '7', team: 'bronze', state: 'needs_human', title: 'Stuck one', url: '', createdAt: '2026-10-18T08:00:00Z', updatedAt: '2026-10-18T08:30:00Z', provider: 'vikunja', externalId: '7', latestShift: null, pullRequestUrl: '' }],
    refused: [{ provider: 'vikunja', externalId: '25', team: 'bronze', title: 'Refused one', code: 'label_unregistered', reason: 'label "repo/ploeg" names no registered target', allowedLabels: ['repo/unfold'], refusedAt: '2026-10-18T07:00:00Z', url: 'https://tracker.test/tasks/25', link: 'task' }],
    recent: [run('3', '7'), run('2', '7'), run('1', '9'), run('0', '9')],
  };
  const input = { data, error: null, since: '2026-10-18T09:00:00Z', summary: { data: { demo: false, totals: { workItems: { stale: 1 }, runs: { finished: 4, failed: 4 }, spend: { settledUsd: 6.53, reservedUsd: 0 } } }, error: null } };
  const view = { ...input, data: { ...data } };
  assert.deepEqual({ ...loopCounts(view) }, { decide: 0, stuck: 1, refused: 1, stale: 1, offCourse: 0, running: 0, needYou: 2 });
  assert.equal(countsFromNow(data, [], Date.parse('2026-10-18T12:00:00Z')).waiting, 2, 'the Now badge counts the same things the page does');
});

test('a Run Ploeg left running on a stopped Work Item stays out of At work and says on its row what it holds', () => {
  const at = Date.parse('2026-10-27T08:00:00Z');
  const stopped = { id: '245', team: 'unfold', state: 'needs_human', title: 'README: tests need Node 24', url: '', createdAt: '2026-10-22T06:00:00Z', updatedAt: '2026-10-22T07:00:00Z', provider: 'manual', externalId: 'x', latestShift: { round: 0, branch: '', closeReason: '', budgetUsd: 1, spentUsd: 0, reservedUsd: 0.25, closedAt: null }, pullRequestUrl: '' };
  const leftover = { id: '395', workItemId: '245', workItemTitle: 'README: tests need Node 24', team: 'unfold', role: 'operator', round: 0, state: 'running', startedAt: '2026-10-22T06:07:48Z', finishedAt: null, outcome: '', authorizedUsd: 1, observedUsd: 0.01, reservedModels: [] };
  const working = { ...leftover, id: '400', workItemId: '300', workItemTitle: 'Moving one', role: 'builder', round: 1, startedAt: '2026-10-27T07:50:00Z' };
  const data = { demo: false, teams: ['unfold'], fetchedAt: '2026-10-27T08:00:00Z', errors: {}, waiting: [stopped], refused: [], running: [leftover], active: [], recent: [] };
  const input = { data, error: null, since: '2026-10-27T07:00:00Z', summary: { data: { demo: false, totals: { runs: { finished: 0 }, spend: { settledUsd: 0, reservedUsd: 0.25 } } }, error: null } };
  const html = nowPage(input, { openRow: 'w-245' }, at);
  assert.equal(part(html, 'now-work'), '', 'the leftover Run is not at work');
  assert.match(words(part(html, 'now-row-w-245-row')), /Run 395 \(operator, started 5 d ago ?\) is still marked running: Ploeg did not close it when it stopped this Work Item\. It holds US\$\s0,25 of this Work Item’s budget until the Work Item runs again or is cancelled\./);
  const both = nowPage({ ...input, data: { ...data, running: [leftover, working], active: [{ id: '300', team: 'unfold', state: 'leased', title: 'Moving one', latestShift: { round: 1, reservedUsd: 0.5, closedAt: null } }] } }, {}, at);
  assert.match(words(part(both, 'now-work')), /^At work Moving one The builder works on it\./, 'a Run on moving work stays');
  const blind = nowPage({ ...input, data: { ...data, errors: { waiting: 'Ploeg could not be read.' } } }, {}, at);
  assert.match(words(part(blind, 'now-work')), /README: tests need Node 24/, 'without the waiting group no Run is called left over');
});

test('a finished reviewer that changed nothing leads with its verdict under Finished lately', () => {
  const at = Date.parse('2026-10-27T08:00:00Z');
  const reviewer = { id: '457', workItemId: '50', workItemTitle: 'Merged one', team: 'bronze', role: 'reviewer', round: 4, state: 'finished', startedAt: '2026-10-26T14:45:00Z', finishedAt: '2026-10-26T14:51:00Z', outcome: 'no_change_needed', verdict: 'approve' };
  const data = { demo: false, teams: ['bronze'], fetchedAt: '2026-10-27T08:00:00Z', errors: {}, waiting: [], refused: [], running: [], active: [], recent: [reviewer] };
  const row = part(nowPage({ data, error: null, summary: { data: null, error: null } }, {}, at), 'now-ended');
  assert.match(row, /href="#work\/50"/);
  assert.match(words(row), /Merged one Agent approved\./);
  assert.doesNotMatch(row, /No change needed/);
});

test('stopped work offers the buttons its reason names, and an infrastructure failure leads with Check Status', () => {
  const at = Date.parse('2026-10-27T08:00:00Z');
  const item = (id, extra = {}) => ({ id, team: 'bronze', state: 'needs_human', title: `Item ${id}`, url: `https://tracker.test/tasks/${id}`, createdAt: '2026-10-27T06:00:00Z', updatedAt: '2026-10-27T06:30:00Z', provider: 'vikunja', externalId: id, pullRequestUrl: '', latestShift: { round: 1, branch: `unfold/${id}`, closeReason: 'plan_exhausted', closedAt: '2026-10-27T06:30:00Z' }, ...extra });
  const failed = (id, workItemId, failureReason, stuckReason) => ({ id, workItemId, workItemTitle: `Item ${workItemId}`, team: 'bronze', role: 'builder', round: 1, state: 'finished', startedAt: '2026-10-27T06:00:00Z', finishedAt: `2026-10-27T06:2${id.at(-1)}:00Z`, outcome: 'failed', failureReason, stuckReason, verdict: '' });
  const data = {
    demo: false, teams: ['bronze'], fetchedAt: '2026-10-27T08:00:00Z', errors: {}, running: [], active: [], refused: [],
    waiting: [
      item('60'),
      item('61', { latestShift: { round: 1, branch: 'unfold/61', closeReason: '', closedAt: null, reservedUsd: 0.4 } }),
      item('62', { pullRequestUrl: 'https://forge.test/pulls/62', pullRequestState: 'closed', latestShift: { round: 2, branch: 'unfold/62', closeReason: 'review_approved', closedAt: '2026-10-27T06:30:00Z' } }),
      item('63', { latestShift: { round: 0, branch: 'operator/s-1', closeReason: 'operator_interrupted', closedAt: '2026-10-27T06:30:00Z' } }),
      item('64', { pullRequestUrl: 'https://forge.test/pulls/64', pullRequest: { mergedAt: '2026-10-27T07:30:00Z' }, latestShift: { round: 2, branch: 'unfold/64', closeReason: 'run stuck: builder round 2', closedAt: '2026-10-27T06:30:00Z' } }),
    ],
    recent: [failed('72', '60', 'infra_node', 'pod evicted: the node ran out of memory. Kubelet said more.\nstack'), failed('71', '60', 'lease_lost', ''), failed('73', '61', 'agent_error', 'exit status 1')],
  };
  const read = (entry, extra = {}) => {
    const context = { retryHere: true, canCancel: true, lastFailure: failures(data.recent), now: at, ...extra };
    const reason = retryHere(listReason(entry), context);
    const { primary, more } = waitingButtons(entry, context, reason);
    return { primary, links: more.join(''), all: `${lastRunLine(entry, context)}${infraLine(entry, context, reason)}${primary}${more.join('')}` };
  };
  const byId = id => data.waiting.find(entry => entry.id === id);
  const row = id => read(byId(id)).all;
  const primary = id => read(byId(id)).primary;
  const links = id => read(byId(id)).links;

  assert.match(row('60'), /Last Run: Infrastructure stopped the Run \(builder, Round 1\), 2 failed Runs lately\./);
  assert.match(row('60'), /<span data-private>pod evicted: the node ran out of memory\.<\/span>/, 'one sentence of why it failed');
  assert.match(primary('60'), /href="#status"[\s\S]*Check Status/, 'infrastructure failures lead with Status');
  assert.match(links('60'), /class="button secondary sm"[^>]*data-action="loop-retry" data-id="60"/, 'Try again stays, as a secondary button');
  assert.match(row('60'), /Trying again is likely to fail the same way until the cluster is healthy/);
  assert.ok(words(row('60')).includes(retryCaution({ code: 'plan_exhausted' }, { infra: true, owner: 'the cluster' })), 'the row and the Work Item page’s confirmation share one sentence');

  assert.match(row('61'), /data-private>exit status 1</);
  assert.match(primary('61'), /data-action="loop-retry" data-id="61"[\s\S]*Try again/, 'an agent failure leads with Try again');
  assert.doesNotMatch(row('61'), /likely to fail the same way|href="#status"/);
  assert.match(links('61'), /data-action="now-cancel" data-id="61"[\s\S]*?>Cancel</, 'an open attempt can be cancelled');
  assert.doesNotMatch(row('60'), /now-cancel/, 'no Cancel where Ploeg has nothing left to withdraw');

  assert.match(primary('62'), /Try again/);
  assert.match(links('62'), /href="https:\/\/forge\.test\/pulls\/62"[\s\S]*?Open pull request/);
  assert.match(links('62'), /href="https:\/\/tracker\.test\/tasks\/62"[^>]*aria-label="Close “Item 62” in Vikunja: Ploeg withdraws a stopped Work Item once its task is closed \(opens in a new tab\)">[\s\S]*?Close in Vikunja/, 'a closed pull request can close the Work Item through its task');
  assert.doesNotMatch(row('62'), /now-cancel|>Open in Vikunja</);
  const open = read({ ...data.waiting[2], closeReason: 'review_approved', latestShift: { ...data.waiting[2].latestShift, closedAt: null } }).links;
  assert.match(open, /data-action="now-cancel" data-id="62"[\s\S]*?Close Work Item/, 'with its attempt still open, Close Work Item cancels it in Ploeg');

  assert.doesNotMatch(row('64'), /loop-retry|>Answer</, 'a merged pull request leaves nothing to try again');
  assert.match(links('64'), /href="https:\/\/tracker\.test\/tasks\/64"[^>]*>[\s\S]*?Close in Vikunja/, 'closing the task finishes merged work');

  assert.match(primary('63'), /data-action="now-cancel" data-id="63"/, 'what a session left behind can only be cancelled');
  assert.doesNotMatch(row('63'), /loop-retry/);

  const viewer = data.waiting.map(entry => read(entry, { retryHere: false, canCancel: false }).all).join('');
  assert.doesNotMatch(viewer, /data-action="now-cancel"|data-action="loop-retry"/, 'a viewer cannot cancel or retry');
  assert.match(viewer, /id="now-status-60"/, 'a viewer still gets Check Status');
});

const bound = (state, extra = {}) => ({ id: 'sprint', name: 'Sprint 12', provider: 'clickup', repositoryId: 'shop', executionOwner: 'ploeg', handoff: false, held: { member: 'unfold', ...(state ? { binding: { team: 'delivery', state } } : {}) }, ...extra });

test('a List Ploeg reads shows its tasks as startable without judging a brief nobody read', () => {
  const row = task(1, { provider: 'clickup', description: '', titleOnly: true });
  assert.deepEqual([readiness(row).state, readiness(row).facts.map(fact => fact.ok)], ['check', [null]], 'a title-only row is not “No brief”');
  const queued = state => startQueue([{ sourceId: 'sprint', tasks: [row] }], new Map(), [], { sources: [bound(state)], connections })[0].blocker;
  assert.equal(queued('active'), '', 'the binding routes it, although the connections read leaves it out');
  assert.equal(queued('awaiting_webhook'), 'Ploeg hears nothing from Sprint 12 yet');
  assert.equal(queued(''), 'Sprint 12 is not bound to a Team');
  assert.match(queued('shadowed'), /routes no board for Sprint 12/, 'a List the configuration routes is judged by its board');
});

test('the hand-off sheet of a List Ploeg reads says whom to assign and opens the task there', () => {
  const reason = 'In ClickUp, assign this task to “unfold”.';
  const html = sheetMarkup({ task: task(1, { provider: 'clickup' }), source: bound('active'), repository: 'acme/shop', status: status({ teams: [], handoff: { allowed: false, reason } }) });
  assert.match(html, /In ClickUp, assign this task to “unfold”\./);
  assert.match(html, /<a[^>]*id="sheet-submit"[^>]*href="https:\/\/tracker\.test\/tasks\/1"|<a[^>]*href="https:\/\/tracker\.test\/tasks\/1"[^>]*id="sheet-submit"/);
  assert.match(html, /You assign “unfold” to #1\. Unfold holds no ClickUp token/);
  assert.match(html, /remove “unfold” from the task in ClickUp/);
  assert.doesNotMatch(html, /type="submit"|leaves a comment/, 'Unfold claims no action it does not take');
});
