import test from 'node:test';
import assert from 'node:assert/strict';
import { ConnectionWatch, connectionHealth } from '../src/broken-connections.ts';
import type { ScreenTool } from '../src/connected-tools.ts';
import type { User } from '../src/types.ts';
import { brokenConnectionsMarkup } from '../public/core/broken-connection.js';

const admin: User = { id: 'u-admin', name: 'admin', role: 'admin' };
const gitlab = (state: ScreenTool['state'], lost: string[] = []): ScreenTool => ({ kind: 'gitlab', role: 'code', state, reaches: ['acme/shop'], lost });
const clickup = (state: ScreenTool['state']): ScreenTool => ({ kind: 'clickup', role: 'tasks', state, reaches: [], lost: [] });

test('only a connection that needs a repair is broken, and one Ploeg did not answer for is unread', () => {
  assert.deepEqual(connectionHealth([gitlab('works'), clickup('waiting')]), { broken: [], unread: [] });
  assert.deepEqual(connectionHealth([gitlab('unknown'), clickup('absent')]), { broken: [], unread: ['gitlab'] });
  assert.deepEqual(connectionHealth([gitlab('broken', ['acme-bot']), clickup('broken')]).broken, [
    { kind: 'gitlab', name: 'GitLab', role: 'code', accounts: ['acme-bot'], href: '#settings/connections/gitlab' },
    { kind: 'clickup', name: 'ClickUp', role: 'tasks', accounts: [], href: '#settings/connect-clickup' },
  ]);
});

test('an answer is kept for a minute, and one with an unread connection is asked for again at once', async () => {
  const clock = { now: 0 };
  let reads = 0;
  let state: ScreenTool['state'] = 'unknown';
  const watch = new ConnectionWatch(async () => { reads++; return [gitlab(state)]; }, { clock: () => clock.now });
  await watch.read(admin);
  state = 'broken';
  assert.equal((await watch.read(admin)).broken.length, 1);
  await watch.read(admin);
  assert.equal(reads, 2);
  clock.now = 60_000;
  await watch.read(admin);
  assert.equal(reads, 3);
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
