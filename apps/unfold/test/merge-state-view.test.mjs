import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detailMarkup, workMarkup } from '../public/screens/work/detail.js';
import { mergeStateView } from '../public/screens/work/review.js';
import { teamOverview, ploegLanes } from '../public/screens/work/lanes.js';

import { createAttention, conflictKey, conflictNotification } from '../public/core/attention.js';
import { nowPage } from '../public/screens/now/page.js';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { byId, elements, words } from './markup-support.mjs';

const at = '2026-09-20T10:00:00Z';
const target = { forge: 'forgejo', owner: 'acme', repo: 'shop', baseBranch: 'main' };
const pullRequest = (mergeState, extra = {}) => ({ url: 'https://forge.test/acme/shop/pulls/9', number: 9, mergeState, baseBranch: 'development', headSha: 'aaa', checkedAt: '2026-09-20T09:40:00Z', ...extra });
const states = { conflicted: pullRequest('conflicted'), clean: pullRequest('clean'), unknown: pullRequest('unknown', { checkedAt: null }), draft: pullRequest('clean', { draft: true }), absent: undefined };

function reviewItem(pr) {
  const shift = { id: '7', workItemId: '50', team: 'delivery', branch: 'agent/vik-50', round: 2, budgetUsd: 2.5, spentUsd: 1, reservedUsd: 0, openedAt: at, closedAt: at, closeReason: 'plan_exhausted' };
  return { id: '50', provider: 'vikunja', externalId: '50', revision: 'r1', team: 'delivery', state: 'awaiting_review', title: 'Fix rounding', description: '', descriptionMarkdown: '', url: '', priority: 1, attempts: 1, infraFailures: 0, nextEligibleAt: null, createdAt: at, updatedAt: at, target, latestShift: shift, lease: null, ...(pr === undefined ? {} : { pullRequest: pr }) };
}

function detail(pr) {
  const item = reviewItem(pr);
  const run = { workItemId: '50', team: 'delivery', state: 'finished', startedAt: at, finishedAt: at, expiresAt: null, summary: '', stuckReason: '', findings: '', verdict: '', failureReason: null, authorizedUsd: 1, usage: null, costStatus: 'unknown', keyAlias: null };
  return { item, shifts: [item.latestShift], runs: [{ ...run, id: '13', shiftId: '7', role: 'builder', round: 1, writes: true, outcome: 'pr_opened', links: ['https://forge.test/acme/shop/pulls/9'] }], checkpoints: [], events: [], truncated: { shifts: false, runs: false, checkpoints: false, events: false }, demo: false, fetchedAt: at };
}

const model = (extra = {}) => ({ lane: 'awaiting_review', team: 'delivery', loading: false, refreshing: false, loadingMore: false, detailId: null, detail: null, detailError: null, listHref: '#work', canCancel: true, cancelBusy: false, cancelResult: null, briefOpen: false, sessions: [], userId: 'u1', now: Date.parse('2026-09-20T12:00:00Z'), ...extra });

function laneHtml(pr) {
  const items = [reviewItem(pr)];
  const data = teamOverview({ configured: true, available: true, demo: false, teams: ploegDemo.teams, selectedTeam: 'delivery', message: '', fetchedAt: at, lanes: Object.fromEntries(ploegLanes.map(({ id }) => [id, { items: items.filter(item => id === 'open' ? !['done', 'withdrawn'].includes(item.state) : id === 'closed' ? ['done', 'withdrawn'].includes(item.state) : item.state === id), nextCursor: null }])) });
  return workMarkup(model({ data }));
}

const detailHtml = (pr, extra = {}) => detailMarkup(detail(pr), model({ detailId: '50', ...extra }));
const mergeCheck = html => words(elements(byId(html, 'work-proof'), 'li').find(check => words(check).startsWith('Merge ')) ?? '');

function nowHtml(pr) {
  const row = { id: '50', team: 'delivery', state: 'awaiting_review', title: 'Fix rounding', url: '', createdAt: at, updatedAt: at, provider: 'vikunja', externalId: 'VIK-50', target, closeReason: 'plan_exhausted', latestShift: { round: 2, closeReason: 'plan_exhausted', budgetUsd: 3, spentUsd: 1, reservedUsd: 0, closedAt: at }, spentUsd: 1, pullRequestUrl: 'https://forge.test/acme/shop/pulls/9', ...(pr === undefined ? {} : { pullRequest: pr }) };
  const data = { demo: false, teams: ['delivery'], fetchedAt: at, errors: {}, waiting: [row], active: [], running: [], recent: [], runningTruncated: false, recentTruncated: false, truncatedStates: [] };
  return nowPage({ data }, {});
}

test('only a confirmed clean merge state reads as clean', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(states).map(([name, pr]) => { const view = mergeStateView(reviewItem(pr)); return [name, [view.key, view.tone, view.title]]; })), {
    conflicted: ['conflicted', 'attention', 'Conflicts with development'],
    clean: ['clean', 'success', 'No conflicts with development'],
    unknown: ['unknown', 'neutral', 'Not checked yet'],
    draft: ['draft', 'attention', 'It is a draft'],
    absent: ['unreported', 'neutral', 'Merge state: not reported'],
  });
  assert.equal(mergeStateView(reviewItem(pullRequest('conflicted', { baseBranch: null }))).title, 'Conflicts with main', 'without a reported base it falls back to the Work Item’s target');
  assert.equal(mergeStateView(reviewItem(pullRequest('conflicted', { draft: true }))).key, 'conflicted', 'a conflict comes before the draft mark, because it is the work to do');
  assert.equal(mergeStateView(reviewItem(pullRequest('surprise'))).key, 'unreported');
  assert.equal(mergeStateView(reviewItem(null)).key, 'unreported');
});

