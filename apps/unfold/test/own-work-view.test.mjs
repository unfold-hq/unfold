import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { detailMarkup } from '../public/screens/work/detail.js';
import { auditEvent } from '../public/core/states.js';
import { branchToGoOnWith, finishedByItsPerson, offersOwnWork, ownWorkOf, ownWorkStage, turnSentence } from '../public/core/own-work.js';
import { ownWorkBody, ownWorkHandOverMarkup, ownWorkNameMarkup, ownWorkPlace, ownWorkSendable, ownWorkStartMarkup, ownWorkWhere } from '../public/core/own-work-start.js';
import { ownWorkCard, ownWorkHistory, ownWorkMarkup } from '../public/core/own-work-view.js';
import { listReason, waitingGroup } from '../public/core/reasons.js';
import { workSteps } from '../public/core/work-steps.js';

const now = Date.parse('2026-12-30T10:00:00Z');
const words = html => html.replace(/<[^>]+>/g, ' ').replaceAll('&#39;', '’').replace(/\s+/g, ' ');
const pullRequest = { number: 57, url: 'https://forge.example.org/example/order-service/pulls/57' };
const own = (fields = {}) => ({ by: 'anna', name: 'Anna <b>', mine: true, branch: 'own/half-<up>', startedAt: '2026-12-30T08:00:00Z', pullRequest: null, reviewWhenOpened: false, reviewRequestedAt: null, handedOverAt: null, canReview: true, ...fields });

function detail(state, fields = {}) {
  const shown = { ...structuredClone(ploegDemo.details['109']), demo: false, fetchedAt: '2026-12-30T10:00:00Z' };
  Object.assign(shown.item, { state, ownWork: fields === null ? null : own(fields) });
  return shown;
}
const stages = {
  working: fields => detail('needs_human', fields),
  open: fields => detail('awaiting_review', { pullRequest, ...fields }),
  reading: fields => detail('queued', { pullRequest, reviewRequestedAt: '2026-12-30T09:00:00Z', ...fields }),
  turn: fields => detail('needs_human', { pullRequest, reviewRequestedAt: '2026-12-30T09:00:00Z', ...fields }),
};
const model = { userId: 'anna', userRole: 'operator', now, canCancel: true, canAddContext: true, canWrite: true, listHref: '#work', claudeRoutines: null, ownWork: { busy: false, failure: '' } };

test('own work stands in one of four places, and in none once it is done or handed over', () => {
  for (const [stage, make] of Object.entries(stages)) assert.equal(ownWorkStage(make().item), stage);
  assert.equal(ownWorkStage(detail('done', { pullRequest }).item), null);
  assert.equal(ownWorkOf(detail('queued', { handedOverAt: '2026-12-30T09:00:00Z' }).item), null);
  assert.equal(finishedByItsPerson(detail('done').item), true);
  assert.equal(finishedByItsPerson(detail('done', { handedOverAt: '2026-12-30T09:00:00Z' }).item), false, 'agents finished it');
});

