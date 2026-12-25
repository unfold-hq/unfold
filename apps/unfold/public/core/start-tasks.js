import { api } from './api.js';
import { state } from './state.js';
import { newestProjects, projectAddress } from './first-steps.js';
import { taskSources } from './lookup.js';

/** The task connections whose tasks agents take. */
export const startSources = () => taskSources().filter(source => source.executionOwner === 'ploeg' || source.provider === 'demo');

/**
 * The first page of open tasks of every connection agents take tasks from, and the routes Ploeg has for them. A
 * connection that does not answer keeps its tasks from `before` and says why.
 * @param {Map<string, { tasks: object[] }>} [before]
 * @returns {Promise<{ lists: Map<string, { tasks: object[], error?: string, code?: string }>, connections: object | null }>}
 */
export async function readStartTasks(before = new Map()) {
  const connections = api('/api/ploeg/connections').catch(() => null);
  const lists = await Promise.all(startSources().map(async ({ id }) => {
    try { return [id, { tasks: (await api(`/api/task-sources/${encodeURIComponent(id)}/tasks?page=1`)).tasks || [] }]; }
    catch (error) { return [id, { tasks: before.get(id)?.tasks || [], error: error.message || 'The tracker did not answer.', code: error.code || '' }]; }
  }));
  return { lists: new Map(lists), connections: await connections };
}

const briefsRead = 6;

/**
 * `lists` with the first tasks of which a list carries only the title read one by one, so that their briefs can be
 * judged. A task that does not answer stays as it was.
 * @param {Map<string, { tasks: object[] }>} lists
 * @returns {Promise<Map<string, { tasks: object[] }>>}
 */
export async function withBriefs(lists, read = api) {
  const wanted = [...lists].flatMap(([sourceId, { tasks }]) => tasks.filter(task => task.titleOnly && task.status === 'open').map(task => ({ sourceId, task }))).slice(0, briefsRead);
  const briefs = new Map(await Promise.all(wanted.map(async ({ sourceId, task }) => [task, await read(`/api/task-sources/${encodeURIComponent(sourceId)}/tasks/${encodeURIComponent(task.id)}`).catch(() => task)])));
  return new Map([...lists].map(([sourceId, list]) => [sourceId, { ...list, tasks: list.tasks.map(task => briefs.get(task) ?? task) }]));
}

const projectsAsked = 3;

/**
 * The account to assign a task to, per List that agents take tasks from by assignment. Somebody who cannot read such a
 * List here learns it from the projects they changed last.
 * @returns {Promise<{ list: string, member: string }[]>}
 */
export async function readAccounts() {
  const own = startSources().filter(({ held }) => held?.member && held.binding?.state === 'active').map(({ name, held }) => ({ list: name, member: held.member }));
  if (own.length || taskSources().length || !state.bootstrap?.administratorTaskSources) return own;
  const { tenants } = await api('/api/client-projects');
  const linked = await Promise.all(newestProjects(tenants).slice(0, projectsAsked).map(project => api(`${projectAddress(project.id)}/links`)));
  return linked.flatMap(({ lists }) => lists).filter(list => list.state === 'works' && list.member).map(({ name, member }) => ({ list: name, member }));
}
