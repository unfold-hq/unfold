import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { describeAction, isAction } from '../src/action-records.ts';
import { actionPhrase } from '../public/controls/action-phrases.js';
import { actionsCsv, actionsJson, actionsPageMarkup, activitySwitch, confirmationText, engineRows, newestFirst, outcomeText, recordRow, targetLink, visibilityHint, workActionRows, workActionsMarkup } from '../public/action-log.js';
import { actionsQuery, everyAction } from '../public/views/actions.js';

const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const confirmation = `c-7:${'a'.repeat(64)}`;
const now = new Date(2026, 9, 17, 12, 0).getTime();
const at = (hour, minute = 0) => new Date(2026, 9, 17, hour, minute).toISOString();

const records = [
  { id: 12, at: at(11, 30), userId: 'u-ryan', userName: 'ryan', role: 'admin', channel: 'unfold-mcp on ryan-pc-mint (Claude Code 2.1.296)', action: 'POST /api/ploeg/work-items/:id/approve', method: 'POST', target: { kind: 'work-item', id: '106' }, inputs: { reason: 'Looks right', token: '[redacted]' }, confirmation, status: 200, outcome: 'done' },
  { id: 11, at: at(10, 0), userId: 'u-sam', userName: 'sam', role: 'operator', channel: 'browser', action: 'POST /api/ploeg/work-items/:id/cancel', method: 'POST', target: { kind: 'work-item', id: '106' }, inputs: {}, confirmation: null, status: 409, outcome: 'refused' },
  { id: 10, at: at(9, 0), userId: 'u-ryan', userName: 'ryan', role: 'admin', channel: 'browser', action: 'POST /api/sessions/:id/messages', method: 'POST', target: { kind: 'session', id: '3b1f2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d' }, inputs: { text: '=HYPERLINK("x")' }, confirmation: null, status: 502, outcome: 'failed' },
];
const events = [
  { id: 'e1', at: at(11, 30), actor: 'operator:ploeg-mcp:u-ryan', action: 'work_item.approved', detail: { attribution: { consumer: 'ploeg-mcp', actor: 'operator:ploeg-mcp:u-ryan', actingUser: 'ryan', via: 'mcp:Claude Code 2.1.296', confirmation } } },
  { id: 'e0', at: at(8, 0), actor: 'ploegd:dispatcher', action: 'work_item.queued', detail: {} },
];

test('a route template reads as a short phrase, and an unknown route falls back to its method and route', () => {
  assert.equal(actionPhrase('POST /api/ploeg/work-items/:id/approve'), 'approved');
  assert.equal(actionPhrase('POST /api/ploeg/work-items/:id/reject'), 'rejected');
  assert.equal(actionPhrase('POST /api/ploeg/work-items/:id/cancel'), 'stopped');
  assert.equal(actionPhrase('POST /api/ploeg/work-items/:id/retry'), 'retried');
  assert.equal(actionPhrase('POST /api/sessions/:id/retry'), 'retried');
  assert.equal(actionPhrase('POST /api/sessions/:id/messages'), 'sent a message');
  assert.equal(actionPhrase('POST /api/task-sources/board/tasks/:id/handoff'), 'handed to a Team');
  assert.equal(actionPhrase('DELETE /api/task-sources/board/tasks/:id/handoff'), 'took back from a Team');
  assert.equal(actionPhrase('POST /api/ploeg/work-items/:id/cracks/:id/confirm'), 'confirmed the cause of a bug');
  assert.equal(actionPhrase('POST /api/ploeg/work-items/:id/asks'), 'asked a question');
  assert.equal(actionPhrase('PATCH /api/something/new'), 'PATCH /api/something/new');
  assert.equal(actionPhrase('GET /api/ploeg/work-items/:id/approve'), 'GET /api/ploeg/work-items/:id/approve', 'the method is part of the match');
});

test('a row says who, what, through which channel, whether confirmed and the outcome with its status', () => {
  const [mcp, refused, failed] = records.map(recordRow);
  assert.deepEqual([mcp.person, mcp.what, mcp.channel, confirmationText(mcp), outcomeText(mcp)], ['ryan', 'approved', 'unfold-mcp on ryan-pc-mint (Claude Code 2.1.296)', 'Confirmed · c-7', 'Done · 200']);
  assert.deepEqual([confirmationText(refused), outcomeText(refused)], ['Browser button', 'Refused · 409']);
  assert.equal(outcomeText(failed), 'Failed · 502');
  assert.equal(confirmationText({ channel: 'editor', confirmation: null }), 'No confirmation');
  assert.deepEqual(targetLink(mcp.target), { href: '#work/106', label: 'Work Item #106' });
  assert.deepEqual(targetLink(failed.target), { href: '#session/3b1f2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', label: 'Session 3b1f2c4d' });
});

