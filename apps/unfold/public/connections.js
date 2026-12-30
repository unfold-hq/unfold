import { escape } from './core/dom.js';
import { icon } from './core/icons.js';
import { checkRow, howItStands } from './core/check-row.js';
import { badge, button, card, cluster, disclosure, dl, note, openRow, rows, statusLine } from './components/index.js';
import { plural, relative } from './core/format.js';
import { administrator } from './core/administrators.js';

const looks = {
  ok: { tone: 'success', glyph: 'check-circle', label: 'Works' },
  problem: { tone: 'danger', glyph: 'x-circle', label: 'Broken' },
  warning: { tone: 'attention', glyph: 'alert', label: 'Check' },
  unknown: { tone: 'neutral', glyph: 'help-circle', label: 'Unknown' },
  info: { tone: 'neutral', glyph: 'circle-dashed', label: 'Not checked' },
};
const stageLooks = {
  ok: { tone: 'success', glyph: 'check-circle', label: 'Done' },
  problem: { tone: 'danger', glyph: 'x-circle', label: 'Fix this' },
  warning: { tone: 'attention', glyph: 'alert', label: 'Check' },
  unknown: { tone: 'neutral', glyph: 'help-circle', label: 'Unknown' },
  pending: { tone: 'neutral', glyph: 'circle', label: 'Not started' },
  unavailable: { tone: 'neutral', glyph: 'circle-slash', label: 'Not available yet' },
};
const trackerNames = { vikunja: 'Vikunja', clickup: 'ClickUp', github: 'GitHub Issues', demo: 'Demo' };
const forgeHooks = { forgejo: 'Forgejo', github: 'GitHub', gitlab: 'GitLab' };
const repoName = repository => `${repository.owner}/${repository.repo}`;
const branchName = repository => repository.baseBranch || 'its default branch';
const list = items => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const noConnection = 'no runtime forge connection acts on the repository';

function readinessCheck(repository) {
  if (repository.readiness === 'ready') return { id: 'ready', title: 'Ready for agents', status: 'ok', text: `Not archived, not a mirror, and ${repoName(repository)} has an AGENTS.md on ${branchName(repository)}.` };
  if (repository.readiness === 'not_ready') return { id: 'ready', title: 'Ready for agents', status: 'problem', text: `Ploeg refuses every task routed here: ${repository.reason || 'it gave no reason'}.`, fix: `Add an AGENTS.md at the root of ${branchName(repository)}, or unarchive the repository. Ploeg checks again on the next task, so no restart is needed.` };
  if (!repository.reason) return { id: 'ready', title: 'Ready for agents', status: 'unknown', text: 'Ploeg has not asked the forge yet.' };
  if (repository.reason.includes(noConnection)) return { id: 'ready', title: 'Ready for agents', status: 'problem', text: `No working connection reaches ${repoName(repository)}, so no agent starts on it.`, fix: 'Repair or connect the account that can reach it. If no agent has to work there, ask the person who installed Unfold to take it out of the configuration.' };
  return { id: 'ready', title: 'Ready for agents', status: 'problem', text: `Ploeg cannot read ${repoName(repository)}, so no agent starts on it: ${repository.reason}.`, fix: 'Check that the forge is up, that its certificate is valid and that Ploeg’s bot can read the repository. Ploeg asks again each time you open this page.' };
}

function reviewsCheck(repository, windowDays, now) {
  if (repository.lastForgeEventAt) return { id: 'reviews', title: 'Reviews reach Ploeg', status: 'ok', text: `The forge last told Ploeg about a pull request ${relative(repository.lastForgeEventAt, now)}.` };
  const forge = forgeHooks[repository.forge] || `${repository.forge.charAt(0).toUpperCase()}${repository.forge.slice(1)}`;
  return { id: 'reviews', title: 'Reviews reach Ploeg', status: 'warning', text: `${forge} sent Ploeg no pull request event in ${windowDays} days. If agents opened pull requests here, the webhook is missing: a request-changes review never sends the work back to the Team.`, fix: `Add a webhook on ${repoName(repository)} to Ploeg’s /webhooks/forge/${repository.forge} for pull request and review events, signed with Ploeg’s forge secret.` };
}

