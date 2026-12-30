import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseVersionDialog, chosenNotice, offeredVersions, versionsMarkup } from '../public/core/work-versions.js';
import { reviewProof } from '../public/core/review-proof.js';
import { notificationFor } from '../public/core/attention.js';
import { withdrawalWords } from '../public/core/withdrawal.js';
import { detailMarkup, mergeStateView, workRow } from '../public/ploeg.js';
import { ploegDemo } from '../src/ploeg-demo.ts';

const pullRequest = { url: 'https://forge.example.org/acme/shop/pulls/70', number: 70, state: 'open', checks: 'success', files: 4, additions: 120, deletions: 8 };
const version = fields => ({ workItemId: '7', agent: 'OpenHands', state: 'awaiting_review', closeReason: 'review_approved', kept: [], startedAt: null, workSeconds: 1560, rounds: 2, runs: 4, costUsd: 2, settled: true, pullRequest, ...fields });
const two = [version(), version({ workItemId: '8', agent: 'Claude Code', state: 'leased', closeReason: null, kept: [{ role: 'reviewer', name: 'OpenHands' }], workSeconds: 600, rounds: 1, runs: 1, costUsd: null, settled: false, pullRequest: null })];
const found = (versions, fields) => ({ versions, unread: 0, demo: false, ...fields });
const cells = html => Object.fromEntries([...html.matchAll(/<tr><th scope="row">([^<]*)<\/th>(.*?)<\/tr>/g)].map(([, label, rest]) => [label, rest.split('</td>').slice(0, -1).map(cell => cell.replace(/<small>/g, ' · ').replace(/<[^>]*>/g, '').trim())]));

test('the versions stand side by side with what came of each, how long it took and what it cost', () => {
  const html = versionsMarkup(found(two), '7');
  assert.match(html, /2 versions of this task[\s\S]*Merge the version you want, and Ploeg closes the other\./);
  assert.match(html, /<th scope="col" aria-current="page">OpenHands<small>This page<\/small><\/th><th scope="col"><a href="#work\/8">Claude Code<\/a>/);
  const { Cost: [spent, unread], ...rows } = cells(html);
  assert.deepEqual(rows, {
    Outcome: ['Ready for review · An agent reviewer approved', 'Running'], 'Pull request': ['PR #70 (opens in a new tab) · Open', 'None yet'], Checks: ['CI passed', 'None yet'],
    'Size of the change': ['4 files · +120 −8 lines', 'None yet'], 'Agent time': ['26 min', '10 min so far'], Rounds: ['2', '1'], 'Agent runs': ['4', '1'], 'Also worked on it': ['None', 'OpenHands as reviewer'],
  });
  assert.match(spent, /2[.,]00$/);
  assert.equal(unread, 'Not reported');
});

test('a merged version is named, and a version nobody could read is counted', () => {
  const html = versionsMarkup(found([version({ state: 'done', pullRequest: { ...pullRequest, state: 'merged' } }), version({ workItemId: '9', agent: 'OpenCode', state: 'withdrawn', closeReason: 'another_version_merged' })], { unread: 1 }), '9');
  assert.match(html, /3 versions of this task[\s\S]*The version of OpenHands was merged\.[\s\S]*1 more version is not shown/);
  assert.deepEqual(cells(html).Outcome, ['Done · An agent reviewer approved', 'Withdrawn · Another version of this task was merged']);
  assert.equal(cells(versionsMarkup(found([version(), version({ state: 'needs_human', pullRequest: null })]), '7'))['Pull request'][1], 'None', 'a version that stopped is not going to open one');
  assert.equal(cells(html)['Also worked on it'], undefined);
  assert.doesNotMatch(versionsMarkup(found(two.map(entry => ({ ...entry, state: 'withdrawn' }))), '7'), /Merge the version/, 'a task that was taken back leaves nothing to choose');
  assert.match(versionsMarkup(found(two, { demo: true }), '7'), /The demo calls no model/);
});

test('a task one agent builds shows no comparison, and names from outside stay text', () => {
  assert.equal(versionsMarkup(null, '7'), '');
  assert.equal(versionsMarkup(found([]), '7'), '');
  const hostile = '"><img src=x onerror=alert(1)>';
  assert.doesNotMatch(versionsMarkup(found([version({ workItemId: '8', agent: hostile, kept: [{ role: hostile, name: hostile }], pullRequest: { ...pullRequest, url: 'javascript:alert(1)' } }), two[1]]), '7'), /<img|javascript:/);
});

test('a row names the agent somebody chose for its version', () => {
  const item = { ...structuredClone(ploegDemo.items.find(entry => entry.id === '105')), harness: 'claude-code', versionOf: '7' };
  assert.match(workRow(item, { allTeams: false, lane: 'awaiting_review', grouped: false, demo: true, now: Date.now() }), /<span>Claude Code<\/span>/);
  assert.doesNotMatch(workRow({ ...item, harness: undefined }, { allTeams: false, lane: 'awaiting_review', grouped: false, demo: true, now: Date.now() }), /Claude Code/);
});

