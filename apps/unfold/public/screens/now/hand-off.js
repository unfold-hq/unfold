import { escape } from '../../core/dom.js';
import { count as formatCount, money, plural } from '../../core/format.js';
import { button, callout, choices, demoNote, dialogFrame, dl, errorCodeNote, kbd, note, section, skeleton, stack } from '../../components/index.js';
import { openTaskLabel, trackerOf, trackerOr } from '../../core/trackers.js';
import { spendCapLine, spendCapShort } from '../../core/spend-cap.js';
import { readiness, labelledTeam } from '../../core/start-queue.js';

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

const factGlyph = ok => ok === true ? 'check' : ok === false ? 'x-circle' : 'help-circle';

function readyPart(task, source) {
  const state = readiness(task);
  const open = task.url ? `<p><a href="${escape(task.url)}" target="_blank" rel="noopener noreferrer" data-link-out="tracker">${escape(`${openTaskLabel(source.provider)} to edit the brief`)}<span class="sr-only"> (opens in a new tab)</span></a></p>` : '';
  return section({ id: 'sheet-ready', title: state.label, level: 3, body: [stack(state.facts.map(({ ok, text }) => note({ icon: factGlyph(ok), text })), { gap: 'xs' }), open] });
}

const chosenWhy = (entry, { labelled, remembered }) => entry.id === labelled ? `labelled team/${entry.id}` : entry.id === remembered ? 'last used here' : '';

function teamPart({ status, statusError, teams, chosen, summary, labelled, remembered, busy, singleKeys }) {
  if (statusError) return callout({ tone: 'danger', title: 'Could not ask Ploeg', body: `<p>${escape(statusError)} Nothing was handed over.</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'start-sheet-retry', id: 'start-sheet-retry' }) });
  if (!status) return skeleton({ rows: 2 });
  if (!teams.length) return note({ text: status.handoff?.reason || 'No Team of yours can take this task.' });
  const perTeam = new Map((summary?.teams || []).map(entry => [entry.team, entry]));
  return choices({
    name: 'team', id: 'sheet-team', legend: 'Team', legendHidden: true, value: chosen?.id, disabled: busy,
    options: teams.map((entry, index) => {
      const why = chosenWhy(entry, { labelled, remembered });
      const facts = [why, entry.roles.length ? entry.roles.join(', ') : 'No Roles reported', ...teamFacts(entry, perTeam.get(entry.id), Boolean(status.demo))].filter(Boolean);
      return { value: entry.id, label: entry.id, hint: facts.join(' · '), detailHtml: singleKeys && index < 9 ? kbd(String(index + 1)) : '' };
    }),
  });
}

function refusalOf({ status, statusError, teams, allowed }) {
  if (!status || statusError || allowed || !teams.length) return '';
  const held = status.assignedTeams?.length ? `Already handed to ${status.assignedTeams.join(', ')}.` : status.message && !status.handoff?.allowed ? status.message : '';
  return callout({ tone: 'attention', body: `<p>${escape(held || status.handoff?.reason || 'Ploeg does not take this task right now.')}</p>` });
}

function termsOf({ source, ref, tracker, repository, chosen, demo }) {
  const member = source.held?.member ? `“${source.held.member}”` : 'the member Unfold works as';
  const assignee = chosen?.assignee ? `“${chosen.assignee}”` : 'the Team’s user';
  return [
    ['Where', `A branch${repository ? ` of ${repository}` : ''}, then a pull request for your review. Nothing merges without you.`],
    ['Budget', chosen ? `${spendCapLine(chosen.spendCap, { demo })}. What this task alone may spend is set by the Team’s plan; the Work Item shows it once a Run starts.` : 'Set by the Team in Ploeg. The Work Item shows it once a Run starts.'],
    [`In ${tracker}`, source.held ? `You assign ${member} to ${ref}. Unfold holds no ${tracker} token, so it changes nothing there.` : chosen?.assignee ? `Assigns ${assignee} to ${ref} in ${tracker} and leaves a comment there. Assigning that user in ${tracker} yourself does the same.` : `Assigns the Team’s user in ${tracker} and leaves a comment there.`],
    ['Next', 'Ploeg queues it for the Team. A worker starts it when one is free; you follow it on Now and on its Work Item page.'],
    ['Take back', source.held ? `Free until a worker starts it: remove ${member} from the task in ${tracker}. After a worker starts it, Cancel on its Work Item page stops it.` : `Free until a worker starts it: Take back on Now or Tasks, which removes ${assignee} in ${tracker} again. After a worker starts it, Cancel on its Work Item page stops it.`],
  ];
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
  const ref = task.identifier || `#${task.id}`;
  const tracker = trackerOr(source.provider, 'the tracker');
  const teams = status?.teams || [];
  const chosen = teams.find(entry => entry.id === team) || teams[0];
  const allowed = Boolean(status?.available && status.handoff?.allowed && chosen && !status.assignedTeams?.length);
  const demo = Boolean(status?.demo);
  const picked = teamPart({ status, statusError, teams, chosen, summary, labelled: labelledTeam(task), remembered, busy, singleKeys });
  const submit = source.held
    ? task.url ? button({ label: openTaskLabel(source.provider), href: task.url, external: true, variant: 'primary', id: 'sheet-submit' }) : ''
    : button({ type: 'submit', variant: 'primary', label: busy ? 'Handing over…' : chosen ? `Hand to ${chosen.id}` : 'Hand off', busy, disabled: !allowed, id: 'sheet-submit', kbd: allowed && !busy ? '↵' : undefined });
  return dialogFrame({
    title: task.title || `Task ${task.id}`, titleId: 'sheet-title', subtitle: `Hand off ${[ref, source.name].filter(Boolean).join(' in ')}`, form: 'start-handoff',
    body: [
      trackerOf(source.provider)?.fixture ? demoNote('Fixture task · Ploeg cannot receive it, so nothing is handed over') : '',
      readyPart(task, source),
      section({ id: 'sheet-team-part', title: source.held ? 'Hand over' : 'Team', level: 3, body: [picked, refusalOf({ status, statusError, teams, allowed })] }),
      section({ id: 'sheet-terms', title: 'What happens', level: 3, body: dl(termsOf({ source, ref, tracker, repository, chosen, demo }).map(([term, value]) => [term, escape(value)]), { rows: true }) }),
      room?.full ? callout({ tone: 'attention', title: `${plural(room.used, 'pull request')} already ${room.used === 1 ? 'waits' : 'wait'} for you`, body: '<p>This queues behind your review. Hand it off anyway, or decide on those first.</p>' }) : '',
      error ? callout({ tone: 'danger', title: 'Ploeg did not take the hand-off', body: `<p>${escape(error)} Nothing changed in ${escape(tracker)}.</p>${errorCodeNote(errorCode)}` }) : '',
    ],
    actions: [button({ label: 'Cancel', action: 'close-dialog', variant: 'ghost' }), submit],
  });
}