function routedCheck(repository) {
  if (repository.boards.length) return { id: 'boards', title: 'Reached from', status: 'ok', text: `${list(repository.boards)}${repository.label ? `, and the label repo/${repository.label} where a board allows it` : ''}.` };
  return { id: 'boards', title: 'Reached from', status: 'info', text: repository.label ? `No board you can see routes here. A task reaches it only with the label repo/${repository.label} on a board that allows it.` : 'No board you can see routes here.' };
}

function webhookCheck(board) {
  const name = trackerNames[board.tracker] || board.tracker;
  const cases = {
    present: { status: 'ok', text: `${name} tells Ploeg when a task here is assigned to a Team.` },
    undelivered: { status: 'problem', text: `The newest task assigned here did not reach Ploeg through the webhook in ${name}. Ploeg also looks for assigned tasks every ten minutes, so work here starts late.`, fix: `Check that the webhook has Ploeg’s address and that ${name} can reach it. If Ploeg was restarting at that moment, nothing is wrong. This goes away within ten minutes of the next task that does arrive.` },
    missing: { status: 'problem', text: 'Assigning a task to a Team here does nothing: the board has no webhook that tells Ploeg.', fix: 'Ploeg’s tracker wiring registers it every 15 minutes once Ploeg’s bot is shared into the board as an admin. Otherwise add a webhook for task.assignee.created to Ploeg’s /webhooks/tracker/vikunja.' },
    unreadable: { status: 'problem', text: 'Ploeg’s bot cannot read this board, so Ploeg cannot check or register its webhook.', fix: 'Share Ploeg’s bot into the board as an admin.' },
    unresolved: { status: 'problem', text: `No ${name} project has this name, so Ploeg routes nothing from it.`, fix: 'Rename the entry in Ploeg’s routing to match the board, or pin its id.' },
    unchecked: { status: 'info', text: `Ploeg does not check ${name} webhooks yet.` },
  };
  return { id: 'webhook', title: 'Assignments reach Ploeg', ...(cases[board.webhook] || cases.unchecked) };
}

function teamsCheck(board) {
  if (!board.teams.length) return { id: 'teams', title: 'Teams that can be assigned', status: 'info', text: board.team ? `Pinned to ${board.team}, a Team you cannot read.` : 'No Team you can read has a tracker user.' };
  const blocked = board.teams.flatMap(entry => entry.assignees.filter(user => user.shared === false).map(user => ({ team: entry.team, username: user.username })));
  const unknown = board.teams.some(entry => entry.assignees.some(user => user.shared === null));
  const names = board.teams.map(entry => entry.team);
  const pinned = board.team ? ` The board is pinned to ${board.team}: every task here runs as that Team.` : '';
  if (blocked.length) return { id: 'teams', title: 'Teams that can be assigned', status: 'problem', text: `${list(blocked.map(entry => entry.username === entry.team ? entry.username : `${entry.username} (${entry.team})`))} cannot see this board, so a task cannot be assigned to ${blocked.length === 1 ? 'that Team' : 'those Teams'} here.${pinned}`, fix: `Share ${list(blocked.map(entry => entry.username))} into the board. Ploeg’s tracker wiring does this every 15 minutes for every Team user it knows.` };
  if (unknown) return { id: 'teams', title: 'Teams that can be assigned', status: 'unknown', text: `${list(names)}. Ploeg could not read who the board is shared with.${pinned}` };
  return { id: 'teams', title: 'Teams that can be assigned', status: 'ok', text: `${list(names)}.${pinned}` };
}

function routeCheck(board, byKey) {
  const describe = key => { const repository = byKey.get(key); return repository ? repoName(repository) : key; };
  const parts = [];
  if (board.repository) parts.push(`Work goes to ${describe(board.repository)}.`);
  if (board.default) parts.push(`Work without a repo/ label goes to ${describe(board.default)}.`);
  else if (!board.repository && board.allow.length) parts.push('Every task needs a repo/ label.');
  if (board.allow.length) parts.push(`A label may pick ${list(board.allow.map(key => `repo/${key}`))}.`);
  const broken = [board.repository, board.default, ...board.allow].filter(Boolean).filter(key => byKey.get(key)?.readiness === 'not_ready');
  if (broken.length) return { id: 'route', title: 'Where work goes', status: 'problem', text: `${parts.join(' ')} ${list(broken.map(describe))} ${broken.length === 1 ? 'is' : 'are'} not ready, so tasks routed there are refused.`, fix: 'Fix the repository below.' };
  return { id: 'route', title: 'Where work goes', status: parts.length ? 'ok' : 'info', text: parts.join(' ') || 'This board names no repository.' };
}

