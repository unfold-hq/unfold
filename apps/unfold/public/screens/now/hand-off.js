import { escape } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { count as formatCount, money, plural } from '../../core/format.js';
import { button, callout, demoNote, errorCodeNote, skeleton } from '../../core/ui.js';
import { openTaskLabel, trackerOf, trackerOr } from '../../core/trackers.js';
import { spendCapLine, spendCapShort } from '../../core/spend-cap.js';
import { readiness, labelledTeam } from '../../core/start-queue.js';
import { readyBadge } from './up-next.js';

function teamFacts(team, summary, demo) {
  const facts = [];
  if (team.paused) facts.push('paused');
  else facts.push(team.queueDepth > 0 ? `${formatCount(team.queueDepth)} queued` : 'nothing queued');
  const cap = spendCapShort(team.spendCap, { demo });
  if (cap) facts.push(cap);
  if (summary) {
    const runs = summary.runs || {};
    const done = (runs.finished ?? 0) + (runs.failed ?? 0) + (runs.stuck ?? 0);
    facts.push(done ? `${plural(done, 'Run')} in 7 d: ${formatCount(runs.failed ?? 0)} failed, ${formatCount(runs.stuck ?? 0)} stuck` : 'no Run in 7 d');
    facts.push(`${money(summary.spend?.settledUsd ?? 0)} in 7 d`);
  }
  return facts;
}

/**
 * What Now says once a hand-off went through: the Team, the user it assigned in the tracker when known, and how to take it back.
 * @param {string} team
 * @param {string} [assignee] The Team's tracker user.
 * @param {string} [provider] The task's tracker.
 * @returns {string}
 */
export function handedNotice(team, assignee = '', provider = '') {
  const where = trackerOr(provider, 'the tracker');
  const assigned = assignee ? ` “${assignee}” is assigned in ${where}.` : '';
  return `Handed to ${team}.${assigned} Take it back from Now until a worker starts it.`;
}

/**
 * The hand-off sheet: whether the task is ready, the Teams on offer with their roles, queue and last 7 days, what
 * handing it over does, and one button. While Ploeg's answer is loading, the Team list is a skeleton; when Ploeg
 * refuses a hand-off, its reason replaces the button. For a List whose connection Ploeg holds, a person assigns the
 * task in the tracker, so the button opens it there.
 * @param {{ task: object, source: object, repository?: string, status: object|null, statusError?: string, summary?: object|null, team?: string, remembered?: string, busy?: boolean, error?: string, errorCode?: string, room?: object|null, singleKeys?: boolean }} input
 * @returns {string}
 */
