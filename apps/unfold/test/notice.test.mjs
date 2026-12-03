import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { describeDrift, noticeDrift, readShipped, refreshNotice, shippedPackages } from '../scripts/notice.mjs';

const lockfile = (packages) => ({ lockfileVersion: 3, packages: { '': { name: 'unfold' }, ...packages } });
const notice = `The container image includes ws 8.22.1 (node_modules/ws/), licensed under MIT.

The container image includes hyparquet-writer 0.18.0 (node_modules/hyparquet-writer/)
and its dependency hyparquet 1.31.0 (node_modules/hyparquet/).
`;

test('the image ships every lockfile package that is not a development dependency', () => {
  const shipped = shippedPackages(lockfile({
    'node_modules/ws': { version: '8.23.0' },
    'node_modules/hyparquet-writer': { version: '0.18.0' },
    'node_modules/hyparquet': { version: '1.32.0' },
    'node_modules/typescript': { version: '5.9.3', dev: true },
    'node_modules/fsevents': { version: '2.3.3', devOptional: true, optional: true },
    'node_modules/hyparquet-writer/node_modules/hyparquet': { version: '1.31.0' },
  }));
  assert.deepEqual(shipped, [
    { name: 'hyparquet', versions: ['1.31.0', '1.32.0'] },
    { name: 'hyparquet-writer', versions: ['0.18.0'] },
    { name: 'ws', versions: ['8.23.0'] },
  ]);
});

test('a Renovate bump of a runtime dependency rewrites only that version in NOTICE', () => {
  const shipped = shippedPackages(lockfile({
    'node_modules/ws': { version: '8.23.0' },
    'node_modules/hyparquet-writer': { version: '0.18.0' },
    'node_modules/hyparquet': { version: '1.32.0' },
  }));
  assert.deepEqual(noticeDrift(notice, shipped).map(({ name, version }) => `${name} ${version}`), ['hyparquet 1.32.0', 'ws 8.23.0']);
  const refreshed = refreshNotice(notice, shipped);
  assert.equal(refreshed, notice.replace('ws 8.22.1', 'ws 8.23.0').replace('hyparquet 1.31.0', 'hyparquet 1.32.0'));
  assert.deepEqual(noticeDrift(refreshed, shipped), []);
  assert.equal(refreshNotice(refreshed, shipped), refreshed, 'a second run changes nothing');
});

test('a name inside another name or a path is not taken for the package', () => {
  const shipped = [{ name: 'ws', versions: ['9.0.0'] }];
  const text = 'news 1.0.0, @scope/ws 1.0.0, node_modules/ws/ and ws 8.23.0-rc.1.';
  assert.equal(refreshNotice(text, shipped), 'news 1.0.0, @scope/ws 1.0.0, node_modules/ws/ and ws 9.0.0.');
});

test('a runtime dependency NOTICE never names is reported, not invented', () => {
  const shipped = [{ name: 'undici', versions: ['7.0.0'] }];
  assert.equal(refreshNotice(notice, shipped), notice);
  const [drift] = noticeDrift(notice, shipped);
  assert.deepEqual(drift, { name: 'undici', version: '7.0.0', named: [] });
  assert.match(describeDrift(drift), /does not name the runtime dependency undici 7\.0\.0/);
  assert.match(describeDrift({ name: 'ws', version: '8.23.0', named: ['8.22.1'] }), /names ws 8\.22\.1, but the image ships ws 8\.23\.0 .*run npm run notice/);
});

test('a package installed at two versions is left for a person to describe', () => {
  const shipped = [{ name: 'hyparquet', versions: ['1.31.0', '1.32.0'] }];
  assert.equal(refreshNotice(notice, shipped), notice);
  assert.deepEqual(noticeDrift(notice, shipped).map(({ version }) => version), ['1.32.0']);
});

test('the committed NOTICE names every package the image ships at its locked version', () => {
  const committed = readFileSync(new URL('../NOTICE', import.meta.url), 'utf8');
  assert.deepEqual(noticeDrift(committed, readShipped()).map(describeDrift), []);
});
