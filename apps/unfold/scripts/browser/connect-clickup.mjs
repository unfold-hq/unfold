const guide = { why: 'ClickUp has no bot accounts.', steps: ['Invite a new address as a Member.', 'Sign up as that member in a private window.', 'Generate its API token.'], docs: 'https://help.clickup.com', tokenLabel: 'API token', tokenShape: 'a ClickUp personal API token' };
const repositories = [{ key: 'shop', repositoryId: 'shop', name: 'Shop' }, { key: 'docs', repositoryId: 'docs', name: 'Docs' }];
const container = (kind, id, name) => ({ kind, id, ref: `${kind}:${id}`, bindable: kind === 'list', browsable: kind !== 'list', untrusted: { name } });
const levels = {
  '': [container('workspace', '9', 'Acme')],
  'workspace:9': [container('space', '1', 'Clients'), container('space', '2', 'Internal')],
  'space:1': [container('folder', '5', 'Webshop'), container('list', '700', 'Loose ends')],
  'folder:5': [container('list', '777', 'Sprint 12'), container('list', '778', 'Bugs')],
};

/** A stand-in for Unfold's ClickUp onboarding routes that keeps what a person connected and records every write. */
async function standIn(page) {
  const held = { connected: false, lists: [], refuseOnce: true };
  const sent = [];
  const source = list => ({ id: `source-${list.id}`, name: list.name, connection: 'c1', project: list.id, repositoryId: 'shop', binding: { id: `b-${list.id}`, team: 'silver', state: 'active', reason: null, default: 'shop', allow: [], target: { forge: 'github', owner: 'acme', repo: 'shop', baseBranch: 'main' } }, line: { id: `bind-${list.id}`, stage: 9, title: list.name, status: 'ok', text: 'Works.' } });
  const view = () => ({ manage: true, demo: false, method: 'token', guide, steps: { connect: true, lists: true, bind: true }, refused: null, unrecorded: [], connections: held.connected ? [{ id: 'c1', account: 'Unfold Bot', method: 'token', setAt: null, ploeg: { id: 'clickup-1', state: 'active', invalidReason: null }, sources: held.lists.map(source) }] : [] });
  const answer = (method, path, query, body) => {
    if (method === 'GET' && path === '') return [200, view()];
    if (method === 'GET' && path === '/map') return [200, { teams: [{ id: 'silver', bindable: true }], repositories, waiting: [] }];
    if (method === 'GET' && path === '/connections/c1/lists') return [200, { parent: null, scopes: levels[query.get('parent') ?? ''] ?? [], nextCursor: null }];
    if (method === 'POST' && path === '/token') {
      if (held.refuseOnce) { held.refuseOnce = false; return [503, { error: { code: 'ploeg_unavailable', message: 'Ploeg could not be reached. Try again in a minute.' } }]; }
      held.connected = true;
      return [201, { connection: { id: 'c1' } }];
    }
    if (method === 'POST' && path === '/bindings') { held.lists.push({ id: body.list.id, name: body.list.name }); return [201, { dryRun: false, checks: [], binding: { state: 'active' }, source: source(body.list), created: true }]; }
    if (method === 'DELETE' && path.startsWith('/bindings/')) { held.lists = held.lists.filter(list => `/bindings/source-${list.id}` !== path); return [200, { removed: 'b' }]; }
    if (method === 'DELETE' && path === '/connections/c1') { held.connected = false; return [200, { removed: 'c1' }]; }
    return [503, { error: { code: 'unexpected', message: `${method} ${path}` } }];
  };
  const pattern = /\/api\/onboarding\/clickup(\/|\?|$)/;
  await page.route(pattern, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/onboarding/clickup', '');
    const body = request.postDataJSON();
    if (request.method() !== 'GET') sent.push([request.method(), path, body]);
    const [status, json] = answer(request.method(), path, url.searchParams, body);
    await route.fulfill({ status, json });
  });
  return { sent, remove: () => page.unroute(pattern) };
}

/** Connect ClickUp from nothing to a working List and back, against a stand-in for its routes: a refused token beside its field with focus back on it, the List chosen by name and by link, one List added and removed, and disconnecting, at desktop and 390px. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const viewport = page.viewportSize();
  const focused = () => page.evaluate(() => document.activeElement?.id ?? '');
  const press = name => page.getByRole('button', { name, exact: true }).click();
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
      const fits = async what => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} widens the page at ${width}px`);
      const clickup = await standIn(page);
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#settings/connect-clickup`);
      const token = page.getByLabel('API token of the new member', { exact: true });
      await token.waitFor();
      assert.equal(await page.locator('.connect-steps li').count(), 3);
      assert.equal(await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Connections', exact: true }).getAttribute('aria-current'), 'true', 'the page does not sit under Connections');
      await fits('Connecting');
      await screenshot(`connect-clickup-start-${width}`);

      await token.fill('pk_1_STANDINTOKEN');
      await press('Connect');
      await page.locator('#clickup-token-error').getByText('Ploeg could not be reached. Try again in a minute.').waitFor();
      assert.equal(await focused(), 'clickup-token', 'a refused token leaves the keyboard elsewhere');
      await token.fill('pk_1_STANDINTOKEN');
      await page.keyboard.press('Enter');

      await page.getByRole('heading', { name: 'Choose your first List', exact: true }).waitFor();
      await press('Clients');
      await press('Webshop');
      await press('Sprint 12');
      assert.equal(await page.getByRole('button', { name: 'Add List', exact: true }).isDisabled(), true, 'a List can be added before its repository is chosen');
      await page.getByLabel('Repository', { exact: true }).selectOption('shop');
      await fits('Adding a List');
      await screenshot(`connect-clickup-list-${width}`);
      await press('Add List');
      await page.getByRole('heading', { name: 'Sprint 12', exact: true }).waitFor();
      assert.match(await page.locator('.settings-card-note').innerText(), /assign a task in one of these Lists to Unfold Bot/);

      await press('Add a List');
      await press('Paste a link instead');
      await page.getByLabel('Link to the List', { exact: true }).fill('https://app.clickup.com/9/home');
      await page.keyboard.press('Tab');
      await page.getByText('That link does not lead to a List.', { exact: true }).waitFor();
      await press('Cancel');
      await fits('The Lists');
      await screenshot(`connect-clickup-works-${width}`);

      await press('Remove Sprint 12');
      await page.locator('#confirm-dialog').getByRole('button', { name: 'Remove the List', exact: true }).click();
      await page.getByRole('heading', { name: 'Sprint 12', exact: true }).waitFor({ state: 'detached' });
      await press('Disconnect');
      await page.locator('#confirm-dialog').getByRole('button', { name: 'Disconnect', exact: true }).click();
      await token.waitFor();
      assert.deepEqual(clickup.sent.map(([method, path]) => `${method} ${path}`), ['POST /token', 'POST /token', 'POST /bindings', 'DELETE /bindings/source-777', 'DELETE /connections/c1']);
      const [, , body] = clickup.sent[2];
      assert.deepEqual([body.list, body.default, body.team, body.allow], [{ id: '777', name: 'Sprint 12' }, 'shop', 'silver', []], 'the only Team was not filled in');
      await clickup.remove();
    }
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.setViewportSize(viewport);
  }
}
