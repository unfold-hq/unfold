import { escape, safeUrl } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as format from '../../core/format.js';
import { trackerName } from '../../core/trackers.js';
import { button, listRow } from '../../core/ui.js';
import { moment } from './reading.js';
import { joinDots, reference } from './words.js';
import { domKey, snoozeSlot } from './snoozed.js';

const sentenceEnd = text => String(text ?? '').trim().replace(/[.\s]+$/, '');

/**
 * Says in plain words why Ploeg could not start a tracker task, and what fixes it, from the refusal's `code`,
 * its board name, its `repo/` labels and the labels the board allows. A code Unfold does not know, and
 * `unclassified`, repeat Ploeg's own reason.
 * @param {{ code?: string, board?: string, labels?: string[], allowedLabels?: string[], reason?: string }} entry
 * @returns {string}
 */
export function refusalSentence(entry) {
  const name = String(entry?.board ?? '').trim().replace(/\s+board$/i, '');
  const board = name ? `the ${name} board` : 'this board';
  const Board = board[0].toUpperCase() + board.slice(1);
  const allowed = Array.isArray(entry?.allowedLabels) ? entry.allowedLabels.filter(label => typeof label === 'string' && label).join(', ') : '';
  const hints = Array.isArray(entry?.labels) ? entry.labels.filter(label => typeof label === 'string' && label.startsWith('repo/')) : [];
  const label = hints[0] || 'Its repo/ label';
  const reason = sentenceEnd(entry?.reason);
  const team = entry?.team ? `Team ${entry.team}` : '';
  switch (entry?.code) {
    case 'label_missing': return `${Board} needs a repo/ label on this task.${allowed ? ` Allowed: ${allowed}.` : ''}`;
    case 'label_not_allowed': return `${label} is not allowed on ${board}.${allowed ? ` Use one of ${allowed}.` : ''}`;
    case 'label_unregistered': return `${label} names no repository Ploeg knows.${allowed ? ` Use one of ${allowed}.` : ' Ask an operator to register it.'}`;
    case 'multiple_labels': return `This task has more than one repo/ label${hints.length > 1 ? ` (${hints.join(', ')})` : ''}. Keep exactly one.${allowed ? ` Allowed: ${allowed}.` : ''}`;
    case 'labels_unread': return `Ploeg could not read this task’s labels, and ${board} routes by label. Take the task off the Team and assign it again.`;
    case 'no_board_rule': return `${label} selects a repository, but Ploeg takes no work from this task’s board. Ask an operator to add the board, or remove the label.`;
    case 'target_not_ready': return `The repository this task selects is not ready for agents: ${sentenceEnd(entry.reason) || 'Ploeg gave no reason'}. Fix the repository, then take the task off the Team and assign it again.`;
    case 'team_unknown': return `${reason || 'The Team field on this task names a Team Ploeg does not know'}. Pick one of the known Teams in the field, then take the task off the Team and assign it again.`;
    case 'team_missing': return `${reason || 'Nothing on this task names a Team: the field is empty, the board pins none and the assignee maps to none'}. Set the Team field, then take the task off the Team and assign it again.`;
    case 'team_cannot_write': return `${reason || `${team || 'The Team'} has no Role that writes code`}. Give the Team a writing Role, or pick another Team.`;
    case 'budget_exhausted': return `${reason || `${team || 'The Team'} has spent its budget for this period`}. Wait for the next period, raise the cap, or pick another Team.`;
    case 'harness_refuses_repository': return `${reason || `A Role of ${team || 'the Team'} runs a harness that refuses this repository`}. Pick a Team on another harness, or remove the file the harness refuses.`;
    case 'binding_paused': return `${reason || `The route that takes this task to ${team || 'its Team'} is paused`}. Resume the route, then take the task off the Team and assign it again.`;
    default: return `Ploeg did not queue this task: ${sentenceEnd(entry?.reason) || 'it gave no reason'}.`;
  }
}

/** Why agents did not take each refused task, by its `provider:externalId`, from a `GET /api/ploeg/now` response. */
export const refusedTasks = data => new Map((Array.isArray(data?.refused) ? data.refused : []).map(entry => [`${entry.provider}:${entry.externalId}`, refusalSentence(entry)]));

/** The part of a refused task's element ids that names it. */
export const refusedKey = entry => domKey(`${entry.provider}-${entry.externalId}`);

/** The button that opens a refused task in its tracker, or '' when Ploeg gave no link. */
export function refusedButton(entry, context) {
  const href = safeUrl(entry.url);
  const tracker = trackerName(entry.provider);
  const label = entry.link === 'task' ? `Open in ${tracker || 'its tracker'}` : `Open ${tracker || 'the tracker'}`;
  return href && entry.link !== 'none' ? button({ id: `now-refused-open-${refusedKey(entry)}`, label, variant: context.leads ? 'primary' : 'secondary', size: 'sm', href, external: true, ariaLabel: `${label}: “${entry.title || entry.externalId}” (opens in a new tab)` }) : '';
}

export function refusalRow(entry, context) {
  const sentence = refusalSentence(entry);
  const ref = entry.externalId ? reference(entry) : '';
  const meta = `${joinDots([escape(entry.team), ref])}<span class="now-why now-why-fix" title="${escape(sentence)}">${escape(sentence)}</span>`;
  const when = moment(entry.refusedAt);
  const row = listRow({ id: `now-row-x-${refusedKey(entry)}`, tone: 'attention', lead: icon('alert'), title: entry.title || `Task ${entry.externalId}`, meta, trail: when === null ? '' : `<span class="now-when"><span class="now-when-label">Refused </span>${format.timeHtml(when, { now: context.now })}</span>` });
  const primary = refusedButton(entry, context);
  const snooze = snoozeSlot(entry, 'task', entry.title || entry.externalId, context);
  return `<li class="now-item">${row}<div class="now-item-actions"${primary ? ' data-primary' : ''}><span class="now-action-primary">${primary}</span><span class="now-action-links">${snooze.toggle}</span></div>${snooze.options}</li>`;
}