test('the work list and Now say that a pull request conflicts, and say nothing about merging for any other state', () => {
  assert.match(words(laneHtml(states.conflicted)), /Fix rounding PR #9 · conflicts with its base branch/);
  assert.match(words(nowHtml(states.conflicted)), /Ready to review, but it cannot be merged yet: it conflicts with development\./);
  for (const name of ['clean', 'unknown', 'absent']) assert.doesNotMatch(words(laneHtml(states[name]) + nowHtml(states[name])), /conflict/i, `${name} shows no conflict`);
});

test('the Work Item page opens with a conflict and never shows an unknown merge state as clean', () => {
  const standing = name => words(byId(detailHtml(states[name]), 'work-standing'));
  assert.match(standing('conflicted'), /^Ready for your review It conflicts with development, so it cannot be merged yet\./);
  for (const name of ['clean', 'unknown', 'absent']) assert.doesNotMatch(standing(name), /conflict/i);
  const said = Object.fromEntries(Object.keys(states).map(name => [name, mergeCheck(detailHtml(states[name]))]));
  assert.deepEqual(said, {
    conflicted: "Merge Cannot go in yet Conflicts with development. Merge development into the pull request's branch and resolve the conflicts before you review it, or send the work back and ask the agents to resolve them.",
    clean: 'Merge Can go in No conflicts with development.',
    unknown: 'Merge Not known Whether it conflicts with other work was not reported.',
    draft: 'Merge Still a draft Nobody can merge it yet. Mark it as ready on the forge once you agree with it.',
    absent: 'Merge Not known Whether it conflicts with other work was not reported.',
  });
  assert.equal(mergeCheck(detailHtml(states.conflicted, { card: { workItemId: '50' } })), said.conflicted, 'delivery facts change nothing about it');
});

function notificationEnv() {
  const shown = [];
  const data = new Map();
  class FakeNotification { static permission = 'granted'; constructor(title, options) { Object.assign(this, { title, ...options }); shown.push(this); } close() {} }
  const env = { favicon() {}, notifications: () => FakeNotification, secure: () => true, storage: () => ({ getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, String(value)); } }), attentive: () => false, open() {} };
  return { env, shown };
}

const waitingReview = (mergeState, headSha = 'aaa') => [{ id: '50', state: 'awaiting_review', title: 'Fix rounding', team: 'delivery', updatedAt: at, pullRequest: { number: 9, mergeState, headSha } }];

test('a waiting item that turns conflicted notifies once per head', async () => {
  const { env, shown } = notificationEnv();
  const attention = createAttention(env);
  await attention.enable();
  attention.update({ waiting: 1, items: waitingReview('unknown') });
  attention.update({ waiting: 1, items: waitingReview('conflicted') });
  attention.update({ waiting: 1, items: waitingReview('conflicted') });
  assert.equal(shown.length, 1, 'one notification for the conflict');
  assert.equal(shown[0].body, 'PR #9 now conflicts · delivery · #50');
  assert.equal(shown[0].tag, 'unfold-conflict-50');
  attention.update({ waiting: 1, items: waitingReview('unknown', 'bbb') });
  attention.update({ waiting: 1, items: waitingReview('conflicted', 'bbb') });
  assert.equal(shown.length, 2, 'a conflict at a new head notifies again');
  attention.update({ waiting: 1, items: waitingReview('conflicted', 'aaa') });
  assert.equal(shown.length, 2, 'a head that was announced stays quiet');
});

test('a conflict already there on the first read is the baseline and stays quiet', async () => {
  const { env, shown } = notificationEnv();
  const attention = createAttention(env);
  await attention.enable();
  attention.update({ waiting: 1, items: waitingReview('conflicted') });
  attention.update({ waiting: 1, items: waitingReview('conflicted') });
  assert.equal(shown.length, 0);
  assert.equal(conflictKey(waitingReview('clean')[0]), null);
  assert.equal(conflictNotification({ id: '7', title: 'T', team: 'x', pullRequest: { mergeState: 'conflicted' } }).body, 'Its pull request now conflicts · x · #7');
});

test('a draft says everywhere that nobody can merge it yet, and never that it is clean', () => {
  assert.match(words(laneHtml(states.draft)), /PR #9 · still a draft/);
  assert.match(words(nowHtml(states.draft)), /It is still a draft, so mark it as ready before you merge it\./);
  const page = detailHtml(states.draft);
  assert.match(words(byId(page, 'work-standing')), /It is still a draft\. Look at the change, mark it as ready on forge\.test and merge it there\./);
  assert.doesNotMatch(words(page), /No conflicts with/);
  for (const name of ['clean', 'unknown', 'conflicted', 'absent']) assert.doesNotMatch(words(laneHtml(states[name]) + nowHtml(states[name])), /draft/i, `${name} is no draft`);
});