function sourcesCheck(board) {
  if (!board.sources.length) return { id: 'unfold', title: 'Shown in Unfold', status: 'info', text: 'Unfold does not list this board’s tasks, so its work can only be handed over in the tracker.', fix: 'Add a taskSources entry for the board to hand work over from Tasks.' };
  const wrong = board.sources.filter(source => !source.routed);
  if (wrong.length) return { id: 'unfold', title: 'Shown in Unfold', status: 'warning', text: `${list(wrong.map(source => `${source.name} sends its tasks to ${source.target}`))}, which this board does not route to. Ploeg decides by the board, so the task lands elsewhere.`, fix: 'Make the task source’s Ploeg target match the board’s repository.' };
  return { id: 'unfold', title: 'Shown in Unfold', status: 'ok', text: `In Tasks as ${list(board.sources.map(source => source.name))}.` };
}

/**
 * Every repository and board Ploeg routes to, each with the checks a person reads to know whether work can flow and
 * what to fix: a repository's readiness, whether its forge reports reviews and which boards reach it; a board's
 * webhook, which Teams can be assigned on it, where its work goes and whether Unfold shows it. Problems sort first.
 * @param {object} data A `GET /api/ploeg/connections` response.
 * @param {number} [now]
 * @returns {{ supported: boolean, demo: boolean, checkedAt: string|null, repositories: object[], boards: object[], unrouted: object[], problems: number, warnings: number }}
 */
export function connectionsModel(data, now = Date.now()) {
  const repositories = Array.isArray(data?.repositories) ? data.repositories : [];
  const byKey = new Map(repositories.map(repository => [repository.key, repository]));
  const rank = entry => entry.checks.some(check => check.status === 'problem') ? 0 : entry.checks.some(check => check.status === 'warning' || check.status === 'unknown') ? 1 : 2;
  const sorted = entries => entries.map((entry, index) => ({ entry, index })).sort((a, b) => rank(a.entry) - rank(b.entry) || a.index - b.index).map(item => item.entry);
  const repos = sorted(repositories.map(repository => ({ id: `repo-${repository.key}`, kind: 'repository', title: repoName(repository), subtitle: [repository.baseBranch, repository.forge, repository.label ? `repo/${repository.label}` : ''].filter(Boolean).join(' · '), checks: [readinessCheck(repository), reviewsCheck(repository, data.eventWindowDays || 30, now), routedCheck(repository)] })));
  const boards = sorted((Array.isArray(data?.boards) ? data.boards : []).map((board, index) => ({ id: `board-${index}`, kind: 'board', title: board.name, subtitle: [trackerNames[board.tracker] || board.tracker, board.projectId ? `project ${board.projectId}` : ''].filter(Boolean).join(' · '), checks: [webhookCheck(board), teamsCheck(board), routeCheck(board, byKey), sourcesCheck(board)] })));
  const unrouted = (Array.isArray(data?.unrouted) ? data.unrouted : []).map(source => ({ ...source, check: { id: 'unrouted', title: source.name, status: 'problem', text: `Unfold lists this board and offers to hand its tasks to Ploeg, but Ploeg routes no work from ${trackerNames[source.provider] || source.provider} project ${source.project}. A hand-off assigns the Team and nothing starts.`, fix: 'Add the board to Ploeg’s routing, or set the task source’s executionOwner to interactive.' } }));
  const checks = [...repos, ...boards].flatMap(entry => entry.checks);
  return {
    supported: data?.supported !== false, demo: Boolean(data?.demo), checkedAt: data?.checkedAt ?? null, repositories: repos, boards, unrouted,
    problems: checks.filter(check => check.status === 'problem').length + unrouted.length,
    warnings: checks.filter(check => check.status === 'warning').length,
  };
}

/**
 * One sentence over the whole view: how many things are broken and how many need a look.
 * @param {ReturnType<typeof connectionsModel>} model
 * @returns {string}
 */
