import { escape } from './dom.js';
import { icon } from './icons.js';
import { badge, button, callout, disclosure } from './ui.js';
import { capWording, checklistMarkup, connectionsMarkup, connectionsModel, lineActions } from '../connections.js';

const stepTitles = { code: 'Connect your code', ready: 'Get a repository ready for agents', tasks: 'Connect your tasks', first: 'Hand over the first task' };
const settledLists = new Set(['ok', 'warning', 'problem']);
const lineOf = (data, id) => data.stages.find(line => line.id === id);
const toolsOf = data => Array.isArray(data.tools) ? data.tools : [];
const isConnected = tool => tool.state !== 'absent';
const connectable = (data, role) => toolsOf(data).filter(tool => tool.role === role && tool.href);
const andList = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const dollars = usd => `USD ${Number(usd).toFixed(2)}`;

const reached = {
  code: data => ['ok', 'warning'].includes(lineOf(data, 'register-repositories')?.status),
  ready: data => {
    const review = lineOf(data, 'review-and-merge');
    return review?.status === 'ok' || Boolean(review?.checks?.some(check => check.status === 'ok')) || Boolean(data.connections?.repositories.some(repository => repository.readiness === 'ready'));
  },
  tasks: data => settledLists.has(lineOf(data, 'bind-lists')?.status) || lineOf(data, 'pick-lists')?.status === 'ok',
  first: data => lineOf(data, 'first-pull-request')?.status === 'ok',
};

/**
 * The four steps from an empty installation to the first pull request, each done or not. A step counts as done once a
 * later one is, because no task reaches an agent before the steps ahead of it work.
 * @param {object} data A `GET /api/onboarding` response.
 * @returns {{ id: string, title: string, done: boolean }[]}
 */
export function setupSteps(data) {
  const ids = Object.keys(stepTitles);
  const arrived = ['ok', 'problem'].includes(lineOf(data, 'first-pull-request')?.status) || lineOf(data, 'first-task')?.status === 'ok';
  return ids.map((id, index) => ({ id, title: stepTitles[id], done: ids.slice(index).some(later => reached[later](data)) || (arrived && id !== 'first') }));
}

const unread = data => Boolean(data.reads?.connections && data.reads?.teams);
const currentStep = data => data.demo || unread(data) ? undefined : setupSteps(data).find(step => !step.done);

function note(data, line) {
  if (!line) return '';
  const fix = line.fix && line.status !== 'ok' ? `<p class="setup-note">${escape(line.fix)}</p>` : '';
  const main = !line.actions?.length && line.action?.kind === 'link' ? line.action : undefined;
  const actions = main ? button({ label: main.label, variant: 'primary', href: main.href, external: Boolean(main.external) }) : lineActions(line, data.installValues, data.budget);
  return `<p>${escape(line.text)}</p>${fix}${actions ? `<div class="connect-actions">${actions}</div>` : ''}`;
}

const say = (text, actions) => `<p>${escape(text)}</p><div class="connect-actions">${actions.join('')}</div>`;
const offersPage = line => line?.status === 'pending' && line.action?.kind === 'link';

function codeStep(data) {
  const forges = connectable(data, 'code');
  const held = forges.filter(isConnected);
  const connect = lineOf(data, 'connect-github');
  if (!held.length) {
    if (!offersPage(connect)) return note(data, connect);
    return say('Agents read your code and open pull requests there. Nothing is merged without you.', forges.map(tool => button({ label: `Connect ${tool.name}`, href: tool.href })));
  }
  const usable = held.filter(tool => tool.state === 'works' || tool.state === 'unknown');
  if (!usable.length) return say(held[0].state === 'waiting' ? `An owner of your ${held[0].name} organisation still has to approve Unfold. After that you choose the repositories.` : `Repair the ${held[0].name} connection first. After that you choose the repositories.`, [button({ label: `Open ${held[0].name}`, href: held[0].href })]);
  const register = lineOf(data, 'register-repositories');
  if (!offersPage(register)) return note(data, register);
  return say(`${andList(usable.map(tool => tool.name))} ${usable.length === 1 ? 'is' : 'are'} connected. Choose the repositories agents may work in.`, usable.map(tool => button({ label: usable.length === 1 ? 'Choose repositories' : `Choose from ${tool.name}`, variant: usable.length === 1 ? 'primary' : 'secondary', href: tool.href })));
}

function confirmLimits(open) {
  const buttons = open.map(entry => button({ label: `Confirm ${capWording(entry.spendCap)} for ${entry.team}`, action: 'connections-confirm-cap', data: { team: entry.team, usd: String(entry.spendCap.usd), period: entry.spendCap.period } }));
  return `<p class="setup-note">${open.length === 1 ? 'First confirm how much the Team may spend.' : 'First confirm how much a Team may spend.'} An agent never goes over it.</p><div class="connect-actions">${buttons.join('')}</div>`;
}

