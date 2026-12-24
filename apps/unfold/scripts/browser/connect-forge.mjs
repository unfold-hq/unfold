const repository = (name, extra = {}) => ({ repository: name, private: true, canWrite: true, registered: false, key: null, stored: false, ...extra });
const refusal = (code, message) => [409, { error: { code, message } }];

/** A stand-in for Unfold's GitHub or GitLab onboarding routes that keeps what a person connected and records every write. */
async function standIn(page, kind) {
  const held = { connected: false, broken: false, repositories: [], refuseOnce: true, usedOnce: true };
  const sent = [];
  const account = kind === 'gitlab' ? 'unfold-acme' : 'acme';
  const own = kind === 'gitlab'
    ? { gitlabUrl: 'https://gitlab.com', tokenPage: 'https://gitlab.com/-/user_settings/personal_access_tokens', serviceAccountDocs: 'https://docs.gitlab.com', methods: ['gitlab_service_account', 'token'].map(method => ({ method, served: true, refused: null })) }
    : { callbackUrl: 'https://unfold.example/callback', apps: held.connected ? [{ id: 'app-1', slug: 'unfold-acme', owner: 'acme' }] : [] };
  const view = () => ({ demo: false, manage: true, served: { connect: true, register: true }, secondForge: null, refused: null, ...own, repositories: held.repositories, connections: [...held.broken ? [{ id: 'c0', kind, instance: kind, method: 'gitlab_service_account', source: 'runtime', state: 'invalid', invalidReason: 'credential_refused', account: 'unfold-old', app: null, canMint: null }] : [], ...held.connected ? [{ id: 'c1', kind, instance: kind, method: 'gitlab_service_account', source: 'runtime', state: 'active', invalidReason: null, account, app: 'app-1', canMint: true }] : []], accounts: [] });
  const answer = (method, path, body) => {
    if (method === 'GET' && path === '') return [200, view()];
    if (method === 'GET' && path === '/connections/c1/repositories') return [200, { connection: 'c1', repositories: ['acme/shop', 'acme/website', 'other/shop'].map(name => repository(name, { stored: held.repositories.some(entry => entry.repository === name) })).concat(repository('acme/handbook', { canWrite: false })) }];
    if (method === 'POST' && path === '/connections') {
      if (held.refuseOnce) { held.refuseOnce = false; return refusal('group_not_found', 'GitLab has no such group, or the token cannot see it.'); }
      held.connected = true;
      return [201, { connection: { id: 'c1' }, account: null, serviceAccount: null, warnings: [] }];
    }
    if (method === 'POST' && path === '/flows') return refusal('connection_limit', 'This installation allows no more connections.');
    if (method === 'POST' && path === '/targets') {
      if (body.repository === 'other/shop' && body.key === 'other-shop') return [200, { outcome: 'refused', reason: 'key_taken', message: 'Another repository already has this short name. Pick another one.', checks: [] }];
      held.repositories.push({ id: body.key, repository: body.repository, connection: 'c1' });
      return [201, { outcome: 'accepted', reason: null, message: 'The repository is added.', checks: [], readiness: 'not_ready', repository: { id: body.key } }];
    }
    if (method === 'DELETE' && path.startsWith('/targets/') && held.usedOnce) { held.usedOnce = false; return refusal('repository_in_use', 'Website still sends tasks to this repository. Remove that List first.'); }
    if (method === 'DELETE' && path.startsWith('/targets/')) { held.repositories = held.repositories.filter(entry => `/targets/${entry.id}` !== path); return [200, { removed: path }]; }
    if (method === 'DELETE' && path === '/connections/c1') { held.connected = false; return [200, { removed: 'c1', leftAtVendor: [{ kind: kind === 'gitlab' ? 'service_account' : 'installation', id: account, url: null }] }]; }
    return [503, { error: { code: 'unexpected', message: `${method} ${path}` } }];
  };
  const pattern = new RegExp(`/api/onboarding/${kind}(/|\\?|$)`);
  await page.route(pattern, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(`/api/onboarding/${kind}`, '');
    const body = request.postDataJSON();
    if (request.method() !== 'GET') sent.push([request.method(), path, body]);
    const [status, json] = answer(request.method(), path, body);
    await route.fulfill({ status, json });
  });
  return { sent, held, remove: () => page.unroute(pattern) };
}