export function connectionsHeadline(model) {
  if (!model.supported) return 'This Ploeg does not report its connections yet.';
  if (!model.repositories.length && !model.boards.length) return 'Ploeg routes no boards yet.';
  const what = `${plural(model.boards.length, 'board')} and ${plural(model.repositories.length, 'repository', 'repositories')}`;
  if (!model.problems && !model.warnings) return `Every connection works: ${what}.`;
  const parts = [model.problems ? `${plural(model.problems, 'problem')} to fix` : '', model.warnings ? `${model.warnings} to check` : ''].filter(Boolean);
  return `${parts.join(' and ')} across ${what}.`;
}

const wiringRow = (check, entryId) => checkRow({ id: `${entryId}-${check.id}`, level: 4, title: check.title, look: looks[check.status] || looks.info, text: check.text, next: check.status === 'ok' ? '' : check.fix });

const worst = checks => ['problem', 'warning', 'unknown'].find(status => checks.some(check => check.status === status)) ?? 'ok';

function entryRow(entry) {
  const standing = worst(entry.checks);
  const look = looks[standing];
  return openRow({ id: entry.id, lead: icon(look.glyph), tone: look.tone, title: entry.title, text: entry.subtitle, ...howItStands(look), open: standing === 'problem', body: rows(entry.checks.map(check => wiringRow(check, entry.id)), { ordered: true }) });
}

const wiringCard = (id, title, subtitle, items) => items.length ? card({ id, title, count: items.length, subtitle, flush: true, body: rows(items) }) : '';

/**
 * How Ploeg is wired: the headline, Unfold task sources Ploeg does not route, then every board and every repository as
 * a line that opens on its checks, with the fix under each problem.
 * @param {ReturnType<typeof connectionsModel>} model
 * @param {{ now?: number }} [options]
 * @returns {string}
 */
export function connectionsMarkup(model, { now = Date.now() } = {}) {
  const checked = model.checkedAt ? `Boards checked ${relative(model.checkedAt, now)}; Ploeg checks every hour.` : 'Ploeg has not finished its first board check since it started.';
  const tone = !model.supported ? 'neutral' : model.problems ? 'danger' : model.warnings ? 'attention' : 'success';
  const head = statusLine({ tone, text: connectionsHeadline(model), detail: model.supported ? checked : '' });
  if (!model.supported) return `${head}${note({ html: 'The Ploeg release Unfold runs against does not report how each board and repository is wired; a later one does (Ploeg ADR-0129). Until then, the wiring shows only in Ploeg’s logs and its <code>/readyz</code>.' })}`;
  return [
    head,
    wiringCard('connections-unrouted', 'In Unfold, not routed by Ploeg', 'Task sources that hand work to Ploeg on a board Ploeg ignores.', model.unrouted.map(source => wiringRow(source.check, `unrouted-${source.id}`))),
    wiringCard('connections-boards', 'Boards', 'Where tasks are handed to a Team. Set by the installation.', model.boards.map(entryRow)),
    wiringCard('connections-repositories', 'Repositories', 'Where agents open pull requests. Set by the installation.', model.repositories.map(entryRow)),
  ].join('');
}

/**
 * A Team's spend cap as Ploeg reports it, in US dollars per UTC period, as the Budget line states it.
 * @param {{ usd: number, period: string }} cap
 * @returns {string}
 */
export function capWording(cap) {
  return `USD ${Number.isInteger(cap.usd) ? cap.usd : cap.usd.toFixed(2)} a ${cap.period}`;
}

function confirmCaps(budget) {
  const open = budget.filter(entry => entry.spendCap && !entry.confirmed);
  if (!open.length) return '';
  return `<p class="meta">Ploeg starts no Run that would take the Team’s spend this period (UTC) over its cap. Confirming records your name and the time.</p>${cluster(open.map(entry => button({ label: `Confirm ${capWording(entry.spendCap)} for ${entry.team}`, size: 'sm', icon: 'check', action: 'connections-confirm-cap', data: { team: entry.team, usd: String(entry.spendCap.usd), period: entry.spendCap.period } })))}`;
}

/**
 * The buttons and disclosures of one checklist line.
 * @param {object} line A line of a `GET /api/onboarding` response.
 * @param {object[]} [values] Its `installValues`.
 * @param {object[]} [budget] Its `budget`.
 * @returns {string}
 */
export function lineActions(line, values = [], budget = []) {
  const actions = [line.action, ...(Array.isArray(line.actions) ? line.actions : [])].filter(Boolean);
  return actions.map(action => oneAction(action, line, values, budget)).join('');
}

