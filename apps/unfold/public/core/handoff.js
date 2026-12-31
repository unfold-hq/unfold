import { finishedByItsPerson, ownWorkOf, ownWorkWords, whoDoesIt } from './own-work.js';
import { withdrawnReason, workItemState } from './states.js';

const settled = ['done', 'withdrawn', 'stale'];
const moving = ['ingested', 'queued', 'leased'];
const waiting = ['awaiting_review', 'needs_human'];

/** The Work Item that says where a task stands with Ploeg: the first one still in progress, otherwise the most recent. */
export function currentWorkItem(status) { return status?.workItems?.find(item => !settled.includes(item.state)) || status?.workItems?.[0]; }

/**
 * Whether Ploeg stopped the last work on a task that is still assigned to a Team: an operator cancelled it, or Ploeg
 * gave up on it. Ploeg starts nothing for that old assignment. False once the task was unassigned and assigned again,
 * or when this browser handed it over a moment ago (`status.justHanded`).
 * @param {object} status
 * @returns {boolean}
 */
export function stoppedWhileAssigned(status) {
  if (!status?.assignedTeams?.length || status.justHanded) return false;
  const item = currentWorkItem(status);
  return item?.state === 'stale' || (item?.state === 'withdrawn' && item.closeReason !== 'withdrawn_unassigned');
}

/**
 * The hand-off track of a task: Handed over, Queued, Running, then Ready for review (or Needs you, or Done), with
 * the step the work has reached. Null when the task is not with Ploeg: never handed over, withdrawn, cancelled or
 * stopped retrying, or a person does it themselves.
 * @param {object} status A task's Ploeg status (`GET /api/task-sources/:source/tasks/:id/ploeg`).
 * @returns {{ at: number, tone: string, team: string, workItemId: string, steps: { id: string, label: string, detail: string, state: 'done'|'current'|'ahead', tone: string }[] } | null}
 */
export function handoffTrack(status) {
  if (!status?.available) return null;
  const item = currentWorkItem(status);
  if (ownWorkOf(item) || finishedByItsPerson(item)) return null;
  const live = item && !settled.includes(item.state) ? item : null;
  const done = item?.state === 'done' ? item : null;
  if (!live && !done && (!status.assignedTeams.length || stoppedWhileAssigned(status))) return null;
  const team = live?.team || done?.team || status.assignedTeams[0];
  const ahead = status.teams.find(entry => entry.id === team)?.queueDepth;
  const plan = {
    listing: { at: 1, tone: 'neutral', detail: 'Waiting for Ploeg to pick up the assignment' },
    ingested: { at: 1, tone: 'neutral', detail: 'Ploeg is preparing it for the queue' },
    queued: { at: 1, tone: 'neutral', detail: typeof ahead === 'number' && ahead > 1 ? `Waiting for a ${team} worker · ${ahead} in the queue` : `Waiting for a ${team} worker` },
    leased: { at: 2, tone: 'live', detail: 'An agent is working on it' },
    awaiting_review: { at: 3, tone: 'review', detail: 'A pull request waits for you' },
    needs_human: { at: 3, tone: 'attention', detail: 'Ploeg stopped and waits for your decision' },
    done: { at: 4, tone: 'success', detail: '' },
  }[done ? 'done' : live ? live.state : 'listing'] || { at: 2, tone: 'neutral', detail: '' };
  const last = done ? 'Done' : live?.state === 'needs_human' ? 'Needs you' : 'Ready for review';
  const labels = [['handed', 'Handed over'], ['queued', 'Queued'], ['running', 'Running'], ['ready', last]];
  const steps = labels.map(([id, label], index) => {
    const state = index < plan.at ? 'done' : index === plan.at ? 'current' : 'ahead';
    return { id, label, detail: state === 'current' ? plan.detail : index === 0 ? `To ${team}` : '', state, tone: state === 'current' ? plan.tone : state === 'done' ? 'success' : 'neutral' };
  });
  return { at: plan.at, tone: plan.tone, team, workItemId: (live || done)?.id || '', steps };
}

/** A key that changes whenever the track moves on, so the page can tell a new step from a repeated read. */
export function trackKey(track) { return track ? `${track.workItemId}:${track.at}:${track.tone}` : ''; }

/**
 * The one link that takes you to the work after a hand-off: the pull request when it waits for review, otherwise the
 * Work Item page. Null while Ploeg has not listed a Work Item yet.
 * @param {object} status
 * @returns {{ href: string, label: string, external: boolean, icon: string } | null}
 */
export function followTarget(status) {
  const track = handoffTrack(status);
  if (!track?.workItemId) return null;
  const state = currentWorkItem(status)?.state;
  const label = state === 'needs_human' ? `Decide on Work Item #${track.workItemId}` : ['done', 'awaiting_review'].includes(state) ? `Open Work Item #${track.workItemId}` : `Follow Work Item #${track.workItemId}`;
  return { href: `#work/${encodeURIComponent(track.workItemId)}`, label, external: false, icon: 'arrow' };
}

