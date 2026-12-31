import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { administrator, anAdministrator, setAdministrators } from '../public/core/administrators.js';
import { brokenConnectionsMarkup } from '../public/core/broken-connection.js';
import { setupMarkup } from '../public/core/setup.js';

afterEach(() => setAdministrators([]));

test('a screen names whom to ask, and says "an administrator" when Unfold knows no names', () => {
  const said = names => { setAdministrators(names); return [administrator(), anAdministrator()]; };
  assert.deepEqual(said(['Ada']), ['Ada', 'Ada']);
  assert.deepEqual(said(['Ada', 'Ben']), ['Ada or Ben', 'Ada or Ben']);
  assert.equal(said(['Ada', 'Ben', 'Cleo'])[0], 'Ada, Ben or another administrator');
  assert.deepEqual(said([]), ['an administrator', 'An administrator']);
  assert.deepEqual(said(undefined), ['an administrator', 'An administrator']);
});

test('the name reaches the screens as text, never as markup', () => {
  setAdministrators(['<b>Ada</b>']);
  const fresh = { demo: false, manage: false, stages: [], installValues: [], budget: [], reads: {}, tools: [], connections: { supported: true, repositories: [], boards: [], unrouted: [], checkedAt: null } };
  const broken = brokenConnectionsMarkup([{ kind: 'gitlab', name: 'GitLab', role: 'code', accounts: [], href: null }]);
  assert.match(broken, /Ask &lt;b&gt;Ada&lt;\/b&gt; to connect GitLab again/);
  assert.match(setupMarkup(fresh), /&lt;b&gt;Ada&lt;\/b&gt; makes the first project/);
});
