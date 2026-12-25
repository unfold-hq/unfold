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
  const step = detail.started ? null : nextStep({ detail, links, mayStart });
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

/** What to send an administrator who has to connect the first code. `address` is that of the page where it starts. */
export const connectRequest = address => `Can you connect our code and tasks to Unfold? It asks for them one at a time. Agents work on their own branch and never merge, so nothing changes in our code until one of us merges it.\n\nIt starts here: ${address}`;
