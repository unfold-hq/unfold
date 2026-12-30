import { builderNames, buildersOf } from './agents.js';
import { escape } from './dom.js';
import { waitNote } from './elapsed.js';
import { badge, button, card, iconButton, skeleton } from './ui.js';
import { capWording } from '../connections.js';
import { linkOwnButton, nameOf } from './own-account.js';
import { administrator, anAdministrator } from './administrators.js';

const repositoryLooks = {
  ready: { tone: 'success', label: 'Ready' },
  needs_guide: { tone: 'attention', label: 'Needs a guide' },
  preparing: { tone: 'accent', label: 'Being prepared' },
  review: { tone: 'attention', label: 'Waits for review' },
  stopped: { tone: 'danger', label: 'Stopped' },
  not_ready: { tone: 'danger', label: 'Not ready' },
  unread: { tone: 'neutral', label: 'Not checked' },
  disconnected: { tone: 'danger', label: 'Disconnected' },
  unknown: { tone: 'neutral', label: 'Unknown' },
};
const listLooks = {
  waiting: { tone: 'neutral', label: 'Not started' },
  works: { tone: 'success', label: 'Works' },
  attention: { tone: 'attention', label: 'Needs attention' },
  stopped: { tone: 'danger', label: 'Stopped' },
  paused: { tone: 'neutral', label: 'Paused' },
};

const linkRow = ({ name, look, remove, more = '' }) => `<li class="project-link"><span class="project-link-name">${escape(name)}</span>${badge({ ...look, size: 'sm' })}${remove}${more}</li>`;
const addLink = (label, href) => button({ label, icon: 'plus', size: 'sm', variant: 'ghost', href });

/** Whether commits on a repository name the page of the session that made them, for whoever may change that; everybody who reads the repository then sees the address of this Unfold. */
function sessionLinksChoice({ key, name, sessionLinks }, index) {
  if (typeof sessionLinks !== 'boolean') return '';
  const id = `project-session-links-${index}`;
  return `<label class="project-check project-link-choice"><input type="checkbox" id="${id}" name="session-links" value="${escape(key)}" data-name="${escape(name)}"${sessionLinks ? ' checked' : ''} aria-describedby="${id}-hint"><span>Link commits to Unfold</span></label><p class="field-hint project-link-choice" id="${id}-hint">Commits and pull requests of sessions linked to Unfold name their page here. Everyone who can read the repository sees that address.</p>`;
}

function codeLinks(project, { repositories, lists, manage }, mayEditProject) {
  const mayEdit = mayEditProject && (manage || !lists.length);
  const rows = repositories.map((entry, index) => linkRow({ name: entry.name, look: repositoryLooks[entry.state], remove: mayEdit && (index || !lists.length) ? iconButton({ icon: 'x', label: `Take ${entry.name} off this project`, size: 'xs', action: 'project-repository-remove', data: { key: entry.key, name: entry.name } }) : '', more: mayEditProject && manage ? sessionLinksChoice(entry, index) : '' })).join('');
  return `<h3 class="project-links-title">Code</h3>${rows ? `<ul class="project-links">${rows}</ul>` : '<p class="meta">Any ready repository.</p>'}${mayEdit ? addLink('Add a repository', `#projects/${project.id}/code`) : ''}`;
}

/** Where a task goes when the project has more repositories: the first one, unless a tag on the task names another. */
function routeNote([first, ...others]) {
  if (!others.length) return '';
  const tags = others.map(entry => `<li><code>repo/${escape(entry.key)}</code> for ${escape(entry.name)}</li>`).join('');
  return `<p class="meta">A task goes to ${escape(first.name)}. For another repository, give the task its tag before you assign it:</p><ul class="project-link-tags meta">${tags}</ul>`;
}

/** Whom to assign a task to, for as long as the Lists take tasks. */
function assignNote(lists) {
  const members = [...new Set(lists.filter(entry => entry.state === 'works' && entry.member).map(entry => entry.member))];
  return members.length ? `<p class="meta">Assign a task to ${escape(new Intl.ListFormat('en', { type: 'disjunction' }).format(members))} to start an agent.</p>` : '';
}

