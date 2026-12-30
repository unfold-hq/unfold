import { escape } from './dom.js';
import { icon } from './icons.js';
import { compactDuration, dateTime, dayKey, duration, plural, time as clockTime } from './format.js';
import { elapsedTag } from './elapsed.js';
import { starting } from './latest-output.js';
import { harnessMark, modelMark } from './harnesses.js';
import { capital, stepWidths } from './work-steps.js';

const marks = { done: 'check', attention: 'alert', failed: 'x-circle', stopped: 'alert' };
const waitsForPerson = new Set(['review', 'approval', 'stopped', 'own']);
const words = { done: 'done', attention: 'needs attention', failed: 'failed', current: 'now', stopped: 'stopped', ahead: 'not reached' };

function took(step, now) {
  if (step.seconds === null) return '';
  if (waitsForPerson.has(step.kind)) return `<span class="num">${escape(compactDuration(step.seconds))}</span>`;
  if (step.status === 'current') return elapsedTag(step.startedAt, now);
  return `<span class="num">${escape(step.seconds < 1 ? '< 1 s' : duration(step.seconds))}</span>`;
}

const shownAt = step => step?.status === 'ahead' ? null : step?.startedAt ?? step?.endedAt ?? null;

function startTime(step, previous, { now, brief }) {
  const at = shownAt(step);
  if (at === null) return '';
  const sameDay = dayKey(at) === dayKey(shownAt(previous) ?? now);
  const text = sameDay ? clockTime(at, { seconds: brief }) : dateTime(at);
  return `<time class="step-box-at num" datetime="${new Date(at).toISOString()}" title="${escape(dateTime(at))}">${escape(text)}</time>`;
}

const builtFrom = ({ harness, model }) => {
  const line = (mark, name) => `<span class="step-box-part">${mark}<span>${escape(name)}</span></span>`;
  const parts = [harness ? line(harnessMark(harness.key), harness.name) : '', model ? line(modelMark(model.gatewayName || model.name), model.name) : ''].join('');
  return parts ? `<span class="step-box-parts">${parts}</span>` : '';
};

const opensRun = runId => ` id="work-step-${escape(runId)}" data-action="work-run" data-id="${escape(runId)}" title="Show this Run"`;
const opensAgent = (runId, open) => ` id="work-step-${escape(runId)}" data-action="work-agent" data-id="${escape(runId)}" title="Show what this agent is built from" aria-expanded="${open === runId}"${open === runId ? ' aria-controls="work-agent"' : ''}`;
const opens = (step, agent, open) => agent ? opensAgent(step.runId, open) : opensRun(step.runId);

function foldedAgent(step, { now, agentOf, open }) {
  const agent = agentOf(step);
  const words = agent?.did ?? step.note;
  return `<li><button type="button" class="step-folded"${opens(step, agent, open)}>${agent?.harness ? harnessMark(agent.harness.key) : ''}<span class="step-folded-name">${escape(agent?.made?.name ?? step.label)}</span><span class="step-folded-note">${escape(words)}</span>${took(step, now)}</button></li>`;
}

function earlierMarkup(step, previous, width, context) {
  const agents = step.folded.map(each => foldedAgent(each, context)).join('');
  return `<li class="step-box" data-kind="earlier" data-status="${step.status}" data-width="${width}"><div class="step-box-body"><span class="step-box-label">${escape(step.label)}<span class="sr-only">, ${words[step.status]}</span></span><span class="step-box-time">${icon(marks.done)}${took(step, context.now)}</span><ul class="step-folded-list">${agents}</ul>${startTime(step, previous, context)}</div></li>`;
}

