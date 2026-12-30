import { button } from './ui.js';
import { linkOwnButton, nameOf } from './own-account.js';
import { administrator, anAdministrator } from './administrators.js';
import { language } from './language.js';

const unlinked = own => Boolean(own) && (own.state === 'unlinked' || own.state === 'relink');
const whoChanges = own => own ? `${anAdministrator()}, or a Maintainer of the code in ${nameOf(own.provider)},` : anAdministrator();
const nextStepAsks = links => links.repositories.some(entry => entry.state === 'needs_guide') || links.lists.some(list => list.state === 'waiting');

/** Who can change the code and the Lists of a project, and whether the reader can become one of them by linking their own account where nothing else on the page asks for that. */
export const administratorsChange = links => ({ who: whoChanges(links.own), link: unlinked(links.own) && !nextStepAsks(links) });

const checkAgain = button({ id: 'project-check', label: 'Check again', action: 'project-check' });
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

const names = lists => new Intl.ListFormat(language).format(lists.map(list => list.name));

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
