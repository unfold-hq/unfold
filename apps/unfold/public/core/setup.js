import { escape } from './dom.js';
import { badge, button, callout, disclosure } from './ui.js';
import { checklistMarkup, connectionsMarkup, connectionsModel } from '../connections.js';
import { administrator, anAdministrator } from './administrators.js';

const lineOf = (data, id) => data.stages.find(line => line.id === id);
const toolsOf = data => Array.isArray(data.tools) ? data.tools : [];
const isConnected = tool => tool.state !== 'absent';
/** Names in one phrase, with “and” before the last. */
export const andList = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const unread = data => Boolean(data.reads?.connections && data.reads?.teams);
const workArrived = data => ['ok', 'problem'].includes(lineOf(data, 'first-pull-request')?.status) || lineOf(data, 'first-task')?.status === 'ok';
const settingUp = data => !data.demo && !unread(data) && !workArrived(data);
const listsWait = data => lineOf(data, 'first-task')?.reason === 'lists_not_active';

const missing = {
  'install-team': 'There is no Team of agents yet',
  'install-spend-cap': 'A Team has no spending limit',
  'install-proof': 'Unfold has no single sign-on that Ploeg can check',
  'install-registration': 'Repositories cannot be added from the screen yet',
  'install-bindings': 'Lists cannot be added from the screen yet',
  'install-consumer': 'Unfold may not connect tools yet',
  'install-connections': 'Tools cannot be connected from the screen yet',
  'install-claims': 'Your sign-in misses something Ploeg asks for',
};
const gapsOf = data => (lineOf(data, 'installation')?.checks ?? []).filter(check => check.status === 'problem' && missing[check.id]);

/** What an administrator sends to the person who installed Unfold: each missing install value, as plain text. */
export function installMessage(data) {
  return ['Unfold needs these settings before we can go on:', ...gapsOf(data).map(check => `- ${missing[check.id]}: ${check.install}`)].join('\n');
}

function installGaps(data) {
  const gaps = gapsOf(data);
  if (!gaps.length || !data.manage) return '';
  const values = disclosure({ summary: 'Show the settings', plain: true, body: `<dl class="checklist-values">${gaps.map(check => `<div><dt>${escape(missing[check.id])}</dt><dd><code>${escape(check.install)}</code></dd></div>`).join('')}</dl>` });
  return callout({
    tone: 'attention', title: 'The person who installed Unfold has to finish something first',
    body: `<ul class="setup-gaps">${gaps.map(check => `<li>${escape(missing[check.id])}</li>`).join('')}</ul>${values}`,
    actions: button({ label: 'Copy a message for them', icon: 'copy', size: 'sm', action: 'connections-copy-install' }),
  });
}

const anyTool = data => toolsOf(data).some(isConnected);
const anotherTracker = button({ label: 'Another tracker', size: 'sm', variant: 'ghost', href: '#settings/task-setup' });

function connectMore(data, label) {
  if (!data.manage || data.demo) return '';
  const open = toolsOf(data).filter(tool => !isConnected(tool) && tool.href);
  return `<footer class="settings-card-footer setup-more"><p class="settings-card-note">${label}</p>${open.map(tool => button({ label: tool.name, ariaLabel: `Connect ${tool.name}`, size: 'sm', variant: 'ghost', href: tool.href })).join('')}${anotherTracker}</footer>`;
}

function startCard(data) {
  if (!data.manage) return callout({ tone: 'neutral', title: 'Unfold is not set up yet', body: `<p>${escape(anAdministrator())} makes the first project. After that you can hand work to agents.</p>` });
  return `<section class="card settings-card" aria-labelledby="setup-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="setup-title">Nothing is connected yet</h2></div></header><div class="card-body connect-body"><p>Make a project first. Unfold asks where its code and its tasks are, and connects them.</p><div class="connect-actions">${button({ id: 'setup-now', label: 'New project', variant: 'primary', href: '#projects/new' })}</div></div>${connectMore(data, 'Or connect one first')}</section>`;
}

const link = (label, tool) => ({ label, ariaLabel: `${label} ${tool.name}`, href: tool.href });
const looks = {
  works: { tone: 'success', label: 'Works' },
  waiting: { tone: 'attention', label: 'Waiting for approval' },
  broken: { tone: 'danger', label: 'Needs repair' },
  partly: { tone: 'attention', label: 'Partly works' },
  silent: { tone: 'attention', label: 'Does not answer' },
  unknown: { tone: 'neutral', label: 'Not checked' },
};
const rank = tool => ['broken', 'waiting', 'silent'].indexOf(tool.state) + 1 || 4;
const shown = 3;

function toolRow(tool, manage) {
  const look = tool.state !== 'unknown' ? looks[tool.lost?.length ? 'partly' : tool.state] : tool.configured ? { tone: 'neutral', label: 'Set by the installation' } : manage ? looks.unknown : null;
  const rest = tool.reaches.length - shown;
  const reaches = tool.reaches.length ? `<p class="connect-list-route">${escape(rest > 0 ? `${tool.reaches.slice(0, shown).join(', ')} and ${rest} more` : andList(tool.reaches))}</p>` : '';
  const open = manage && tool.href ? button({ ...link('Open', tool), size: 'sm' }) : '';
  return `<li class="connect-list"><div class="connect-list-main"><h3 class="connect-list-name">${escape(tool.name)}</h3>${reaches}</div>${look ? badge({ ...look, size: 'sm' }) : ''}${open ? `<div class="connect-list-actions">${open}</div>` : ''}</li>`;
}

