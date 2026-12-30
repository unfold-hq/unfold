import test from 'node:test';
import assert from 'node:assert/strict';
import { projectBody, projectDetail, projectFacts, projectFailure, projectFileError, projectForm, projectList, projectProblems, projectTeams, projectValues, targetFacts } from '../public/core/projects.js';
import { chosenProject, chosenWhere, requestFor, startBody, startWorkFacts, startWorkMarkup } from '../public/core/start-work.js';
import { actionPhrase } from '../public/controls/action-phrases.js';

const repositories = [{ key: 'orders', owner: 'example', repo: 'order-service', readiness: 'ready' }, { key: 'shop', owner: 'example', repo: 'webshop', readiness: 'blocked' }];
const file = fields => ({ id: 'pf-0123456789ab', name: 'terms.md', bytes: 1200, addedBy: 'Sam', addedAt: '2026-12-24T10:00:00Z', ...fields });
const project = fields => ({ id: 'cp-0123456789ab', tenant: 'default', slug: 'payments', name: 'Payments', isDefault: false, goal: '', brief: '', targets: [], team: '', budgetUsd: null, files: [], createdAt: '2026-12-24T10:00:00Z', createdBy: 'Sam', updatedAt: '2026-12-24T11:00:00Z', updatedBy: 'Alex', ...fields });
const detail = (fields, rest) => ({ project: project(fields), mayEdit: true, gives: '', work: [], started: 0, workError: '', ...rest });
const work = { id: '109', title: 'Refund once', state: 'awaiting_review', team: 'delivery', repository: 'example/order-service', pullRequestUrl: 'https://git.example.test/pulls/4', startedAt: '2026-12-24T11:00:00Z', startedBy: 'Sam', list: '' };
const hostile = '"><img src=x onerror=alert(1)>';

test('a repository reads as owner and name, and says why nothing can start there', () => {
  assert.deepEqual(targetFacts('orders', repositories), { name: 'example/order-service', ready: true, reason: '' });
  assert.deepEqual(targetFacts('shop', repositories), { name: 'example/webshop', ready: false, reason: 'Not ready in Ploeg' });
  assert.deepEqual(targetFacts('gone', repositories), { name: 'gone', ready: null, reason: 'Ploeg does not list it' });
  assert.equal(targetFacts('gone', null).reason, '', 'an unread list is not a missing repository');
});

test('a row says what the project sets and leaves out what it does not', () => {
  assert.deepEqual(projectFacts(project(), repositories), ['Any repository']);
  const [target, team, budget, files] = projectFacts(project({ targets: ['orders'], team: 'delivery', budgetUsd: 5, files: [file()] }), repositories);
  assert.deepEqual([target, team, files], ['example/order-service', 'Team delivery', '1 file']);
  assert.match(budget, /^at most .*5[.,]00 for one attempt$/);
  assert.equal(projectFacts(project({ targets: ['orders', 'shop'] }), repositories)[0], '2 repositories');
});

test('a row says when agents cannot work in the project yet, and only when Ploeg says so', () => {
  const ready = [{ key: 'orders', owner: 'example', repo: 'order-service', readiness: 'ready' }, { key: 'shop', owner: 'example', repo: 'webshop', readiness: 'not_ready' }, { key: 'docs', owner: 'example', repo: 'docs', readiness: 'unknown' }];
  const said = (targets, known = ready) => /class="badge[^>]*>([\s\S]*?)<\/a>/.exec(projectList({ tenants: [{ tenant: 'default', mayEdit: true, projects: [project({ targets })] }], repositories: known }))?.[1].replace(/<[^>]*>/g, '') ?? '';
  assert.equal(said(['shop']), 'Not ready for agents yet');
  assert.equal(said(['orders', 'shop', 'docs']), '1 of 3 repositories not ready yet');
  for (const quiet of [['orders'], ['docs'], ['gone'], []]) assert.equal(said(quiet), '', String(quiet));
  assert.equal(said(['shop'], null), '', 'an unread list warns nobody');
});