function taskLinks(project, { lists, manage, repositories, team }, mayEdit) {
  const rows = lists.map(entry => linkRow({ name: entry.name, look: listLooks[entry.state], remove: manage && mayEdit ? iconButton({ icon: 'x', label: `Take ${entry.name} off this project`, size: 'xs', action: 'project-list-remove', data: { list: entry.id, name: entry.name } }) : '' })).join('');
  const route = lists.length ? routeNote(repositories) : '';
  const add = manage && mayEdit && repositories.length && team ? addLink('Add a List', `#projects/${project.id}/tasks`) : '';
  return `<h3 class="project-links-title">Tasks</h3>${rows ? `<ul class="project-links">${rows}</ul>` : '<p class="meta">You start work in Unfold.</p>'}${assignNote(lists)}${route}${add}`;
}

function listBuilders(lists) {
  const [first, ...others] = [...new Set(lists.filter(list => list.state !== 'waiting').map(list => buildersOf(list).join()))];
  return others.length ? 'other agents' : builderNames(first.split(','));
}

function agentNote(project, lists) {
  const builders = buildersOf(project);
  if (!project.team || builders.join() === '') return '';
  const reached = lists.every(list => list.state === 'waiting' || buildersOf(list).join() === builders.join());
  const does = builders.length > 1 ? `built by ${builderNames(builders)}, each in a pull request of its own` : `done by ${builderNames(builders)}`;
  return `<p class="meta">${escape(reached ? `Work here is ${does}` : `Work you start here is ${does}. Tasks from a List go to ${listBuilders(lists)}.`)}</p>`;
}

function teamLink(project, team, lists) {
  const cap = team?.spendCap ? `<p class="meta">At most ${escape(capWording(team.spendCap))}</p>` : team?.spendCap === null ? '<p class="meta">No spending limit yet</p>' : '';
  return `<h3 class="project-links-title">Team</h3><p class="project-link-name">${escape(project.team || 'Chosen at each start')}</p>${cap}${agentNote(project, lists)}`;
}

const unlinked = own => Boolean(own) && (own.state === 'unlinked' || own.state === 'relink');
const whoChanges = own => own ? `${anAdministrator()}, or a Maintainer of the code in ${nameOf(own.provider)},` : anAdministrator();
const nextStepAsks = links => links.repositories.some(entry => entry.state === 'needs_guide') || links.lists.some(list => list.state === 'waiting');

function whoElse(links, mayEdit) {
  if (links.manage || !mayEdit || !links.lists.length) return '';
  return `<p class="meta project-links-who">${escape(whoChanges(links.own))} changes this.</p>${unlinked(links.own) && !nextStepAsks(links) ? linkOwnButton(links.own) : ''}`;
}

/** The card beside a project with its code, its Lists and its Team, each with how it fares and, for whoever may, how to change it; somebody else reads who can. */
export function linksCard(project, links, mayEdit) {
  if (!links) return card({ id: 'project-links', title: 'Connected', body: skeleton({ rows: 3 }) });
  return card({ id: 'project-links', title: 'Connected', body: `${codeLinks(project, links, mayEdit)}${taskLinks(project, links, mayEdit)}${teamLink(project, links.team, links.lists)}${whoElse(links, mayEdit)}` });
}

const checkAgain = button({ id: 'project-check', label: 'Check again', icon: 'refresh', size: 'sm', action: 'project-check' });
const follow = (workItemId, label) => workItemId ? button({ label, variant: 'primary', href: `#work/${workItemId}` }) : checkAgain;

function someoneElse(own, text, mine, theirs) {
  if (unlinked(own)) return { text: `${text} Do you maintain this code? Link your own ${nameOf(own.provider)} account, and you can ${mine}.`, actions: linkOwnButton(own, 'primary') };
  if (own?.state === 'unread') return { text: `${text} ${own.text}`, actions: checkAgain };
  return { text: `${text} ${whoChanges(own)} ${theirs}.` };
}