function toolsCard(data) {
  const held = toolsOf(data).filter(isConnected).sort((a, b) => rank(a) - rank(b));
  return held.length ? `<section class="card settings-card" aria-labelledby="tools-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="tools-title">Connected</h2></div></header><ul class="connect-lists">${held.map(tool => toolRow(tool, data.manage)).join('')}</ul>${connectMore(data, 'Connect more')}</section>` : '';
}

const brokenTools = data => toolsOf(data).filter(tool => tool.state === 'broken');

function whatWaits({ name, role, lost = [] }) {
  const work = role === 'code' ? 'repositories' : 'tasks';
  return lost.length
    ? `Unfold can no longer reach ${name} as ${andList(lost)}. The ${work} of ${lost.length === 1 ? 'that account' : 'those accounts'} wait until you repair the connection. Your other ${work} go on.`
    : `Unfold can no longer reach ${name}, so its ${work} wait until you repair the connection.`;
}

function toFix(data, model) {
  const unreachable = brokenTools(data).map(tool => ({ title: tool.name, text: whatWaits(tool), action: tool.href && link('Repair', tool) }));
  const lists = lineOf(data, 'bind-lists');
  const stopped = lists && !lists.configured && !listsWait(data) && ['problem', 'warning'].includes(lists.status) ? [{ title: 'Your Lists', text: lists.text, action: lists.action }] : [];
  const wiring = [...model?.boards ?? [], ...model?.repositories ?? []].flatMap(entry => entry.checks.filter(check => check.status === 'problem' && check.id !== 'route' && !(check.id === 'ready' && settingUp(data))).map(check => ({ title: entry.title, text: check.text, fix: check.fix })));
  return [...unreachable, ...stopped, ...wiring, ...(model?.unrouted ?? []).map(source => ({ title: source.name, text: source.check.text, fix: source.check.fix }))];
}

function fixCard(problems, manage) {
  if (!problems.length || !manage) return '';
  const rest = problems.length - shown;
  const rows = problems.slice(0, shown).map(({ title, text, fix, action }) => `<li class="connect-list"><div class="connect-list-main"><h3 class="connect-list-name">${escape(title)}</h3><p class="connect-list-note">${escape(text)}</p>${fix ? `<p class="connect-list-route">${escape(fix)}</p>` : ''}</div>${action?.href ? `<div class="connect-list-actions">${button({ label: action.label, ariaLabel: action.ariaLabel, variant: action.ariaLabel ? 'primary' : 'secondary', href: action.href, size: 'sm' })}</div>` : ''}</li>`);
  const more = rest > 0 ? `<footer class="settings-card-footer"><p class="settings-card-note">${rest} more under All checks.</p></footer>` : '';
  return `<section class="card settings-card" aria-labelledby="fix-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="fix-title">To fix</h2></div>${badge({ tone: 'danger', label: String(problems.length), size: 'sm' })}</header><ul class="connect-lists">${rows.join('')}</ul>${more}</section>`;
}

function readFailure(data) {
  const code = data.reads?.connections;
  if (data.connections || !code) return '';
  if (code === 'ploeg_scope') return callout({ tone: 'neutral', title: 'You are not in a Team yet', body: `<p>Ask ${escape(administrator())} to add you to one. After that you see the work of its agents.</p>` });
  return callout({ tone: 'attention', title: 'Unfold could not read every connection', body: `<p>Ploeg, the part that runs the agents, did not answer (${escape(code)}). Check again in a minute.</p>` });
}

/**
 * One sentence over the Connections page: how much there is to fix, or that nothing is connected yet.
 * @param {object} data A `GET /api/onboarding` response.
 * @returns {string}
 */
export function setupHeadline(data) {
  const problems = toFix(data, data.connections && connectionsModel(data.connections)).length;
  if (problems) return `${problems} ${problems === 1 ? 'thing' : 'things'} to fix.`;
  return settingUp(data) && !anyTool(data) ? 'Nothing is connected yet.' : 'Nothing to fix.';
}

/**
 * The Connections page: what is connected and what to fix, or the way to a first project while nothing is connected,
 * and every check of Ploeg folded away under **All checks**.
 * @param {object} data A `GET /api/onboarding` response.
 * @param {{ checksOpen?: boolean }} [options]
 * @returns {string}
 */
export function setupMarkup(data, { checksOpen = false } = {}) {
  const model = data.connections ? connectionsModel(data.connections) : null;
  const checks = disclosure({ id: 'connections-checks', summary: 'All checks', open: checksOpen, body: `<div class="setup-checks">${checklistMarkup(data)}${model ? connectionsMarkup(model) : ''}</div>` });
  const start = settingUp(data) && !anyTool(data) ? startCard(data) : '';
  return `${readFailure(data)}${settingUp(data) ? installGaps(data) : ''}${fixCard(toFix(data, model), data.manage)}${start}${toolsCard(data)}${checks}`;
}