test('the list explains itself while it is empty, and offers a new project only to who may make one', () => {
  assert.match(projectList({ tenants: [{ tenant: 'default', mayEdit: true, projects: [] }] }), /Make your first project[\s\S]*href="#projects\/new"/);
  const viewer = projectList({ tenants: [{ tenant: 'default', mayEdit: false, projects: [] }] });
  assert.doesNotMatch(viewer, /#projects\/new/);
  assert.match(viewer, /An operator or administrator makes the first one/);
  assert.match(projectList({ tenants: null, error: 'Unfold did not answer.' }), /Unfold did not answer\.[\s\S]*projects-reload/);
  const two = projectList({ tenants: [{ tenant: 'north', mayEdit: true, projects: [project()] }, { tenant: 'south', mayEdit: true, projects: [project({ name: 'Shop' })] }] });
  assert.match(two, /north[\s\S]*Payments[\s\S]*south[\s\S]*Shop/);
  const own = projectList({ tenants: [{ tenant: 'default', mayEdit: true, projects: [project({ name: 'Own work', goal: '', isDefault: true }), project()] }] });
  assert.match(own, /Payments[\s\S]*Own work[\s\S]*Work that belongs to no other project\./, 'the projects people made come first');
});

test('versions of one task name their agent in the work of the project', () => {
  const html = projectDetail({ detail: detail({}, { started: 2, work: [{ ...work, agent: '', versionOf: '' }, { ...work, id: '110', agent: 'claude-code', versionOf: '109' }] }) });
  const [own, version] = html.split('class="project-work-row"').slice(1);
  assert.doesNotMatch(own, /Claude Code/);
  assert.match(version, /href="#work\/110"[\s\S]*Claude Code/);
});

test('the page shows the exact text agents read, and asks for a brief while there is none', () => {
  const written = projectDetail({ detail: detail({ brief: 'Amounts are **whole cents**.' }, { gives: '## Project: Payments\n\nAmounts are **whole cents**.' }) });
  assert.match(written, /<strong>whole cents<\/strong>/);
  assert.match(written, /## Project: Payments/);
  assert.match(projectDetail({ detail: detail({}) }), /Write the brief/);
  assert.doesNotMatch(projectDetail({ detail: detail({}, { mayEdit: false }) }), /data-action="project-(?:edit|remove|file-remove)"|type="file"/);
  assert.doesNotMatch(projectDetail({ detail: detail({ isDefault: true, name: 'Own work' }) }), /project-remove/, 'Own work cannot be removed');
});

test('the form offers a proof for each kind of work, keeps what was chosen, and saves none while the choice is off', () => {
  const delivery = { proof: { behaviour: 'tests', looks: 'none', bug: 'tests', other: 'film' }, choices: true };
  const off = projectValues(project({ delivery: null }));
  assert.equal(projectBody(off, project()).delivery, null);
  assert.doesNotMatch(projectForm({ values: off, project: project() }), /name="delivery" checked/);
  const on = projectValues(project({ delivery }));
  assert.deepEqual(projectBody(on, project()).delivery, delivery);
  const form = projectForm({ values: on, project: project() });
  assert.match(form, /name="delivery" checked/);
  assert.match(form, /name="proof-looks">[\s\S]*?<option value="none" selected>/);
  assert.match(form, /name="proof-bug">[\s\S]*?selected>A test that failed before the fix</);
  const page = projectDetail({ detail: detail({ delivery }, { gives: '## Project: Payments' }) });
  assert.match(page, /Proof in a pull request[\s\S]*Only looks or wording<\/dt><dd>Only the description/);
});

test('a project whose Lists still start agents says what comes off first instead of offering a removal Unfold refuses', () => {
  const links = { repositories: [], lists: [{ id: 'l1', name: 'Webshop', state: 'works' }], waiting: [], team: 'web', manage: true };
  const administrator = projectDetail({ detail: detail({}), links });
  assert.match(administrator, /take Webshop off first/);
  assert.doesNotMatch(administrator, /data-action="project-remove"/);
  assert.match(projectDetail({ detail: detail({}), links: { ...links, manage: false } }), /ask an administrator to take Webshop off first/);
  assert.match(projectDetail({ detail: detail({}), links: { ...links, lists: [{ id: 'l1', name: 'Webshop', state: 'waiting' }] } }), /data-action="project-remove"/, 'a List that starts nobody yet holds nothing');
});

test('work links to its page and pull request, says where it came from, and work of other Teams is only counted', () => {
  const some = projectDetail({ detail: detail({}, { work: [work], started: 3 }) });
  assert.match(some, /href="#work\/109"[\s\S]*Refund once[\s\S]*https:\/\/git\.example\.test\/pulls\/4/);
  assert.match(some, /Started [\s\S]* by Sam/);
  assert.match(some, /2 more Work Items belong to this project/);
  assert.match(projectDetail({ detail: detail({}, { work: [{ ...work, startedBy: '', list: 'Sprint 12' }], started: 1 }) }), /From Sprint 12, /);
  assert.doesNotMatch(some, /example\/order-service/, 'one repository needs no name on every row');
  assert.match(projectDetail({ detail: detail({ targets: ['orders', 'shop'] }, { work: [work], started: 1 }) }), /Refund once[\s\S]*example\/order-service/);
  assert.match(projectDetail({ detail: detail({}, { started: 2 }) }), /The work of this project is done by Teams you are not in/);
  assert.match(projectDetail({ detail: detail({}, { started: 1, workError: 'Ploeg could not be read.' }) }), /Ploeg could not be read\./);
  assert.doesNotMatch(projectDetail({ detail: detail({}, { work: [{ ...work, pullRequestUrl: 'javascript:alert(1)' }], started: 1 }) }), /javascript:/);
});

test('work that waits for a person stands above the newest, and the page says when nothing that waits is missing', () => {
  const page = projectDetail({ detail: detail({}, { work: [{ ...work, state: 'awaiting_review', title: 'Old and waiting' }, { ...work, id: '110', state: 'done', title: 'New and done' }], started: 40, waitingShown: true }) });
  assert.match(page, /Waits for a person[\s\S]*Old and waiting[\s\S]*Newest[\s\S]*New and done/);
  assert.match(page, /38 more Work Items belong to this project: older work that waits for nobody, or work of Teams you are not in\./);
  const alone = projectDetail({ detail: detail({}, { work: [{ ...work, state: 'done' }], started: 40, waitingShown: false }) });
  assert.doesNotMatch(alone, /Waits for a person|Newest|waits for nobody/);
});

test('text people wrote never becomes markup', () => {
  const fields = { name: hostile, goal: hostile, brief: hostile, team: hostile, targets: [hostile], files: [file({ name: hostile, addedBy: hostile })], updatedBy: hostile };
  const pages = [
    projectList({ tenants: [{ tenant: 'default', mayEdit: true, projects: [project(fields)] }], }),
    projectDetail({ detail: detail(fields, { gives: hostile, work: [{ ...work, title: hostile, startedBy: hostile }, { ...work, list: hostile }], started: 2 }) }),
    projectForm({ values: projectValues(project(fields)), project: project(fields), teams: ['delivery'] }),
    projectFailure({ code: 'project_name_taken', message: hostile }),
  ];
  for (const page of pages) assert.doesNotMatch(page, /<img/);
});

test('the form refuses a missing name and a budget it cannot read, and an empty budget sets none', () => {
  const values = fields => ({ ...projectValues(project()), ...fields });
  assert.deepEqual(projectProblems(values({})), {});
  assert.ok(projectProblems(values({ name: '  ' }))['project-name']);
  for (const budget of ['nothing', '0', '-1', '10001']) assert.ok(projectProblems(values({ budget }))['project-budget'], budget);
  assert.equal(projectBody(values({ budget: '2,50' }), project()).budgetUsd, 2.5);
  assert.equal(projectBody(values({ budget: '' }), project()).budgetUsd, null);
});

test('an edit is saved with the version that was read, and leaves the repositories alone', () => {
  const read = project({ goal: 'Pay once', targets: ['orders'], team: 'delivery', budgetUsd: 5 });
  const body = projectBody(projectValues(read), read);
  assert.deepEqual(body, { name: 'Payments', goal: 'Pay once', brief: '', team: 'delivery', agent: '', versions: [], budgetUsd: 5, delivery: null, updatedAt: read.updatedAt });
  assert.match(projectFailure({ code: 'project_changed', message: 'Alex changed it.' }), /Load their version/);
  assert.doesNotMatch(projectFailure({ code: 'project_name_taken', message: 'Taken.' }), /Load their version/);
});

test('the form keeps a Team that Ploeg no longer lists', () => {
  assert.match(projectTeams({ values: projectValues(project({ team: 'former' })), teams: ['delivery'] }), /value="delivery"[\s\S]*value="former" selected/);
  assert.match(projectTeams({ values: projectValues(project({ team: 'former' })) }), /value="former" selected/, 'also before Ploeg answered');
});

test('the form offers an agent only where the Team does, and keeps the one the project has while the Teams are read', () => {
  const agents = { delivery: { own: ['OpenHands'], choices: [{ key: 'acp/opencode', name: 'OpenCode', keeps: [] }] } };
  const shown = (fields, read = { teams: ['delivery', 'research'], agents }) => projectTeams({ values: projectValues(project(fields)), ...read });
  assert.match(shown({ team: 'delivery', agent: 'acp/opencode' }), /The Team’s own: OpenHands[\s\S]*value="acp\/opencode" selected>OpenCode/);
  assert.doesNotMatch(shown({ team: 'research', agent: 'acp/opencode' }), /name="agent"/);
  assert.match(shown({ team: 'delivery', agent: 'acp/opencode' }, {}), /type="hidden" name="agent" value="acp\/opencode"/);
  assert.equal(projectBody(projectValues(project({ agent: 'acp/opencode' })), project()).agent, 'acp/opencode');
});

test('a project ticks every agent that builds its tasks, and says what that costs', () => {
  const agents = { delivery: { own: ['OpenHands'], choices: [{ key: 'acp/opencode', name: 'OpenCode', keeps: [] }, { key: 'claude-code', name: 'Claude Code', keeps: [] }], most: 3 } };
  const both = project({ team: 'delivery', agent: '', versions: ['claude-code'], budgetUsd: 4 });
  const shown = projectTeams({ values: projectValues(both), teams: ['delivery'], agents });
  assert.equal(shown.match(/type="checkbox"[^>]* checked/g).length, 2);
  assert.match(shown, /2 harnesses build this[^<]*at most 2 × US\$\s4,00 = US\$\s8,00[^<]*every task of this project, also from its Lists\./);
  assert.deepEqual([...projectTeams({ values: projectValues(both) }).matchAll(/type="hidden" name="agent" value="([^"]*)"/g)].map(match => match[1]), ['', 'claude-code'], 'nothing is lost while the Teams are read');
  const body = projectBody(projectValues(both), both);
  assert.deepEqual([body.agent, body.versions], ['', ['claude-code']]);
});

test('an empty or too large file is refused before it is sent', () => {
  assert.match(projectFileError({ name: 'a.md', size: 0 }), /a\.md: The file is empty/);
  assert.match(projectFileError({ name: 'a.md', size: 6 * 1024 * 1024 }), /larger than 5 MiB/);
  assert.equal(projectFileError({ name: 'a.md', size: 12 }), '');
});

const start = { id: 'cp-0123456789ab', name: 'Payments', gives: '## Project: Payments\n\nWhole cents.', team: 'research', targets: ['shop'], budgetUsd: 2.5, files: [{ name: 'terms.md', bytes: 12 }], revision: '0123456789abcdef' };
const options = {
  demo: false, message: '', projects: [start],
  teams: [{ id: 'delivery', roles: ['implementer'], spendCap: null }, { id: 'research', roles: [], spendCap: null }],
  targets: [{ key: 'orders', repository: 'example/order-service', baseBranch: 'main' }, { key: 'shop', repository: 'example/webshop', baseBranch: 'main' }],
};
const draft = fields => ({ brief: 'Refund once.', title: 'Refund once', titled: false, team: '', target: '', project: '', files: [], request: null, ...fields });

test('a project fills in its Team and leaves only its own repositories, and the person can still choose another Team', () => {
  const chosen = draft({ project: start.id });
  assert.deepEqual(chosenWhere(options, chosen, { team: 'delivery', target: 'orders' }), { team: 'research', target: 'shop' });
  assert.equal(chosenWhere(options, draft({ project: start.id, team: 'delivery' })).team, 'delivery');
  assert.deepEqual(chosenWhere(options, draft(), { team: 'delivery', target: 'orders' }), { team: 'delivery', target: 'orders' });
  assert.equal(chosenProject(options, draft({ project: 'cp-ffffffffffff' })), null, 'a removed project is no project');
});

test('until a person chooses, work starts from the only project there is', () => {
  const untouched = draft({ project: null });
  assert.equal(chosenProject(options, untouched), start);
  assert.equal(chosenProject({ ...options, projects: [start, { ...start, id: 'cp-000000000002' }] }, untouched), null, 'which of two is theirs to say');
  assert.equal(chosenProject({ ...options, projects: [] }, untouched), null);
  assert.equal(chosenProject(options, draft({ project: '' })), null, 'no project is a choice too');
});

test('before the start the sheet shows what the project adds, word for word, with its files and budget', () => {
  const html = startWorkFacts({ options, draft: draft({ project: start.id }) });
  assert.match(html, /What Payments says, after your text/);
  assert.match(html, /From Payments: terms\.md/);
  assert.match(html, /## Project: Payments\n\nWhole cents\./);
  assert.match(html, /At most .*2[.,]50 for one attempt, as Payments sets it/);
  assert.match(html, /A Run that starts sooner works without them/, 'project files follow the start like the person’s own');
  assert.doesNotMatch(html, /example\/order-service/, 'a repository outside the project is offered');
  assert.doesNotMatch(startWorkFacts({ options, draft: draft() }), /Payments/);
});

test('a project without a ready repository says so, with a way to its page', () => {
  assert.match(startWorkFacts({ options: { ...options, projects: [{ ...start, targets: [] }] }, draft: draft({ project: start.id }) }), /No repository of Payments is ready for agents yet\.[\s\S]*#projects\/cp-0123456789ab/);
});

test('the start names the project version the person saw, and a changed project is another request', () => {
  const where = { team: 'research', target: 'shop' };
  const body = startBody(draft({ project: start.id }), where, start);
  assert.deepEqual(body, { ...where, title: 'Refund once', brief: 'Refund once.', project: start.id, projectRevision: start.revision });
  assert.equal('project' in startBody(draft(), where, null), false);
  let made = 0;
  const make = () => `unfold-start-${++made}`;
  const first = requestFor(null, body, make);
  assert.equal(requestFor(first, { ...body }, make).id, first.id);
  assert.notEqual(requestFor(first, { ...body, projectRevision: 'fedcba9876543210' }, make).id, first.id);
});

test('the sheet offers every project, and a way to make one while there is none', () => {
  assert.match(startWorkMarkup({ options, draft: draft({ project: start.id }) }), /id="start-work-project-choice"[\s\S]*value="cp-0123456789ab" selected/);
  assert.match(startWorkMarkup({ options: { ...options, projects: [] }, draft: draft() }), /You have no project yet[\s\S]*#projects\/new/);
});

test('changes to projects read as such in the action log', () => {
  for (const operation of ['POST /api/client-projects', 'PATCH /api/client-projects/:id', 'DELETE /api/client-projects/:id', 'POST /api/client-projects/:id/files', 'DELETE /api/client-projects/:id/files/:id', 'POST /api/client-projects/setup', 'POST /api/client-projects/:id/repositories', 'POST /api/client-projects/:id/lists']) assert.match(actionPhrase(operation), /project/, operation);
  assert.equal(actionPhrase('POST /api/client-projects/:id/guide'), 'let an agent write the guide of a repository');
});

test('a project says who hears that its work waits, and warns when nobody does', () => {
  const page = audience => projectDetail({ detail: detail({}, { work: [work], started: 1, audience }) });
  const told = page({ you: true, others: ['Sam <b>'], untold: [], possible: true });
  assert.match(told, /Unfold tells you and Sam &lt;b&gt; when work here waits for a person\. <a href="#settings\/notifications">Change what you hear<\/a>/);
  const partly = page({ you: false, others: ['Sam'], untold: ['needs_you', 'review'], possible: true });
  assert.match(partly, /tells Sam when work here waits for a person, but nobody when an agent stops or a pull request is ready for review\. <a [^>]+>Tell me too</);
  const nobody = page({ you: false, others: [], untold: ['question', 'needs_you', 'review'], possible: true });
  assert.match(nobody, /Nobody is told when work here waits/);
  assert.match(nobody, /on your phone or in your browser/);
  assert.match(page({ you: false, others: [], untold: ['question', 'needs_you', 'review'], possible: false }), /no way to send a notice yet/);
  assert.doesNotMatch(page(null), /is told|Unfold tells/);
});
