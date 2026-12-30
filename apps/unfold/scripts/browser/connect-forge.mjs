const approvalPage = 'https://gitlab.com/oauth/device?user_code=STANDIN1';
const refusal = (code, message) => [409, { error: { code, message } }];

/** A stand-in for Unfold's GitHub or GitLab onboarding routes that keeps what a person connected and records every write. */
async function standIn(page, kind, approval = false, perRepository = false) {
  const held = { approval, looks: 0, connected: false, broken: false, repositories: [], refuseOnce: true, usedOnce: true };
  const sent = [];
  const account = kind === 'gitlab' ? 'unfold-acme' : 'acme';
  const own = kind === 'gitlab'
    ? { gitlabUrl: 'https://gitlab.com', tokenPage: 'https://gitlab.com/-/user_settings/personal_access_tokens', serviceAccountDocs: 'https://docs.gitlab.com', methods: ['gitlab_service_account', 'token'].map(method => ({ method, served: true, refused: null })) }
    : { callbackUrl: 'https://unfold.example/callback', apps: held.connected ? [{ id: 'app-1', slug: 'unfold-acme', owner: 'acme' }] : [] };
  const view = () => ({ demo: false, manage: true, served: { connect: true, register: true }, secondForge: null, refused: null, ...own, approval: held.approval, perRepository, repositories: held.repositories, connections: [...held.broken ? [{ id: 'c0', kind, instance: kind, method: 'gitlab_service_account', source: 'runtime', state: 'invalid', invalidReason: 'credential_refused', account: 'unfold-old', app: null, canMint: null }] : [], ...held.connected ? [{ id: 'c1', kind, instance: kind, method: 'gitlab_service_account', source: 'runtime', state: 'active', invalidReason: null, account, app: 'app-1', canMint: true }] : []], accounts: [] });
  const answer = (method, path, body) => {
    if (method === 'GET' && path === '') return [200, view()];
    if (method === 'POST' && path === '/approvals') return [201, { id: 'stand-in-approval', url: approvalPage, code: 'STANDIN1', expiresAt: new Date(Date.now() + 300_000).toISOString() }];
    if (method === 'GET' && path === '/approvals/stand-in-approval') return [200, held.looks++ ? { state: 'approved', login: 'ada', groups: ['acme', 'acme/web', 'garden'].map(name => ({ path: name, name })), repositories: ['acme/api', 'acme/shop', 'garden/site'].map(path => ({ path, own: false, shared: path === 'acme/shop' })) } : { state: 'waiting' }];
    if (method === 'POST' && path === '/approvals/stand-in-approval/connections') { held.connected = true; return [201, { login: 'ada', connected: ['acme'], refused: [{ group: 'garden', code: 'probe_failed', message: 'GitLab did not let Unfold make an account there.' }], warnings: [] }]; }
    if (method === 'POST' && path === '/approvals/stand-in-approval/repositories') { if (body.repository.startsWith('garden')) return refusal('gitlab_flow_refused', 'GitLab did not let Unfold make an account for this repository.'); held.connected = true; return [201, { repository: body.repository, connection: 'c1', account, moved: false }]; }
    if (method === 'DELETE' && path === '/approvals/stand-in-approval') return [200, { ok: true, withdrawn: true }];
    if (method === 'POST' && path === '/connections') {
      if (held.refuseOnce) { held.refuseOnce = false; return refusal('group_not_found', 'GitLab has no such group, or the token cannot see it.'); }
      held.connected = true;
      return [201, { connection: { id: 'c1' }, account: null, serviceAccount: null, warnings: [] }];
    }
    if (method === 'POST' && path === '/flows') return refusal('connection_limit', 'This installation allows no more connections.');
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

/** Connect GitLab from nothing to its repositories and back, and return from GitHub, against stand-ins for their routes: every group with one approval, chosen repositories with one approval, a refused token beside its field, a project as the way on, a repository its Lists still use kept with the reason, a repository removed, a broken connection repaired beside a new one, and disconnecting, at desktop and 390px. */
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
      const approving = await standIn(page, 'gitlab', true);
      await page.context().route('https://gitlab.com/**', route => route.fulfill({ contentType: 'text/html', body: '<title>GitLab</title>' }));
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#settings/connections/gitlab`);
      await page.getByText('Approve Unfold in GitLab once, as an Owner').waitFor();
      assert.equal(await page.locator('form[data-form="forge-token"]').count(), 0, 'the page asks for a token where approving is enough');
      await screenshot(`connect-gitlab-approve-${width}`);
      const opened = page.waitForEvent('popup');
      await press('Continue to GitLab');
      const tab = await opened;
      await page.getByText('STANDIN1', { exact: true }).waitFor();
      await fits('Approving Unfold');
      await screenshot(`connect-gitlab-approving-${width}`);
      await page.getByText('Unfold is not connected to garden', { exact: true }).waitFor();
      assert.ok(tab.isClosed(), 'the GitLab tab stays open after the approval');
      assert.deepEqual(approving.sent.map(([method, path]) => `${method} ${path}`), ['POST /approvals', 'POST /approvals/stand-in-approval/connections'], 'one approval does not connect every group');
      await fits('A group GitLab refused');
      await screenshot(`connect-gitlab-refused-group-${width}`);
      await approving.remove();

      const choosing = await standIn(page, 'gitlab', true, true);
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#settings/connections/gitlab`);
      await page.getByText('Other ways to connect').click();
      await press('Give each repository its own account');
      await page.getByText('then choose the repositories agents may work in').waitFor();
      await press('Continue to GitLab');
      await page.getByLabel('garden/site').check();
      assert.ok(await page.getByLabel('acme/shop').isChecked(), 'a repository agents already work in is not chosen');
      await fits('Choosing repositories');
      await screenshot(`connect-gitlab-choose-${width}`);
      await press('Connect 2 repositories');
      await page.getByText('Unfold is not connected to garden/site', { exact: true }).waitFor();
      assert.deepEqual(choosing.sent.map(([method, path, body]) => [method, path, body?.repository]), [['POST', '/approvals', undefined], ...['acme/shop', 'garden/site'].map(repository => ['POST', '/approvals/stand-in-approval/repositories', repository]), ['DELETE', '/approvals/stand-in-approval', undefined]]);
      await choosing.remove();
      await page.context().unroute('https://gitlab.com/**');

      const gitlab = await standIn(page, 'gitlab');
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#settings/connections/gitlab`);
      const token = page.getByLabel('Your token', { exact: true });
      await token.waitFor();
      assert.equal(await page.getByRole('navigation', { name: 'Settings' }).locator('[aria-current="true"]').textContent(), 'Connections', 'the page does not sit under Connections');
      await fits('Connecting GitLab');
      await screenshot(`connect-gitlab-start-${width}`);

      await page.getByLabel('Your GitLab group', { exact: true }).fill('acme');
      await token.fill('glpat-STANDINTOKENSTANDIN');
      await press('Connect');
      await page.locator('#forge-token-error').getByText('GitLab has no such group, or the token cannot see it.').waitFor();
      await page.waitForFunction(() => document.activeElement?.id === 'forge-token');
      assert.equal(await page.getByLabel('Your GitLab group', { exact: true }).inputValue(), 'acme', 'the group has to be typed again');
      await token.fill('glpat-STANDINTOKENSTANDIN');
      await page.keyboard.press('Enter');

      await page.getByText('GitLab is connected', { exact: true }).waitFor();
      assert.equal(await page.locator('#forge-project').getAttribute('href'), '#projects/new');
      await fits('A connected GitLab');
      await screenshot(`connect-gitlab-connected-${width}`);
      gitlab.held.repositories.push({ id: 'acme-shop', repository: 'acme/shop', connection: 'c1' }, { id: 'second-shop', repository: 'other/shop', connection: 'c1' });
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#settings/connections/gitlab`);
      await heading('acme/shop').waitFor();
      assert.equal(await page.locator('#forge-project').count(), 0, 'the page still asks for a first project');
      await page.getByRole('button', { name: /^Disconnect / }).click();
      await confirm('Disconnect');
      await page.getByText('Website still sends tasks to this repository. Remove that List first.', { exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.id === 'forge-in-use');
      await fits('A repository in use');
      await screenshot(`connect-gitlab-in-use-${width}`);
      await press('Remove other/shop');
      await confirm('Remove the repository');
      await heading('other/shop').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: /^Disconnect / }).click();
      await confirm('Disconnect');
      await page.getByText(/The account unfold-acme is still in GitLab/).waitFor();
      await heading('Give Unfold access to GitLab').waitFor();
      assert.deepEqual(gitlab.sent.map(([method, path]) => `${method} ${path}`), ['POST /connections', 'POST /connections', 'DELETE /targets/acme-shop', 'DELETE /targets/second-shop', 'DELETE /targets/acme-shop', 'DELETE /connections/c1']);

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
      await page.locator('#forge-token-error').waitFor();
      await press('Connect more of GitLab');
      await heading('Connect more of GitLab').waitFor();
      assert.equal(await page.getByLabel('Your GitLab group', { exact: true }).inputValue(), '', 'the group of the broken connection is filled in for the new one');
      await screenshot(`connect-gitlab-another-${width}`);
      await page.getByLabel('Your GitLab group', { exact: true }).fill('acme');
      await token.fill('glpat-STANDINTOKENSTANDIN');
      await press('Connect');
      await page.getByText('GitLab is connected', { exact: true }).waitFor();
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
      await page.locator('#forge-owner-error').getByText('This installation allows no more connections.').waitFor();
      assert.deepEqual(github.sent, [['POST', '/flows', { method: 'manifest', owner: 'acme' }]]);
      github.held.connected = true;
      await page.goto(`${origin}/?github=connected#settings/connections/github`);
      await page.getByText('GitHub is connected', { exact: true }).waitFor();
      assert.ok(!page.url().includes('github=connected'), 'the return from GitHub stays in the address');
      await fits('A connected GitHub');
      await screenshot(`connect-github-works-${width}`);
      await github.remove();
    }
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.setViewportSize(viewport);
  }
}
