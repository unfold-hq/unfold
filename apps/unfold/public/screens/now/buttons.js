import { safeUrl } from '../../core/dom.js';
import { waitingGroup, sessionDriven, sessionReason, infraFault } from '../../core/reasons.js';
import { changeRequest } from '../../core/change-request.js';
import { trackerName } from '../../core/trackers.js';
import { heldByTracker } from '../../core/terms.js';
import { grafanaTeam } from '../../core/observability.js';
import { button } from '../../components/index.js';
import { asksItsPerson } from '../../core/own-work.js';
import { openTarget, lastFailureOf } from './words.js';
import { snoozeMenu } from './snoozed.js';

const pullRequestCodes = new Set(['checks_not_passed', 'ci_not_finished', 'ci_not_passed', 'pull_request_closed', 'merged_untracked']);
const secondary = options => button({ size: 'sm', ...options });

function drivingSession(entry, sessions) {
  return (sessions || []).filter(session => String(session.execution?.workItemId ?? '') === String(entry.id)).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] || null;
}

const capital = text => text[0].toUpperCase() + text.slice(1);
const noun = facts => facts.request.noun;

function factsOf(entry, context, reason) {
  const stopped = waitingGroup(entry) === 'needs' && entry.state !== 'awaiting_review';
  const asked = Boolean(entry.question?.text);
  const session = stopped && (sessionReason(reason) || sessionDriven(entry));
  const pr = safeUrl(entry.pullRequestUrl);
  return {
    title: entry.title || `Work Item ${entry.id}`, stopped, asked, session, pr, request: changeRequest(pr),
    retry: Boolean(context.retryHere && stopped && !asked && reason?.requeue && !session),
    infra: stopped && !asked ? infraFault(reason, lastFailureOf(entry, context)) : null,
    answered: stopped && !asked && reason?.code === 'nothing_changed',
  };
}

const retryButton = (entry, title, variant) => button({ variant, size: 'sm', id: `now-retry-item-${entry.id}`, label: 'Try again', action: 'loop-retry', data: { id: entry.id }, ariaLabel: `Try “${title}” again` });

function sessionButton(entry, { title }, context, lead) {
  const found = drivingSession(entry, context.sessions);
  return found
    ? lead({ id: `now-session-${entry.id}`, label: 'Open session', href: `#session/${encodeURIComponent(found.id)}`, ariaLabel: `Open the session that drives “${title}”` })
    : lead({ id: `now-session-${entry.id}`, label: 'Open Sessions', href: '#sessions', ariaLabel: `Open Sessions to find the session that drives “${title}”` });
}

const choosesVersion = (entry, { pr }, reason) => Boolean(pr) && entry.state === 'awaiting_review' && entry.awaitsChoice === true && reason?.code !== 'ci_failed';

/** The one button that moves a waiting Work Item on, '' when only its page helps. */
function firstChoice(entry, context, reason, facts) {
  const { title, asked, session, pr, retry, infra, answered } = facts;
  const variant = context.leads ? 'primary' : 'secondary';
  const lead = options => button({ variant, size: 'sm', ...options });
  const target = asksItsPerson(entry) ? openTarget(entry) : null;
  if (target?.label === 'pull request') return lead({ id: `now-pr-${entry.id}`, label: `Open ${noun(facts)}`, href: target.href, external: true, ariaLabel: `Open the ${noun(facts)} for “${title}” (opens in a new tab)` });
  if (retry && infra) return lead({ id: `now-status-${entry.id}`, label: 'Check Status', href: '#status', ariaLabel: `Check Status before you try “${title}” again` });
  if (answered) return lead({ id: `now-read-${entry.id}`, label: 'Read the answer', href: `#work/${encodeURIComponent(entry.id)}`, ariaLabel: `Read the answer to “${title}”` });
  if (retry) return retryButton(entry, title, variant);
  if (session && !asked) return sessionButton(entry, facts, context, lead);
  if (entry.state === 'proposed') return lead({ id: `now-decide-${entry.id}`, label: 'Approve or reject', href: `#proposed?id=${encodeURIComponent(entry.id)}`, ariaLabel: `Approve or reject “${title}” on Proposed` });
  if (entry.state === 'needs_human' && asked) return lead({ id: `now-answer-${entry.id}`, label: 'Answer', href: `#work/${encodeURIComponent(entry.id)}?answer=open`, ariaLabel: `Answer the question on “${title}”` });
  if (choosesVersion(entry, facts, reason)) return lead({ id: `now-choose-${entry.id}`, label: 'Compare the versions', href: `#work/${encodeURIComponent(entry.id)}`, ariaLabel: `Compare the versions of “${title}” and choose the one to go on with` });
  if (pr && (entry.state === 'awaiting_review' || reason?.code === 'approved_to_merge')) return reason?.code === 'ci_failed'
    ? lead({ id: `now-pr-${entry.id}`, label: 'Failing checks', href: pr, external: true, ariaLabel: `Open the ${noun(facts)} for “${title}” to see why CI did not pass (opens in a new tab)` })
    : lead({ id: `now-pr-${entry.id}`, label: capital(noun(facts)), href: pr, external: true, ariaLabel: `Open the ${noun(facts)} for “${title}” (opens in a new tab)` });
  if (infra && !session) return lead({ id: `now-status-${entry.id}`, label: 'Check Status', href: '#status', ariaLabel: `Check Status for “${title}”` });
  return '';
}