test('Ploeg events that name their person join the list as from the engine, in time order', () => {
  const engine = engineRows(events, '106');
  assert.equal(engine.length, 1, 'an event without attribution is left to the Activity card');
  assert.deepEqual([engine[0].source, engine[0].person, engine[0].channel, engine[0].what, confirmationText(engine[0]), outcomeText(engine[0])], ['engine', 'ryan', 'mcp:Claude Code 2.1.296', 'approved', 'Confirmed · c-7', 'Done']);
  const merged = newestFirst([...records.map(recordRow), ...engine]);
  assert.deepEqual(merged.map(row => row.id), ['unfold-12', 'engine-e1', 'unfold-11', 'unfold-10']);
});

test('a colleague’s act shows by name, and an act Unfold already recorded is told once', () => {
  const via = person => ({ attribution: { consumer: 'unfold', actor: person, actingUser: person, via: 'browser' } });
  const own = { id: 21, at: at(9, 30), userId: 'u-sam', userName: 'sam', role: 'operator', channel: 'browser', action: 'POST /api/ploeg/work-items/:id/requeue', method: 'POST', target: { kind: 'work-item', id: '106' }, inputs: {}, confirmation: null, status: 200, outcome: 'done' };
  const detail = { item: { id: '106' }, events: [
    { id: 'e4', at: at(9, 45), actor: 'operator:unfold:u-olga', actorName: 'olga', action: 'work_item.withdrawn', detail: via('u-olga') },
    { id: 'e3', at: at(9, 30), actor: 'operator:unfold:u-sam', actorName: 'sam', action: 'work_item.requeued', detail: via('u-sam') },
    { id: 'e2', at: at(9, 0), actor: 'operator:unfold:u-sam', actorName: 'sam', action: 'operator.work_item.admitted', detail: via('u-sam') },
  ] };
  assert.deepEqual(workActionRows([own], detail).map(row => [row.id, row.person, row.userId]), [['engine-e4', 'olga', 'u-olga'], ['unfold-21', 'sam', 'u-sam'], ['engine-e2', 'sam', 'u-sam']]);
  assert.equal(recordRow(own).what, 'started it again');
  assert.equal(workActionRows([{ ...own, status: 409, outcome: 'refused' }], detail).length, 4, 'a refused try did not cause the event');
});

test('the Work Item card lists the rows with person, channel, confirmation and outcome, marks engine rows and says what a non-admin sees', () => {
  const detail = { item: { id: '106' }, events };
  const html = workActionsMarkup(detail, { actions: { records, nextBefore: null, error: '' }, userRole: 'operator', userId: 'u-sam', now });
  const words = text(html);
  assert.match(html, /<h3 class="card-title" id="work-actions-title">Who did what/);
  assert.match(words, /Approved/);
  assert.match(words, /From Ploeg/);
  assert.match(words, /unfold-mcp on ryan-pc-mint \(Claude Code 2\.1\.296\)/);
  assert.match(words, /Confirmed · c-7/);
  assert.match(words, /Refused · 409/);
  assert.match(words, /sam \(you\)/);
  assert.match(words, /17 Oct 2026 11:30/);
  assert.match(words, /You see only your own actions here; an administrator sees everyone’s\./);
  assert.match(html, /data-action="work-actions-export" data-format="csv"/);
  assert.doesNotMatch(html, /style=/);
  assert.match(text(workActionsMarkup(detail, { actions: { records: [], nextBefore: null, error: '' }, userRole: 'admin', now })), /As an administrator you see everyone’s actions\./);
});

test('the Work Item card has a loading, an empty, an error and a demo state', () => {
  const detail = { item: { id: '7' }, events: [] };
  assert.match(workActionsMarkup(detail, { actions: null, now }), /aria-busy="true"/);
  const empty = workActionsMarkup(detail, { actions: { records: [], nextBefore: null, error: '' }, userRole: 'operator', now });
  assert.match(text(empty), /You have not acted on this Work Item yet/);
  assert.doesNotMatch(empty, /work-actions-export/, 'nothing listed, nothing to download');
  const failed = workActionsMarkup(detail, { actions: { records: [], nextBefore: null, error: 'Unfold did not answer.' }, now });
  assert.match(failed, /role="alert">Unfold did not answer\./);
  assert.match(failed, /data-action="work-actions-retry"/);
  const demo = workActionsMarkup(detail, { actions: { records: [], nextBefore: null, error: '' }, demoMode: true, now });
  assert.match(text(demo), /Demo Demo workbench · only what was done here, nothing invented, no model calls, no spend/);
});