function offerGuide(check, open) {
  const offers = (check.actions ?? []).filter(action => action.kind === 'prepare');
  const explain = '<p>An agent can write the guide and open a pull request with nothing else in it. You review and merge it.</p>';
  if (offers.length === 1) return `${explain}<p class="setup-note">It costs at most ${dollars(offers[0].data.usd)}, from the budget of Team ${escape(offers[0].data.team)}.</p><div class="connect-actions">${button({ label: 'Let an agent write it', variant: 'primary', action: 'connections-prepare', data: offers[0].data })}</div>`;
  if (offers.length) return `${explain}<div class="connect-actions">${offers.map(({ data }) => button({ label: `Let Team ${data.team} write it, for at most ${dollars(data.usd)}`, action: 'connections-prepare', data })).join('')}</div>`;
  return `${explain}${confirmLimits(open)}`;
}

function readyStep(data) {
  const open = (data.budget ?? []).filter(entry => entry.spendCap && !entry.confirmed);
  const checks = ['prepare-repository', 'review-and-merge'].flatMap(id => lineOf(data, id)?.checks ?? []).filter(check => check.status !== 'ok');
  if (!checks.length) return note(data, lineOf(data, 'review-and-merge'));
  const canOffer = check => check.actions?.some(action => action.kind === 'prepare') || (check.status === 'pending' && !check.action && !check.actions?.length && open.length > 0);
  const rows = checks.map(check => `<li><h4 class="setup-repository">${escape(check.title)}</h4>${canOffer(check) ? offerGuide(check, open) : note(data, check)}</li>`);
  return `<p>Agents work from a short guide in the repository, a file named AGENTS.md.</p><ul class="setup-repositories">${rows.join('')}</ul>`;
}

function tasksStep(data) {
  const trackers = connectable(data, 'tasks');
  const held = trackers.find(isConnected);
  const other = button({ label: 'Use another tracker', variant: 'ghost', href: '#settings/task-setup' });
  if (held) {
    const lists = lineOf(data, 'bind-lists');
    return offersPage(lists) ? say(`${held.name} is connected. Choose the List agents take their tasks from.`, [button({ label: 'Choose a List', variant: 'primary', href: held.href })]) : note(data, lists);
  }
  const connect = lineOf(data, 'connect-clickup');
  if (!offersPage(connect)) return `${note(data, connect)}<div class="connect-actions">${other}</div>`;
  return say('You give an agent work by assigning it a task, so Unfold needs a place in your tracker.', [...trackers.map(tool => button({ label: `Connect ${tool.name}`, variant: 'primary', href: tool.href })), other]);
}

const listsWait = data => lineOf(data, 'first-task')?.reason === 'lists_not_active';

function firstStep(data) {
  const task = lineOf(data, 'first-task');
  if (listsWait(data)) return note(data, { ...task, action: lineOf(data, 'bind-lists').action ?? task.action });
  return note(data, task?.status === 'ok' ? lineOf(data, 'first-pull-request') : task);
}

const bodies = { code: codeStep, ready: readyStep, tasks: tasksStep, first: firstStep };

function stepRow(data, step, index, current) {
  const now = step === current;
  const mark = step.done ? `${icon('check')}<span class="sr-only">Done</span>` : String(index + 1);
  return `<li class="setup-step" data-state="${step.done ? 'done' : now ? 'now' : 'later'}"${now ? ' aria-current="step"' : ''}><span class="setup-mark">${mark}</span><div class="setup-main"><h3 class="setup-title"${now ? ' id="setup-now" tabindex="-1"' : ''}>${escape(step.title)}</h3>${now ? bodies[step.id](data) : ''}</div></li>`;
}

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

function setupCard(data, current) {
  if (!data.manage && current.id !== 'first') return callout({ tone: 'neutral', title: 'Unfold is not set up yet', body: '<p>An administrator connects your code and your tasks first. After that you can hand work to agents.</p>' });
  const steps = setupSteps(data);
  return `<section class="card settings-card" aria-labelledby="setup-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="setup-title">Set up Unfold</h2></div><p class="setup-count">${steps.filter(step => step.done).length} of ${steps.length} done</p></header><ol class="setup-steps">${steps.map((step, index) => stepRow(data, step, index, steps.find(entry => !entry.done))).join('')}</ol></section>`;
}

const link = (label, tool) => ({ label, ariaLabel: `${label} ${tool.name}`, href: tool.href });
const looks = {
  works: { tone: 'success', label: 'Works' },
  waiting: { tone: 'attention', label: 'Waiting for approval' },
  broken: { tone: 'danger', label: 'Needs repair' },
  unknown: { tone: 'neutral', label: 'Not checked' },
};
const rank = tool => ['broken', 'waiting'].indexOf(tool.state) + 1 || 3;
const shown = 3;

