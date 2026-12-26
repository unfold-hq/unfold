import test from 'node:test';
import assert from 'node:assert/strict';
import { ConnectionWatch, connectionHealth, holdingBack } from '../src/broken-connections.ts';
import type { ScreenTool } from '../src/connected-tools.ts';
import type { User } from '../src/types.ts';
import { brokenConnectionsMarkup, heldWorkMarkup } from '../public/core/broken-connection.js';
import { detailMarkup } from '../public/ploeg.js';

const admin: User = { id: 'u-admin', name: 'admin', role: 'admin' };
const gitlab = (state: ScreenTool['state'], lost: string[] = []): ScreenTool => ({ kind: 'gitlab', offered: true, role: 'code', state, reaches: ['acme/shop', 'acme/docs'], lost, stopped: state === 'broken' ? ['acme/shop'] : [] });
const clickup = (state: ScreenTool['state']): ScreenTool => ({ kind: 'clickup', offered: true, role: 'tasks', state, reaches: [], lost: [], stopped: [] });

test('only a connection that needs a repair is broken, and one Ploeg did not answer for is unread', () => {
  assert.deepEqual(connectionHealth([gitlab('works'), clickup('waiting')]), { broken: [], unread: [], stopped: {} });
  assert.deepEqual(connectionHealth([gitlab('unknown'), clickup('absent')]), { broken: [], unread: ['gitlab'], stopped: {} });
  assert.deepEqual(connectionHealth([gitlab('broken', ['acme-bot']), clickup('broken')]).broken, [
    { kind: 'gitlab', name: 'GitLab', role: 'code', accounts: ['acme-bot'], href: '#settings/connections/gitlab' },
    { kind: 'clickup', name: 'ClickUp', role: 'tasks', accounts: [], href: '#settings/connect-clickup' },
  ]);
});

test('an answer is kept for a minute, one with a broken connection for seconds, and one with an unread connection not at all', async () => {
  const clock = { now: 0 };
  let reads = 0;
  let state: ScreenTool['state'] = 'unknown';
  const watch = new ConnectionWatch(async () => { reads++; return [gitlab(state)]; }, { clock: () => clock.now });
  const readsAfter = async (at: number) => { clock.now = at; await watch.read(admin); return reads; };
  assert.equal(await readsAfter(0), 1);
  state = 'broken';
  assert.equal(await readsAfter(0), 2);
  assert.equal(await readsAfter(4_999), 2);
  state = 'works';
  assert.equal(await readsAfter(5_000), 3, 'a repair shows within seconds');
  assert.equal(await readsAfter(64_999), 3);
  assert.equal(await readsAfter(65_000), 4);
});

test('a Work Item is held back by the forge of its own repository, or by its tracker once no account of it works', () => {
  const at = (repo: string, state = 'leased', provider = 'clickup') => ({ state, provider, target: { forge: 'gitlab', owner: 'acme', repo, baseBranch: 'main' } }) as Parameters<typeof holdingBack>[1];
  const name = (tools: ScreenTool[], item: ReturnType<typeof at>) => holdingBack(connectionHealth(tools), item)?.name ?? null;
  assert.equal(name([gitlab('broken', ['acme-bot']), clickup('works')], at('shop')), 'GitLab');
  assert.equal(name([gitlab('broken', ['acme-bot']), clickup('works')], at('docs')), null, 'another account still reaches this repository');
  assert.equal(name([gitlab('broken'), clickup('broken')], at('shop')), 'GitLab');
  assert.equal(name([gitlab('works'), clickup('broken')], at('shop', 'needs_human')), 'ClickUp');
  assert.equal(name([gitlab('works'), clickup('broken')], at('shop', 'needs_human', 'manual')), null);
  assert.equal(name([gitlab('works'), { ...clickup('broken'), lost: ['one-of-two'] }], at('shop')), null, 'which account the task came through is not known');
  assert.equal(name([gitlab('broken')], at('shop', 'done')), null);
  assert.equal(name([gitlab('broken')], { ...at('shop'), target: null }), null);
});