test('the Activity page offers administrators a person picker and everyone outcome and channel filters, and links each row', () => {
  const page = { person: 'u-ryan', outcome: '', channel: '', records, nextBefore: 10, error: '', loadingOlder: false, facets: { people: [{ userId: 'u-ryan', userName: 'ryan', count: 2 }, { userId: 'u-sam', userName: 'sam', count: 1 }], channels: [{ channel: 'browser', count: 2 }] } };
  const admin = actionsPageMarkup(page, { admin: true, userId: 'u-ryan', now });
  assert.match(admin, /<select id="actions-person"><option value="all">Everyone<\/option><option value="u-ryan" selected>ryan \(you\)<\/option><option value="u-sam">sam<\/option><\/select>/);
  assert.match(admin, /<select id="actions-outcome">/);
  assert.match(admin, /<option value="browser">browser<\/option>/);
  assert.match(admin, /href="#work\/106">Work Item #106<\/a>/);
  assert.match(admin, /href="#session\/3b1f2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d">/);
  assert.match(admin, /data-action="actions-older"/);
  assert.match(admin, /href="#activity\/actions" aria-current="true"/);
  const own = actionsPageMarkup(page, { admin: false, userId: 'u-sam', now });
  assert.doesNotMatch(own, /actions-person/);
  assert.match(text(own), /You see only your own actions here/);
  assert.match(activitySwitch('events'), /href="#activity" aria-current="true"/);
});

test('the Activity page has a loading, an empty, a filtered-empty, an error and a demo state', () => {
  const base = { person: 'u-sam', outcome: '', channel: '', nextBefore: null, loadingOlder: false, facets: null };
  assert.match(actionsPageMarkup({ ...base, records: null, error: '' }, { admin: false, userId: 'u-sam' }), /aria-busy="true"/);
  assert.match(text(actionsPageMarkup({ ...base, records: [], error: '' }, { admin: false, userId: 'u-sam' })), /No actions in this period/);
  assert.match(actionsPageMarkup({ ...base, records: [], error: '' }, { admin: false, userId: 'u-sam' }), /data-action="actions-range-zoom-out"/);
  assert.match(text(actionsPageMarkup({ ...base, outcome: 'failed', records: [], error: '' }, { admin: false, userId: 'u-sam' })), /No actions match these filters/);
  const failed = actionsPageMarkup({ ...base, records: null, error: 'Unfold did not answer.' }, { admin: false, userId: 'u-sam' });
  assert.match(failed, /role="alert">Unfold did not answer\./);
  assert.match(failed, /data-action="actions-retry"/);
  assert.match(text(actionsPageMarkup({ ...base, records: [], error: '' }, { admin: false, userId: 'u-sam', demo: true })), /nothing invented/);
});

test('the Activity page asks the API for the chosen person, outcome and channel, and a person only for themselves', () => {
  assert.equal(String(actionsQuery({ person: 'u-sam', outcome: 'refused', channel: 'browser' }, { isAdmin: true, userId: 'u-ryan', before: 40 })), 'limit=50&userId=u-sam&outcome=refused&channel=browser&before=40');
  assert.equal(String(actionsQuery({ person: 'all', outcome: '', channel: '' }, { isAdmin: true, userId: 'u-ryan' })), 'limit=50');
  assert.equal(String(actionsQuery({ person: 'u-other', outcome: '', channel: '' }, { isAdmin: false, userId: 'u-sam' })), 'limit=50', 'the server scopes a non-admin to themselves');
  assert.equal(String(actionsQuery({ person: 'all', outcome: '', channel: '', from: '2026-06-01T00:00:00.000Z', to: '2026-06-30T23:59:59.999Z' }, { isAdmin: true, userId: 'u-ryan', limit: 200 })), 'limit=200&from=2026-06-01T00%3A00%3A00.000Z&to=2026-06-30T23%3A59%3A59.999Z');
});

test('a download reads every page of the period, makes no file when a page fails, and stops when the person leaves', async () => {
  const pages = { first: { actions: [{ id: 9 }, { id: 8 }], nextBefore: 8 }, 8: { actions: [{ id: 5 }], nextBefore: 5 }, 5: { actions: [{ id: 2 }], nextBefore: null } };
  const asked = [];
  const read = async before => { asked.push(before); return pages[before ?? 'first']; };
  assert.deepEqual((await everyAction(read)).map(record => record.id), [9, 8, 5, 2]);
  assert.deepEqual(asked, [undefined, 8, 5]);
  await assert.rejects(everyAction(async before => { if (before === 5) throw new Error('Unfold did not answer.'); return read(before); }), /did not answer/);
  assert.equal(await everyAction(read, count => count < 3), null);
});

test('the download buttons say they hold the whole period and wait while the actions are collected', () => {
  const page = { person: 'u-sam', outcome: '', channel: '', records, nextBefore: 10, error: '', loadingOlder: false, facets: null, rangeControl: '<div id="actions-range"></div>' };
  const idle = actionsPageMarkup(page, { admin: false, userId: 'u-sam', now });
  assert.match(idle, /id="actions-range"/);
  assert.match(idle, /aria-label="Download every action in this period as CSV"/);
  assert.doesNotMatch(idle, /aria-label="Download every action in this period as (?:CSV|JSON)"[^>]*disabled/);
  const busy = actionsPageMarkup({ ...page, collecting: 'csv' }, { admin: false, userId: 'u-sam', now });
  assert.match(busy, /data-format="csv"[^>]*disabled[^>]*aria-busy="true"/);
  assert.match(busy, /data-format="json"[^>]*disabled/);
});

test('CSV and JSON exports hold every listed row with its inputs as JSON, still redacted, and defuse spreadsheet formulas', () => {
  const rows = newestFirst([...records.map(recordRow), ...engineRows(events, '106')]);
  const csv = actionsCsv(rows);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'at,source,person,userId,role,what,action,targetKind,targetId,targetName,channel,confirmation,status,outcome,inputs');
  assert.equal(lines.length, 5);
  assert.match(lines[1], /,unfold,ryan,u-ryan,admin,approved,POST \/api\/ploeg\/work-items\/:id\/approve,work-item,106,,unfold-mcp on ryan-pc-mint \(Claude Code 2\.1\.296\),c-7:a{64},200,done,"\{""reason"":""Looks right"",""token"":""\[redacted\]""\}"$/);
  assert.match(lines[2], /,engine,ryan,ryan,,approved,work_item\.approved,work-item,106,,mcp:Claude Code 2\.1\.296,/);
  assert.match(lines[4], /,failed,"\{""text"":""=HYPERLINK\(\\""x\\""\)""\}"$/);
  assert.doesNotMatch(csv, /never-recorded/);
  const json = JSON.parse(actionsJson(rows, { scope: 'Work Item 106', exportedAt: '2026-10-17T10:00:00.000Z' }));
  assert.equal(json.scope, 'Work Item 106');
  assert.equal(json.actions.length, 4);
  assert.deepEqual(json.actions[0].inputs, { reason: 'Looks right', token: '[redacted]' });
  assert.equal(json.actions[0].confirmation, confirmation);
  assert.equal(json.actions[1].source, 'engine');
  assert.match(actionsCsv([recordRow({ ...records[1], channel: '=cmd|calc' })]), /,'=cmd\|calc,/);
  assert.equal(visibilityHint({ admin: false }), 'You see only your own actions here; an administrator sees everyone’s.');
});

test('every change the API records reads in plain words', () => {
  const wordless = [];
  let path = '';
  for (const line of readFileSync(new URL('../docs/contracts/openapi.yaml', import.meta.url), 'utf8').split('\n')) {
    path = /^ {2}(\/api\/.*):$/.exec(line)?.[1] ?? path;
    const method = /^ {4}(post|put|patch|delete):$/.exec(line)?.[1].toUpperCase();
    for (const step of path.includes('{step}') ? ['confirm', 'dispute', 'resolve'] : ['']) {
      const address = path.replace('{step}', step).replace(/\{[^}]+\}/g, '3b1f2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d');
      if (!method || !isAction(method, address)) continue;
      const { action } = describeAction(method, address);
      if (actionPhrase(action, {}) === action) wordless.push(action);
    }
  }
  assert.deepEqual(wordless, [], 'give these actions words in public/controls/action-phrases.js');
});

