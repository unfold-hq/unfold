import { escape } from '../../core/dom.js';
import { listed, money } from '../../core/format.js';
import { builderNames, buildersOf } from '../../core/agents.js';
import { administratorsChange } from '../../core/project-links.js';
import { linkOwnButton } from '../../core/own-account.js';
import { capWording } from '../../connections.js';
import { badge, button, dl, iconButton, note, row, rows, section, skeleton, timeAgo, toggle } from '../../components/index.js';

const repositoryLooks = {
  needs_guide: { tone: 'attention', label: 'Needs a guide' },
  preparing: { tone: 'live', label: 'Being prepared' },
  review: { tone: 'attention', label: 'Waits for review' },
  stopped: { tone: 'danger', label: 'Stopped' },
  not_ready: { tone: 'danger', label: 'Not ready' },
  unread: { tone: 'neutral', label: 'Not checked' },
  disconnected: { tone: 'danger', label: 'Disconnected' },
  unknown: { tone: 'neutral', label: 'Unknown' },
};
const listLooks = {
  waiting: { tone: 'neutral', label: 'Not started' },
  attention: { tone: 'attention', label: 'Needs attention' },
  stopped: { tone: 'danger', label: 'Stopped' },
  paused: { tone: 'neutral', label: 'Paused' },
};

const standingOf = (looks, state) => looks[state] ? badge({ ...looks[state], size: 'sm' }) : '';
const takeOff = ({ name, action, data }) => iconButton({ icon: 'x', label: `Take ${name} off this project`, size: 'sm', action, data: { ...data, name } });
const adds = (label, href) => button({ label, size: 'sm', href });

/** Whether commits on a repository name the page of the session that made them, for whoever may change that; everybody who reads the repository then sees the address of this Unfold. */
const sessionLinksChoice = ({ key, name, sessionLinks }, index) => typeof sessionLinks !== 'boolean' ? '' : toggle({
  id: `project-session-links-${index}`, name: 'session-links', value: key, data: { name }, checked: sessionLinks, label: 'Link commits to Unfold',
  hint: 'Commits and pull requests of sessions linked to Unfold name their page here. Everyone who can read the repository sees that address.',
});

/** Where a task goes when the project has more repositories: the first one, unless a tag on the task names another. */
function routeWords(repositories, lists, index) {
  if (!lists.length || repositories.length < 2) return '';
  return index ? `Tasks with the tag <code>repo/${escape(repositories[index].key)}</code> go here.` : 'Tasks go here, unless a tag names another repository.';
}

function codeSection(project, { repositories, lists, manage }, mayEditProject) {
  const mayEdit = mayEditProject && (manage || !lists.length);
  const items = repositories.map((entry, index) => row({
    title: entry.name, icon: 'code', badge: standingOf(repositoryLooks, entry.state), textHtml: routeWords(repositories, lists, index),
    extra: mayEditProject && manage ? sessionLinksChoice(entry, index) : '',
    controls: mayEdit && (index || !lists.length) ? takeOff({ name: entry.name, action: 'project-repository-remove', data: { key: entry.key } }) : '',
  }));
  return section({ id: 'project-code', title: 'Code', actions: mayEdit ? adds('Add a repository', `#projects/${project.id}/code`) : '', body: rows(items, { label: 'Code', framed: true, empty: 'Any ready repository.' }) });
}

/** Whom to assign a task to, for as long as the Lists take tasks. */
function assignWords(lists) {
  const members = [...new Set(lists.filter(entry => entry.state === 'works' && entry.member).map(entry => entry.member))];
  return members.length ? `Assign a task to ${listed(members, 'or')} to start an agent.` : '';
}

function tasksSection(project, { lists, manage, repositories, team }, mayEdit) {
  const items = lists.map(entry => row({
    title: entry.name, icon: 'tasks', badge: standingOf(listLooks, entry.state),
    controls: manage && mayEdit ? takeOff({ name: entry.name, action: 'project-list-remove', data: { list: entry.id } }) : '',
  }));
  return section({
    id: 'project-tasks', title: 'Tasks', description: assignWords(lists), actions: manage && mayEdit && repositories.length && team ? adds('Add a List', `#projects/${project.id}/tasks`) : '',
    body: rows(items, { label: 'Lists', framed: true, empty: 'You start work in Unfold.' }),
  });
}

function listBuilders(lists) {
  const [first, ...others] = [...new Set(lists.filter(list => list.state !== 'waiting').map(list => buildersOf(list).join()))];
  return others.length ? 'other agents' : builderNames(first.split(','));
}

function agentWords(project, lists) {
  const builders = buildersOf(project);
  if (!project.team || builders.join() === '') return '';
  const reached = lists.every(list => list.state === 'waiting' || buildersOf(list).join() === builders.join());
  const does = builders.length > 1 ? `built by ${builderNames(builders)}, each in a pull request of its own` : `done by ${builderNames(builders)}`;
  return reached ? `Work here is ${does}` : `Work you start here is ${does}. Tasks from a List go to ${listBuilders(lists)}.`;
}

const capWords = team => team?.spendCap ? `At most ${capWording(team.spendCap)}` : team?.spendCap === null ? 'No spending limit yet' : '';

function teamSection(project, { team, lists }, mayEdit) {
  const facts = [
    ['Team', escape(project.team || 'Chosen at each start')],
    ['Agents', escape(agentWords(project, lists))],
    ['What the Team may spend', escape(capWords(team))],
    ['Budget for one attempt', escape(project.budgetUsd === null ? 'What the Team allows' : `At most ${money(project.budgetUsd)}`)],
    ['Last changed', `${timeAgo(project.updatedAt)} by ${escape(project.updatedBy)}`],
  ].filter(([, value]) => value);
  return section({ id: 'project-team-part', title: 'Team and budget', actions: mayEdit ? button({ label: 'Edit', size: 'sm', action: 'project-edit', ariaLabel: 'Edit the Team and the budget' }) : '', body: dl(facts, { rows: true }) });
}

function whoElse(links, mayEdit) {
  if (links.manage || !mayEdit || !links.lists.length) return '';
  const { who, link } = administratorsChange(links);
  return `${note({ text: `${who} changes this.` })}${link ? linkOwnButton(links.own) : ''}`;
}

/** The code, the Lists and the Team of a project, each with how it fares and, for whoever may, how to change it; somebody else reads who can. */
export function connectedParts(project, links, mayEdit) {
  if (!links) return [section({ id: 'project-code', title: 'Code', body: skeleton({ rows: 3 }) })];
  return [codeSection(project, links, mayEdit), tasksSection(project, links, mayEdit), whoElse(links, mayEdit), teamSection(project, links, mayEdit)];
}