function oneAction(action, line, values, budget) {
  if (action.kind === 'confirm-cap') return confirmCaps(budget);
  if (action.kind === 'prepare') return button({ label: action.label, size: 'sm', icon: 'check', variant: 'primary', action: 'connections-prepare', data: action.data || {} });
  if (action.kind === 'cancel-prepare') return button({ label: action.label, size: 'sm', icon: 'stop', action: 'connections-cancel-prepare', data: action.data || {} });
  if (action.kind === 'link') return button({ label: action.label, href: action.href, size: 'sm', icon: 'arrow', external: Boolean(action.external) });
  if (action.kind === 'refresh') return button({ label: action.label, size: 'sm', icon: 'refresh', action: 'connections-refresh' });
  if (action.kind === 'config-entry' && line.configEntry) return disclosure({ summary: action.label, plain: true, body: `<p>${escape(line.configEntry)}</p><p class="meta">The configuration wins over anything added on this page later, and Unfold never rewrites it.</p>` });
  if (action.kind === 'install-values' && values.length) return disclosure({ summary: action.label, plain: true, body: `<p class="meta">Hand these to the person who installed Unfold and Ploeg. They set them once.</p>${dl(values.map(entry => [entry.prerequisite, `<code>${escape(entry.value)}</code><p class="meta">Read from Ploeg: ${escape(entry.read)}</p>`]), { rows: true })}` });
  return '';
}

function stageRow(line, values, nested = false, budget = []) {
  const marks = [
    line.configured ? 'Set by the installation' : '',
    line.reason && line.status === 'problem' && line.install && line.reason !== 'check_failed' ? badge({ tone: 'danger', label: 'Not opted in', size: 'sm' }) : '',
  ];
  const open = line.status !== 'ok';
  const extra = [
    line.install && open ? `<p class="meta">Install value: <code>${escape(line.install)}</code></p>` : '',
    line.waitsFor ? `<p class="meta">Waits for ${escape(line.waitsFor.record)}${line.waitsFor.release ? ` (Ploeg ${escape(line.waitsFor.release)})` : ''}.</p>` : '',
    lineActions(line, values, budget),
    line.checks?.length ? rows(line.checks.map(check => stageRow(check, values, true, budget)), { ordered: true, label: line.title }) : '',
  ].join('');
  return checkRow({ id: `checklist-${line.id}`, title: line.title, look: stageLooks[line.status] || stageLooks.pending, level: nested ? 4 : 3, lead: nested ? undefined : `<span class="num">${escape(line.stage)}</span>`, marks, text: line.text, next: open ? line.fix : '', extra });
}

/**
 * One sentence over the checklist: how many stages are done and which one is next.
 * @param {{ stages: object[] }} checklist A `GET /api/onboarding` response.
 * @returns {string}
 */
export function checklistHeadline(checklist) {
  const stages = Array.isArray(checklist?.stages) ? checklist.stages : [];
  const done = stages.filter(line => line.status === 'ok').length;
  const next = stages.find(line => line.status === 'problem') || stages.find(line => line.status !== 'ok');
  if (!next) return `All ${stages.length} stages are done.`;
  return `${done} of ${stages.length} stages done. Next: ${next.title}.`;
}

/**
 * The onboarding checklist (ADR-0059): one line per stage from sign-in to the first pull request, each with its
 * state, what failed and the action that fixes it. Someone who does not manage the Tenant reads the same lines with
 * "Ask an administrator" in place of the actions.
 * @param {object} checklist A `GET /api/onboarding` response.
 * @returns {string}
 */
export function checklistMarkup(checklist) {
  const stages = Array.isArray(checklist?.stages) ? checklist.stages : [];
  if (!stages.length) return '';
  const values = Array.isArray(checklist.installValues) ? checklist.installValues : [];
  const budget = Array.isArray(checklist.budget) ? checklist.budget : [];
  const intro = checklist.manage ? 'From signing in to the first agent pull request. Each line is checked against Ploeg, not against what was submitted.' : `You can read these lines. Ask ${administrator()} to connect what is missing.`;
  return card({ id: 'checklist', title: 'Onboarding checklist', subtitle: `${checklistHeadline(checklist)} ${intro}`, flush: true, body: rows(stages.map(line => stageRow(line, values, false, budget)), { ordered: true }) });
}
