const link = (label, href) => ({ label, href, kind: 'link' });
const line = (id, status, extra = {}) => ({ id, stage: 1, title: id, status, text: `${id} text.`, ...extra });
const order = ['connect-github', 'register-repositories', 'review-and-merge', 'connect-clickup', 'bind-lists', 'first-task', 'first-pull-request'];
const cap = { usd: 20, period: 'day' };
const offer = { label: 'Prepare', kind: 'prepare', data: { target: 'docs', team: 'silver', usd: '20' } };

/** A stand-in for the checklist read and the two writes of the page, which moves on as a person confirms the limit and lets an agent write the guide. */
async function standIn(page) {
  const held = { done: 0, confirmed: false, broken: false };
  const sent = [];
  const checklist = () => {
    const status = id => order.indexOf(id) < held.done ? 'ok' : 'pending';
    const guide = line('prepare:docs', 'pending', { title: 'acme/docs', ...(held.confirmed ? { actions: [offer] } : {}) });
    const actions = { 'connect-github': link('Connect GitHub', '#settings/connections/github'), 'register-repositories': link('Pick repositories', '#settings/connections/github'), 'connect-clickup': link('Connect ClickUp', '#settings/connect-clickup'), 'bind-lists': link('Add a List', '#settings/connect-clickup') };
    const gap = line('install-connections', held.done ? 'unknown' : 'problem', { install: 'connections.enabled: true' });
    const tool = (kind, name, role, href, state, reaches) => ({ kind, name, role, href, state, reaches: state === 'absent' ? [] : reaches, configured: false });
    return {
      demo: false, manage: true, onboarding: true, pinnedBundle: 'x', fetchedAt: new Date().toISOString(), installValues: [], storedRepositories: [], reads: { connections: null, teams: null },
      budget: [{ team: 'silver', spendCap: cap, confirmed: held.confirmed ? { team: 'silver', ...cap, at: new Date().toISOString() } : null, changed: null, bindable: true }],
      connections: { demo: false, supported: true, checkedAt: null, eventWindowDays: 30, repositories: [], boards: [], unrouted: [], fetchedAt: '' },
      stages: [line('installation', gap.status, { checks: [gap] }), line('prepare-repository', 'pending', { checks: held.done === 2 ? [guide] : [] }), ...order.map(id => line(id, status(id), actions[id] && status(id) !== 'ok' ? { action: actions[id] } : {}))],
      tools: [tool('github', 'GitHub', 'code', '#settings/connections/github', held.broken ? 'broken' : held.done > 0 ? 'works' : 'absent', ['acme/shop', 'acme/docs']), tool('gitlab', 'GitLab', 'code', '#settings/connections/gitlab', 'absent', []), tool('clickup', 'ClickUp', 'tasks', '#settings/connect-clickup', held.done > 3 ? 'works' : 'absent', ['Sprint 12'])],
    };
  };
  const pattern = /\/api\/onboarding(\/spend-cap|\/prepare)?(\?|$)/;
  await page.route(pattern, async route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: checklist() });
    const path = new URL(request.url()).pathname.replace('/api/onboarding/', '');
    sent.push([path, request.postDataJSON()]);
    if (path === 'spend-cap') { held.confirmed = true; return route.fulfill({ json: { team: 'silver', ...cap } }); }
    held.done = 3;
    return route.fulfill({ status: 201, json: { prepare: { workItemId: '41' } } });
  });
  return { held, sent, remove: () => page.unroute(pattern) };
}

/** Settings → Connections against a stand-in: one step open at a time from an empty installation to the first pull request, the limit confirmed before an agent writes the guide, the focus on the next step, All checks staying open, and a broken connection first once everything is set up, at desktop and 390px. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const viewport = page.viewportSize();
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
      const fits = async what => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} widens the page at ${width}px`);
      const unfold = await standIn(page);
      const now = page.locator('[aria-current="step"]');
      const step = async title => { await now.getByRole('heading', { name: title, exact: true }).waitFor(); assert.equal(await now.count(), 1); await fits(title); };
      const again = () => page.locator('#connections-again').click();
      await page.goto(`${origin}/#now`);
      await page.waitForFunction(() => !document.getElementById('connections-checks'));
      await page.goto(`${origin}/#settings/connections`);
      await step('Connect your code');
      assert.deepEqual(await now.getByRole('link').allTextContents(), ['Connect GitHub', 'Connect GitLab']);
      await page.getByRole('button', { name: 'Copy a message for them', exact: true }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Connected', exact: true }).count(), 0, 'nothing is connected, so nothing is listed');
      await screenshot(`connections-start-${width}`);

      unfold.held.done = 1;
      await again();
      await now.getByRole('link', { name: 'Choose repositories', exact: true }).waitFor();
      unfold.held.done = 2;
      await again();
      await step('Get a repository ready for agents');
      assert.equal(await now.getByRole('button', { name: 'Let an agent write it', exact: true }).count(), 0, 'no agent is offered before a person confirmed the limit');
      await now.getByRole('button', { name: 'Confirm USD 20 a day for silver', exact: true }).click();
      await now.getByRole('button', { name: 'Let an agent write it', exact: true }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'setup-now', 'the focus moves to the step after its button is gone');
      await now.getByRole('button', { name: 'Let an agent write it', exact: true }).click();
      await step('Connect your tasks');
      assert.deepEqual(unfold.sent, [['spend-cap', { team: 'silver', usd: 20, period: 'day' }], ['prepare', { target: 'docs', team: 'silver', usd: 20 }]]);
      assert.deepEqual(await now.getByRole('link').allTextContents(), ['Connect ClickUp', 'Use another tracker']);
      await screenshot(`connections-tasks-${width}`);

      const checks = page.locator('#connections-checks');
      const open = () => checks.evaluate(node => node.open);
      assert.equal(await open(), false, `every check starts folded away at ${width}px`);
      await checks.locator('summary').first().click();
      await checks.getByText('Onboarding checklist', { exact: true }).waitFor();
      unfold.held.done = 5;
      await again();
      await step('Hand over the first task');
      assert.equal(await open(), true, 'Check again closed All checks');
      await fits('All checks');

      Object.assign(unfold.held, { done: order.length, broken: true });
      await again();
      await page.getByRole('heading', { name: 'To fix', exact: true }).waitFor();
      assert.equal(await now.count(), 0, 'the steps are gone once everything is set up');
      assert.equal(await page.getByRole('link', { name: 'Repair GitHub', exact: true }).getAttribute('href'), '#settings/connections/github');
      await fits('a broken connection');
      await screenshot(`connections-repair-${width}`);
      await unfold.remove();
    }
  } finally {
    await page.setViewportSize(viewport);
  }
}