function trackerButton(entry, title, closes) {
  const href = safeUrl(entry.url);
  if (!href) return '';
  const name = trackerName(entry.provider);
  const where = name || 'the tracker';
  return closes
    ? secondary({ id: `now-tracker-${entry.id}`, label: name ? `Close in ${name}` : 'Close the task', href, external: true, ariaLabel: `Close “${title}” in ${where}: Ploeg withdraws a stopped Work Item once its task is closed (opens in a new tab)` })
    : secondary({ id: `now-tracker-${entry.id}`, label: name ? `Open in ${name}` : 'Open the task', href, external: true, ariaLabel: `Open “${title}” in ${where} (opens in a new tab)` });
}

/** The other ways on, for the open row. */
function otherWays(entry, context, reason, facts) {
  const { title, stopped, session, pr, retry, infra, answered } = facts;
  const closing = reason?.code === 'pull_request_closed' || reason?.code === 'merged_untracked';
  const live = Boolean(entry.latestShift && !entry.latestShift.closedAt) || Boolean(context.leftover?.has(String(entry.id)));
  const grafana = infraFault(reason) || infra ? grafanaTeam(entry.team, context.grafanaUrl) : null;
  return [
    retry && (infra || answered) ? retryButton(entry, title, 'secondary') : '',
    (stopped && pr && pullRequestCodes.has(reason?.code)) || choosesVersion(entry, facts, reason) ? secondary({ id: `now-pr-${entry.id}`, label: `Open ${noun(facts)}`, href: pr, external: true, ariaLabel: `Open the ${noun(facts)} for “${title}” (opens in a new tab)` }) : '',
    stopped && context.canCancel && !session && (live || !heldByTracker(entry)) ? secondary({ id: `now-cancel-${entry.id}`, label: closing ? 'Close Work Item' : 'Cancel', action: 'now-cancel', data: { id: entry.id }, ariaLabel: `${closing ? 'Close' : 'Cancel'} “${title}”: withdraw it from Ploeg` }) : '',
    trackerButton(entry, title, stopped && closing && !live && !session),
    grafana ? secondary({ id: `now-grafana-${entry.id}`, label: 'Grafana', href: grafana, external: true, ariaLabel: `Open Grafana for the ${entry.team} Team (opens in a new tab)` }) : '',
    waitingGroup(entry) === 'needs' ? snoozeMenu(entry, 'work', context) : '',
  ].filter(Boolean);
}

/**
 * The buttons a waiting Work Item offers: `primary` is the one that moves it on, or '' when only its page helps, and
 * `more` the others. `context.leads` draws the primary one as the button of the page.
 * @returns {{ primary: string, more: string[] }}
 */
export function waitingButtons(entry, context, reason) {
  const facts = factsOf(entry, context, reason);
  return { primary: firstChoice(entry, context, reason, facts), more: otherWays(entry, context, reason, facts) };
}

export function retryHere(reason, context) {
  if (!context.retryHere || !reason?.requeue) return reason;
  return { ...reason, requeue: 'Then press Try again.', action: `${reason.fix} Then press Try again.` };
}
