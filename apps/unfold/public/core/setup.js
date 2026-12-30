import { escape } from './dom.js';
import { icon } from './icons.js';
import { button, callout, card, cluster, controlRow, disclosure, dl, row, rows, stack } from '../components/index.js';
import { howItStands } from './check-row.js';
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
  const values = disclosure({ summary: 'Show the settings', plain: true, body: dl(gaps.map(check => [missing[check.id], `<code>${escape(check.install)}</code>`]), { rows: true }) });
  return callout({
    tone: 'attention', title: 'The person who installed Unfold has to finish something first',
    body: `<ul>${gaps.map(check => `<li>${escape(missing[check.id])}</li>`).join('')}</ul>${values}`,
    actions: button({ label: 'Copy a message for them', icon: 'copy', size: 'sm', action: 'connections-copy-install' }),
  });
}

const anyTool = data => toolsOf(data).some(isConnected);
const otherTracker = 'Another tracker';
const connectLink = (label, href) => button({ label, ariaLabel: label === otherTracker ? undefined : `Connect ${label}`, size: 'sm', href });

function connectMore(data, label) {
  if (!data.manage || data.demo) return '';
  const open = toolsOf(data).filter(tool => !isConnected(tool) && tool.href);
  return controlRow({ label, control: cluster([...open.map(tool => connectLink(tool.name, tool.href)), connectLink(otherTracker, '#settings/task-setup')]) });
}

function startCard(data) {
  if (!data.manage) return callout({ tone: 'neutral', title: 'Unfold is not set up yet', body: `<p>${escape(anAdministrator())} makes the first project. After that you can hand work to agents.</p>` });
  const first = row({ title: 'Nothing is connected yet', text: 'Make a project first. Unfold asks where its code and its tasks are, and connects them.', level: 2, controls: button({ id: 'setup-now', label: 'New project', variant: 'primary', href: '#projects/new' }) });
  return card({ id: 'setup', flush: true, body: rows([first, connectMore(data, 'Or connect one first')].filter(Boolean)) });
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
  const reaches = rest > 0 ? `${tool.reaches.slice(0, shown).join(', ')} and ${rest} more` : andList(tool.reaches);
  const open = manage && tool.href ? button({ ...link('Open', tool), size: 'sm' }) : '';
  return row({ level: 3, title: tool.name, text: reaches, ...howItStands(look), controls: open });
}

function toolsCard(data) {
  const held = toolsOf(data).filter(isConnected).sort((a, b) => rank(a) - rank(b));
  if (!held.length) return '';
  const who = data.manage ? 'You connect these' : `${anAdministrator()} connects these`;
  return card({ id: 'tools', title: 'For agents', subtitle: `Where agents get the code and the tasks. ${who} once, for everybody.`, flush: true, body: rows([...held.map(tool => toolRow(tool, data.manage)), connectMore(data, 'Connect more')].filter(Boolean)) });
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

function fixRow({ title, text, fix, action }) {
  const repair = action?.href ? button({ label: action.label, ariaLabel: action.ariaLabel, variant: action.ariaLabel ? 'primary' : 'secondary', href: action.href, size: 'sm' }) : '';
  return row({ level: 3, lead: icon('x-circle'), tone: 'danger', title, text, controls: repair, extra: fix ? `<p class="meta">${escape(fix)}</p>` : '' });
}

function fixCard(problems, manage) {
  if (!problems.length || !manage) return '';
  const rest = problems.length - shown;
  const more = rest > 0 ? row({ title: `${rest} more under All checks.` }) : '';
  return card({ id: 'fix', title: 'To fix', count: problems.length, flush: true, body: rows([...problems.slice(0, shown).map(fixRow), more].filter(Boolean)) });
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
 * then `own`, the markup of the person's own connections, and every check of Ploeg folded away under **All checks**.
 * @param {object} data A `GET /api/onboarding` response.
 * @param {{ checksOpen?: boolean, own?: string }} [options]
 * @returns {string}
 */
export function setupMarkup(data, { checksOpen = false, own = '' } = {}) {
  const model = data.connections ? connectionsModel(data.connections) : null;
  const checks = disclosure({ id: 'connections-checks', summary: 'All checks', open: checksOpen, plain: true, body: stack([checklistMarkup(data), model ? connectionsMarkup(model) : ''], { gap: 'lg' }) });
  const start = settingUp(data) && !anyTool(data) ? startCard(data) : '';
  return `${readFailure(data)}${settingUp(data) ? installGaps(data) : ''}${fixCard(toFix(data, model), data.manage)}${start}${toolsCard(data)}${own}${checks}`;
}