test('the panel tells the person what they can ask for in each place, and others only whose work it is', () => {
  const asked = (stage, fields) => [...ownWorkMarkup(stages[stage](fields)).matchAll(/data-action="(own-work-[a-z-]+)"[^>]*?(?:data-command="([a-z]+)")?[^>]*>/g)].map(match => match[2] ?? match[1]);
  const buttons = stage => words(ownWorkMarkup(stages[stage]()));
  assert.match(buttons('working'), /Name the pull request .*Let agents finish it .*It is done/);
  assert.doesNotMatch(buttons('working'), /Have Ploeg read it/, 'there is nothing to read yet');
  assert.match(buttons('open'), /Have Ploeg read it .*Use another pull request .*Let agents finish it/);
  assert.doesNotMatch(buttons('open'), /It is done/, 'merging finishes it');
  assert.match(buttons('turn'), /Have it read again/);
  assert.deepEqual(asked('reading'), []);
  assert.doesNotMatch(words(ownWorkMarkup(stages.open({ canReview: false }))), /Have Ploeg read it/);
  for (const stage of Object.keys(stages)) {
    const theirs = ownWorkMarkup(stages[stage]({ mine: false }));
    assert.doesNotMatch(theirs, /data-action="own-work/);
    assert.match(theirs, /Work of Anna &lt;b&gt;/);
    assert.match(theirs, /own\/half-&lt;up&gt;/);
  }
  assert.match(ownWorkMarkup(stages.open(), { failure: 'Ploeg is <busy>.' }), /role="alert">Ploeg is &lt;busy&gt;\./);
  assert.equal(ownWorkMarkup(detail('needs_human', null)), '');
});

test('both pages of the Work Item show the work as the person’s, and offer nothing that steers an agent', () => {
  for (const flags of [{}, { 'work.clear-page': true }]) {
    const page = (shown, fields = {}) => detailMarkup(shown, { ...model, flags, ...fields });
    const offered = page(detail('needs_human', null));
    assert.match(offered, /data-action="own-work-open"/, 'a Work Item agents stopped on can be taken on');
    assert.doesNotMatch(page(detail('needs_human', null), { userRole: 'viewer', canWrite: false, canCancel: false, canAddContext: false }), /own-work-open/);
    const working = page(stages.working());
    assert.match(working, /Your own work/);
    assert.match(working, /own\/half-&lt;up&gt;/);
    assert.doesNotMatch(working, /own-work-open|data-action="work-retry"|data-action="work-correct-open"/);
    assert.match(page(stages.open()), /data-command="review"/);
    assert.match(page(stages.open({ mine: false })), /Work of Anna &lt;b&gt;/);
    assert.match(page(detail('done')), /did this yourself/);
  }
});

test('a Work Item can be taken on when agents stopped, not while one works, a review waits or somebody has it', () => {
  const viewer = { id: 'ben', role: 'operator' };
  assert.equal(offersOwnWork(detail('needs_human', null), viewer), true);
  assert.equal(offersOwnWork(detail('needs_human', null), { id: 'ben', role: 'viewer' }), false);
  for (const state of ['queued', 'leased', 'awaiting_review', 'done']) assert.equal(offersOwnWork(detail(state, null), viewer), false, state);
  assert.equal(offersOwnWork(stages.working({ mine: false }), viewer), false);
  const older = detail('needs_human', null);
  delete older.item.ownWork;
  assert.equal(offersOwnWork(older, viewer), false, 'a Ploeg without own work offers nothing');
  assert.equal(offersOwnWork({ ...detail('needs_human', null), takeOver: { state: 'taken_over', by: 'anna' } }, viewer), false);
});

test('the dialog asks where the work belongs, except for a Work Item, and sends only what was said', () => {
  const options = { demo: false, teams: ['bronze', 'silver'], targets: [{ key: 'web', repository: 'acme/web', baseBranch: 'main' }, { key: 'api', repository: 'acme/<api>', baseBranch: '' }], team: 'silver', target: '', message: '' };
  const draft = { branch: '', reviewWhenOpened: false };
  const item = { kind: 'item', id: '109', title: 'Half <up>', branch: 'agent/half-up' };
  const task = { kind: 'task', source: 'board', id: '1505', title: 'Half up' };
  const text = { kind: 'text', title: 'Half up', brief: 'Totals.', team: 'bronze', target: 'api' };
  assert.equal(ownWorkPlace({ from: item, draft }), '');
  assert.equal(ownWorkSendable({ from: item }), true);
  assert.match(ownWorkStartMarkup({ from: item, draft }), /Half &lt;up&gt;[\s\S]*go on with agent\/half-up/);
  assert.equal(ownWorkSendable({ from: task, options: null }), false, 'the Teams and repositories are read first');
  assert.match(ownWorkPlace({ from: task, options, draft }), /value="silver" selected[\s\S]*Choose a repository[\s\S]*acme\/&lt;api&gt;/);
  assert.match(ownWorkPlace({ from: task, options: { ...options, message: 'You have no Team yet.' }, draft }), /You have no Team yet\./);
  assert.match(ownWorkPlace({ from: task, error: 'Ploeg is <away>.', draft }), /Ploeg is &lt;away&gt;\.[\s\S]*own-work-retry/);
  assert.deepEqual(ownWorkWhere(options, text, draft), { team: 'bronze', target: 'api' }, 'what the person filled in in Start work stays');
  assert.deepEqual(ownWorkWhere(options, text, { ...draft, target: 'web' }), { team: 'bronze', target: 'web' });
  assert.deepEqual(ownWorkWhere({ ...options, targets: options.targets.slice(0, 1) }, task, draft), { team: 'silver', target: 'web' });
  assert.deepEqual(ownWorkBody(item, { branch: ' anna/x ', reviewWhenOpened: true }, {}), { workItemId: '109', branch: 'anna/x', reviewWhenOpened: true });
  assert.deepEqual(ownWorkBody(task, draft, { team: 'silver', target: 'web' }), { task: { source: 'board', id: '1505' }, team: 'silver', target: 'web' });
  assert.deepEqual(ownWorkBody(text, draft, { team: 'bronze', target: 'api' }), { title: 'Half up', brief: 'Totals.', team: 'bronze', target: 'api' });
});

test('the other two dialogs say what happens to the branch', () => {
  assert.match(ownWorkNameMarkup(stages.working().item), /Name the pull request/);
  assert.match(ownWorkNameMarkup(stages.open().item), /Use another pull request/);
  assert.match(words(ownWorkHandOverMarkup(stages.open().item)), /go on from what you pushed to own\/half-&lt;up&gt; and push to that same branch/);
  assert.match(words(ownWorkHandOverMarkup(stages.working().item)), /start on a branch of their own/);
});

test('a person goes on with the branch an agent delivered on', () => {
  const shown = detail('needs_human', null);
  shown.runs = [{ id: '3', shiftId: '15', writes: true, outcome: 'pr_opened' }, { id: '4', shiftId: '16', writes: true, outcome: 'stuck' }];
  shown.shifts = [{ id: '16', branch: 'agent/second' }, { id: '15', branch: 'agent/first' }];
  assert.equal(branchToGoOnWith(shown), 'agent/first');
  assert.equal(branchToGoOnWith({ ...shown, runs: [] }), '', 'nothing was delivered');
  assert.equal(branchToGoOnWith({ item: { ...shown.item, state: 'done' }, runs: shown.runs, shifts: shown.shifts }), '');
});

test('Now has a card with the work of the reader, the latest first, and lists put it with nobody who waits', () => {
  const row = (id, state, fields) => ({ ...detail(state, fields).item, id, title: `Work ${id}` });
  const html = ownWorkCard([row('1', 'needs_human', { startedAt: '2026-12-29T08:00:00Z' }), row('2', 'awaiting_review', { pullRequest }), row('3', 'needs_human', { mine: false })], now);
  assert.deepEqual([...html.matchAll(/#work\/(\d)/g)].map(match => match[1]), ['2', '1']);
  assert.match(html, /pulls\/57/);
  assert.equal(ownWorkCard([row('3', 'needs_human', { mine: false })], now), '');
  assert.equal(ownWorkCard(undefined, now), '');
  assert.equal(listReason(stages.working().item).code, 'own_working');
  assert.equal(listReason(stages.turn().item).code, 'own_turn');
  assert.notEqual(waitingGroup(stages.open({ mine: false }).item), waitingGroup(stages.turn().item));
});

test('the steps start with the person, and a review that sent the work back gives them their turn', () => {
  const labels = shown => workSteps(shown, null, now).steps.map(step => `${step.label}:${step.status}`);
  const quiet = shown => Object.assign(shown, { shifts: [], runs: [], events: [] });
  assert.deepEqual(labels(quiet(stages.working())), ['You:current', 'Review:ahead', 'Merged:ahead']);
  assert.equal(labels(quiet(stages.working({ mine: false })))[0], 'Anna <b>:current');
  assert.deepEqual(labels(quiet(stages.reading())), ['You:done', 'Waiting:current', 'Review:ahead', 'Merged:ahead']);
  const turn = labels(quiet(stages.turn()));
  assert.deepEqual([turn[0], turn.at(-3)], ['You:done', 'You:current']);
});

test('why a review ended is told as the pull request of its person', () => {
  const ended = closeReason => { const { item } = stages.turn(); item.latestShift = { openedAt: '2026-12-30T09:00:00Z', closeReason }; return turnSentence(item); };
  assert.match(ended('checks_not_passed'), /^CI did not pass on your pull request\.$/);
  assert.match(ended('plan_exhausted'), /asks for changes on your pull request/);
  assert.match(ended('anything_else'), /ended without an approval/);
});

test('a line stays on the page after the work ended or went to agents', () => {
  assert.match(words(ownWorkHistory(detail('done').item)), /You did this yourself\./);
  assert.match(words(ownWorkHistory(detail('queued', { mine: false, handedOverAt: '2026-12-30T09:00:00Z' }).item)), /worked on this themselves first\. Agents took over/);
  assert.equal(ownWorkHistory(stages.working().item), '');
});

test('the history of a Work Item says each step of own work in words', () => {
  const said = action => auditEvent({ action: `work_item.${action}`, actor: 'operator:unfold:anna', detail: {} }).label;
  assert.deepEqual(['own_work_started', 'own_pull_request_bound', 'own_review_requested', 'own_work_handed_over'].map(said), ['A person does it themselves', 'Found the person’s own pull request', 'Asked Ploeg to read their own pull request', 'Handed their own work to the agents']);
});
