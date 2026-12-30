import { projectSettings } from './navigate.mjs';

const id = 'cp-0123456789ab';
const cap = { usd: 20, period: 'day' };
const at = '2026-12-24T10:00:00Z';
const container = (kind, key, name) => ({ kind, id: key, ref: `${kind}:${key}`, bindable: kind === 'list', browsable: kind !== 'list', untrusted: { name } });
const levels = {
  '': [container('workspace', '9', 'Acme')],
  'workspace:9': [container('space', '1', 'Clients'), container('space', '2', 'Internal')],
  'space:1': [container('list', '777', 'Sprint 12'), container('list', '778', 'Bugs')],
};
const guide = { why: 'ClickUp has no bot accounts.', steps: ['Invite a member.', 'Sign up as that member.', 'Generate its API token.'], docs: 'https://help.clickup.com', tokenLabel: 'API token', tokenShape: 'a ClickUp personal API token' };
const tool = (kind, name, href, connected, account) => ({ kind, name, href, state: connected ? 'works' : 'absent', accounts: connected ? [account] : [] });

/** A stand-in for Unfold's routes that connect GitLab and ClickUp and make a project, which keeps what a person did and records every write. */
async function standIn(page) {
  const held = { gitlab: false, clickup: false, made: null, repository: 'needs_guide', list: 'waiting', refuseOnce: true, sessionLinks: false };
  const sent = [];
  const project = () => ({ id, tenant: 'default', slug: 'webshop', isDefault: false, goal: '', brief: '', files: [], notes: [], budgetUsd: null, createdAt: at, createdBy: 'Sam', updatedAt: at, updatedBy: 'Sam', name: held.made.name, targets: ['webshop'], team: held.made.team });
  const links = () => ({ manage: true, unread: false, team: { id: 'silver', spendCap: cap, guideUsd: 2 }, repositories: [{ key: 'webshop', name: 'acme/webshop', state: held.repository, reason: '', pullRequestUrl: held.repository === 'review' ? 'https://git.example.test/pulls/4' : '', workItemId: held.repository === 'preparing' ? '41' : '', sessionLinks: held.sessionLinks }], lists: [{ id: '777', name: 'Sprint 12', member: 'Unfold Bot', state: held.list, reason: '', fix: '' }] });
  const options = () => ({
    demo: false, manage: true, tenants: ['default'], home: 'default', repositories: [], lists: [], teams: [{ id: 'docs', spendCap: cap, lists: 0, projects: [] }, { id: 'silver', spendCap: cap, lists: 2, projects: ['Customer portal', 'Shop'] }],
    forges: [tool('github', 'GitHub', '#settings/connections/github', false), tool('gitlab', 'GitLab', '#settings/connections/gitlab', held.gitlab, { id: 'g1', account: 'unfold-acme' })],
    trackers: [tool('clickup', 'ClickUp', '#settings/connect-clickup', held.clickup, { id: 'c1', account: 'Unfold Bot' })],
  });
  const gitlab = () => ({ demo: false, manage: true, served: { connect: true, register: true }, secondForge: null, refused: null, gitlabUrl: 'https://gitlab.com', tokenPage: 'https://gitlab.com/tokens', serviceAccountDocs: 'https://docs.gitlab.com', methods: ['gitlab_service_account', 'token'].map(method => ({ method, served: true, refused: null })), repositories: [], accounts: [], connections: held.gitlab ? [{ id: 'g1', kind: 'gitlab', state: 'active', invalidReason: null, account: 'unfold-acme', method: 'gitlab_service_account', source: 'runtime', canMint: true }] : [] });
  const clickup = () => ({ manage: true, demo: false, method: 'token', guide, steps: { connect: true, lists: true, bind: true }, refused: null, unrecorded: [], connections: held.clickup ? [{ id: 'c1', account: 'Unfold Bot', method: 'token', setAt: null, ploeg: { id: 'clickup-1', state: 'active', invalidReason: null }, sources: [] }] : [] });
  const writes = {
    'POST onboarding/gitlab/connections': () => { held.gitlab = true; return [201, { connection: { id: 'g1' }, account: null, serviceAccount: null, warnings: [] }]; },
    'POST onboarding/clickup/token': () => { held.clickup = true; return [201, { connection: { id: 'c1' } }]; },
    'POST client-projects/setup': body => {
      if (held.refuseOnce) { held.refuseOnce = false; return [409, { error: { code: 'project_name_taken', message: 'There is already a project called Webshop.' } }]; }
      held.made = body;
      return [201, { project: project(), links: links(), problem: null }];
    },
    [`POST client-projects/${id}/guide`]: () => { held.repository = 'preparing'; return [200, { project: project(), links: links(), problem: null }]; },
    [`PATCH client-projects/${id}/repositories/webshop`]: body => { held.sessionLinks = body.sessionLinks; return [200, { project: project(), links: links(), problem: null }]; },
    [`POST client-projects/${id}/lists`]: () => { held.list = 'works'; return [200, { project: project(), links: links(), problem: null }]; },
  };
  const reads = {
    'client-projects/options': options,
    'onboarding/gitlab': gitlab,
    'onboarding/clickup': clickup,
    'onboarding/gitlab/connections/g1/repositories': () => ({ connection: 'g1', repositories: [{ repository: 'acme/webshop', canWrite: true }, { repository: 'acme/handbook', canWrite: false }] }),
    [`client-projects/${id}`]: () => ({ project: project(), mayEdit: true, gives: '', work: [], started: 0, workError: '' }),
    [`client-projects/${id}/links`]: links,
    [`client-projects/${id}/conversation`]: () => ({ turns: [], older: false, answering: false, mayTalk: true, demo: false }),
    'client-projects/unfinished': () => ({ projects: held.made ? [{ project: project(), mayEdit: true, started: 0, links: links() }] : [] }),
  };
  const pattern = /\/api\/(client-projects|onboarding\/(gitlab|clickup))(\/|\?|$)/;
  await page.route(pattern, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/', '');
    if (request.method() === 'GET') {
      const json = path === 'onboarding/clickup/connections/c1/lists' ? { parent: null, scopes: levels[url.searchParams.get('parent') ?? ''] ?? [], nextCursor: null } : reads[path]?.();
      return route.fulfill(json ? { json } : { status: 503, json: { error: { code: 'unexpected', message: path } } });
    }
    const body = request.postDataJSON();
    sent.push([`${request.method()} ${path}`, body]);
    const [status, json] = writes[`${request.method()} ${path}`]?.(body) ?? [503, { error: { code: 'unexpected', message: path } }];
    return route.fulfill({ status, json });
  });
  return { held, sent, remove: () => page.unroute(pattern) };
}