function guideStep(entry, { manage, own, team }) {
  const text = `Agents work from a short guide in the repository, a file named AGENTS.md. ${entry.name} has none yet.`;
  const title = `Get ${entry.name} ready for agents`;
  if (!manage) return { title, ...someoneElse(own, text, 'let an agent write it', 'lets an agent write it') };
  if (!team) return { title: 'Choose the Team', text: `${text} The Team of this project writes it.`, actions: button({ label: 'Choose a Team', variant: 'primary', action: 'project-edit' }) };
  if (!team.spendCap) return { title, text: `${text} An agent of Team ${team.id} can write it once that Team has a spending limit. The person who installed Unfold sets it.` };
  return { title, text: `${text} An agent can write it and open a pull request for you to review. It costs at most USD ${team.guideUsd.toFixed(2)}.`, actions: button({ id: 'project-guide', label: 'Let an agent write it', variant: 'primary', action: 'project-guide', data: { repository: entry.key, usd: String(team.spendCap.usd), period: team.spendCap.period, guideUsd: String(team.guideUsd) } }) };
}

const repositorySteps = {
  needs_guide: guideStep,
  preparing: entry => ({ title: `An agent is getting ${entry.name} ready`, text: 'It writes the guide for agents and opens a pull request. You review and merge that.', actions: follow(entry.workItemId, 'Follow the work') }),
  review: entry => ({ title: 'Review and merge the guide', text: `The pull request adds the guide for agents to ${entry.name}. After you merge it, agents can start.`, actions: `${button({ label: 'Open the pull request', variant: 'primary', href: entry.pullRequestUrl, external: true })}${checkAgain}` }),
  stopped: entry => ({ title: 'The agent that writes the guide needs you', text: `It stopped before ${entry.name} was ready.`, actions: follow(entry.workItemId, 'See what it needs') }),
  not_ready: entry => ({ title: `Agents cannot work in ${entry.name}`, text: entry.reason || 'Ploeg does not say why.', actions: checkAgain }),
  unread: entry => ({ title: `${nameOf(entry.forge)} does not answer`, text: `Unfold cannot see right now whether agents can work in ${entry.name}. Nothing changed in your project. This page looks again by itself.`, actions: checkAgain }),
  disconnected: (entry, { manage }) => ({ title: `Agents can no longer get into ${entry.name}`, text: `The account they use there stopped working. ${manage ? 'Connect it again' : `Ask ${administrator()} to connect it again`}; work that waits then goes on by itself.`, actions: `${manage ? button({ label: 'Open Connections', variant: 'primary', href: '#settings/connections' }) : ''}${checkAgain}` }),
  unknown: entry => ({ title: `Unfold cannot find ${entry.name}`, text: entry.reason, actions: checkAgain }),
};

function listStep(entry) {
  const action = entry.action?.href ? button({ label: entry.action.label, variant: 'primary', href: entry.action.href }) : checkAgain;
  return { title: entry.state === 'stopped' ? `${entry.name} no longer sends work to agents` : `${entry.name} needs attention`, text: entry.text, actions: action };
}

const names = lists => new Intl.ListFormat('en').format(lists.map(list => list.name));

function firstWork(project, links, mayStart) {
  const [list] = links.lists.filter(entry => entry.state === 'works');
  if (list) return { connected: true, title: 'Hand over the first task', text: `Assign a task in ${list.name} to ${list.member || 'the Unfold member'}. An agent then opens a pull request for it.` };
  if (!mayStart) return null;
  return { connected: true, title: 'Start the first work', text: 'Say what should be done. An agent then opens a pull request for you to review.', actions: button({ label: 'Start work', variant: 'primary', action: 'start-work', data: { project: project.id } }) };
}

/**
 * The one thing to do now to get work through a project, or null once it runs: its code, the guide in its repository,
 * the Lists that wait, what broke, and then the first task. `connected` says that only the first task is left.
 * @param {{ detail: object, links: object, mayStart?: boolean }} model
 * @returns {{ title: string, text: string, actions?: string, connected?: boolean } | null}
 */
