import { button, callout, cluster } from '../../components/index.js';

/**
 * How a task from a list no Team takes work from becomes work for the agents: Start work opens with its text.
 * @param {{ status: string }} task
 * @param {{ mayStart: boolean }} options
 * @returns {string}
 */
export function startFromTask(task, { mayStart }) {
  if (!mayStart) return '';
  if (task.status === 'closed') return callout({ title: 'This task is closed', body: '<p>Reopen it in its tracker before you give it to the agents.</p>' });
  return cluster([button({ label: 'Start work on this', icon: 'plus', variant: 'primary', action: 'task-start', id: 'task-start' }), '<span class="meta">Opens Start work with this text. The task itself stays as it is.</span>']);
}
