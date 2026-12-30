import { deliveryStatus } from './delivery-gate.js';
import { money } from './format.js';
import { providerName, repoName, teamName } from './lookup.js';
import { askedForChanges, askedForChangesTitle } from './session-outcome.js';
import { failureStage } from './session-recovery.js';
import { sessionNeedsYou, sessionStatus, verdict } from './states.js';

/** The groups of the list, in the order a person reads them. */
export const sessionGroups = Object.freeze([{ id: 'needs', title: 'Needs you' }, { id: 'active', title: 'Open' }, { id: 'done', title: 'Closed' }]);

/**
 * Sorts a session into the list group it belongs to: `needs` when it waits on a person, `done` once finished
 * with a recorded review or cancelled, otherwise `active`.
 * @param {{ status: string, review?: object }} session
 * @returns {'needs' | 'active' | 'done'}
 */
export function sessionGroup(session) {
  if (sessionNeedsYou(session)) return 'needs';
  return ['completed', 'cancelled'].includes(session.status) ? 'done' : 'active';
}

/**
 * The state badge of a list row: the shared session status, or "Awaiting your approval" for a finished session
 * that goes through the delivery gate.
 * @param {object} session
 * @param {object} [bootstrap]
 * @returns {{ key: string, label: string, tone: string, glyph: string, live?: boolean }}
 */
export function listStatus(session, bootstrap) {
  return deliveryStatus({ session, bootstrap }) || sessionStatus(session);
}

/**
 * The one-line account of where a session stands, for the list row: who is working or waiting, how it failed,
 * who recorded the review, or that the delivery gate waits for verification and approval.
 * @param {object} session
 * @param {object} [bootstrap]
 * @returns {string}
 */
export function sessionLine(session, bootstrap) {
  const run = (session.runs || []).find(item => ['running', 'waiting_input'].includes(item.status));
  const role = run?.roleName || 'The team';
  if (session.status === 'waiting_input') return `${role} is waiting for you`;
  if (session.status === 'running') return `${role} is working`;
  if (session.status === 'exporting') return 'Preparing the repository handoff';
  if (session.status === 'interrupted') return 'Resume when ready';
  const sentBack = askedForChanges(session);
  if (sentBack) return askedForChangesTitle(sentBack);
  if (session.status === 'failed') return session.failure ? `${failureStage(session.failure)} failed` : 'Stopped with an error';
  if (deliveryStatus({ session, bootstrap })) return 'Verify, then approve the frozen commit';
  if (session.status === 'completed' && session.review) return `${session.review.decision === 'accepted' ? 'Accepted' : 'Rejected'} by ${session.review.byName}`;
  if (session.status === 'completed') {
    const review = [...(session.runs || [])].reverse().find(item => item.mode === 'read' && item.verdict);
    return review ? verdict(review.verdict).short : 'The team finished';
  }
  return '';
}

/** What a session spent of what it may spend; '' in the demonstration, which spends nothing. */
export function sessionSpend(session) {
  if (session.costStatus === 'demo') return '';
  if (session.costStatus === 'unknown') return 'Spend not reported';
  return `${money(session.spentUsd)} of ${money(session.budgetUsd)}`;
}

/** The tracker task a session was imported from, such as `GitLab #12`, or ''. */
export const sessionSource = ({ sourceTask }) => sourceTask ? `${providerName(sourceTask.provider)} #${sourceTask.id}` : '';

/** Whether every word of `search` stands in the title, repository, Team, state or source task of a session. */
export function sessionMatches(session, search, bootstrap) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [session.title, repoName(session.repositoryId), teamName(session.teamId), listStatus(session, bootstrap).label, session.sourceTask?.title, sessionSource(session)].filter(Boolean).join(' ').toLowerCase();
  return words.every(word => text.includes(word));
}