export function nextStep({ detail: { project, mayEdit, started }, links, mayStart = false }) {
  if (links.unread) return { title: 'Unfold cannot see where this project stands', text: 'Ploeg, the part that runs the agents, did not answer. Check again in a minute.', actions: checkAgain };
  const [first, ...others] = links.repositories;
  const waiting = links.lists.filter(list => list.state === 'waiting');
  if (!first && !project.isDefault && !started && mayEdit) return { title: 'Choose the code', text: 'Agents work in a repository. Choose the one this project is about.', actions: button({ label: 'Choose a repository', variant: 'primary', href: `#projects/${project.id}/code` }) };
  if (first && first.state !== 'ready') return repositorySteps[first.state](first, links);
  if (waiting.length && links.manage && !links.team) return { title: 'Choose the Team', text: `It does the work of ${names(waiting)}.`, actions: button({ label: 'Choose a Team', variant: 'primary', action: 'project-edit' }) };
  if (waiting.length && links.manage) return { title: `Start taking tasks from ${names(waiting)}`, text: `${first?.name ?? 'The repository'} is ready. From now on, a task you assign to ${waiting[0].member || 'the Unfold member'} starts an agent.`, actions: button({ id: 'project-link-lists', label: 'Start taking tasks', variant: 'primary', action: 'project-link-lists' }) };
  if (waiting.length && unlinked(links.own)) return { title: `Start taking tasks from ${names(waiting)}`, ...someoneElse(links.own, `${first?.name ?? 'The repository'} is ready.`, 'start this', '') };
  const broken = links.lists.find(list => list.state === 'stopped' || list.state === 'attention');
  if (broken) return listStep(broken);
  const unready = others.find(entry => entry.state !== 'ready');
  if (unready) return repositorySteps[unready.state](unready, links);
  return started ? null : firstWork(project, links, mayStart);
}

const followed = new Set(['preparing', 'review', 'stopped']);

function stepToFinish(model) {
  const [first] = model.links.repositories;
  if (model.links.unread || followed.has(first?.state)) return null;
  const step = nextStep(model);
  return step?.actions && step.actions !== checkAgain ? step : null;
}

/**
 * The projects the person set going and did not finish, each with the one thing left to do.
 * @param {{ projects?: object[] } | null | undefined} data `GET /api/client-projects/unfinished`.
 * @param {{ mayStart?: boolean }} [options]
 * @returns {{ id: string, name: string, step: string }[]}
 */
export function unfinishedSteps(data, { mayStart = false } = {}) {
  return (data?.projects ?? []).flatMap(({ links, ...detail }) => {
    const step = stepToFinish({ detail, links, mayStart });
    return step ? [{ id: detail.project.id, name: detail.project.name, step: step.title }] : [];
  });
}

/**
 * The card on Now with the projects the person set going and did not finish, each with the one thing left to do.
 * What an agent does for such a project, such as writing its guide, stands under "Handed off by you" instead.
 * Empty when nothing is left to the person.
 * @param {{ projects?: object[] } | null | undefined} data `GET /api/client-projects/unfinished`.
 * @param {{ mayStart?: boolean }} [options]
 * @returns {string}
 */
export function unfinishedCard(data, { mayStart = false } = {}) {
  const rows = unfinishedSteps(data, { mayStart }).map(({ id, name, step }) => `<li class="now-unfinished-row"><div><p class="now-unfinished-step">${escape(step)}</p><p class="meta">${escape(name)}</p></div>${button({ label: 'Continue', size: 'sm', href: `#projects/${id}`, ariaLabel: `Continue with ${name}: ${step}` })}</li>`);
  return rows.length ? card({ id: 'now-unfinished', title: rows.length > 1 ? 'Continue with your projects' : 'Continue with your project', body: `<ul class="now-unfinished">${rows.join('')}</ul>` }) : '';
}

const waits = { guide: 'Unfold hands the guide to an agent.', lists: 'Unfold links the List to the Team.', removing: 'Unfold takes it off the project.' };

/** The Next step card of a project page, or '' while there is nothing to do or nothing read yet. `busy` names the step that runs since `busySince`; with `setupOnly` the first task is no step, for a page that already asks for it. */
export function nextCard(model, busy, busySince, { setupOnly = false } = {}) {
  if (!model.links) return '';
  const step = nextStep(model);
  if (!step || (setupOnly && step.connected)) return '';
  const wait = busy ? waitNote(waits[busy], busySince) : '';
  return `<section class="card project-next" aria-labelledby="project-next-title"><div class="card-body"><p class="project-next-label">Next step</p><h2 class="project-next-title" id="project-next-title" tabindex="-1">${escape(step.title)}</h2><p>${escape(step.text)}</p>${step.actions && !busy ? `<div class="connect-actions">${step.actions}</div>` : ''}${wait}</div></section>`;
}
