import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, safeUrl } from '../core/dom.js';
import { dateTime, money, plural, relativeWords } from '../core/format.js';
import { icon } from '../core/icons.js';
import { checkRow } from '../core/check-row.js';
import { refreshCounts } from '../core/counts.js';
import { button, card, chip, cluster, dl, row, rows } from '../components/index.js';
import { administratorSourcesText, repoName, providerName, providerLabels } from '../core/lookup.js';
import { failureCallout, failureOf } from '../core/failure.js';
import { administers, notReadYet, renderSettings } from './settings-page.js';

const looks = {
  ok: { tone: 'success', glyph: 'check-circle' },
  setup: { tone: 'attention', glyph: 'alert' },
  failing: { tone: 'danger', glyph: 'x-circle' },
  info: { tone: 'neutral', glyph: 'circle-dashed' },
  listed: { tone: 'neutral', glyph: 'check' },
  unknown: { tone: 'neutral', glyph: 'help-circle' },
};
const toDo = ['setup', 'failing', 'unknown'];
const dashboardNames = { spend: 'Spend, budgets and savings', reliability: 'Latency and reliability', finops: 'FinOps' };

let loading = false;
let failure = null;

const code = text => `<code>${escape(text)}</code>`;
const refreshAction = label => button({ label, icon: 'refresh', size: 'sm', action: 'environment-refresh' });
const askAdmin = 'Ask an administrator to set this up.';

function ploegCheck() {
  const refresh = refreshAction('Check again');
  const manage = administers() ? button({ label: 'Open Ploegs', href: '#settings/ploegs', size: 'sm' }) : '';
  const cases = {
    demo: { status: 'info', label: 'Demo data', detail: 'Ploeg answers with illustrative Work Items and Runs. Nothing is dispatched and no model is called.' },
    connected: { status: 'ok', label: 'Connected', detail: 'Ploeg answered the last check. Now, Work, Runs and Activity read from it.' },
    partial: { status: 'setup', label: 'Partly unavailable', detail: 'Some of Ploeg’s data could not be read in the last check. Pages show what did load.', next: administers() ? 'Check Ploeg’s logs and the connection from Unfold, then check again.' : 'Try again in a minute. If it stays like this, tell an administrator.', action: refresh },
    unavailable: { status: 'failing', label: 'Unreachable', detail: 'Ploeg did not answer. Nothing new was started, and pages show the last data they read.', next: administers() ? 'Check that it runs and that its address is right.' : 'Tell an administrator; nothing is lost while Ploeg is away.', action: cluster([refresh, manage]) },
    credential: { status: 'failing', label: 'Credential refused', detail: 'Ploeg runs, but Unfold has no credential that it accepts. Runs that Ploeg started go on; Unfold cannot read or start work.', next: administers() ? 'Give Unfold and Ploeg the same token.' : askAdmin, action: cluster([refresh, manage]) },
    unconfigured: { status: 'setup', label: 'None connected', detail: 'Ploeg runs the agents. Without one, Now, Work and Runs stay empty.', next: administers() ? 'Connect one.' : askAdmin, action: manage },
    'no-access': { status: 'setup', label: 'No Teams for you', detail: 'Ploeg is connected, but your account may not read any of its Teams.', next: administers() ? 'Choose there which Teams everybody may use.' : 'Ask an administrator to give your account access to a Team.', action: manage },
  };
  const all = state.health?.ploeg?.connected ?? [];
  const away = all.filter(ploeg => ploeg.state !== 'working');
  const total = all.length, unusable = away.length;
  if (unusable && unusable < total && ['connected', 'without'].includes(state.ploegStatus)) return { id: 'ploeg', title: 'Ploeg connection', status: 'setup', label: `${unusable} of ${total} cannot be used`, detail: `Unfold leaves out the work of ${escape(away.map(({ name }) => name).join(', '))} until it can read it again. The rest goes on.`, action: manage || refresh };
  return { id: 'ploeg', title: 'Ploeg connection', ...(cases[state.ploegStatus] || { status: 'info', label: 'Checking…', detail: 'Unfold has not heard from Ploeg yet.', action: refresh }) };
}

function gatewayCheck() {
  if (state.bootstrap.mode === 'demo') return { id: 'gateway', title: 'Model gateway', status: 'info', label: 'Not used', detail: 'The demo calls no model and spends nothing.' };
  if (!state.health && failure) return { id: 'gateway', title: 'Model gateway', status: 'unknown', label: 'Unknown', detail: 'Unfold could not read its health, so the gateway state is unknown.', action: refreshAction('Check again') };
  if (!state.health) return { id: 'gateway', title: 'Model gateway', status: 'info', label: 'Checking…', detail: 'Reading the workbench health.' };
  if (state.health.litellm) {
    const host = state.bootstrap.gateway || state.health.gateway;
    return { id: 'gateway', title: 'Model gateway', status: 'ok', label: 'Configured', detail: `${host ? `LiteLLM at ${escape(host)}. ` : 'LiteLLM is configured. '}The gateway decides which provider and region serve a model.` };
  }
  return { id: 'gateway', title: 'Model gateway', status: 'failing', label: 'Not configured', detail: 'Unfold cannot reach a model for its own questions, and cannot see whether the agents can.', next: administers() ? `Set ${code('LITELLM_BASE_URL')} and ${code('LITELLM_MASTER_KEY')} in the server environment, then restart Unfold.` : askAdmin };
}

