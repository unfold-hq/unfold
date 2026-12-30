import { agentsWindowAvailable, agentsWindowButton } from '../../agents-window.js';
import { button, cluster, note, section, stack, standing, timeAgo } from '../../components/index.js';
import { deliveryGated } from '../../core/delivery-gate.js';
import { escape } from '../../core/dom.js';
import { elapsedTag } from '../../core/elapsed.js';
import { money } from '../../core/format.js';
import { sessionNow } from '../../core/session-now.js';
import { isFinished } from '../../core/session-outcome.js';
import { verdict } from '../../core/states.js';
import { deliveryStanding } from './delivery.js';
import { cannotResume, failureStanding } from './failure.js';
import { duplicateButton } from './parts.js';
import { requestStandings } from './requests.js';

const reviewButton = (label, decision, options) => button({ label, action: 'review', data: { decision }, ...options });

function reviewedStanding({ review }, canOperate) {
  const accepted = review.decision === 'accepted';
  return {
    id: 'session-review', tone: accepted ? 'success' : 'neutral', icon: accepted ? 'check-circle' : 'x-circle', head: `${accepted ? 'Accepted' : 'Rejected'} by ${review.byName}`,
    subHtml: `${review.note ? `<span data-private>“${escape(review.note)}”</span>` : 'No note was left.'} ${timeAgo(review.at)}. The workbench did not push or merge anything.`,
    actions: !accepted && canOperate ? duplicateButton() : '',
  };
}

/** The review a person gives a finished session, or gave it. */
function reviewStanding({ session, canOperate }) {
  if (session.review) return reviewedStanding(session, canOperate);
  return {
    id: 'session-review', tone: 'review', icon: 'eye', head: 'Your review is next', sub: 'The team finished and captured the change. Nothing has been pushed or merged. An agent review is not your review: read the changes and the checks, then record your decision.',
    actions: canOperate ? `${reviewButton('Accept', 'accepted', { icon: 'check', variant: 'primary' })}${reviewButton('Reject…', 'rejected', { variant: 'danger-ghost' })}${button({ label: 'Inspect changes', variant: 'ghost', action: 'tab', data: { id: 'diff' } })}` : '',
    extra: canOperate ? '' : note({ text: 'An operator records the review.' }),
  };
}

/** The change of a finished session that a Work Item shows: its review is its pull request, which a person opens. */
function handoverStanding({ session }) {
  const { candidate } = session;
  if (session.status !== 'completed' || candidate?.status !== 'ready' || candidate.fileCount === 0) return null;
  const reviewed = session.runs.findLast(run => run.mode === 'read' && run.verdict);
  return {
    id: 'session-handoff', tone: 'review', icon: 'eye', head: 'The change is ready for you',
    sub: `${reviewed ? `${verdict(reviewed.verdict).short}. ` : ''}No pull request was opened, because this workbench publishes none for this repository. Read the change under Evidence, then take the patch or the Git bundle from Repository handoff and open the pull request yourself.`,
    actions: candidate.formats?.includes('patch') ? button({ label: 'Download patch', icon: 'download', variant: 'primary', action: 'candidate-download', data: { format: 'patch' } }) : '',
  };
}

function pausedStanding(model) {
  const { session, path } = model;
  const ended = path === 'new_session';
  return {
    id: 'session-paused', tone: 'neutral', icon: 'pause-circle', head: 'Paused', sub: ended ? cannotResume(session) : 'The context and budget stay attached. Resume continues the current role with the instructions you saved.',
    actions: ended ? duplicateButton('primary') : '',
  };
}

function queuedStanding({ session, canOperate, busy }) {
  const spend = session.costStatus === 'demo' ? 'This demonstration makes real Git changes and runs real checks without model calls or spend.' : `The team may spend up to ${money(session.budgetUsd)}; nothing is spent until you start it.`;
  if (!canOperate) return { id: 'session-queued', tone: 'neutral', icon: 'circle', head: 'Ready to start', sub: 'An operator starts the team.' };
  return {
    id: 'session-queued', tone: 'attention', icon: 'play', head: 'Start the team when the brief is right', sub: `${spend} Check the brief and the budget first.`,
    actions: button({ id: 'session-start', label: 'Start team', icon: 'play', variant: 'primary', action: 'start', disabled: Boolean(busy), busy: busy === 'start' }),
  };
}

