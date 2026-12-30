import { actionLines, latestAction } from './action-lines.js';
import { sessionLog } from './session-log.js';
import { workspacePhaseLabel } from './states.js';

const working = ['running', 'waiting_input'];
const starts = ['workspace.waiting', 'workspace.ready', 'session.started', 'run.started'];
const reconnects = ['workspace.reconnected', 'session.interrupted', 'run.started'];

const waitingFor = (events, belongs) => { const last = events.findLast(belongs); return last?.type === 'workspace.waiting' ? last : null; };

/** The wait for a workspace a session is in, or null: before a Role works, or while Unfold reconnects to one that did. */
export function workspaceWait({ runs, status }, events) {
  if (runs.some(run => working.includes(run.status)) || status === 'exporting') return waitingFor(events, ({ type, data }) => (type === 'workspace.waiting' && data?.phase === 'reconnecting') || reconnects.includes(type));
  return waitingFor(events, ({ type }) => starts.includes(type));
}

/**
 * What a session is at, as a sentence and what it is busy with: `{ head, sub, since }`, or null while nothing runs.
 * @param {{ status: string, runs: object[] }} session
 * @param {object[]} events
 */
export function sessionNow(session, events) {
  if (!['running', 'exporting'].includes(session.status)) return null;
  const run = session.runs.find(({ status }) => working.includes(status));
  const wait = workspaceWait(session, events);
  if (wait) return { head: run ? `${run.roleName} waits for its workspace` : 'The team is starting', sub: workspacePhaseLabel(wait.data.phase), since: wait.at };
  if (session.status === 'exporting') return { head: 'Preparing the repository handoff', sub: 'The team finished. Unfold saves its change before it releases the workspace.', since: null };
  if (!run) return { head: 'The team is working', sub: '', since: null };
  const entry = sessionLog(events).findLast(each => each.type === 'role' && each.runId === run.id);
  return { head: `${run.roleName} is working`, sub: entry ? latestAction(actionLines(entry.items, null, { working: true })) : '', since: run.startedAt ?? null };
}

/**
 * How one Role stands, read together with its session: a Role that was at work when the session paused, stopped or
 * failed is not at work any more, whatever its own record still says.
 */
export function roleStatus(run, session) {
  const halted = ['paused', 'interrupted', 'failed', 'cancelled'].includes(session.status);
  return halted && [...working, 'paused'].includes(run?.status) ? session.status : run?.status;
}
