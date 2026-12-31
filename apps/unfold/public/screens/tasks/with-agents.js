import { escape, safeUrl } from '../../core/dom.js';
import { money, plural } from '../../core/format.js';
import { canDoItYourself, canHandOff, canTakeBack, currentWorkItem, followTarget, handoffTrack, ploegChangeFailure, ploegSituation } from '../../core/handoff.js';
import { providerName } from '../../core/lookup.js';
import { spendCapLine } from '../../core/spend-cap.js';
import { displayState, workItemState } from '../../core/states.js';
import { button, callout, cluster, form, progressSteps, row, rows, section, skeleton, stack, statusLine, timeAgo } from '../../components/index.js';
import { teamChoices, teamFacts } from './teams.js';

const progressOf = Object.freeze({ done: 'done', current: 'now', ahead: 'todo' });
const stepOf = ({ label, state, tone }) => ({ title: label, state: progressOf[state], tone: state === 'current' ? tone : undefined });

const settled = ['done', 'withdrawn', 'stale'];
const glyphOf = (item, situation) => item && ['attention', 'review', 'success', 'severe', 'danger'].includes(situation.tone) ? workItemState(item.state).glyph : undefined;

function ownWay(busy) {
  return button({ label: 'I’ll do this myself', variant: 'ghost', action: 'task-own', id: 'task-own', disabled: busy });
}

const lastWork = item => item ? button({ label: `Open Work Item #${item.id}`, href: `#work/${encodeURIComponent(item.id)}`, variant: 'ghost' }) : '';

function handOver({ task, status, busy, team, singleKeys, mayDoIt }) {
  const { teams, demo } = status;
  const chosen = teams.find(({ id }) => id === team) ?? teams[0];
  const pick = teams.length > 1 ? teamChoices(teams, { id: 'task-team', chosen: chosen.id, demo, busy: Boolean(busy) }) : `<input type="hidden" name="team" value="${escape(chosen.id)}"><p class="meta">${escape(teamFacts(chosen, { demo }).join(' · '))}</p>`;
  const note = `Assigns “${chosen.assignee}” in ${providerName(task.provider)}. The agents open a pull request for you; nothing merges without you.${demo ? ` ${spendCapLine(chosen.spendCap, { demo })}.` : ''}`;
  return form({
    name: 'task-handoff', id: 'task-handoff', label: 'Hand this task to agents', fields: pick, note,
    actions: [
      button({ type: 'submit', variant: 'primary', label: busy === 'handoff' ? 'Handing over…' : `Hand to ${chosen.id}`, busy: busy === 'handoff', disabled: Boolean(busy), id: 'task-handoff-submit', kbd: singleKeys ? 'H' : undefined }),
      lastWork(currentWorkItem(status)),
      mayDoIt ? ownWay(Boolean(busy)) : '',
    ],
  });
}

function moves({ status, busy, mayDoIt }) {
  const item = currentWorkItem(status);
  const pull = item?.state === 'awaiting_review' ? safeUrl(item.prUrl) : null;
  const follow = followTarget(status);
  return cluster([
    follow ? '' : lastWork(item),
    pull ? button({ label: 'Review pull request', href: pull, external: true, variant: 'primary', id: 'task-review-pr' }) : '',
    follow ? button({ label: follow.label, href: follow.href, variant: item?.state === 'needs_human' ? 'primary' : 'secondary', id: 'task-follow' }) : '',
    ...(canTakeBack(status) ? status.assignedTeams.map(team => button({ label: busy === 'take-back' ? 'Taking back…' : `Take back from ${team}`, variant: 'ghost', action: 'task-take-back', data: { team }, busy: busy === 'take-back', disabled: Boolean(busy) })) : []),
    mayDoIt ? ownWay(Boolean(busy)) : '',
  ]);
}

function tellMe({ asking }) {
  return cluster([
    '<span class="meta">Unfold can tell you when it is ready or needs you.</span>',
    button({ label: asking ? 'Asking your browser…' : 'Notify me', size: 'sm', action: 'task-notify-on', busy: asking, disabled: asking, id: 'task-notify-on' }),
    button({ label: 'Not now', size: 'sm', variant: 'ghost', action: 'task-notify-later', disabled: asking, id: 'task-notify-later' }),
  ]);
}

/**
 * Where a task stands with the agents and what a person can do about it: hand it over, follow it, take it back or do
 * it themselves.
 * @param {{ task: object, status: object|null, loading: boolean, error: { code?: string, message: string }|null, busy: string, team: string, role?: string, offersNotify: boolean, asking: boolean, singleKeys: boolean }} view
 * @returns {string}
 */
export function withAgents(view) {
  const { task, status, loading, error } = view;
  if (!status) {
    if (error) return `<div role="alert">${callout({ tone: 'danger', title: 'Could not read where this task stands', body: `<p>${escape(error.message)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'task-ploeg-refresh' }) })}</div>`;
    return loading ? skeleton({ rows: 2, variant: 'text' }) : '';
  }
  const item = currentWorkItem(status);
  const track = handoffTrack(status);
  const situation = ploegSituation(status, task);
  const refused = status.available && !status.handoff.allowed && (!item || settled.includes(item.state)) ? status.handoff.reason : '';
  const mayDoIt = canDoItYourself(status, task, view.role);
  const offered = canHandOff(status, task);
  const failure = error ? ploegChangeFailure(error) : null;
  return `<div id="task-agents" aria-busy="${loading ? 'true' : 'false'}">${stack([
    `<div role="status">${statusLine({ text: situation.headline, detail: [situation.next, refused].filter(Boolean).join(' '), tone: situation.tone, live: situation.tone === 'live', icon: glyphOf(item, situation) })}</div>`,
    track ? progressSteps({ label: 'Where this task is with the agents', items: track.steps.map(stepOf) }) : '',
    failure ? `<div role="alert">${callout({ tone: 'danger', title: failure.title, body: `<p>${escape(failure.body)}</p>` })}</div>` : '',
    offered ? handOver({ ...view, mayDoIt }) : moves({ ...view, mayDoIt }),
    track && view.offersNotify ? tellMe(view) : '',
  ], { gap: 'md' })}</div>`;
}

function earlierRow(item) {
  const state = workItemState(displayState(item));
  const pull = safeUrl(item.prUrl);
  return row({
    title: `Work Item #${item.id}`, href: `#work/${encodeURIComponent(item.id)}`, icon: state.glyph, tone: state.tone, text: `${state.label} at ${item.team}`,
    meta: [item.attempts ? escape(plural(item.attempts, 'attempt')) : '', typeof item.spentUsd === 'number' ? escape(typeof item.budgetUsd === 'number' ? `${money(item.spentUsd)} of ${money(item.budgetUsd)}` : money(item.spentUsd)) : ''],
    time: item.updatedAt ? timeAgo(item.updatedAt) : '', controls: pull ? button({ label: 'Pull request', href: pull, external: true, size: 'sm', variant: 'ghost' }) : '',
  });
}

/** What agents did with this task before, folded: the Work Items other than the one that says where it stands. */
export function earlierWork(status, { open = false } = {}) {
  const shown = currentWorkItem(status)?.id;
  const earlier = (status?.workItems ?? []).filter(item => item.id !== shown);
  if (!earlier.length) return '';
  return section({ id: 'task-earlier', title: 'Earlier attempts', level: 3, fold: true, open, note: escape(plural(earlier.length, 'Work Item')), body: rows(earlier.map(earlierRow), { label: 'Earlier Work Items for this task' }) });
}
