import { button, emptyState, page, skeleton, stack, timeAgo } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { repoName, runtimeName, teamName } from '../../core/lookup.js';
import { briefPart } from './brief.js';
import { candidatePart } from './candidate.js';
import { deliveryPart } from './delivery.js';
import { evidencePart, evidenceTabs } from './evidence.js';
import { figuresPart } from './figures.js';
import { recordInside, recordPart } from './record.js';
import { lifecycleButtons, seldomButtons, standingPart, waitingPart } from './standing.js';
import { steerPart } from './steer.js';
import { stepsPart } from './steps.js';

const frame = body => page(body, { id: 'session', label: 'Session' });

/** The quiet facts under a session's title: its repository, its Team, what runs it and when it was made. */
export const sessionMeta = session => [escape(repoName(session.repositoryId)), escape(teamName(session.teamId)), escape(runtimeName(session.runtime)), `Created ${timeAgo(session.createdAt)}`].map(fact => `<span>${fact}</span>`);

/**
 * A session, from what a person needs first to what they seldom need: where it stands with the one thing to do, its
 * Roles and what they came to, what was asked, the evidence, a place to tell the next Role something, and what is on record.
 * @param {object} model What the controller in `views/session.js` keeps.
 * @returns {string}
 */
export function sessionPage(model) {
  return frame([
    stack([standingPart(model), stepsPart(model), figuresPart(model)], { gap: 'lg' }),
    deliveryPart(model, { withAction: false }), briefPart(model), evidencePart(model), steerPart(model), candidatePart(model), recordPart(model),
  ]);
}

/**
 * The parts of a session for the page of its Work Item: what it waits on, its controls, its evidence, and its settings.
 * They carry no Accept or Reject: the one review of a Work Item is its pull request (domain rule R22).
 */
export function sessionInside(model) {
  const waits = stack([waitingPart(model), deliveryPart(model)], { gap: 'lg' });
  return {
    decision: waits ? `<div id="session-decision" tabindex="-1">${waits}</div>` : '', actions: lifecycleButtons(model), more: seldomButtons(model), evidence: evidenceTabs(model), evidenceLabel: 'Evidence',
    side: stack([candidatePart(model, { level: 4 }), recordInside(model)], { gap: 'lg' }),
  };
}

export const loadingPage = () => frame(`<div aria-busy="true">${stack([skeleton({ variant: 'text', rows: 3 }), skeleton({ variant: 'list', rows: 6 })], { gap: 'lg' })}</div>`);

/** Why a session does not open: the link leads nowhere, or it could not be read. */
export function refusedPage({ status, message }) {
  const missing = status === 404;
  const all = button({ label: 'All sessions', variant: missing ? 'primary' : 'ghost', href: '#sessions' });
  return frame(emptyState({
    icon: missing ? 'search' : 'x-circle', tone: missing ? undefined : 'danger', title: missing ? 'This link does not open a session' : 'The session did not load',
    body: `<p>${escape(missing ? 'The session may have been removed, or your account cannot see it. Your other sessions are on the Sessions page.' : message)}</p>`,
    actions: missing ? all : `${button({ id: 'session-reload', label: 'Try again', icon: 'refresh', variant: 'primary', action: 'session-reload' })}${all}`,
  }));
}