test('an action says whose account was turned off, and what else was changed by its name', () => {
  assert.equal(actionPhrase('PUT /api/admin/people/:id/access', { on: false }), 'turned an account off');
  assert.equal(actionPhrase('PUT /api/admin/people/:id/access', { on: true }), 'turned an account on');
  assert.equal(actionPhrase('REVOKE scim.user_deactivated'), 'ended every sign-in of a person');
  assert.equal(actionPhrase('PATCH /scim/v2/Users/:id'), 'changed a person');
  assert.deepEqual(targetLink({ kind: 'person', id: 'u-sam', name: 'sam' }), { href: '#settings/people', label: 'Person sam' });
  assert.deepEqual(targetLink({ kind: 'project', id: 'cp-0123456789ab', name: 'Webshop' }), { href: '#projects/cp-0123456789ab', label: 'Project Webshop' });
  assert.deepEqual(targetLink({ kind: 'repository', id: 'shop' }), { href: '', label: 'Repository shop' });
  const page = { person: 'all', outcome: '', channel: '', nextBefore: null, error: '', loadingOlder: false, facets: null, records: [{ ...records[0], action: 'DELETE /api/onboarding/gitlab/targets/:id', target: { kind: 'repository', id: 'shop' } }] };
  const markup = actionsPageMarkup(page, { admin: true, userId: 'u-ryan', now });
  assert.match(markup, /<span class="action-log-target">Repository shop<\/span>/);
  assert.match(text(markup), /Removed a repository/);
});
