import assert from 'node:assert/strict';
import { test } from 'node:test';

const listeners = {};
globalThis.document = { hidden: false, addEventListener: (type, handler) => { listeners[type] = handler; } };
const { approvalFor, cancelApproval, forgetApproval, startApproval } = await import('../public/core/approval.js');
const { linkData, onOwnApproval, approveOwnAccount } = await import('../public/core/own-account.js');

const settled = () => new Promise(done => setImmediate(done));

function browser(t, answers, { blocked = false } = {}) {
  const before = { fetch: globalThis.fetch, open: globalThis.open };
  const asked = [];
  const tab = { closed: false, at: 'about:blank', close() { this.closed = true; }, location: { replace(url) { tab.at = url; } } };
  globalThis.open = () => blocked ? null : tab;
  globalThis.fetch = async (path, { method = 'GET' } = {}) => {
    asked.push(`${method} ${path}`);
    const answer = answers[`${method} ${path}`];
    const { status = 200, ...body } = typeof answer === 'function' ? answer() : answer ?? { ok: true };
    return new Response(JSON.stringify(body), { status });
  };
  t.after(() => { forgetApproval(); Object.assign(globalThis, before); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return { asked, tab };
}

const request = { status: 201, id: 'a1', url: 'https://gitlab.example/oauth/device?user_code=ABCD1234', code: 'ABCD1234', expiresAt: '' };

function start(extra = {}) {
  const heard = { changed: 0, approved: [], failed: [] };
  const asked = { key: 'k', name: 'GitLab', path: '/api/x', changed: () => { heard.changed += 1; }, approved: (...given) => heard.approved.push(given), failed: (...given) => heard.failed.push(given), ...extra };
  return { heard, started: startApproval(asked) };
}

test('the tab opens on the click itself, goes to GitLab and closes once the person approved', async t => {
  let state = 'waiting';
  const { asked, tab } = browser(t, { 'POST /api/x': request, 'GET /api/x/a1': () => ({ state, login: 'ada' }) });
  const { heard, started } = start();
  assert.equal(approvalFor('k').tab, tab, 'a browser opens a tab only during the click');
  await started;
  assert.equal(tab.at, request.url);
  assert.equal(approvalFor('k').opened, true);
  assert.equal(approvalFor('other'), null);
  await settled();
  state = 'approved';
  t.mock.timers.tick(2_000);
  await settled();
  assert.deepEqual(heard.approved, [[{ state: 'approved', login: 'ada' }, 'a1']]);
  assert.equal(tab.closed, true);
  t.mock.timers.tick(60_000);
  await settled();
  assert.equal(asked.filter(entry => entry.startsWith('GET')).length, 2, 'it stops asking');
});

test('coming back to the page looks at once', async t => {
  let state = 'waiting';
  const { heard, started } = (browser(t, { 'POST /api/x': request, 'GET /api/x/a1': () => ({ state }) }), start());
  await started;
  await settled();
  state = 'approved';
  listeners.visibilitychange();
  await settled();
  assert.equal(heard.approved.length, 1);
});

test('a blocked tab leaves the address to press, and a network that drops for a moment does not end the wait', async t => {
  let answer = { status: 502 };
  browser(t, { 'POST /api/x': request, 'GET /api/x/a1': () => answer }, { blocked: true });
  const { heard, started } = start();
  await started;
  await settled();
  assert.equal(approvalFor('k').opened, false);
  assert.equal(approvalFor('k').request.url, request.url);
  assert.deepEqual(heard.failed, []);
  answer = { state: 'over', reason: 'expired' };
  t.mock.timers.tick(2_000);
  await settled();
  assert.deepEqual(heard.failed, [['Nobody approved Unfold in GitLab within five minutes. Try again.', 'expired']]);
  assert.equal(approvalFor('k'), null);
});

test('cancelling closes the tab and withdraws the approval, and what GitLab refuses is told with its code', async t => {
  const { asked, tab } = browser(t, { 'POST /api/x': request, 'GET /api/x/a1': { state: 'waiting' }, 'POST /api/y': { status: 409, error: { code: 'approval_unavailable', message: 'You cannot approve Unfold at this GitLab.' } } });
  await start().started;
  await settled();
  cancelApproval();
  assert.equal(tab.closed, true);
  assert.equal(approvalFor('k'), null);
  assert.equal(asked.at(-1), 'DELETE /api/x/a1');
  const { heard, started } = start({ path: '/api/y' });
  await started;
  assert.deepEqual(heard.failed, [['You cannot approve Unfold at this GitLab.', 'approval_unavailable']]);
});

test('approving links someone’s own account and says so to the page that shows it', async t => {
  browser(t, { 'POST /api/links/gitlab/approvals': request, 'GET /api/links/gitlab/approvals/a1': { state: 'approved', link: { linked: true } } });
  const news = [];
  t.after(onOwnApproval(entry => news.push(entry)));
  await approveOwnAccount('gitlab');
  await settled();
  assert.deepEqual(news.at(-1), { linked: 'gitlab' });
  assert.deepEqual(linkData({ provider: 'gitlab', oauth: false, approval: true, state: 'unlinked' }), { provider: 'gitlab', approval: '1' });
});