function stepMarkup(step, previous, width, context) {
  if (step.folded?.length) return earlierMarkup(step, previous, width, context);
  const { now, agentOf, open } = context;
  const agent = step.runId ? agentOf(step) : null;
  const mark = step.status === 'current' ? '<span class="live-dot" aria-hidden="true"></span>' : marks[step.status] ? icon(marks[step.status]) : '';
  const note = [agent?.did ?? step.note, step.tries > 1 ? plural(step.tries, 'try', 'tries') : ''].filter(Boolean).join(' · ');
  const made = agent?.made ? `<span class="step-box-made">${escape(agent.made.name)}</span>` : '';
  const inner = `<span class="step-box-label">${escape(step.label)}<span class="sr-only">, ${words[step.status]}</span></span>${made}<span class="step-box-time">${mark}${took(step, now)}</span>${agent ? builtFrom(agent) : ''}${note ? `<span class="step-box-note">${escape(note)}</span>` : ''}${startTime(step, previous, context)}`;
  const body = step.runId ? `<button type="button" class="step-box-body"${opens(step, agent, open)}>${inner}</button>` : `<div class="step-box-body">${inner}</div>`;
  return `<li class="step-box" data-kind="${escape(step.kind)}" data-status="${step.status}" data-width="${width}"${step.status === 'current' || step.status === 'stopped' ? ' aria-current="step"' : ''}>${body}</li>`;
}

/**
 * The row of steps that opens a Work Item page: each box as wide as its step took, with its time and result. An agent's
 * box also says what the agent is built from and what it did, and opens its build under the row.
 * @param {ReturnType<typeof import('./work-steps.js').workSteps>} work
 * @param {number} now
 * @param {{ agents?: ReturnType<typeof import('./work-agents.js').workAgents>, open?: string|null }} [options] `agents` are those Ploeg says something about; `open` is the Run whose build shows.
 */
export function stepsMarkup({ steps, agents: total }, now, { agents = [], open = null } = {}) {
  const widths = stepWidths(steps);
  const context = { now, brief: total.seconds !== null && total.seconds < 3600, open, agentOf: step => agents.find(agent => agent.runId === step.runId) ?? null };
  return `<ol class="step-row" aria-label="The steps of this Work Item">${steps.map((step, index) => stepMarkup(step, steps[index - 1], widths[index], context)).join('')}</ol>`;
}

function doingLine(run, doing, several, now) {
  const { step, output } = doing;
  const at = step ? `<span class="work-doing-step" data-private>${escape(`${step.number} of ${step.of}: ${step.text}`)}</span>` : '';
  const named = output && !(step && output.what === starting) ? `<span class="work-doing-output" data-private>${escape(output.what)}</span>` : '';
  const last = output ? `${named}<span class="work-doing-age">${elapsedTag(output.at, now, 'Came')} since its last output</span>` : '';
  if (!at && !last) return '';
  return `<p class="work-doing">${several ? `<strong>${escape(capital(run.role || 'Agent'))}</strong>` : ''}${at}${last}</p>`;
}

/**
 * What each working agent is at, from the health Unfold computed for its Run: the step of its own plan and its last
 * output, with a clock that runs on, so a silent agent shows as one. Empty while Unfold cannot read what they do.
 * @param {object[]} runs The Runs of the Work Item.
 * @param {Map<string, { data: object|null, error: object|null }>|null|undefined} health
 * @param {number} now
 * @param {string|null} [open] The Run whose build shows, which has its own line there.
 * @returns {string}
 */
export function doingMarkup(runs, health, now, open = null) {
  const working = runs.filter(run => run.state === 'running' && !run.shadow);
  return working.filter(run => String(run.id) !== open).map(run => doingOf(run, health, now, working.length > 1)).join('');
}

/** What one working agent is at, as `doingMarkup` says it, or '' when it does not work or Unfold cannot read it. */
export function doingOf(run, health, now, several = false) {
  const entry = run?.state === 'running' ? health?.get(String(run.id)) : null;
  return entry?.data?.doing && !entry.error ? doingLine(run, entry.data.doing, several, now) : '';
}

/** How long the agents took from the hand-over to their last result, or have taken so far. Empty before the first one is asked. */
export function totalTime({ agents }, now) {
  if (agents.startedAt === null) return '';
  const time = agents.endedAt === null ? elapsedTag(agents.startedAt, now) : `<span class="num">${escape(duration(agents.seconds))}</span>`;
  return `<span class="work-status-total" title="From the hand-over to the last result of an agent">${time}</span>`;
}
