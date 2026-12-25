import { api } from './api.js';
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
