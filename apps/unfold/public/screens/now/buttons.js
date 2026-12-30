import { safeUrl } from '../../core/dom.js';
import { waitingGroup, sessionDriven, sessionReason, infraFault } from '../../core/reasons.js';
import { changeRequest } from '../../core/change-request.js';
import { trackerName } from '../../core/trackers.js';
import { heldByTracker } from '../../core/terms.js';
import { grafanaTeam } from '../../core/observability.js';
import { button } from '../../core/ui.js';
import { asksItsPerson } from '../../core/own-work.js';
import { openTarget, lastFailureOf } from './words.js';
import { snoozeSlot } from './snoozed.js';

const pullRequestCodes = new Set(['checks_not_passed', 'ci_not_finished', 'ci_not_passed', 'pull_request_closed', 'merged_untracked']);
const secondary = options => button({ variant: 'ghost', size: 'sm', ...options });

function drivingSession(entry, sessions) {
  return (sessions || []).filter(session => String(session.execution?.workItemId ?? '') === String(entry.id)).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] || null;
}

/**
 * The buttons a waiting Work Item offers: `primary` is the one that moves it on, or '' when only its page helps, and
 * `more` the others. `context.leads` draws the primary one as the button of the page.
 * @returns {{ primary: string, more: string[], snooze: { toggle: string, options: string } }}
 */
export function waitingButtons(entry, context, reason) {
  const title = entry.title || `Work Item ${entry.id}`;
  const stopped = waitingGroup(entry) === 'needs' && entry.state !== 'awaiting_review';
  const pr = safeUrl(entry.pullRequestUrl);
  const request = changeRequest(pr);
  const failedCi = reason?.code === 'ci_failed';
  const session = stopped && (sessionReason(reason) || sessionDriven(entry));
  const retry = context.retryHere && stopped && !entry.question?.text && reason?.requeue && !session;
  const infra = stopped && !entry.question?.text ? infraFault(reason, lastFailureOf(entry, context)) : null;
  const lead = context.leads ? 'primary' : 'secondary';
  let primary = '';
  const more = [];
  if (pr && (entry.state === 'awaiting_review' || reason?.code === 'approved_to_merge')) primary = button({ variant: lead, id: `now-pr-${entry.id}`, label: failedCi ? 'Failing checks' : `${request.noun[0].toUpperCase()}${request.noun.slice(1)}`, icon: failedCi ? 'x-circle' : 'pull-request', size: 'sm', href: pr, external: true, ariaLabel: failedCi ? `Open the ${request.noun} for “${title}” to see why CI did not pass (opens in a new tab)` : `Open the ${request.noun} for “${title}” (opens in a new tab)` });
  if (entry.state === 'needs_human' && entry.question?.text) primary = button({ variant: lead, id: `now-answer-${entry.id}`, label: 'Answer', icon: 'send', size: 'sm', href: `#work/${encodeURIComponent(entry.id)}?answer=open`, ariaLabel: `Answer the question on “${title}”` });
  if (entry.state === 'proposed') primary = button({ variant: lead, id: `now-decide-${entry.id}`, label: 'Approve or reject', icon: 'arrow', size: 'sm', href: `#proposed?id=${encodeURIComponent(entry.id)}`, ariaLabel: `Approve or reject “${title}” on Proposed` });
  if (session && !entry.question?.text) {
    const found = drivingSession(entry, context.sessions);
    primary = button({ variant: lead, id: `now-session-${entry.id}`, label: found ? 'Open session' : 'Open Sessions', icon: 'sessions', size: 'sm', href: found ? `#session/${encodeURIComponent(found.id)}` : '#sessions', ariaLabel: found ? `Open the session that drives “${title}”` : `Open Sessions to find the session that drives “${title}”` });
  }
  const retryButton = variant => button({ id: `now-retry-item-${entry.id}`, label: 'Try again', icon: 'refresh', size: 'sm', variant, action: 'loop-retry', data: { id: entry.id }, ariaLabel: `Try “${title}” again` });
  if (retry && infra) {
    primary = button({ variant: lead, id: `now-status-${entry.id}`, label: 'Check Status', icon: 'monitor', size: 'sm', href: '#status', ariaLabel: `Check Status before you try “${title}” again` });
    more.push(retryButton('ghost'));
  } else if (retry) primary = retryButton(lead);
  else if (infra && !primary && !session) primary = button({ variant: lead, id: `now-status-${entry.id}`, label: 'Check Status', icon: 'monitor', size: 'sm', href: '#status', ariaLabel: `Check Status for “${title}”` });
  if (asksItsPerson(entry) && openTarget(entry)?.label === 'pull request') primary = button({ variant: lead, id: `now-pr-${entry.id}`, label: `Open ${request.noun}`, icon: 'pull-request', size: 'sm', href: openTarget(entry).href, external: true, ariaLabel: `Open the ${request.noun} for “${title}” (opens in a new tab)` });
  if (stopped && pr && pullRequestCodes.has(reason?.code)) more.push(secondary({ id: `now-pr-${entry.id}`, label: `Open ${request.noun}`, icon: 'pull-request', href: pr, external: true, ariaLabel: `Open the ${request.noun} for “${title}” (opens in a new tab)` }));
  const closing = reason?.code === 'pull_request_closed' || reason?.code === 'merged_untracked';
  const live = Boolean(entry.latestShift && !entry.latestShift.closedAt) || Boolean(context.leftover?.has(String(entry.id)));
  if (stopped && context.canCancel && !session && (live || !heldByTracker(entry))) more.push(secondary({ id: `now-cancel-${entry.id}`, label: closing ? 'Close Work Item' : 'Cancel', icon: 'x-circle', action: 'now-cancel', data: { id: entry.id }, ariaLabel: `${closing ? 'Close' : 'Cancel'} “${title}”: withdraw it from Ploeg` }));
  const tracker = safeUrl(entry.url);
  if (tracker) {
    const name = trackerName(entry.provider);
    const where = name || 'the tracker';
    more.push(stopped && closing && !live && !session
      ? secondary({ id: `now-tracker-${entry.id}`, label: name ? `Close in ${name}` : 'Close the task', icon: 'x-circle', href: tracker, external: true, ariaLabel: `Close “${title}” in ${where}: Ploeg withdraws a stopped Work Item once its task is closed (opens in a new tab)` })
      : secondary({ id: `now-tracker-${entry.id}`, label: name ? `Open in ${name}` : 'Open the task', href: tracker, external: true, ariaLabel: `Open “${title}” in ${where} (opens in a new tab)` }));
  }
  const grafana = infraFault(reason) || infra ? grafanaTeam(entry.team, context.grafanaUrl) : null;
  if (grafana) more.push(secondary({ id: `now-grafana-${entry.id}`, label: 'Grafana', icon: 'activity', href: grafana, external: true, ariaLabel: `Open Grafana for the ${entry.team} Team (opens in a new tab)` }));
  const snooze = waitingGroup(entry) === 'needs' ? snoozeSlot(entry, 'work', title, context) : { toggle: '', options: '' };
  return { primary, more, snooze };
}

export function retryHere(reason, context) {
  if (!context.retryHere || !reason?.requeue) return reason;
  return { ...reason, requeue: 'Then press Try again.', action: `${reason.fix} Then press Try again.` };
}
