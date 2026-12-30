import { api } from '../core/api.js';
import { notify } from '../core/dom.js';

const address = (project, rest = '') => `/api/client-projects/${encodeURIComponent(project)}/order${rest}`;

/** Reads what was found about the order of a project's tasks, or null when that cannot be read now. */
export const readOrder = project => api(address(project)).catch(() => null);

async function asked(path, body) {
  try { return await api(path, { method: 'POST', body: JSON.stringify(body) }); }
  catch (error) { if (error.status !== 401) notify(error.message, true); return null; }
}

/** Has the open tasks of a List compared. Answers as soon as it started, or null when it could not. */
export const checkOrder = (project, list) => asked(address(project), { list });

/** Puts the tasks of one group after each other in the tracker. A part that was set before it failed shows after a new read. */
export const waitInOrder = async (project, { list, group }) => await asked(address(project, '/waits'), { list, group }) ?? readOrder(project);