/** A stand-in for someone who is no administrator but maintains one of the two repositories their company's GitLab account reaches: they link their own GitLab account with a token, and then connect that repository. */
async function standInForMaintainer(page) {
  const held = { state: 'unlinked', made: null };
  const sent = [];
  const you = () => ({ provider: 'gitlab', oauth: false, state: held.state, text: held.state === 'relink' ? 'GitLab no longer accepts your linked account. Link it again under Settings › Connections.' : '' });
  const linked = () => held.state === 'linked';
  const project = () => ({ id, tenant: 'default', slug: 'webshop', isDefault: false, goal: '', brief: '', files: [], notes: [], budgetUsd: null, createdAt: at, createdBy: 'Dana', updatedAt: at, updatedBy: 'Dana', name: 'Webshop', targets: ['webshop'], team: 'silver' });
  const links = () => ({ manage: linked(), own: linked() ? null : you(), unread: false, team: { id: 'silver', spendCap: cap, guideUsd: 2 }, repositories: [{ key: 'webshop', name: 'acme/webshop', state: 'needs_guide', reason: '', pullRequestUrl: '', workItemId: '' }], lists: [{ id: 'waiting:777', name: 'Sprint 12', member: 'Unfold Bot', state: 'waiting', text: '', action: null }] });
  const reads = {
    'client-projects/options': () => ({
      demo: false, manage: false, tenants: ['default'], home: 'default', lists: [], teams: [{ id: 'silver', spendCap: cap }],
      repositories: [{ key: 'payroll', name: 'acme/payroll', forge: 'gitlab', ready: true, projects: ['Payroll'], yours: false }],
      forges: [{ kind: 'gitlab', name: 'GitLab', href: null, state: 'works', lost: [], accounts: linked() ? [{ id: 'g1', account: 'unfold-acme' }] : [], you: you() }],
      trackers: [{ kind: 'clickup', name: 'ClickUp', href: null, state: 'works', lost: [], accounts: linked() ? [{ id: 'c1', account: 'Unfold Bot' }] : [] }],
    }),
    'links': () => ({ links: [{ provider: 'gitlab', host: 'gitlab.com', configured: true, oauth: false, linked: linked(), ...(linked() ? { method: 'token', login: 'dana', webUrl: 'https://gitlab.com/dana', scopes: ['read_api'], linkedAt: at } : {}), tokenPage: 'https://gitlab.com/-/user_settings/personal_access_tokens?name=Unfold&scopes=read_api' }] }),
    'onboarding/gitlab/connections/g1/repositories': () => ({ connection: 'g1', repositories: [{ repository: 'acme/webshop', canWrite: true }] }),
    [`client-projects/${id}`]: () => ({ project: project(), mayEdit: true, gives: '', work: [], started: 0, workError: '' }),
    [`client-projects/${id}/links`]: links,
    [`client-projects/${id}/conversation`]: () => ({ turns: [], older: false, answering: false, mayTalk: true, demo: false }),
  };
  const pattern = /\/api\/(client-projects|links|onboarding\/(gitlab|clickup))(\/|\?|$)/;
  await page.route(pattern, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/', '');
    if (request.method() === 'GET') {
      const json = path === 'onboarding/clickup/connections/c1/lists' ? { parent: null, scopes: levels[url.searchParams.get('parent') ?? ''] ?? [], nextCursor: null } : reads[path]?.();
      return route.fulfill(json ? { json } : { status: 503, json: { error: { code: 'unexpected', message: path } } });
    }
    sent.push(`${request.method()} ${path}`);
    if (path === 'links/gitlab') { held.state = 'linked'; return route.fulfill({ status: 201, json: { link: reads.links().links[0] } }); }
    held.made = request.postDataJSON();
    return route.fulfill({ status: 201, json: { project: project(), links: links(), problem: null } });
  });
  return { held, sent, remove: () => page.unroute(pattern) };
}