export function sheetMarkup({ task, source, repository = '', status, statusError = '', summary = null, team = '', remembered = '', busy = false, error = '', errorCode = '', room = null, singleKeys = false }) {
  const state = readiness(task);
  const ref = task.identifier || `#${task.id}`;
  const tracker = trackerOr(source.provider, 'the tracker');
  const glyph = fact => fact.ok === true ? icon('check') : fact.ok === false ? icon('x-circle') : icon('help-circle');
  const facts = `<ul class="sheet-facts">${state.facts.map(fact => `<li data-ok="${fact.ok === null ? 'unknown' : fact.ok}"><span class="sheet-fact-mark" aria-hidden="true">${glyph(fact)}</span><span>${escape(fact.text)}</span></li>`).join('')}</ul>`;
  const teams = status?.teams || [];
  const chosen = teams.find(entry => entry.id === team) || teams[0];
  const perTeam = new Map((summary?.teams || []).map(entry => [entry.team, entry]));
  let teamBody;
  if (!status && !statusError) teamBody = skeleton({ rows: 2 });
  else if (statusError) teamBody = callout({ tone: 'danger', title: 'Could not ask Ploeg', body: `<p>${escape(statusError)} Nothing was handed over.</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'start-sheet-retry', id: 'start-sheet-retry' }) });
  else if (!teams.length) teamBody = `<p class="sheet-none">${escape(status.handoff?.reason || 'No Team of yours can take this task.')}</p>`;
  else teamBody = `<fieldset class="sheet-teams"><legend class="sr-only">Team</legend>${teams.map((entry, index) => `<label class="sheet-team" for="sheet-team-${escape(entry.id)}"><input type="radio" id="sheet-team-${escape(entry.id)}" name="team" value="${escape(entry.id)}"${entry.id === chosen?.id ? ' checked' : ''}${busy ? ' disabled' : ''}><span class="sheet-team-name">${escape(entry.id)}</span>${entry.id === labelledTeam(task) ? `<span class="sheet-team-why">labelled team/${escape(entry.id)}</span>` : entry.id === remembered ? '<span class="sheet-team-why">last used here</span>' : singleKeys && index < 9 ? `<span class="sheet-team-key" aria-hidden="true">${index + 1}</span>` : ''}<span class="sheet-team-roles">${escape(entry.roles.length ? entry.roles.join(', ') : 'No Roles reported')}</span><span class="sheet-team-facts">${teamFacts(entry, perTeam.get(entry.id), Boolean(status.demo)).map(fact => `<span>${escape(fact)}</span>`).join('')}</span></label>`).join('')}</fieldset>`;
  const allowed = Boolean(status?.available && status.handoff?.allowed && chosen && !status.assignedTeams?.length);
  const held = status?.assignedTeams?.length ? `Already handed to ${status.assignedTeams.join(', ')}.` : status?.message && !status.handoff?.allowed ? status.message : '';
  const refusal = status && !statusError && !allowed && teams.length ? `<p class="sheet-none">${escape(held || status.handoff?.reason || 'Ploeg does not take this task right now.')}</p>` : '';
  const member = source.held?.member ? `“${source.held.member}”` : 'the member Unfold works as';
  const terms = [
    ['Where', repository ? `A branch of ${repository}, then a pull request for your review. Nothing merges without you.` : 'A branch, then a pull request for your review. Nothing merges without you.'],
    ['Budget', chosen ? `${spendCapLine(chosen.spendCap, { demo: Boolean(status.demo) })}. What this task alone may spend is set by the Team’s plan; the Work Item shows it once a Run starts.` : 'Set by the Team in Ploeg. The Work Item shows it once a Run starts.'],
    ['In ' + tracker, source.held ? `You assign ${member} to ${ref}. Unfold holds no ${tracker} token, so it changes nothing there.` : chosen?.assignee ? `Assigns “${chosen.assignee}” to ${ref} in ${tracker} and leaves a comment there. Assigning that user in ${tracker} yourself does the same.` : `Assigns the Team’s user in ${tracker} and leaves a comment there.`],
    ['Next', 'Ploeg queues it for the Team. A worker starts it when one is free; you follow it on Now and on its Work Item page.'],
    ['Take back', source.held ? `Free until a worker starts it: remove ${member} from the task in ${tracker}. After a worker starts it, Cancel on its Work Item page stops it.` : `Free until a worker starts it: Take back on Now or Tasks, which removes ${chosen?.assignee ? `“${chosen.assignee}”` : 'the Team’s user'} in ${tracker} again. After a worker starts it, Cancel on its Work Item page stops it.`],
  ].map(([term, value]) => `<dt>${escape(term)}</dt><dd>${escape(value)}</dd>`).join('');
  const roomWarn = room?.full ? callout({ tone: 'attention', title: `${plural(room.used, 'pull request')} already ${room.used === 1 ? 'waits' : 'wait'} for you`, body: '<p>This queues behind your review. Hand it off anyway, or decide on those first.</p>' }) : '';
  const failure = error ? callout({ tone: 'danger', title: 'Ploeg did not take the hand-off', body: `<p>${escape(error)} Nothing changed in ${escape(tracker)}.</p>${errorCodeNote(errorCode)}` }) : '';
  const submit = source.held ? (task.url ? button({ label: openTaskLabel(source.provider), href: task.url, external: true, variant: 'primary', id: 'sheet-submit' }) : '') : button({ type: 'submit', variant: 'primary', icon: 'arrow', label: busy ? 'Handing over…' : chosen ? `Hand to ${chosen.id}` : 'Hand off', busy, disabled: busy || !allowed, id: 'sheet-submit', kbd: allowed && !busy ? '↵' : undefined });
  const demo = trackerOf(source.provider)?.fixture ? demoNote('Fixture task · Ploeg cannot receive it, so nothing is handed over') : '';
  return `<form data-form="start-handoff" class="sheet" novalidate aria-labelledby="sheet-title"><input type="hidden" name="source" value="${escape(source.id)}"><input type="hidden" name="task" value="${escape(task.id)}"><header class="dialog-header sheet-header"><div class="sheet-heading"><p class="sheet-eyebrow">Hand off · ${escape(ref)}${source.name ? ` · ${escape(source.name)}` : ''}</p><h2 id="sheet-title">${escape(task.title || `Task ${task.id}`)}</h2></div><button type="button" class="button ghost icon-only" data-action="close-dialog" aria-label="Close" title="Close">${icon('x')}</button></header><div class="dialog-body sheet-body">${demo}<section class="sheet-section" aria-labelledby="sheet-ready"><h3 class="sheet-label" id="sheet-ready">Ready? ${readyBadge(state)}</h3>${facts}${task.url ? `<p class="sheet-open"><a href="${escape(task.url)}" target="_blank" rel="noopener noreferrer" data-link-out="tracker">${escape(`${openTaskLabel(source.provider)} to edit the brief`)}${icon('external')}<span class="sr-only"> (opens in a new tab)</span></a></p>` : ''}</section><section class="sheet-section" aria-labelledby="sheet-team"><h3 class="sheet-label" id="sheet-team">${source.held ? 'Hand over' : 'Team'}</h3>${teamBody}${refusal}</section><section class="sheet-section" aria-labelledby="sheet-terms"><h3 class="sheet-label" id="sheet-terms">What happens</h3><dl class="sheet-terms">${terms}</dl></section>${roomWarn}${failure}</div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog', variant: 'ghost' })}${submit}</footer></form>`;
}