function sourcesCheck() {
  const sources = state.bootstrap.taskSources || [];
  const how = button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' });
  const hidden = state.bootstrap.administratorTaskSources;
  if (!sources.length && hidden) return { id: 'sources', title: 'Task connections', status: 'listed', label: plural(hidden, 'connection'), detail: administratorSourcesText(hidden), action: how };
  if (!sources.length) return { id: 'sources', title: 'Task connections', status: 'setup', label: 'None yet', detail: 'Tasks stays empty until a tracker project is connected.', next: administers() ? `Add a ${code('taskSources')} entry for each tracker project. ${code('docs/operations/task-connections.md')} has examples for every tracker.` : askAdmin, action: how };
  const list = sources.map(source => `${escape(source.name)} (${escape(providerName(source.provider))} to ${escape(repoName(source.repositoryId))})`).join(' · ');
  const unlinked = sources.filter(source => source.needsLink && state.links && !state.links.some(link => link.provider === source.needsLink && link.linked));
  if (unlinked.length) return { id: 'sources', title: 'Task connections', status: 'setup', label: 'Needs your link', detail: `${list}.`, next: `${unlinked.map(source => escape(source.name)).join(', ')} ${unlinked.length === 1 ? 'reads' : 'read'} tasks with your own ${escape(providerLabels[unlinked[0].needsLink] || unlinked[0].needsLink)} account. Link it once.`, action: button({ label: 'Link it', href: `#settings/accounts/${encodeURIComponent(unlinked[0].needsLink)}`, size: 'sm' }) };
  return { id: 'sources', title: 'Task connections', status: 'ok', label: plural(sources.length, 'connection'), detail: `${list}.`, action: button({ label: 'Check the wiring', href: '#settings/connections', size: 'sm' }) };
}

/**
 * The health check of the backups of Unfold's own database, or null for somebody who is told nothing about them.
 * @param {{ state: 'off' | 'none' | 'made' | 'failed' | 'late', last: string | null } | undefined} backup
 */
export function backupsCheck(backup) {
  if (!backup) return null;
  const newest = backup.last ? `The newest one was made ${relativeWords(backup.last)}.` : 'There is none yet.';
  const cases = {
    off: { status: 'setup', label: 'None', detail: 'If the data volume of Unfold is lost, so is everything people did in Unfold.', next: `Give Unfold a bucket in ${code('backup.url')}, or make sure your platform copies its volume.` },
    none: { status: 'info', label: 'Not made yet', detail: 'Unfold makes the first one within minutes after it starts.' },
    made: { status: 'ok', label: 'Backed up', detail: newest },
    failed: { status: 'setup', label: 'The last try failed', detail: newest, next: 'Administration says why. Unfold tries again every half hour.' },
    late: { status: 'failing', label: 'No recent backup', detail: newest, next: 'Administration says why.' },
  };
  return { id: 'backups', title: 'Backups of Unfold', ...cases[backup.state], action: button({ label: 'Open Administration', href: '#settings/admin', size: 'sm' }) };
}

function dashboardLinks() {
  const o = state.bootstrap.observability;
  const grafana = safeUrl(o?.grafanaUrl || '');
  if (!grafana) return [];
  const root = grafana.replace(/\/$/, '');
  const boards = Object.entries(o.dashboards || {}).map(([key, uid]) => [dashboardNames[key] || key, `${root}/d/${encodeURIComponent(uid)}`]);
  return boards.length ? boards : [['Grafana', root]];
}

function dashboardsCheck() {
  const links = dashboardLinks();
  if (!links.length) return { id: 'dashboards', title: 'Dashboards', status: 'info', label: 'Optional', detail: 'Grafana dashboards for spend and reliability can be linked here.', next: administers() ? `Set ${code('observability.grafanaUrl')} and ${code('observability.dashboards')} in the server configuration.` : '' };
  return { id: 'dashboards', title: 'Dashboards', status: 'ok', label: plural(links.length, 'dashboard'), detail: 'Open them in Grafana.', links };
}