/** From nothing connected to a project that takes tasks, against a stand-in: one question open at a time, connecting GitLab and ClickUp brings the person back to it with their answers, the Team that takes Lists already is filled in, a taken name keeps the answers, and the project page names one next step until agents take tasks, at desktop and 390px. Then as someone who is no administrator but maintains the repository: linking their own GitLab account brings them back to the question, and a project they can no longer change says how to link again. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const viewport = page.viewportSize();
  const focused = () => page.evaluate(() => document.activeElement?.id ?? '');
  const press = (name, role = 'button') => page.locator('#main, main').getByRole(role, { name, exact: true }).first().click();
  const heading = name => page.getByRole('heading', { name, exact: true });
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
      const shown = async name => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} widens the page at ${width}px`);
        if (process.env.UNFOLD_SCREENSHOTS) await page.locator('.boot-curtain').waitFor({ state: 'detached' });
        await screenshot(`new-project-${name}-${width}`);
      };
      const unfold = await standIn(page);
      const question = async title => { await page.locator('[aria-current="step"]').getByRole('heading', { name: title, exact: true }).waitFor(); assert.equal(await page.locator('[aria-current="step"]').count(), 1, 'two questions are open'); };
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#projects/new`);
      await question('Where is the code?');
      await shown('start');
      await press('Connect GitLab', 'link');
      await page.getByLabel('Your GitLab group', { exact: true }).fill('acme');
      await page.getByLabel('Your token', { exact: true }).fill('glpat-STANDINTOKENSTANDIN');
      await page.keyboard.press('Enter');
      await page.waitForURL(/#projects\/new$/);
      await press('acme/webshop');
      await question('Where do the tasks come from?');
      assert.equal(await focused(), 'project-now', 'the keyboard is not on the next question');
      await shown('tasks');
      await press('Connect ClickUp', 'link');
      await page.getByLabel('API token of the new member', { exact: true }).fill('pk_1_STANDINTOKEN');
      await page.keyboard.press('Enter');
      await page.waitForURL(/#projects\/new$/);
      await page.getByText('acme/webshop', { exact: true }).waitFor();
      await press('Clients');
      await press('Paste a link instead');
      await page.getByLabel('Link to the List', { exact: true }).fill('https://app.clickup.com/9/home');
      await page.keyboard.press('Tab');
      await page.getByText('That link does not lead to a List.', { exact: true }).waitFor();
      await press('Choose from ClickUp instead');
      await press('Sprint 12');
      await question('Name the project');
      assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Webshop');
      assert.equal(await page.getByRole('region', { name: 'New project' }).getByLabel('Team', { exact: true }).inputValue(), 'silver', 'the Team that takes Lists already is not filled in');
      await page.getByText(/^At most USD 20.* It also works on Customer portal and Shop, within the same limit\.$/).waitFor();
      await shown('finish');
      await press('Create project');
      await page.getByText('There is already a project called Webshop.').waitFor();
      await page.getByLabel('Name', { exact: true }).fill('Web shop');
      await page.keyboard.press('Enter');
      await page.waitForURL(new RegExp(`#projects/${id}$`));

      await heading('Get acme/webshop ready for agents').waitFor();
      assert.equal(unfold.sent.length, 4, 'something ran that nobody asked for');
      await shown('guide');
      await page.getByText(/It costs at most USD 2\.00/).waitFor();
      await press('Let an agent write it');
      await heading('An agent is getting acme/webshop ready').waitFor();
      unfold.held.repository = 'review';
      await page.reload();
      await heading('Review and merge the guide').waitFor();
      unfold.held.repository = 'ready';
      await press('Check again');
      await heading('Start taking tasks from Sprint 12').waitFor();
      await page.goto(`${origin}/#now`);
      await heading('Continue with your project').waitFor();
      await page.locator('#now-unfinished').scrollIntoViewIfNeeded();
      await shown('left-on-now');
      await page.getByRole('link', { name: 'Continue with Web shop: Start taking tasks from Sprint 12', exact: true }).click();
      await heading('Start taking tasks from Sprint 12').waitFor();
      await press('Start taking tasks');
      await page.getByText('Agents now take their tasks from the List.').first().waitFor();
      await heading('What should change?').waitFor();
      await shown('running');
      await projectSettings(page);
      const linking = page.getByLabel('Link commits to Unfold', { exact: true });
      assert.equal(await linking.isChecked(), false, 'commits link to Unfold before anybody chose that');
      await linking.check();
      await page.getByText('New commits on acme/webshop name their session in Unfold.').waitFor();
      assert.equal(await linking.isChecked(), true);
      assert.deepEqual(unfold.sent.at(-1), [`PATCH client-projects/${id}/repositories/webshop`, { sessionLinks: true }]);
      await linking.scrollIntoViewIfNeeded();
      await shown('session-links');
      const [, , , [, made]] = unfold.sent;
      assert.deepEqual(made, { name: 'Web shop', team: 'silver', tenant: 'default', repository: { forge: 'gitlab', connection: 'g1', repository: 'acme/webshop' }, list: { tracker: 'clickup', connection: 'c1', id: '777', name: 'Sprint 12' } });
      await unfold.remove();

      const own = await standInForMaintainer(page);
      await page.goto(`${origin}/#now`);
      await page.goto(`${origin}/#projects/new`);
      await question('Where is the code?');
      await page.getByText('Link your own GitLab account, and the repositories you maintain there show up too.').waitFor();
      assert.equal(await page.getByRole('link', { name: 'Connect GitLab' }).count(), 0, 'someone who is no administrator is offered to connect the company’s GitLab');
      await shown('maintainer-start');
      await press('Link GitLab');
      const token = page.getByLabel('Personal token', { exact: true });
      await token.waitFor();
      assert.match(await page.getByRole('link', { name: /^Make a token in GitLab/ }).getAttribute('href'), /scopes=read_api$/);
      await shown('maintainer-link');
      await token.fill('glpat-STANDINTOKENSTANDIN');
      await page.keyboard.press('Enter');
      await page.waitForURL(/#projects\/new$/);
      await press('acme/webshop');
      await question('Where do the tasks come from?');
      await press('Clients');
      await press('Sprint 12');
      await question('Name the project');
      await press('Create project');
      await heading('Get acme/webshop ready for agents').waitFor();
      await page.getByRole('button', { name: 'Let an agent write it', exact: true }).waitFor();
      assert.deepEqual(own.held.made.repository, { forge: 'gitlab', connection: 'g1', repository: 'acme/webshop' });
      assert.deepEqual(own.sent, ['PUT links/gitlab', 'POST client-projects/setup']);
      own.held.state = 'relink';
      await page.reload();
      await page.getByRole('button', { name: 'Link GitLab', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Let an agent write it', exact: true }).count(), 0);
      await shown('maintainer-relink');
      await own.remove();
    }
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.setViewportSize(viewport);
  }
}