function workingStanding({ session, events, now }) {
  const at = sessionNow(session, events);
  if (!at) return { id: 'session-now', tone: 'attention', icon: 'alert', head: `${session.runs.find(({ status }) => status === 'waiting_input')?.roleName || 'The team'} waits for you`, sub: 'Its question is on its way to this page.' };
  const busyWith = [at.sub ? `<span data-private>${escape(at.sub)}</span>` : '', at.since ? elapsedTag(at.since, now) : ''].filter(Boolean).join(' · ');
  return { id: 'session-now', tone: 'live', live: true, head: at.head, subHtml: busyWith };
}

const cancelledStanding = ({ canOperate }) => ({ id: 'session-cancelled', tone: 'neutral', icon: 'x-circle', head: 'Cancelled', sub: 'No role works on it any more and it cannot be resumed. The spend so far stays recorded.', actions: canOperate ? duplicateButton() : '' });

/** What a session waits on a person for, the first one first; [] while it needs nobody. */
function asksOf(model) {
  const { session, path } = model;
  const failed = failureStanding(model);
  const paused = session.status === 'paused' && !(path === 'new_session' && failed) ? pausedStanding(model) : null;
  return [failed, ...requestStandings(model), deliveryStanding(model), paused, session.status === 'queued' ? queuedStanding(model) : null].filter(Boolean);
}

function standingsOf(model) {
  const { session } = model;
  const asks = asksOf(model);
  if (session.status === 'completed' && !deliveryGated(model)) asks.push(reviewStanding(model));
  if (session.status === 'cancelled') asks.push(cancelledStanding(model));
  return asks.length ? asks : [workingStanding(model)];
}

/** Pause for a session that runs, Resume for one that can go on. */
export function lifecycleButtons({ session, canOperate, path, busy }) {
  if (!canOperate) return '';
  if (['running', 'waiting_input'].includes(session.status)) return button({ id: 'session-pause', label: 'Pause', icon: 'pause', action: 'pause', disabled: Boolean(busy), busy: busy === 'pause' });
  return path === 'resume' ? button({ id: 'session-resume', label: 'Resume', icon: 'play', variant: 'primary', action: 'resume', disabled: Boolean(busy), busy: busy === 'resume' }) : '';
}

/** What a person seldom does with a session: take its record along, open it in the Agents window, or cancel it. */
export function seldomButtons({ session, bootstrap, canOperate, busy }) {
  const { user } = bootstrap;
  const kept = session.artifacts.length > 0 || session.runs.some(({ status }) => status === 'completed');
  return [
    kept ? button({ id: 'session-export', label: 'Export handoff', icon: 'download', variant: 'ghost', action: 'export' }) : '',
    agentsWindowAvailable(bootstrap) && (user.id === session.ownerId || user.role === 'admin') ? agentsWindowButton('sessions', session.id, { size: 'md' }) : '',
    canOperate && !isFinished(session) ? button({ id: 'session-cancel', label: 'Cancel this session', icon: 'stop', variant: 'danger-ghost', action: 'cancel', disabled: Boolean(busy), busy: busy === 'cancel' }) : '',
  ].join('');
}

function asSection({ id, head, sub, subHtml, actions, more, extra }) {
  return section({ id, title: head, description: sub, body: stack([subHtml ? `<p>${subHtml}</p>` : '', extra, cluster([actions, more])]) });
}

/** The top of a session's own page: where it stands with the one thing to do, then what else waits for a person. */
export function standingPart(model) {
  const [first, ...rest] = standingsOf(model);
  const lifecycle = lifecycleButtons(model);
  return stack([standing({ ...first, actions: `${first.actions ?? ''}${lifecycle}`, more: `${first.more ?? ''}${seldomButtons(model)}`, moreId: 'session-more' }), ...rest.map(asSection)], { gap: 'lg' });
}

/** What a session waits on a person for, for the page of the Work Item that shows it. '' while it waits for nobody. */
export function waitingPart(model) {
  const asks = asksOf(model).filter(({ id }) => id !== 'session-gate');
  const handover = deliveryGated(model) ? null : handoverStanding(model);
  return stack([...asks, handover].filter(Boolean).map(asSection), { gap: 'lg' });
}
