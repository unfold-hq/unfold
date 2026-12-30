import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { versionsMarkup } from '../public/core/work-versions.js';
import { detailMarkup } from '../public/screens/work/detail.js';
import { workRow } from '../public/screens/work/list.js';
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