/**
 * How long the Tasks page waits before it reads a task's Ploeg status again: quickly while the hand-off moves through
 * Handed over and Queued, slower while an agent runs, and not at all once the work waits on a person or settled.
 * @param {object|null} status
 * @returns {number|null} Milliseconds, or null to stop.
 */
export function followDelay(status) {
  const track = handoffTrack(status);
  if (!track) return null;
  if (track.at <= 1) return 3000;
  if (track.at === 2) return 15000;
  return null;
}

const ownWords = entry => { const own = ownWorkWords(entry); return own ? { own } : {}; };

/**
 * Where each tracker task stands with Ploeg, from a `GET /api/ploeg/now` response: a Map from `provider:externalId`
 * to the Work Item's id, state and Team, with `own` in words when a person does it themselves. Waiting Work Items win
 * over active ones; proposals are left out.
 * @param {object|null} data
 * @returns {Map<string, { id: string, state: string, team: string, own?: NonNullable<ReturnType<typeof ownWorkWords>> }>}
 */
export function taskStandings(data) {
  const map = new Map();
  const add = list => {
    for (const entry of Array.isArray(list) ? list : []) {
      if (!entry?.provider || !entry.externalId || ![...moving, ...waiting].includes(entry.state)) continue;
      const key = `${entry.provider}:${entry.externalId}`;
      if (!map.has(key)) map.set(key, { id: String(entry.id), state: entry.state, team: entry.team || '', ...ownWords(entry) });
    }
  };
  if (!data?.errors?.waiting) { add(data?.waiting); add(data?.own); }
  if (!data?.errors?.active) add(data?.active);
  return map;
}

/**
 * The standing a task's own Ploeg status gives it, which is fresher than the Now list: the current Work Item while it
 * is in progress, `handed` while a Team holds the assignment Ploeg has not listed yet, otherwise null.
 * @param {object|null} status
 * @returns {{ id: string, state: string, team: string, own?: ReturnType<typeof ownWorkWords> } | null}
 */
export function standingFromStatus(status) {
  if (!status?.available) return null;
  const item = currentWorkItem(status);
  if (item && [...moving, ...waiting].includes(item.state)) return { id: String(item.id), state: item.state, team: item.team, ...ownWords(item) };
  if (status.assignedTeams?.length && !stoppedWhileAssigned(status) && (!item || settled.includes(item.state))) return { id: '', state: 'handed', team: status.assignedTeams[0] };
  return null;
}

/**
 * What a task's standing reads as in a list: the words, the Team, and the mark in front of them. Words name who does it
 * themselves, or the state, also before Ploeg lists the work.
 * @param {{ state: string, team: string, own?: ReturnType<typeof ownWorkWords> } | null | undefined} standing
 * @returns {{ words: string, team: string, icon?: string, live?: boolean, tone?: string } | null}
 */
export function standingWords(standing) {
  if (!standing) return null;
  if (standing.own) return { words: standing.own.chip, team: '', icon: standing.own.glyph, tone: standing.own.tone };
  if (standing.state === 'handed') return { words: 'Handed over', team: standing.team, icon: 'arrow' };
  const { label, glyph, live, tone } = workItemState(standing.state);
  return { words: label, team: standing.team, icon: glyph, live: Boolean(live), tone };
}

/** The filters of the task list: every task, those not with Ploeg, and those with Ploeg. */
export const taskFilters = Object.freeze([{ id: 'all', label: 'All' }, { id: 'idle', label: 'Not started' }, { id: 'ploeg', label: 'With Ploeg' }]);

/** Whether `task` passes the filter `id`, given its standing (or none). */
export function passesFilter(id, standing) {
  if (id === 'idle') return !standing;
  if (id === 'ploeg') return Boolean(standing);
  return true;
}

/**
 * Whether the Ploeg card offers to notify you when the work you handed over is ready: the work is in progress, desktop
 * notifications are `off` but could be turned on, and you have not said "Not now" in this browser.
 * @param {object|null} status
 * @param {'unsupported'|'insecure'|'denied'|'off'|'on'} notifications
 * @param {boolean} dismissed
 * @returns {boolean}
 */
export function offersNotify(status, notifications, dismissed) {
  const track = handoffTrack(status);
  return Boolean(track) && track.at < 3 && notifications === 'off' && !dismissed;
}

/** Whether the Ploeg card offers a hand-off: Ploeg answered and allows it, the task is open, no team holds it, and a team is on offer. */
export function canHandOff(status, task) {
  const item = currentWorkItem(status);
  return status.available && status.handoff.allowed && task.status === 'open' && !status.assignedTeams.length && (!item || settled.includes(item.state)) && status.teams.length > 0;
}

