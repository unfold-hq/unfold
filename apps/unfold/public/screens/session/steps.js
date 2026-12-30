import { timedSteps } from '../../components/index.js';
import { deliveryStatus, deliveryGated } from '../../core/delivery-gate.js';
import { isActive } from '../../core/lookup.js';
import { roleStatus, workspaceWait } from '../../core/session-now.js';
import { verdict, workspacePhaseLabel } from '../../core/states.js';

const statuses = Object.freeze({ completed: 'done', running: 'current', waiting_input: 'attention', failed: 'failed', paused: 'stopped', interrupted: 'stopped', cancelled: 'stopped' });
const notes = Object.freeze({ completed: 'Done', running: 'Working', waiting_input: 'Waits for you', failed: 'Failed', paused: 'Paused', interrupted: 'Stopped', cancelled: 'Cancelled' });
const toMs = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const lasted = (from, to) => from === null || to === null ? null : Math.max(0, (to - from) / 1000);

/** What a Role is there for: the first ones write or look into it, a reader at the end reviews. */
export function purposeOf(run, runs) {
  if (run.mode === 'write') return 'Writes the change';
  return run === runs.at(-1) ? 'Reviews independently' : 'Looks into it';
}

function roleStep(run, { session, wait, next, now }) {
  const startedAt = toMs(run.startedAt);
  const concluded = run.status === 'completed' && run.verdict ? verdict(run.verdict) : null;
  const standing = roleStatus(run, session);
  const starting = wait && run === next;
  const status = starting ? 'current' : concluded && concluded.tone !== 'success' ? 'attention' : statuses[standing] ?? 'ahead';
  return {
    id: `role-${run.id}`, kind: 'agent', label: run.roleName, by: purposeOf(run, session.runs), status, note: starting ? workspacePhaseLabel(wait.data.phase) : concluded?.short ?? notes[standing] ?? '',
    startedAt: starting ? toMs(wait.at) : startedAt, endedAt: toMs(run.finishedAt), seconds: starting ? lasted(toMs(wait.at), now) : lasted(startedAt, toMs(run.finishedAt) ?? (['running', 'waiting_input'].includes(standing) ? now : null)),
    opens: startedAt === null ? null : { id: `session-step-${run.id}`, action: 'session-role', data: { id: run.id }, title: `Show what ${run.roleName} did` },
  };
}

function personStep(model) {
  const { session, now } = model;
  const gated = deliveryGated(model);
  const decided = gated ? ['commit_approved', 'pull_request_opened'].includes(deliveryStatus(model)?.key) : Boolean(session.review);
  const ended = Math.max(...session.runs.map(run => toMs(run.finishedAt) ?? 0)) || null;
  const waits = session.status === 'completed';
  const endedAt = toMs(session.review?.at);
  return {
    id: 'person', kind: 'person', person: true, label: gated ? 'Your approval' : 'Your review', by: '', status: decided ? 'done' : waits ? 'current' : 'ahead',
    note: session.review ? session.review.decision === 'accepted' ? 'Accepted' : 'Rejected' : '', startedAt: waits ? ended : null, endedAt, seconds: waits && !decided ? lasted(ended, now) : lasted(ended, endedAt),
  };
}

/** The Roles of a session in the order they work, then the review of a person. '' before a Team is chosen. */
export function stepsPart(model) {
  const { session, events, now } = model;
  if (!session.runs.length) return '';
  const wait = isActive(session) ? workspaceWait(session, events) : null;
  const next = session.runs.find(({ status }) => status !== 'completed');
  const steps = session.runs.map(run => roleStep(run, { session, wait, next, now }));
  return timedSteps(['failed', 'cancelled'].includes(session.status) ? steps : [...steps, personStep(model)], { label: 'Roles of the session', now });
}
