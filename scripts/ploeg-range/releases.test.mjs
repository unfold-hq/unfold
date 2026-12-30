import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareReleases, publishedReleases, releaseAt, releasesToCheck } from './releases.mjs';

const oldest = '0.2.0-rc.134', pinned = '0.2.0-rc.305';

test('a stable release comes after its candidates and candidates count as numbers', () => {
  assert.deepEqual(['0.2.0', '0.2.0-rc.9', '0.3.0-rc.1', '0.2.0-rc.10'].sort(compareReleases), ['0.2.0-rc.9', '0.2.0-rc.10', '0.2.0', '0.3.0-rc.1']);
});

test('go.mod names the release, in a block or on its own line', () => {
  assert.equal(releaseAt('require github.com/ploeg-hq/ploeg v0.2.0-rc.134\n'), oldest);
  assert.equal(releaseAt('require (\n\tgithub.com/other/module v1.0.0\n\tgithub.com/ploeg-hq/ploeg v0.2.0-rc.305 // indirect\n)\n'), pinned);
  assert.throws(() => releaseAt('require github.com/ploeg-hq/ploeg-mcp v1.0.0\n'), /requires no release/);
});

test('without published releases the oldest and the pinned Ploeg are checked', () => {
  assert.deepEqual(releasesToCheck({ oldest, pinned, features: [{ since: '0.2.0-rc.302' }], published: [] }), [oldest, pinned]);
});

test('with published releases the newest and both sides of every feature are checked too, and nothing older than the oldest', () => {
  const published = publishedReleases('github.com/ploeg-hq/ploeg v0.1.0 v0.2.0-rc.100 v0.2.0-rc.134 v0.2.0-rc.299 v0.2.0-rc.301 v0.2.0-rc.302 v0.2.0-rc.305 v0.2.0-rc.306 v0.2.0-rc.308');
  assert.deepEqual(releasesToCheck({ oldest, pinned, features: [{ since: '0.2.0-rc.302' }, { since: '0.2.0-rc.300' }], published }), [oldest, '0.2.0-rc.299', '0.2.0-rc.301', '0.2.0-rc.302', pinned, '0.2.0-rc.308']);
});