/** Whether the Ploeg card offers taking the task back: a team's tracker user is on it and Ploeg has not started. */
export function canTakeBack(status) {
  const item = currentWorkItem(status);
  return status.available && status.handoff.allowed && status.assignedTeams.length > 0 && (!item || item.state === 'queued' || settled.includes(item.state));
}

/** How a refused hand-off or take-back reads: a tracker token without write access is named as the cause, with its fix, and nothing claims the change was made. */
export function ploegChangeFailure(error) {
  if (error.code === 'task_write_forbidden') return { title: 'The Unfold token cannot change this task’s assignees', body: `Nothing changed on the task. ${error.message}` };
  return { title: 'Ploeg did not take that change', body: error.message };
}

/** Where a task stands with Ploeg: a headline, the next step and the tone of the state it reports. */
export function ploegSituation(status, task) {
  if (!status.available) return { tone: 'neutral', headline: status.message || 'Ploeg status is unavailable.', next: '' };
  const item = currentWorkItem(status);
  const own = ownWorkWords(item);
  if (own) return { tone: own.tone, headline: `${own.chip}`, next: item.ownWork.mine ? 'The Work Item has your branch and your pull request. There you can also let agents finish it.' : 'They do it themselves, without agents.' };
  if (item && !settled.includes(item.state)) {
    const team = item.team;
    switch (item.state) {
      case 'queued': return { tone: 'neutral', headline: `Queued for team ${team}`, next: `Ploeg starts it when a ${team} worker is free. You can take it back until then.` };
      case 'ingested': return { tone: 'neutral', headline: `Received by team ${team}`, next: 'Ploeg is preparing it for the queue.' };
      case 'leased': return { tone: 'live', headline: `Running in team ${team}`, next: 'Follow its Runs on the Work Item page.' };
      case 'awaiting_review': return { tone: 'review', headline: 'Ready for your review', next: 'Review and merge it on the forge, or request changes there.' };
      case 'needs_human': return { tone: 'attention', headline: `Needs you: team ${team} stopped`, next: 'Open the Work Item to read why, then decide how to continue.' };
      case 'proposed': return { tone: 'neutral', headline: 'An agent proposed this as follow-up work', next: 'Approve or reject it under Proposed.' };
      default: return { tone: workItemState(item.state).tone, headline: `${workItemState(item.state).label} in team ${team}`, next: '' };
    }
  }
  const held = stoppedWhileAssigned(status) ? `The task is still assigned to ${status.assignedTeams.join(', ')}, so take it back first and then hand it over again.` : '';
  if (status.assignedTeams.length && !held) return { tone: 'neutral', headline: `Assigned to ${status.assignedTeams.join(', ')}`, next: 'Ploeg normally queues it within seconds. If this stays, check the board’s webhook and routing in Ploeg.' };
  const again = canHandOff(status, task);
  if (finishedByItsPerson(item)) return { tone: 'success', headline: `${item.ownWork.mine ? 'You' : whoDoesIt(item.ownWork)} finished this`, next: '' };
  if (item?.state === 'done') return { tone: 'success', headline: `Done by team ${item.team}`, next: task.status === 'open' && again ? 'The task is still open in the tracker. Hand it over again if more work is needed.' : '' };
  if (item?.state === 'withdrawn') return { tone: 'neutral', headline: `Withdrawn from team ${item.team}`, next: held ? `${withdrawnReason(item.closeReason) ?? 'Ploeg stopped the work.'} ${held}` : again ? 'Hand it over again when it is ready.' : '' };
  if (item?.state === 'stale') return { tone: 'severe', headline: `Stopped retrying in team ${item.team}`, next: held ? `Open the Work Item to read why. ${held}` : 'Open the Work Item to read why. Hand it over again once the cause is fixed.' };
  if (task.status !== 'open') return { tone: 'neutral', headline: 'This task is closed in the tracker', next: 'Reopen it there before you hand it to Ploeg.' };
  return { tone: 'neutral', headline: 'Not with Ploeg yet', next: '' };
}

const undecided = ['needs_human', ...settled];

/** Whether the Ploeg card offers doing the task yourself: it is open, no agent has it or is about to, nobody else does it and no pull request waits for a review. */
export function canDoItYourself(status, task, role) {
  const item = currentWorkItem(status);
  return status.available && !status.demo && Boolean(role) && role !== 'viewer' && task.status === 'open' && !ownWorkOf(item) && (item ? undecided.includes(item.state) : !status.assignedTeams.length);
}

/** The sentence a screen reader hears when the hand-off track moves: where the task is now and what happens next. */
export function trackSentence(task, track) {
  const current = track.steps.find(step => step.state === 'current');
  const title = task?.title ? `“${task.title}”` : 'This task';
  if (!current) return `${title} is done.`;
  return `${title}: ${current.label}${current.detail ? `. ${current.detail}` : ''}.`;
}
