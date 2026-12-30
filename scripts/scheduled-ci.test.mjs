import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { credentialExpiries, credentials } from './credentials.mjs';
import { budgetExpiries, dueWithin, failureTitle, flagExpiries, githubClient, issueAction, notGreen, overview, OVERVIEW_TITLE, report, repositoryExpiries, scheduledWorkflows, staleRenovate, vexExpiries, workflowFile } from './scheduled-ci.mjs';

const repoUrl = 'https://github.com/unfold-hq/unfold';
const root = fileURLToPath(new URL('..', import.meta.url));

function fakeGithub(routes) {
  const calls = [];
  const request = async (method, path, body) => {
    calls.push({ method, path, body });
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${path}`)) return typeof answer === 'function' ? answer(path, body) : answer;
    }
    return null;
  };
  return { request, calls, writes: () => calls.filter(call => call.method !== 'GET') };
}

const issue = (number, title, extra = {}) => ({ number, title, ...extra });

test('a failed scheduled run opens the issue once, comments on it after that, and a passing run closes it', () => {
  assert.equal(issueAction(true, undefined), 'open');
  assert.equal(issueAction(true, issue(4, 'x')), 'comment');
  assert.equal(issueAction(false, issue(4, 'x')), 'close');
  assert.equal(issueAction(false, undefined), 'none');
});

test('the first failure opens an issue titled after the workflow', async () => {
  const github = fakeGithub([[/^GET \/issues/, [issue(1, 'Something else'), issue(2, failureTitle('[Workflow] On Nightly'), { pull_request: {} })]]]);
  const result = await report({ request: github.request, repoUrl, workflow: '[Workflow] On Nightly', failed: true, runUrl: 'https://run/1' });
  assert.equal(result.action, 'open');
  const [created] = github.writes();
  assert.equal(created.path, '/issues');
  assert.equal(created.body.title, 'Scheduled run failing: [Workflow] On Nightly');
  assert.match(created.body.body, /https:\/\/run\/1/);
});

test('a repeated failure comments on the open issue instead of opening a second one', async () => {
  const github = fakeGithub([[/^GET \/issues/, [issue(9, failureTitle('[Workflow] On Nightly')), issue(7, failureTitle('[Workflow] On Nightly'))]]]);
  await report({ request: github.request, repoUrl, workflow: '[Workflow] On Nightly', failed: true, runUrl: 'https://run/2' });
  assert.deepEqual(github.writes(), [{ method: 'POST', path: '/issues/7/comments', body: { body: 'The scheduled run failed again: https://run/2' } }]);
});

test('a passing run closes the open issue with a comment naming the run, and does nothing without one', async () => {
  const open = fakeGithub([[/^GET \/issues/, [issue(5, failureTitle('[Workflow] On DNS Change'))]]]);
  await report({ request: open.request, repoUrl, workflow: '[Workflow] On DNS Change', failed: false, runUrl: 'https://run/3' });
  assert.deepEqual(open.writes(), [
    { method: 'POST', path: '/issues/5/comments', body: { body: 'The scheduled run passed: https://run/3' } },
    { method: 'PATCH', path: '/issues/5', body: { state: 'closed', state_reason: 'completed' } },
  ]);
  const none = fakeGithub([[/^GET \/issues/, []]]);
  assert.equal((await report({ request: none.request, repoUrl, workflow: '[Workflow] On DNS Change', failed: false, runUrl: 'https://run/4' })).action, 'none');
  assert.deepEqual(none.writes(), []);
});

test('the open issues are read page by page, so an issue past the first hundred is still found', async () => {
  const filler = Array.from({ length: 100 }, (_, index) => issue(1000 + index, `filler ${index}`));
  const github = fakeGithub([[/^GET \/issues.*page=1$/, filler], [/^GET \/issues.*page=2$/, [issue(3, failureTitle('W'))]]]);
  assert.equal((await report({ request: github.request, repoUrl, workflow: 'W', failed: true, runUrl: 'r' })).action, 'comment');
});

test('the client sends the token and fails loudly on an error answer', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url, options });
    return url.endsWith('/bad') ? { ok: false, status: 403, text: async () => 'forbidden' } : { ok: true, status: 200, json: async () => ({ fine: true }) };
  };
  const request = githubClient({ token: 't', apiUrl: 'https://api.example', repository: 'o/r', fetchImpl });
  assert.deepEqual(await request('GET', '/good'), { fine: true });
  assert.equal(seen[0].url, 'https://api.example/repos/o/r/good');
  assert.equal(seen[0].options.headers.authorization, 'Bearer t');
  await assert.rejects(request('POST', '/bad', {}), error => error.status === 403 && /POST \/bad answered 403: forbidden/.test(error.message));
});

test('the scheduled workflows are found from the workflow files themselves, and this repository has the eight it reports on', () => {
  assert.deepEqual(scheduledWorkflows(root).map(workflow => workflow.file), ['on_agent_standards.yml', 'on_dns_change.yml', 'on_nightly.yml', 'on_release_train.yml', 'on_renovate.yml', 'on_schedule.yml', 'on_site_refresh.yml', 'on_weekly_overview.yml']);
  assert.equal(scheduledWorkflows(root).find(workflow => workflow.file === 'on_nightly.yml').name, '[Workflow] On Nightly');
});

test('the overview leaves out its own workflow, named by GITHUB_WORKFLOW_REF, so its running run never lists it', async t => {
  assert.equal(workflowFile('unfold-hq/unfold/.github/workflows/on_weekly_overview.yml@refs/heads/development'), 'on_weekly_overview.yml');
  assert.equal(workflowFile(undefined), undefined);
  assert.ok(!scheduledWorkflows(root, 'on_weekly_overview.yml').some(workflow => workflow.file === 'on_weekly_overview.yml'));
  assert.equal(scheduledWorkflows(root, 'on_weekly_overview.yml').length, scheduledWorkflows(root).length - 1);
  const directory = fixtureRepository(t);
  writeFileSync(join(directory, '.github/workflows/on_weekly_overview.yml'), "name: '[Workflow] On Weekly Overview'\n\non:\n  schedule:\n    - cron: '37 7 * * 1'\n");
  const github = fakeGithub([
    [/^GET \/actions\/workflows\/on_nightly\.yml\/runs/, { workflow_runs: [{ conclusion: 'success' }] }],
    [/^GET \/actions\/workflows\/on_weekly_overview\.yml\/runs/, { workflow_runs: [] }],
    [/^GET \/pulls/, []],
    [/^GET \/issues/, [issue(40, OVERVIEW_TITLE)]],
  ]);
  const result = await overview({ request: github.request, repoUrl, root: directory, now: new Date('2026-11-01T07:00:00Z'), self: 'on_weekly_overview.yml' });
  assert.deepEqual(result, { action: 'update', number: 40, attention: 0 });
  assert.ok(!github.calls.some(call => call.path.includes('on_weekly_overview.yml')));
  assert.doesNotMatch(github.writes()[0].body.body, /On Weekly Overview/);
});

test('a workflow is listed when its latest scheduled run did not succeed or never completed', () => {
  const workflows = [{ file: 'a.yml', name: 'A' }, { file: 'b.yml', name: 'B' }, { file: 'c.yml', name: 'C' }, { file: 'd.yml', name: 'D' }];
  const runs = { 'a.yml': { conclusion: 'success' }, 'b.yml': { conclusion: 'failure', html_url: 'https://run/b', created_at: '2026-12-14T02:23:00Z' }, 'c.yml': { conclusion: 'skipped' } };
  assert.deepEqual(notGreen(workflows, runs).map(item => [item.file, item.conclusion]), [['b.yml', 'failure'], ['d.yml', 'no completed scheduled run']]);
});

test('only Renovate pull requests older than seven days are listed, oldest first', () => {
  const now = new Date('2026-12-21T07:00:00Z');
  const pulls = [
    { number: 1, title: 'chore(deps): old', user: { login: 'renovate[bot]' }, head: { ref: 'renovate/all' }, created_at: '2026-12-01T00:00:00Z', html_url: 'u1' },
    { number: 2, title: 'chore(deps): fresh', user: { login: 'renovate[bot]' }, head: { ref: 'renovate/go' }, created_at: '2026-12-18T00:00:00Z', html_url: 'u2' },
    { number: 3, title: 'feat: a person', user: { login: 'someone' }, head: { ref: 'feat/x' }, created_at: '2026-11-01T00:00:00Z', html_url: 'u3' },
    { number: 4, title: 'chore(deps): self-hosted', user: { login: 'unfold-hq-bot[bot]' }, head: { ref: 'renovate/landscape' }, created_at: '2026-12-10T00:00:00Z', html_url: 'u4' },
  ];
  assert.deepEqual(staleRenovate(pulls, now).map(pull => [pull.number, pull.ageDays]), [[1, 20], [4, 11]]);
});

test('the CVE budget\'s until dates and the OpenVEX statements\' Expires phrases are read with what they hold back', () => {
  const budgets = 'defaults:\n  mode: enforce\n\nimages:\n  unfold:\n    mode: enforce\n  unfold-agent:\n    mode: report\n    until: 2027-01-31\n';
  assert.deepEqual(budgetExpiries(budgets), [{ file: 'apps/unfold/ops/security/cve-budgets.yaml', date: '2027-01-31', what: 'the CVE budget of `unfold-agent` returns from `mode: report` to `enforce`' }]);
  const statements = JSON.stringify({ statements: [
    { vulnerability: { name: 'CVE-2' }, impact_statement: 'Unreachable. Expires 2027-01-02: re-review then.' },
    { vulnerability: { name: 'CVE-1' }, impact_statement: 'Unreachable. Expires 2027-01-02: re-review then.' },
    { vulnerability: { name: 'CVE-3' }, status_notes: 'Expires 2027-03-01' },
    { vulnerability: { name: 'CVE-4' }, impact_statement: 'No date.' },
  ] });
  assert.deepEqual(vexExpiries(statements, 'v.json'), [
    { file: 'v.json', date: '2027-01-02', what: '2 OpenVEX statements need a re-review (CVE-1, CVE-2)' },
    { file: 'v.json', date: '2027-03-01', what: '1 OpenVEX statement needs a re-review (CVE-3)' },
  ]);
});

test('a feature flag with a removal date is listed with what fails after it, and one without a date is not', () => {
  const registry = JSON.stringify({ flags: { 'trial.new-screen': { metadata: { kind: 'release', expires: '2027-03-01' } }, 'audit.export': { metadata: { kind: 'permission' } } } });
  assert.deepEqual(flagExpiries(registry), [{ file: 'apps/unfold/src/flag-registry.json', date: '2027-03-01', what: 'the feature flag `trial.new-screen` reaches its removal date, and from the day after `npm run check` fails and nothing merges' }]);
});

test('only dates within thirty days, or already passed, are due', () => {
  const now = new Date('2026-12-19T00:00:00Z');
  const expiries = [{ date: '2027-01-31' }, { date: '2027-01-18' }, { date: '2027-01-02' }, { date: '2026-12-01' }];
  assert.deepEqual(dueWithin(expiries, now).map(expiry => expiry.date), ['2026-12-01', '2027-01-02', '2027-01-18']);
});

test('the repository\'s own expiry files parse, and each date found is a real date', () => {
  const found = repositoryExpiries(root);
  assert.ok(found.some(expiry => expiry.file.endsWith('cve-budgets.yaml')), 'the budget file still has an until date, or this test should learn it has none');
  assert.ok(found.some(expiry => expiry.file.endsWith('flag-registry.json')), 'the flag registry still has a removal date, or this test should learn it has none');
  for (const { date } of found.filter(expiry => expiry.date)) assert.ok(!Number.isNaN(new Date(`${date}T00:00:00Z`).getTime()), date);
});

test('a secret with an end date is due like any other date, one with an unknown end date is always due, and one that never ends or is not set is not', () => {
  const page = '## The secrets\n\n### `A_TOKEN`\n\n- **For:** a: b\n- **Ends:** 2027-01-02\n\n### `B_TOKEN`\n\n- **Ends:** unknown\n\n### `C_ID`\n\n- **Ends:** never\n\n### `D_KEY`\n\n- **Ends:** not set\n';
  assert.deepEqual(credentials(page)[0], { name: 'A_TOKEN', fields: { For: 'a: b', Ends: '2027-01-02' } });
  const expiries = credentialExpiries(page, 'c.md');
  assert.deepEqual(expiries, [
    { file: 'c.md', date: '2027-01-02', what: 'the secret `A_TOKEN` ends' },
    { file: 'c.md', what: 'the end date of the secret `B_TOKEN` is not on record' },
  ]);
  assert.deepEqual(dueWithin(expiries, new Date('2026-12-04T00:00:00Z')).map(expiry => expiry.what), ['the end date of the secret `B_TOKEN` is not on record', 'the secret `A_TOKEN` ends']);
  assert.deepEqual(dueWithin(expiries, new Date('2026-12-02T00:00:00Z')).map(expiry => expiry.what), ['the end date of the secret `B_TOKEN` is not on record']);
});

function fixtureRepository(t, secretsPage = '### `A_ID`\n\n- **Ends:** never\n') {
  const directory = mkdtempSync(join(tmpdir(), 'scheduled-ci-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, '.github/workflows'), { recursive: true });
  mkdirSync(join(directory, 'apps/unfold/ops/security'), { recursive: true });
  mkdirSync(join(directory, 'apps/unfold/ops/vex/statements'), { recursive: true });
  mkdirSync(join(directory, 'apps/unfold/src'), { recursive: true });
  mkdirSync(join(directory, 'docs/operations'), { recursive: true });
  writeFileSync(join(directory, 'docs/operations/credentials.md'), secretsPage);
  writeFileSync(join(directory, '.github/workflows/on_nightly.yml'), "name: '[Workflow] On Nightly'\n\non:\n  schedule:\n    - cron: '23 2 * * *'\n");
  writeFileSync(join(directory, '.github/workflows/on_push.yml'), "name: Push\n\non:\n  push:\n");
  writeFileSync(join(directory, 'apps/unfold/ops/security/cve-budgets.yaml'), 'images:\n  unfold-agent:\n    until: 2027-01-31\n');
  writeFileSync(join(directory, 'apps/unfold/ops/vex/statements/agent.openvex.json'), JSON.stringify({ statements: [{ vulnerability: { name: 'CVE-9' }, impact_statement: 'Expires 2027-01-02' }] }));
  writeFileSync(join(directory, 'apps/unfold/src/flag-registry.json'), JSON.stringify({ flags: { 'trial.new-screen': { metadata: { expires: '2027-01-18' } } } }));
  return directory;
}

test('the weekly overview opens its issue the first time and lists what needs attention', async t => {
  const directory = fixtureRepository(t);
  const github = fakeGithub([
    [/^GET \/actions\/workflows\/on_nightly\.yml\/runs/, { workflow_runs: [{ conclusion: 'failure', html_url: 'https://run/n', created_at: '2026-12-20T02:23:00Z' }] }],
    [/^GET \/pulls/, [{ number: 12, title: 'chore(deps): update all', user: { login: 'renovate[bot]' }, head: { ref: 'renovate/all' }, created_at: '2026-12-01T00:00:00Z', html_url: 'https://pr/12' }]],
    [/^GET \/issues/, []],
    [/^POST \/issues$/, { number: 40 }],
  ]);
  const result = await overview({ request: github.request, repoUrl, root: directory, now: new Date('2026-12-21T07:37:00Z'), runUrl: 'https://run/o' });
  assert.deepEqual(result, { action: 'open', number: 40, attention: 4 });
  assert.ok(!github.calls.some(call => call.path.includes('on_push.yml')), 'a workflow without a schedule is not asked about');
  const [created] = github.writes();
  assert.equal(created.body.title, OVERVIEW_TITLE);
  assert.match(created.body.body, /\*\*\[Workflow\] On Nightly\*\* \(`on_nightly\.yml`\): \[failure\]\(https:\/\/run\/n\) on 2026-12-20/);
  assert.match(created.body.body, /\[#12\]\(https:\/\/pr\/12\) chore\(deps\): update all \(20 days\)/);
  assert.match(created.body.body, /2027-01-02: 1 OpenVEX statement needs a re-review \(CVE-9\)/);
  assert.match(created.body.body, /2027-01-18: the feature flag `trial\.new-screen` reaches its removal date/);
  assert.doesNotMatch(created.body.body, /2027-01-31/, 'a date 41 days out is not due yet');
});

test('the weekly overview lists a secret whose end date is not on record', async t => {
  const directory = fixtureRepository(t, '### `A_TOKEN`\n\n- **Ends:** unknown\n');
  const github = fakeGithub([
    [/^GET \/actions\/workflows/, { workflow_runs: [{ conclusion: 'success' }] }],
    [/^GET \/(pulls|issues)/, []],
    [/^POST \/issues$/, { number: 41 }],
  ]);
  const result = await overview({ request: github.request, repoUrl, root: directory, now: new Date('2026-11-01T07:00:00Z') });
  assert.deepEqual(result, { action: 'open', number: 41, attention: 1 });
  assert.match(github.writes()[0].body.body, /- No date: the end date of the secret `A_TOKEN` is not on record, in \[`docs\/operations\/credentials\.md`\]/);
});

test('the weekly overview updates its one open issue, comments only when something needs attention, and lists a workflow GitHub does not know yet', async t => {
  const directory = fixtureRepository(t);
  const quiet = fakeGithub([
    [/^GET \/actions\/workflows/, { workflow_runs: [{ conclusion: 'success' }] }],
    [/^GET \/pulls/, []],
    [/^GET \/issues/, [issue(40, OVERVIEW_TITLE)]],
  ]);
  const result = await overview({ request: quiet.request, repoUrl, root: directory, now: new Date('2026-11-01T07:00:00Z') });
  assert.deepEqual(result, { action: 'update', number: 40, attention: 0 });
  const writes = quiet.writes();
  assert.deepEqual(writes.map(call => `${call.method} ${call.path}`), ['PATCH /issues/40']);
  assert.equal((writes[0].body.body.match(/None\./g) ?? []).length, 3);

  const busy = fakeGithub([
    [/^GET \/actions\/workflows/, () => { throw Object.assign(new Error('GET answered 404'), { status: 404 }); }],
    [/^GET \/pulls/, []],
    [/^GET \/issues/, [issue(40, OVERVIEW_TITLE)]],
  ]);
  await overview({ request: busy.request, repoUrl, root: directory, now: new Date('2026-11-01T07:00:00Z') });
  assert.deepEqual(busy.writes().map(call => `${call.method} ${call.path}`), ['PATCH /issues/40', 'POST /issues/40/comments']);
  assert.match(busy.writes()[0].body.body, /\*\*\[Workflow\] On Nightly\*\* \(`on_nightly\.yml`\): no completed scheduled run/);
  await assert.rejects(overview({ request: fakeGithub([[/^GET \/actions/, () => { throw Object.assign(new Error('GET answered 500'), { status: 500 }); }]]).request, repoUrl, root: directory, now: new Date() }), /500/);
});