test('both Work Item pages show the comparison', () => {
  const detail = { ...structuredClone(ploegDemo.details['105']), demo: true };
  const model = { lane: '', team: '', detailId: '105', listHref: '#work', sessions: [], now: Date.now(), versions: found([version({ workItemId: '105' }), two[1]]) };
  for (const flags of [{}, { 'work.clear-page': true }]) assert.match(detailMarkup(detail, { ...model, flags }), /id="work-versions"/);
  assert.doesNotMatch(detailMarkup(detail, { ...model, versions: null }), /id="work-versions"/);
});

const merge = number => ({ ...pullRequest, url: `https://gitlab.example.org/acme/shop/-/merge_requests/${number}`, number });
const offered = [version({ choosable: true, pullRequest: merge(70) }), version({ workItemId: '8', agent: 'Claude Code', choosable: true, pullRequest: merge(71) }), version({ workItemId: '9', agent: 'OpenCode', state: 'leased', closeReason: null, pullRequest: null })];
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const adviceOf = (versions, fields) => /<p class="versions-advice">([^<]*)/.exec(versionsMarkup(found(versions, { canChoose: true, ...fields }), '7'))[1];

test('each version that can be chosen has a button, and the line above says what a person can do now', () => {
  const html = versionsMarkup(found(offered, { canChoose: true }), '7');
  assert.deepEqual([...html.matchAll(/data-action="work-choose-version" data-id="(\d+)"/g)].map(([, id]) => id), ['7', '8']);
  assert.deepEqual(cells(html)['Go on with'], ['Go on with this one', 'Go on with this one', 'Once it has a pull request']);
  assert.equal(adviceOf(offered), 'Each agent built this task by itself. Compare them and go on with one; Ploeg closes the others. You can choose now, or wait for the one that is still being built.');
  assert.equal(adviceOf(offered.slice(0, 2)), 'Each agent built this task by itself. Compare them and go on with one; Ploeg closes the other.');
  assert.equal(adviceOf([offered[2], { ...offered[2], workItemId: '10' }]), 'Each agent built this task by itself. You choose the one to go on with once a version has a pull request.');
  const reader = offered.map(entry => ({ ...entry, choosable: false }));
  assert.equal(adviceOf(reader, { canChoose: false }), 'Each agent built this task by itself. Whoever may change this work chooses the one to go on with.');
  assert.equal(cells(versionsMarkup(found(reader, { canChoose: false }), '7'))['Go on with'], undefined, 'nobody reads a row of buttons they do not have');
  assert.match(adviceOf(reader, { canChoose: null }), /Merge the version you want, and Ploeg closes the others\.$/, 'with a Ploeg that takes no choice the merge decides');
});

test('after a choice the comparison says who chose, and the others keep their button until one is merged', () => {
  const chosen = { at: '2026-12-30T16:00:00Z', by: 'Robin <b>' };
  const after = [version({ chosen, choosable: false, pullRequest: merge(70) }), version({ workItemId: '8', agent: 'Claude Code', state: 'withdrawn', closeReason: 'another_version_chosen', choosable: true, pullRequest: merge(71) })];
  const html = versionsMarkup(found(after, { canChoose: true }), '7');
  assert.match(cells(html)['Go on with'][0], /^Chosen by Robin &lt;b&gt; · \d/);
  assert.equal(cells(html)['Go on with'][1], 'Go on with this one');
  assert.equal(cells(html).Outcome[1], 'Withdrawn · Another version of this task was chosen');
  assert.equal(adviceOf(after), 'This task goes on with the version of OpenHands. You can choose another one until it is merged.');
  const settled = [version({ chosen, state: 'done', choosable: false, pullRequest: { ...merge(70), state: 'merged' } }), { ...after[1], choosable: false }];
  assert.equal(adviceOf(settled), 'The version of OpenHands was merged.');
  assert.equal(cells(versionsMarkup(found(settled, { canChoose: true }), '7'))['Go on with'][1], 'Not any more');
  assert.equal(adviceOf(after.map(entry => ({ ...entry, choosable: false })), { canChoose: false }), 'This task goes on with the version of OpenHands.');
});