function toolRow(tool, manage) {
  const look = tool.state !== 'unknown' ? looks[tool.state] : tool.configured ? { tone: 'neutral', label: 'Set by the installation' } : manage ? looks.unknown : null;
  const rest = tool.reaches.length - shown;
  const reaches = tool.reaches.length ? `<p class="connect-list-route">${escape(rest > 0 ? `${tool.reaches.slice(0, shown).join(', ')} and ${rest} more` : andList(tool.reaches))}</p>` : '';
  const open = manage && tool.href ? button({ ...link('Open', tool), size: 'sm' }) : '';
  return `<li class="connect-list"><div class="connect-list-main"><h3 class="connect-list-name">${escape(tool.name)}</h3>${reaches}</div>${look ? badge({ ...look, size: 'sm' }) : ''}${open ? `<div class="connect-list-actions">${open}</div>` : ''}</li>`;
}

function toolsCard(data, current) {
  const tools = toolsOf(data);
  const held = tools.filter(isConnected).sort((a, b) => rank(a) - rank(b));
  if (!held.length) return '';
  const inStep = role => current?.id === role && !held.some(tool => tool.role === role);
  const open = tools.filter(tool => !isConnected(tool) && tool.href && !inStep(tool.role));
  const other = inStep('tasks') ? [] : [button({ label: 'Another tracker', size: 'sm', variant: 'ghost', href: '#settings/task-setup' })];
  const more = data.manage && !data.demo ? `<footer class="settings-card-footer setup-more"><p class="settings-card-note">Connect more</p>${[...open.map(tool => button({ label: tool.name, ariaLabel: `Connect ${tool.name}`, size: 'sm', variant: 'ghost', href: tool.href })), ...other].join('')}</footer>` : '';
  return `<section class="card settings-card" aria-labelledby="tools-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="tools-title">Connected</h2></div></header><ul class="connect-lists">${held.map(tool => toolRow(tool, data.manage)).join('')}</ul>${more}</section>`;
}

const brokenTools = data => toolsOf(data).filter(tool => tool.state === 'broken');

function toFix(data, model, current) {
  const unreachable = brokenTools(data).map(tool => ({ title: tool.name, text: `Unfold can no longer reach ${tool.name}, so its ${tool.role === 'code' ? 'repositories' : 'tasks'} wait until you repair the connection.`, action: tool.href && link('Repair', tool) }));
  const lists = lineOf(data, 'bind-lists');
  const stopped = lists && !lists.configured && !(current && listsWait(data)) && ['problem', 'warning'].includes(lists.status) ? [{ title: 'Your Lists', text: lists.text, action: lists.action }] : [];
  const wiring = [...model?.boards ?? [], ...model?.repositories ?? []].flatMap(entry => entry.checks.filter(check => check.status === 'problem' && check.id !== 'route' && !(current?.id === 'ready' && check.id === 'ready')).map(check => ({ title: entry.title, text: check.text, fix: check.fix })));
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
  if (code === 'ploeg_scope') return callout({ tone: 'neutral', title: 'You are not in a Team yet', body: '<p>Ask an administrator to add you to one. After that you see the work of its agents.</p>' });
  return callout({ tone: 'attention', title: 'Unfold could not read every connection', body: `<p>Ploeg, the part that runs the agents, did not answer (${escape(code)}). Check again in a minute.</p>` });
}

/**
 * One sentence over the Connections page: how much there is to fix once a connection broke, else the step to take now.
 * @param {object} data A `GET /api/onboarding` response.
 * @returns {string}
 */
export function setupHeadline(data) {
  const current = currentStep(data);
  if (current && !brokenTools(data).length) return `Step ${setupSteps(data).findIndex(step => step.id === current.id) + 1} of 4: ${current.title}.`;
  const problems = toFix(data, data.connections && connectionsModel(data.connections), current).length;
  return problems ? `${problems} ${problems === 1 ? 'thing' : 'things'} to fix.` : 'Nothing to fix.';
}

/**
 * The Connections page: the one step to take now while Unfold is being set up, what is connected and what to fix, and
 * every check of Ploeg folded away under **All checks**.
 * @param {object} data A `GET /api/onboarding` response.
 * @param {{ checksOpen?: boolean }} [options]
 * @returns {string}
 */
export function setupMarkup(data, { checksOpen = false } = {}) {
  const current = currentStep(data);
  const model = data.connections ? connectionsModel(data.connections) : null;
  const checks = disclosure({ id: 'connections-checks', summary: 'All checks', open: checksOpen, body: `<div class="setup-checks">${checklistMarkup(data)}${model ? connectionsMarkup(model) : ''}</div>` });
  const setup = current ? `${installGaps(data)}${setupCard(data, current)}` : '';
  const fix = fixCard(toFix(data, model, current), data.manage);
  return `${readFailure(data)}${brokenTools(data).length ? `${fix}${setup}` : `${setup}${fix}`}${toolsCard(data, current)}${checks}`;
}
