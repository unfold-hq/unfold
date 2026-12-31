import { escape, safeUrl } from '../../core/dom.js';
import { relative } from '../../core/format.js';
import { repoName, providerName } from '../../core/lookup.js';
import { markdown } from '../../core/markdown.js';
import { button, emptyState, note, section, skeleton, stack } from '../../components/index.js';
import { startFromTask } from './start.js';
import { earlierWork, withAgents } from './with-agents.js';

const statusWords = { closed: 'closed in the tracker', unknown: 'status not known' };
const briefOf = task => (typeof task.descriptionMarkdown === 'string' ? task.descriptionMarkdown : task.description || '').trim();

function facts(task) {
  const at = task.updatedAt ? new Date(task.updatedAt) : null;
  return [`${providerName(task.provider)} ${task.identifier || `#${task.id}`}`, repoName(task.repositoryId), statusWords[task.status], at && !Number.isNaN(at.getTime()) ? `updated ${relative(at)}` : ''].filter(Boolean).join(' · ');
}

function brief(task) {
  const words = briefOf(task);
  if (!words) return note({ text: 'This task has no description. Read the original before you start work.' });
  return `<div data-private class="prose" id="task-brief">${markdown(words)}</div>`;
}

/**
 * The task that is open: what it is, where it stands with the agents or how it becomes work for them, what it asks and
 * what agents did with it before.
 * @param {{ task: object|null, loading: boolean, failed: string, requestedId: string, owned: boolean, agents: object, mayStart: boolean, earlierOpen: boolean }} view `agents` is what `withAgents` takes, `owned` whether a Team takes tasks from this list, `mayStart` whether the person may start work.
 * @returns {string}
 */
export function taskDetail({ task, loading, failed, requestedId, owned, agents, mayStart, earlierOpen }) {
  if (loading) return `<div aria-busy="true">${stack([skeleton({ rows: 1, variant: 'text' }), skeleton({ rows: 6, variant: 'text' })], { gap: 'lg' })}</div>`;
  if (!task && failed) return emptyState({ tone: 'danger', icon: 'x-circle', title: 'Could not open this task', body: `<span role="alert">${escape(failed)}</span>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'task-preview', data: { id: requestedId } }) });
  if (!task) return emptyState({ compact: true, icon: 'tasks', title: 'Select a task', body: 'Pick a task from the list to read what it asks.' });
  const link = safeUrl(task.url);
  return section({
    id: 'task-preview', title: task.title, description: facts(task),
    actions: link ? button({ label: task.provider === 'demo' ? 'Open original' : `Open in ${providerName(task.provider)}`, href: link, external: true, size: 'sm', variant: 'ghost' }) : '',
    body: stack([owned ? withAgents({ ...agents, task }) : startFromTask(task, { mayStart }), brief(task), owned ? earlierWork(agents.status, { open: earlierOpen }) : ''], { gap: 'xl' }),
  });
}