test('the callout says what agents cannot do, and offers the repair to who may make it', () => {
  const broken = connectionHealth([gitlab('broken'), clickup('broken')]).broken;
  const forAdmin = brokenConnectionsMarkup(broken);
  assert.match(forAdmin, /Unfold can no longer reach GitLab/);
  assert.match(forAdmin, /Agents cannot start work there/);
  assert.match(forAdmin, /href="#settings\/connections\/gitlab"[^>]*>.*Reconnect GitLab/);
  assert.match(forAdmin, /Unfold can no longer read ClickUp/);
  assert.doesNotMatch(forAdmin, /Ask an administrator/);
  const forOthers = brokenConnectionsMarkup(broken.map(entry => ({ ...entry, href: null })));
  assert.match(forOthers, /Ask an administrator to connect GitLab again\./);
  assert.doesNotMatch(forOthers, /href=/);
  assert.match(brokenConnectionsMarkup([{ kind: 'gitlab', name: 'GitLab', role: 'code', accounts: ['<b>bot</b>'], href: null }]), /GitLab for &lt;b&gt;bot/);
  assert.equal(brokenConnectionsMarkup(undefined), '');
});

test('the page of a Work Item says what a broken connection means for it, and no longer that nothing is needed', () => {
  const [broken] = connectionHealth([gitlab('broken')]).broken;
  const item = { id: '5', provider: 'clickup', externalId: '86std118', revision: '1', team: 'bronze', state: 'leased', title: 'Add opening hours', description: '', url: 'https://app.clickup.com/t/86std118', priority: 3, attempts: 1, infraFailures: 0, nextEligibleAt: null, createdAt: '2026-12-25T01:00:00Z', updatedAt: '2026-12-25T01:30:00Z', target: { forge: 'gitlab', owner: 'acme', repo: 'shop', baseBranch: 'main' }, latestShift: null, lease: null };
  const run = { id: '9', workItemId: '5', shiftId: '3', round: 1, role: 'builder', state: 'finished', outcome: 'opened_pr', startedAt: '2026-12-25T01:10:00Z', finishedAt: '2026-12-25T01:20:00Z', usage: {}, costStatus: 'unknown' };
  const detail = { item, shifts: [], runs: [run], checkpoints: [], events: [], truncated: { shifts: false, runs: false, checkpoints: false, events: false }, demo: false, fetchedAt: '2026-12-25T01:39:00Z' };
  const page = (extra: object, flags = {}) => detailMarkup({ ...detail, ...extra }, { now: Date.parse('2026-12-25T01:39:00Z'), sessions: [], canCancel: true, canWrite: true, flags }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(page({}), /Between Runs[\s\S]*Nothing is needed now/);
  const held = page({ brokenConnection: broken });
  assert.match(held, /Unfold can no longer reach GitLab.*this work waits\. It goes on by itself once GitLab is connected again\. Reconnect GitLab.*Waiting for GitLab.*You do not have to start this again/);
  assert.match(held, /Waiting , now [^,]+For GitLab/);
  assert.doesNotMatch(held, /Between Runs|Nothing is needed now/);
  for (const flag of ['work.live-view', 'work.unified']) {
    const live = page({ brokenConnection: broken }, { [flag]: true });
    assert.match(live, /Waiting for GitLab\. Its agents go on once GitLab is connected again\./, flag);
    assert.doesNotMatch(live, /Between Runs/, flag);
  }
  const clear = page({ brokenConnection: broken }, { 'work.clear-page': true });
  assert.match(clear, /Waiting for GitLab/);
  assert.doesNotMatch(clear, /Between Runs|Nothing is needed now/);
  assert.match(page({ brokenConnection: broken, runs: [{ ...run, state: 'running', outcome: null, finishedAt: null }] }), /cannot push their work.*Running now/, 'an agent at work is still shown at work');
  assert.match(heldWorkMarkup({ brokenConnection: { ...broken, href: null }, item: { state: 'awaiting_review' } }), /does not see a review or a merge there until GitLab is connected again\. Ask an administrator/);
  assert.equal(heldWorkMarkup({ item }), '');
});
