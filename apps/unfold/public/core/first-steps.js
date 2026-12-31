import { nextStep } from './project-links.js';

/**
 * What is still to do before agents can work, for somebody whose agents did nothing yet: make a first project
 * (`connect`), where `offered` says whether there is code to choose from, take the next step of a project (`project`), or
 * assign the first task of its List (`task`).
 * @typedef {{ stage: 'connect', offered: boolean, manage: boolean } | { stage: 'project' | 'task', id: string, name: string, title: string, text: string }} FirstStep
 */

const nowLists = ['waiting', 'active', 'refused', 'running', 'recent'];

/** Whether a `GET /api/ploeg/now` response says for sure that no agent worked, works or waits for this person. */
export const nothingYet = now => Boolean(now) && !now.demo && !Object.keys(now.errors ?? {}).length && nowLists.every(name => now[name]?.length === 0);

function ofProject(detail, links, mayStart) {
  const step = detail.started || links.unread ? null : nextStep({ detail, links, mayStart });
  const assigns = links.lists.some(list => list.state === 'works');
  if (!step || (step.connected && !assigns)) return null;
  return { stage: step.connected ? 'task' : 'project', id: detail.project.id, name: detail.project.name, title: step.title, text: step.text };
}

/** The projects people made, the one somebody changed last first, out of a `GET /api/client-projects` response. */
export const newestProjects = tenants => tenants.flatMap(tenant => tenant.projects).filter(project => !project.isDefault).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** Where a project is read. */
export const projectAddress = id => `/api/client-projects/${encodeURIComponent(id)}`;

/** Whether somebody chooses repositories from a connected forge: an administrator, or a colleague through their own account there. */
const choosesFrom = manage => forge => forge.state === 'works' && (manage || Boolean(forge.you) && forge.you.state !== 'nothing');

/**
 * Reads the {@link FirstStep}, or null when there is none: the step of the project somebody changed last, or without a
 * project whether there is anything to make one of.
 * @param {{ read: (path: string) => Promise<any>, hasTasks: boolean, mayStart: boolean }} from
 * @returns {Promise<FirstStep | null>}
 */
export async function readFirstStep({ read, hasTasks, mayStart }) {
  const { tenants } = await read('/api/client-projects');
  const [latest] = newestProjects(tenants);
  if (latest) {
    const address = projectAddress(latest.id);
    const [detail, links] = await Promise.all([read(address), read(`${address}/links`)]);
    return ofProject(detail, links, mayStart);
  }
  if (hasTasks) return null;
  const { forges, repositories, manage } = await read('/api/client-projects/options');
  return { stage: 'connect', offered: repositories.length > 0 || forges.some(choosesFrom(manage)), manage };
}

/**
 * How somebody for whom nothing is left to connect gives the first work away: a task of their own (`choose`) or a
 * sentence about what they want (`start`).
 * @typedef {{ stage: 'choose' | 'start' }} FirstWork
 * @param {{ hasTasks: boolean, mayStart: boolean }} person
 * @returns {FirstWork | null}
 */
export function firstWork({ hasTasks, mayStart }) {
  if (hasTasks) return { stage: 'choose' };
  return mayStart ? { stage: 'start' } : null;
}

const firstWorkOffers = {
  choose: { title: 'Hand over the first task', text: 'Start with a small one that says when it is done. An agent then opens a pull request for it.', label: 'Choose a task', href: '#tasks' },
  start: { title: 'Start the first work', text: 'Say what should be done. An agent then opens a pull request for you to review.', label: 'Start work', action: 'start-work' },
};

/**
 * A first step as one thing to press, wherever Unfold offers it.
 * @param {FirstStep | FirstWork} step
 * @returns {{ title: string, text: string, label: string, href?: string, action?: string }}
 */
export function firstStepOffer(step) {
  if (step.stage === 'choose' || step.stage === 'start') return firstWorkOffers[step.stage];
  if (step.stage !== 'connect') return { title: step.title, text: step.text, label: 'Open the project', href: `#projects/${encodeURIComponent(step.id)}` };
  if (step.offered || step.manage) return { title: 'Connect your code and tasks', text: 'Unfold asks for them one at a time.', label: 'Make a project', href: '#projects/new' };
  return { title: 'Your code and tasks are not connected yet', text: 'An administrator does that once. This message tells them where.', label: 'Copy the message', action: 'help-copy-request' };
}

/** What to send an administrator who has to connect the first code. `address` is that of the page where it starts. */
export const connectRequest = address => `Can you connect our code and tasks to Unfold? It asks for them one at a time. Agents work on their own branch and never merge, so nothing changes in our code until one of us merges it.\n\nIt starts here: ${address}`;
