import assert from 'node:assert/strict';
import { test } from 'node:test';
import { channelLabel } from '../public/core/channel-label.js';
import { handedStanding } from '../public/core/handed-off.js';
import { nowPage } from '../public/screens/now/page.js';
import { byId, words } from './markup-support.mjs';

const now = Date.parse('2026-10-30T12:00:00Z');
const item = (id, state, extra = {}) => ({ id, team: 'bronze', state, title: `Item ${id}`, url: '', createdAt: '2026-10-30T10:00:00Z', updatedAt: '2026-10-30T11:00:00Z', provider: 'vikunja', externalId: `T-${id}`, attempts: 1, infraFailures: 0, target: null, closeReason: null, latestShift: null, spentUsd: null, pullRequestUrl: '', ...extra });
const handOff = (id, at, workItem, extra = {}) => ({ id, at, channel: 'browser', team: 'bronze', origin: { kind: 'task', sourceId: 'board', sourceName: 'Board', taskId: `T-${id}` }, workItem, note: '', ...extra });

test('the channel a hand-off came through reads as the app the person used', () => {
  assert.equal(channelLabel('browser'), 'the browser');
  assert.equal(channelLabel('browser (Unfold PWA)'), 'the browser');
  assert.equal(channelLabel('mcp:ChatGPT'), 'ChatGPT');
  assert.equal(channelLabel('mcp:claude-code 2.1.0'), 'Claude Code');
  assert.equal(channelLabel('mcp:unnamed client'), 'an MCP client');
  assert.equal(channelLabel('VS Code (GitHub Copilot)'), 'VS Code (GitHub Copilot)');
  assert.equal(channelLabel(''), 'an unnamed app');
  assert.equal(channelLabel('mcp:\u0007bell'), 'bell');
});

test('a hand-off stands where its Work Item stands, and waits until Ploeg picked it up', () => {
  const states = ['done', 'withdrawn', 'awaiting_review', 'needs_human', 'stale', 'leased', 'queued'];
  assert.deepEqual(states.map(state => handedStanding(handOff(1, '2026-10-30T09:00:00Z', item('1', state)))), ['finished', 'finished', 'review', 'needs', 'needs', 'running', 'running']);
  assert.equal(handedStanding(handOff(2, '2026-10-30T09:00:00Z', null, { note: 'Ploeg has not listed a Work Item for this hand-off yet.' })), 'waiting');
});

test('Now keeps a hand-off in sight until Ploeg picks it up, for a day, and stays quiet about one it could not check', () => {
  const atWork = (...handed) => words(byId(nowPage({ data: { demo: false, waiting: [], running: [], active: [], recent: [], refused: [], errors: {}, fetchedAt: '2026-10-30T12:00:00Z' } }, { handed }, now), 'now-work'));
  const listed = { note: 'Ploeg has not listed a Work Item for this hand-off yet.' };
  assert.equal(atWork(handOff(9, '2026-10-30T10:00:00Z', null, listed)), 'At work Task T-9 Ploeg has not listed a Work Item for this hand-off yet. 2 h ago');
  assert.match(atWork(handOff(9, '2026-10-30T10:00:00Z', null, { origin: { kind: 'guide' } })), /The guide for your repository Ploeg has not picked it up yet\./);
  assert.match(atWork(handOff(9, '2026-10-30T10:00:00Z', null, { origin: { kind: 'started', project: null } })), /Work you handed off/);
  assert.equal(atWork(handOff(9, '2026-10-28T10:00:00Z', null, listed)), '');
  assert.equal(atWork(handOff(9, '2026-10-30T10:00:00Z', null, { note: 'Ploeg could not be read just now.', unread: true })), '');
});
