import { button, cluster, field, note } from '../../core/ui.js';
import { escape } from '../../core/dom.js';

/**
 * One choice above a list, with everything as its first answer.
 * @param {{ id: string, label: string, all: string, options: (string|{ value: string, label: string })[], value?: string, blocked?: string }} filter `blocked` says why the choice cannot be made now.
 */
export const choiceFilter = ({ id, label, all, options, value = '', blocked = '' }) => field({ id, label, inline: true, type: 'select', value, options: [{ value: '', label: all }, ...options], disabled: Boolean(blocked), hint: blocked || undefined });

/** The choice of one Team. */
export const teamFilter = (id, teams, team) => choiceFilter({ id, label: 'Team', all: 'All Teams', options: teams, value: team });

/**
 * The end of a list that is read page by page: a button for what is older, or why there is none, and how much is shown.
 * @param {{ id: string, action: string, more: boolean, covered: boolean, busy: boolean, filling: boolean, outside: string, last: string, loaded: string }} list `covered` says that what is older falls outside the period.
 */
export function listEnd({ id, action, more, covered, busy, filling, outside, last, loaded }) {
  const older = more && !covered ? button({ id, action, size: 'sm', icon: 'chevron-down', label: filling ? 'Reaching the start of the range' : 'Load older', busy: busy || filling }) : note({ text: covered ? outside : last });
  return cluster([older, `<span class="meta">${escape(loaded)}</span>`], { align: 'between' });
}