/** Connect GitLab from nothing to repositories and back, and return from GitHub to the list of repositories, against stand-ins for their routes: a refused token beside its field, a short name asked only when it is taken, a repository removed, and disconnecting, at desktop and 390px. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const viewport = page.viewportSize();
  const focused = () => page.evaluate(() => document.activeElement?.id ?? '');
  const press = name => page.getByRole('button', { name, exact: true }).click();
  const confirm = name => page.locator('#confirm-dialog').getByRole('button', { name, exact: true }).click();
  const heading = name => page.getByRole('heading', { name, exact: true });
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
      const fits = async what => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} widens the page at ${width}px`);
      const gitlab = await standIn(page, 'gitlab');
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#settings/connections/gitlab`);
      const token = page.getByLabel('Your token', { exact: true });
      await token.waitFor();
      assert.equal(await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Connections', exact: true }).getAttribute('aria-current'), 'true', 'the page does not sit under Connections');
      await fits('Connecting GitLab');
      await screenshot(`connect-gitlab-start-${width}`);

      await page.getByLabel('Your GitLab group', { exact: true }).fill('acme');
      await token.fill('glpat-STANDINTOKENSTANDIN');
      await press('Connect');
      await page.locator('#forge-error').getByText('GitLab has no such group, or the token cannot see it.').waitFor();
      await page.waitForFunction(() => document.activeElement?.id === 'forge-token');
      assert.equal(await page.getByLabel('Your GitLab group', { exact: true }).inputValue(), 'acme', 'the group has to be typed again');
      await token.fill('glpat-STANDINTOKENSTANDIN');
      await page.keyboard.press('Enter');

      await heading('Choose where agents may work').waitFor();
      await page.getByRole('button', { name: 'Add acme/shop', exact: true }).waitFor();
      await fits('Choosing repositories');
      await screenshot(`connect-gitlab-choose-${width}`);
      await press('Add acme/shop');
      await page.getByText('acme/shop is added', { exact: true }).waitFor();
      assert.equal(await focused(), 'forge-next', 'after adding, the keyboard is not on the next step');
      await page.getByText(/a file named AGENTS\.md/).waitFor();
      await screenshot(`connect-gitlab-added-${width}`);

      await press('Add a repository');
      await press('Add other/shop');
      const name = page.getByLabel('Short name', { exact: true });
      await name.waitFor();
      assert.equal(await name.inputValue(), 'other-shop-2');
      await fits('A taken name');
      await name.fill('second-shop');
      await press('Add other/shop');
      await page.getByText('other/shop is added', { exact: true }).waitFor();
      await press('Disconnect');
      await confirm('Disconnect');
      await page.getByText('Website still sends tasks to this repository. Remove that List first.', { exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.id === 'forge-in-use');
      await fits('A repository in use');
      await screenshot(`connect-gitlab-in-use-${width}`);
      await press('Remove other/shop');
      await confirm('Remove the repository');
      await heading('other/shop').waitFor({ state: 'detached' });
      await press('Disconnect');
      await confirm('Disconnect');
      await page.getByText(/The account unfold-acme is still in your GitLab group/).waitFor();
      await heading('Give Unfold access to GitLab').waitFor();
      assert.deepEqual(gitlab.sent.map(([method, path]) => `${method} ${path}`), ['POST /connections', 'POST /connections', 'POST /targets', 'POST /targets', 'POST /targets', 'DELETE /targets/acme-shop', 'DELETE /targets/second-shop', 'DELETE /targets/acme-shop', 'DELETE /connections/c1']);
      assert.deepEqual([gitlab.sent[2][2], gitlab.sent[4][2].key], [{ connection: 'c1', repository: 'acme/shop', key: 'acme-shop', dryRun: false }, 'second-shop']);

      Object.assign(gitlab.held, { broken: true, refuseOnce: true });
      gitlab.sent.length = 0;
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#settings/connections/gitlab`);
      await page.getByText('GitLab no longer accepts Unfold’s token', { exact: true }).waitFor();
      assert.equal(await page.locator('form[data-form="forge-token"]').count(), 0, 'a broken connection opens a form nobody asked for');
      await fits('A broken connection');
      await screenshot(`connect-gitlab-broken-${width}`);
      await press('Reconnect unfold-old');
      await heading('Reconnect unfold-old').waitFor();
      await page.getByLabel('Your GitLab group', { exact: true }).fill('old');
      await token.fill('glpat-STANDINTOKENSTANDIN');
      await page.locator('form[data-form="forge-token"]').getByRole('button', { name: 'Reconnect', exact: true }).click();
      await page.locator('#forge-error').waitFor();
      await press('Connect another group');
      await heading('Connect another group').waitFor();
      assert.equal(await page.getByLabel('Your GitLab group', { exact: true }).inputValue(), '', 'the group of the broken connection is filled in for the new one');
      await screenshot(`connect-gitlab-another-${width}`);
      await page.getByLabel('Your GitLab group', { exact: true }).fill('acme');
      await token.fill('glpat-STANDINTOKENSTANDIN');
      await press('Connect');
      await heading('Choose where agents may work').waitFor();
      assert.deepEqual(gitlab.sent.map(([, , body]) => [body.group, body.connection]), [['old', 'c0'], ['acme', undefined]], 'the token for another group went to the broken connection');
      await fits('A new connection beside a broken one');
      await gitlab.remove();

      const github = await standIn(page, 'github');
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#settings/connections/github`);
      await page.getByLabel('GitHub organisation', { exact: true }).fill('acme');
      await fits('Connecting GitHub');
      await screenshot(`connect-github-start-${width}`);
      await press('Continue to GitHub');
      await page.locator('#forge-error').getByText('This installation allows no more connections.').waitFor();
      assert.deepEqual(github.sent, [['POST', '/flows', { method: 'manifest', owner: 'acme' }]]);
      github.held.connected = true;
      await page.goto(`${origin}/?github=connected#settings/connections/github`);
      await heading('Choose where agents may work').waitFor();
      assert.ok(!page.url().includes('github=connected'), 'the return from GitHub stays in the address');
      await press('Add all 3');
      await page.getByRole('button', { name: 'Remove acme/website', exact: true }).waitFor();
      await page.getByLabel('Short name', { exact: true }).waitFor();
      assert.deepEqual(github.held.repositories.map(entry => entry.repository), ['acme/shop', 'acme/website'], 'one taken name kept the others from being added');
      await fits('Repositories on GitHub');
      await screenshot(`connect-github-works-${width}`);
      await github.remove();
    }
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.setViewportSize(viewport);
  }
}
