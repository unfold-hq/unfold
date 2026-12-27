const line = (id, status, extra = {}) => ({ id, stage: 1, title: id, status, text: `${id} text.`, ...extra });
const cap = { usd: 20, period: 'day' };

/** A stand-in for the checklist, the person's own accounts and their apps: an empty installation, one that reaches its tools for a person with a linked GitLab and a signed-in Claude Code, and one whose forge broke. */
async function standIn(page) {
  const held = { connected: false, broken: false, signedOut: false };
  const checklist = () => {
    const gap = line('install-connections', held.connected ? 'ok' : 'problem', { install: 'connections.enabled: true' });
    const tool = (kind, name, role, href, state, reaches) => ({ kind, name, role, href, state, reaches: state === 'absent' ? [] : reaches, configured: false });
    const works = held.connected ? 'works' : 'absent';
    return {
      demo: false, manage: true, onboarding: true, pinnedBundle: 'x', fetchedAt: new Date().toISOString(), installValues: [], storedRepositories: [], reads: { connections: null, teams: null },
      budget: [{ team: 'silver', spendCap: cap, confirmed: null, changed: null, bindable: true }],
      connections: { demo: false, supported: true, checkedAt: null, eventWindowDays: 30, repositories: [], boards: [], unrouted: [], fetchedAt: '' },
      stages: [line('installation', gap.status, { checks: [gap] }), ...['connect-github', 'register-repositories', 'prepare-repository', 'review-and-merge', 'connect-clickup', 'bind-lists', 'first-task', 'first-pull-request'].map(id => line(id, held.connected && id === 'connect-github' ? 'ok' : 'pending'))],
      tools: [tool('github', 'GitHub', 'code', '#settings/connections/github', held.broken ? 'broken' : works, ['acme/shop', 'acme/docs']), tool('gitlab', 'GitLab', 'code', '#settings/connections/gitlab', 'absent', []), tool('clickup', 'ClickUp', 'tasks', '#settings/connect-clickup', works, ['Sprint 12'])],
    };
  };
  const at = days => new Date(Date.now() + days * 86400e3).toISOString();
  const apps = [{ id: 'editor-1', label: 'Claude Code on laptop', createdAt: at(-3), lastUsedAt: at(-1), expiresAt: at(27), idleExpiresAt: at(13) }];
  const link = (provider, fields) => ({ provider, host: `${provider}.example.org`, linked: false, oauth: false, approval: true, tokenPage: null, scopes: [], ...fields });
  const answers = [
    [/\/api\/onboarding(\?|$)/, route => route.fulfill({ json: checklist() })],
    [/\/api\/links$/, route => route.fulfill({ json: { links: [link('gitlab', held.connected ? { linked: true, method: 'oauth', login: 'ada', linkedAt: at(-3), webUrl: 'https://gitlab.example.org/ada' } : {}), link('clickup', { approval: false })] } })],
    [/\/api\/editor-credentials(\/[^/]+)?$/, route => { if (route.request().method() === 'DELETE') held.signedOut = true; return route.fulfill({ json: { editors: held.connected && !held.signedOut ? apps : [] } }); }],
  ];
  for (const [pattern, answer] of answers) await page.route(pattern, answer);
  return { held, remove: async () => { for (const [pattern] of answers) await page.unroute(pattern); } };
}

/** Settings → Connections against a stand-in: an empty installation is sent to a first project, then the page says what agents use, which accounts are the person's own and which apps work as them, an app is signed out and an own account opened, All checks stay open over Check again, and a broken connection comes first with its repair, at desktop and 390px. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const viewport = page.viewportSize();
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
      const fits = async what => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} widens the page at ${width}px`);
      const heading = name => page.getByRole('heading', { name, exact: true });
      const unfold = await standIn(page);
      const again = () => page.locator('#connections-again').click();
      await page.goto(`${origin}/#now`);
      await page.waitForFunction(() => !document.getElementById('connections-checks'));
      await page.goto(`${origin}/#settings/connections`);
      await heading('Nothing is connected yet').waitFor();
      assert.equal(await page.locator('#main, main').getByRole('link', { name: 'New project', exact: true }).first().getAttribute('href'), '#projects/new');
      await page.getByRole('button', { name: 'Copy a message for them', exact: true }).waitFor();
      assert.equal(await heading('For agents').count(), 0, 'nothing is connected, so agents have nothing to list');
      const card = title => page.locator('section.card', { has: page.getByRole('heading', { level: 2, name: title, exact: true }) });
      await card('Your own accounts').getByText('You have linked none. Unfold asks when it needs one.', { exact: true }).waitFor();
      await card('Your apps').getByRole('link', { name: 'Connect Claude Code', exact: true }).waitFor();
      await fits('An empty installation');
      await screenshot(`connections-start-${width}`);

      const checks = page.locator('#connections-checks');
      const open = () => checks.evaluate(node => node.open);
      assert.equal(await open(), false, `every check starts folded away at ${width}px`);
      await checks.locator('summary').first().click();
      await checks.getByText('Onboarding checklist', { exact: true }).waitFor();
      unfold.held.connected = true;
      await again();
      await heading('For agents').waitFor();
      assert.equal(await open(), true, 'Check again closed All checks');
      assert.equal(await heading('Nothing is connected yet').count(), 0);
      await page.getByText('acme/shop and acme/docs', { exact: true }).first().waitFor();
      await page.getByRole('link', { name: 'Connect GitLab', exact: true }).waitFor();
      await card('Your own accounts').getByText('You are ada there.', { exact: true }).waitFor();
      await card('Your own accounts').getByRole('link', { name: 'Link ClickUp', exact: true }).waitFor();
      assert.deepEqual((await page.locator('.connections-page > section.card h2').allTextContents()).slice(-3), ['For agents', 'Your own accounts', 'Your apps'], 'the page does not say for whom each connection is');
      await fits('The connected tools');
      await screenshot(`connections-connected-${width}`);
      await card('Your apps').getByRole('button', { name: 'Sign out Claude Code on laptop', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Sign out', exact: true }).click();
      await card('Your apps').getByText('None is signed in as you.', { exact: true }).waitFor();
      await card('Your own accounts').getByRole('link', { name: 'Open your GitLab account', exact: true }).click();
      await page.getByRole('heading', { level: 1, name: 'Your GitLab account', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Unlink GitLab', exact: true }).waitFor();
      await fits('A linked account');
      await screenshot(`connections-own-account-${width}`);
      await page.locator('#main, main').getByRole('link', { name: 'Connections', exact: true }).first().click();
      await heading('For agents').waitFor();

      unfold.held.broken = true;
      await again();
      await heading('To fix').waitFor();
      assert.equal(await page.getByRole('link', { name: 'Repair GitHub', exact: true }).getAttribute('href'), '#settings/connections/github');
      await fits('A broken connection');
      await screenshot(`connections-repair-${width}`);
      await unfold.remove();
    }
  } finally {
    await page.setViewportSize(viewport);
  }
}