test('the question before a choice says what happens to every version, in the words of the forge', () => {
  const [title, ...rest] = [/<h2[^>]*>([^<]*)/.exec(chooseVersionDialog(found(offered), '8'))[1], ...[...chooseVersionDialog(found(offered), '8').matchAll(/<li>([^<]*)/g)].map(([, line]) => line)];
  assert.equal(title, 'Go on with the version of Claude Code?');
  assert.deepEqual(rest, ['Merge request !71 is the one you review and merge.', 'Ploeg closes the merge request of OpenHands. The branch stays.', 'OpenCode stops working on this task.', 'What you say about the task from now on goes to this version.', 'You can still choose another one until it is merged.']);
  const again = [version({ chosen: { at: '2026-12-30T16:00:00Z', by: 'Robin' }, choosable: false }), version({ workItemId: '8', agent: 'Claude Code', state: 'withdrawn', choosable: true })];
  assert.match(text(chooseVersionDialog(found(again), '8')), /Pull request #70 opens again and is the one you review and merge\. Ploeg closes the pull request of OpenHands\./);
  assert.match(chooseVersionDialog(found(offered), '8'), /data-form="work-choose-version"[^>]*data-id="8"/);
  assert.equal(chooseVersionDialog(found(offered), '9'), null, 'a version without a pull request asks nothing');
  assert.equal(chooseVersionDialog(null, '8'), null);
  assert.doesNotMatch(chooseVersionDialog(found([version({ agent: '<img src=x>', choosable: true }), offered[1]]), '7'), /<img/);
});

test('the notice after a choice says when the forge left the draft mark on', () => {
  assert.deepEqual(chosenNotice({ pullRequest: { ...merge(71), ready: true } }), { text: 'Merge request !71 is the one to go on with, and it is ready for review.' });
  assert.deepEqual(chosenNotice({ pullRequest: { ...merge(71), ready: false } }), { text: 'Merge request !71 is the one to go on with, but it is still a draft. Mark it as ready in GitLab.', problem: true });
});

test('while nobody chose, the page of a version asks for the choice and leads to the comparison', () => {
  const detail = { ...structuredClone(ploegDemo.details['105']), versions: [{ state: 'awaiting_review' }, { state: 'awaiting_review' }, { state: 'leased' }, { state: 'withdrawn' }] };
  detail.item = { ...detail.item, awaitsChoice: true, pullRequest: { ...detail.item.pullRequest, url: 'https://forge.example.org/acme/shop/pulls/70', number: 70, mergeState: 'clean', draft: true } };
  const model = { lane: '', team: '', detailId: '105', listHref: '#work', sessions: [], now: Date.now(), versions: found([version({ workItemId: '105', choosable: true }), offered[1]], { canChoose: true }) };
  for (const flags of [{}, { 'work.clear-page': true }]) {
    const html = detailMarkup(detail, { ...model, flags });
    assert.match(html, /Choose the version to go on with/);
    assert.match(html, /<button[^>]*class="[^"]*primary[^"]*"[^>]*data-action="work-section"[^>]*data-id="work-versions"/);
    assert.match(html, /data-link-out="pr"/, 'the change itself stays one click away');
    assert.match(html, /Until then this is a draft that nobody can merge/);
    assert.doesNotMatch(html, /mark it as ready/i);
  }
  assert.match(detailMarkup(detail, { ...model, flags: { 'work.clear-page': true } }), /3 agents build this task, each in its own way, and one agent still works on it\. Compare them and go on with one; Ploeg closes the others\./);
  const chosen = { ...detail, item: { ...detail.item, awaitsChoice: false, pullRequest: { ...detail.item.pullRequest, draft: undefined } } };
  assert.match(detailMarkup(chosen, { ...model, flags: { 'work.clear-page': true } }), /Ready for your review/);
  assert.equal(offeredVersions([{ state: 'awaiting_review' }, { state: 'awaiting_review' }]), '2 agents built this task, each in its own way.');
  assert.equal(offeredVersions(undefined), 'Several agents built this task, each in its own way.');
});

test('lists, notifications and the evidence say that a version waits for a choice, unless it conflicts', () => {
  const item = { ...structuredClone(ploegDemo.items.find(entry => entry.id === '105')), awaitsChoice: true };
  item.pullRequest = { ...item.pullRequest, url: pullRequest.url, number: 70, mergeState: 'clean', draft: true };
  const row = entry => workRow(entry, { allTeams: false, lane: 'awaiting_review', grouped: false, demo: true, now: Date.now() });
  assert.match(row(item), /PR #70 · Choose a version/);
  assert.match(row({ ...item, pullRequest: { ...item.pullRequest, mergeState: 'conflicted' } }), /PR #70 · Conflicts/);
  assert.match(row({ ...item, awaitsChoice: false }), /PR #70 · Draft/);
  assert.match(notificationFor(item).body, /^Choose the version to go on with/);
  assert.match(notificationFor({ ...item, awaitsChoice: undefined }).body, /^Ready for your review/);
  assert.equal(reviewProof({ review: { verdict: null, findings: [] }, merge: mergeStateView(item), runs: [] }).find(entry => entry.key === 'merge').answer, 'Waits for your choice');
  assert.equal(withdrawalWords({ item: { state: 'withdrawn' }, events: [{ action: 'work_item.withdrawn', at: '2026-12-30T16:00:00Z', actor: 'ploegd:api', detail: { reason: 'another_version_chosen' } }] }), 'Another version of this task was chosen.');
});
