import { money } from './format.js';
import { failureStage } from './session-recovery.js';
import { executionStateText, workspacePhaseLabel, workspacePhaseProblem } from './states.js';

const silent = new Set(['native.session', 'usage', 'message.delta', 'heartbeat', 'budget.observed', 'budget.settled', 'brief.checked', 'permission.resolved']);
const messages = new Set(['message', 'text', 'assistant.message']);
const calls = new Set(['tool', 'tool.updated']);
const runEnds = new Set(['run.finished', 'run.completed']);
const roleStops = new Set(['session.paused', 'session.interrupted', 'session.failed', 'session.cancelled', 'session.completed']);
const quietAtLeast = 3;

const kindOfTool = Object.freeze({
  bash: 'execute', shell: 'execute', sh: 'execute', execute: 'execute', exec: 'execute', terminal: 'execute', command: 'execute',
  read: 'read', view: 'read', edit: 'edit', write: 'edit', patch: 'edit', apply_patch: 'edit', multiedit: 'edit',
  grep: 'search', search: 'search', find: 'search', webfetch: 'fetch', fetch: 'fetch', websearch: 'fetch',
});
const pathFields = ['filePath', 'file_path', 'path'];
const isPath = text => /^[\w@.~/*-]+$/.test(text) && /[/.]/.test(text);

const sentence = value => { const words = String(value ?? '').replaceAll(/[_.]/g, ' ').trim(); return words ? words[0].toUpperCase() + words.slice(1) : ''; };
const written = value => typeof value === 'string' ? value : value === undefined || value === null ? '' : JSON.stringify(value);

function fieldsOf(input) {
  if (!/^\s*\{/.test(input)) return {};
  try { return JSON.parse(input) ?? {}; } catch { return {}; }
}

function callStatus({ status }) {
  if (['error', 'failed'].includes(status)) return 'failed';
  return ['running', 'pending'].includes(status) ? 'in_progress' : 'completed';
}

function calledItem(event, key) {
  const { data } = event;
  const name = String(data.name || data.tool || '').trim();
  const [first, ...rest] = name.split(' ');
  const input = data.command ? String(data.command) : written(data.input);
  const kind = data.command ? 'execute' : kindOfTool[first.toLowerCase()] ?? 'other';
  const fields = fieldsOf(input);
  const named = pathFields.map(field => fields[field]).filter(path => typeof path === 'string');
  const paths = named.length ? named : kind !== 'execute' && rest.length === 1 && isPath(rest[0]) ? rest : [];
  return {
    type: 'tool', key, at: event.at, title: kind === 'execute' && data.title ? String(data.title) : name, toolKind: kind, status: callStatus(data), expected: data.expectedFailure === true && callStatus(data) === 'failed',
    input, paths, outputs: [data.text, data.output, data.error].map(written).filter(Boolean),
  };
}

const asked = ({ kind, title, detail }) => ({ text: kind === 'question' ? 'Asked you a question' : `Asked for permission${title ? `: ${title}` : ''}`, detail: kind === 'question' ? written(detail) : '' });

const heartbeatCauses = Object.freeze({
  timeout: 'Ploeg did not answer in time', network: 'Ploeg could not be reached', stale: 'Ploeg rejected it as stale', refused: 'Ploeg no longer allows this execution',
  invalid_response: 'Ploeg sent an unusable answer', not_configured: 'the Ploeg connection is not configured',
});

function heartbeat({ type, data }) {
  const lost = type === 'execution.authority_lost';
  const cause = data.cause === 'http' ? `Ploeg answered ${data.status ?? 'with an error'}` : heartbeatCauses[data.cause];
  const why = cause ? `: ${cause}` : '';
  const lease = Number.isFinite(data.leaseLeftMs) ? `Lease ${Math.round(data.leaseLeftMs / 1000)} s left.` : '';
  return { tone: lost ? 'danger' : 'attention', icon: lost ? 'alert' : 'clock', title: lost ? `Execution authority lost${why}` : `Heartbeat to Ploeg missed${why}`, text: [lost ? '' : 'The Run continues.', lease].filter(Boolean).join(' ') };
}

const plainWords = Object.freeze({
  'workspace.ready': ({ backend }) => backend ? `Workspace ready, ${backend}` : 'Workspace ready',
  'session.created': () => 'Session created. Budget authorized; no work started.',
  'session.started': ({ resumed }) => resumed ? 'Resumed by the operator' : 'Session started',
  'session.paused': () => 'Paused', 'session.cancelled': () => 'Cancelled',
  'budget.increased': ({ amountUsd }) => `Additional authorization: ${money(amountUsd)}`,
});

/** How a failure reads in the log. A reviewer that did not approve is no fault of the work before it. */
export function failureLine(failure, message = failure?.message) {
  const unapproved = failure?.category === 'review_incomplete';
  return { tone: unapproved ? 'attention' : 'danger', icon: unapproved ? 'eye' : 'x-circle', title: unapproved ? 'The review did not end in an approval' : `${failureStage(failure)} failed`, text: written(message) };
}

const special = Object.freeze({
  'session.failed': ({ data }) => failureLine(data.failure, data.message || data.failure?.message),
  'session.completed': ({ data }) => ({ tone: 'success', icon: 'check-circle', title: 'The team finished', text: written(data.message) }),
  'run.runaway': ({ data }) => ({ tone: 'danger', icon: 'alert', title: data.message || 'A role exceeded its tool-call limit.' }),
  'review.recorded': ({ data }) => ({ tone: data.decision === 'accepted' ? 'success' : 'neutral', icon: data.decision === 'accepted' ? 'check-circle' : 'x-circle', title: `${data.decision === 'accepted' ? 'Accepted' : 'Rejected'} by ${data.byName || 'an operator'}`, text: written(data.note) }),
  'brief.unclear': ({ data }) => ({ tone: 'attention', icon: 'help-circle', title: 'The brief is not enough to start on', text: written(data.reason), questions: data.questions ?? [] }),
  'brief.clarified': () => ({ tone: 'success', icon: 'check', title: 'You clarified the brief; the team starts' }),
  'workspace.waiting': ({ data }) => workspacePhaseProblem(data.phase) ? { tone: 'attention', icon: 'alert', title: data.message || workspacePhaseLabel(data.phase) } : { quiet: true, title: data.message || workspacePhaseLabel(data.phase) },
  'execution.authority': ({ data }) => ({ quiet: true, title: executionStateText(data) }),
  'execution.heartbeat_missed': heartbeat,
  'execution.authority_lost': heartbeat,
  permission: ({ data }) => { const { text, detail } = asked(data); return { tone: 'attention', icon: data.kind === 'question' ? 'help-circle' : 'lock', title: text, text: detail }; },
});

const milestones = new Set(['session.interrupted', 'session.paused', 'session.cancelled', 'budget.increased']);

function workbenchEntry(event) {
  const { type, data } = event;
  const told = special[type]?.(event) ?? {
    title: written(data.message || data.summary) || plainWords[type]?.(data) || sentence(type), quiet: !milestones.has(type) && !type.includes('failed'),
    tone: type.includes('failed') || type === 'session.interrupted' ? 'danger' : 'neutral', icon: type.includes('failed') || type === 'session.interrupted' ? 'x-circle' : 'circle',
  };
  return { type: 'event', key: String(event.id), at: event.at, text: '', tone: 'neutral', icon: 'circle', quiet: false, ...told };
}

function kindOfRole({ reviewer, mode }) {
  if (reviewer) return 'Independent review';
  return mode === 'write' ? 'Implementation' : 'Analysis';
}

function foldQuiet(entries) {
  const out = [];
  for (const entry of entries) {
    const last = out.at(-1);
    if (entry.quiet && last?.type === 'quiet') last.entries.push(entry);
    else out.push(entry.quiet ? { type: 'quiet', key: entry.key, entries: [entry] } : entry);
  }
  return out.flatMap(entry => entry.type === 'quiet' && entry.entries.length < quietAtLeast ? entry.entries : [entry]);
}

/**
 * What happened in a session, in order: `role` for one stretch of work of a Role with what its agent said and did as
 * transcript items (`actionLines` reads them), `said` for a person's instruction, `event` for a line of the workbench,
 * and `quiet` for three or more uneventful lines of the workbench after each other. A message that arrives in parts is
 * one item, and a finished tool call takes the place of its running one.
 * @param {{ id: number|string, type: string, at: string, runId?: string, data?: object }[]} events
 * @returns {object[]}
 */
export function sessionLog(events) {
  const entries = [];
  const parts = new Map();
  let role = null;

  const beginRole = (event, data = {}) => {
    role = {
      type: 'role', key: String(event.id), runId: event.runId, name: data.role ?? '', at: event.at, endedAt: null, items: [], kind: data.prompt || data.mode ? kindOfRole(data) : '', model: data.model?.modelId ?? '',
      prompt: data.prompt ?? null, promptSha: data.promptSha ?? '', summary: '', verdict: '',
    };
    entries.push(role);
  };
  const itemOf = (event, item) => {
    if (!role || role.runId !== event.runId) beginRole(event);
    role.items.push(item);
  };
  const say = (event, key) => {
    const text = written(event.data.text || event.data.message);
    if (parts.has(key)) { parts.get(key).text += text; return; }
    const item = { type: 'message', key: String(event.id), at: event.at, text };
    parts.set(key, item);
    itemOf(event, item);
  };
  const call = (event, key) => {
    const known = parts.get(key);
    if (known) {
      Object.assign(known.data, event.data);
      Object.assign(known.item, calledItem({ at: known.item.at, data: known.data }, known.item.key));
      return;
    }
    const item = calledItem(event, String(event.id));
    const before = role?.runId === event.runId ? role.items.at(-1) : null;
    if (before?.status === 'in_progress' && before.title === item.title && item.status !== 'in_progress') { role.items.pop(); item.at = before.at; }
    parts.set(key, { item, data: { ...event.data } });
    itemOf(event, item);
  };

  for (const raw of events) {
    if (silent.has(raw.type)) continue;
    const event = { ...raw, data: raw.data ?? {} };
    const { type, data, runId } = event;
    const key = `${runId}:${type}:${data.partId || `event ${event.id}`}`;
    if (messages.has(type) && data.role === 'operator') entries.push({ type: 'said', key: String(event.id), at: event.at, text: written(data.text || data.message), next: data.applies === 'next_execution' });
    else if (messages.has(type)) say(event, key);
    else if (calls.has(type)) call(event, key);
    else if (type === 'run.started') beginRole(event, data);
    else if (runEnds.has(type) && role?.runId === runId) { Object.assign(role, { endedAt: event.at, summary: written(data.summary), verdict: data.verdict ?? '' }); role = null; }
    else if (type === 'permission' && role) role.items.push({ type: 'note', key: String(event.id), at: event.at, ...asked(data) });
    else {
      if (roleStops.has(type) && role) { role.endedAt = event.at; role = null; }
      entries.push(workbenchEntry(event));
    }
  }
  return foldQuiet(entries);
}