function healthRow(check) {
  const look = looks[check.status];
  const links = check.links ? cluster(check.links.map(([label, href]) => button({ label, href, external: true, size: 'sm' }))) : '';
  return checkRow({ id: `health-${check.id}`, title: check.title, look: { ...look, label: check.label }, textHtml: check.detail, nextHtml: check.next, controls: check.action, extra: links });
}

function healthCard() {
  if (loading && !state.health) return notReadYet({});
  const checks = [ploegCheck(), gatewayCheck(), sourcesCheck(), backupsCheck(state.health?.backup), dashboardsCheck()].filter(check => check !== null);
  const open = checks.filter(check => toDo.includes(check.status)).length;
  const subtitle = open ? `${plural(open, 'check')} ${open === 1 ? 'needs' : 'need'} attention.` : 'Everything this workbench needs is in place.';
  return card({ id: 'health', title: 'Health checks', subtitle, flush: true, body: rows(checks.map(healthRow), { ordered: true }) });
}

function moment(value, title) {
  const when = dateTime(value);
  if (!when) return null;
  return `<time class="num" datetime="${escape(value)}" title="${escape(title)}">${escape(when)}</time> <span class="muted">(${escape(relativeWords(value))})</span>`;
}

/**
 * The version of the Ploeg that runs, and the one this Unfold was tested with when that is another; null when Ploeg says neither.
 * @param {{ version: string | null, testedWith: string } | undefined} ploeg
 */
export function ploegVersion(ploeg) {
  if (!ploeg?.version) return null;
  const other = ploeg.version !== ploeg.testedWith && ploeg.testedWith !== 'unknown';
  return `<span class="num">${escape(ploeg.version)}</span>${other ? ` <span class="muted">(this Unfold was tested with ${escape(ploeg.testedWith)})</span>` : ''}`;
}

/** The releases of all connected Ploegs, each with its name when there is more than one. */
function ploegVersions(ploeg) {
  if (!ploeg?.connected) return ploegVersion(ploeg);
  return ploeg.connected.map(({ name, release }) => `${escape(name)}: ${release ? `<span class="num">${escape(release)}</span>` : 'no answer'}`).join('<br>');
}

function workbenchCard() {
  const boot = state.bootstrap;
  const facts = [
    ['Mode', boot.mode === 'demo' ? 'Demo: no model calls, no spend' : 'Live'],
    ['Version', state.health?.version ? `<span class="num">${escape(state.health.version)}</span>` : null],
    ['Released', moment(state.health?.releasedAt, 'When this release was published')],
    ['Deployed', moment(state.health?.startedAt, 'When this server started: its last deploy or restart')],
    ['Ploeg', ploegVersions(state.health?.ploeg)],
    ['Highest budget Unfold asks for', `<span class="num">${escape(money(boot.maxBudgetUsd))}</span>`],
    ['Storage', 'Local database (SQLite) on one server'],
  ];
  return card({ id: 'workbench', title: 'This workbench', subtitle: 'What runs here and where it keeps its data.', body: dl(facts.filter(([, value]) => value !== null), { rows: true }) });
}

function repositoryRow(repo) {
  const tracker = safeUrl(repo.trackerUrl || '');
  return row({ lead: icon('folder'), title: repo.name, text: repo.description, meta: [chip({ label: repo.baseBranch, icon: 'branch', title: 'Base branch' }), tracker ? chip({ label: 'Tracker', icon: 'external', href: tracker, external: true }) : ''] });
}

function repositoriesCard() {
  const repos = state.bootstrap.repositories || [];
  return card({ id: 'repositories', title: 'Registered repositories', count: repos.length, subtitle: 'The repositories your tasks and Work Items are about.', flush: true, body: rows(repos.map(repositoryRow), { empty: 'None registered.' }) });
}

function renderSystem() {
  const error = failure ? failureCallout({ title: 'Could not read the workbench health', failure, action: 'environment-refresh' }) : '';
  renderSettings([error, healthCard(), workbenchCard(), repositoriesCard()], { title: 'Environment', subtitle: 'What this workbench is connected to, and what to set up next.' });
}

async function loadSystem() {
  loading = true; failure = null;
  if (state.view === 'system' && state.bootstrap) renderSystem();
  try { state.health = await api('/api/health'); }
  catch (error) { failure = failureOf(error); if (error.status === 401) { loading = false; return; } }
  await Promise.allSettled([refreshCounts(), state.links ? Promise.resolve() : api('/api/links').then(result => { state.links = result.links; })]);
  loading = false;
  if (state.view === 'system' && state.bootstrap) renderSystem();
}

/** The Environment page (`#settings/environment`): health checks with next steps, the workbench limits, registered repositories and teams. */
export default {
  id: 'system',
  match: hash => hash === 'settings/environment' ? {} : null,
  load: loadSystem,
  render: renderSystem,
  actions: { 'environment-refresh': () => loadSystem() },
};
