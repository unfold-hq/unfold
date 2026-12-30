import { escape } from './dom.js';
import { icon } from './icons.js';
import { compactDuration, dateTime, dayKey, duration, plural, time as clockTime } from './format.js';
import { elapsedTag } from './elapsed.js';
import { starting } from './latest-output.js';
import { capital, stepWidths } from './work-steps.js';

const marks = { done: 'check', attention: 'alert', failed: 'x-circle', stopped: 'alert' };
const waitsForPerson = new Set(['review', 'approval', 'stopped']);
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

function stepMarkup(step, previous, width, { now, brief }) {
  const mark = step.status === 'current' ? '<span class="live-dot" aria-hidden="true"></span>' : marks[step.status] ? icon(marks[step.status]) : '';
  const note = [step.note, step.tries > 1 ? plural(step.tries, 'try', 'tries') : ''].filter(Boolean).join(' · ');
  const inner = `<span class="step-box-label">${escape(step.label)}<span class="sr-only">, ${words[step.status]}</span></span><span class="step-box-time">${mark}${took(step, now)}</span>${note ? `<span class="step-box-note">${escape(note)}</span>` : ''}${startTime(step, previous, { now, brief })}`;
  const body = step.runId ? `<button type="button" class="step-box-body" id="work-step-${escape(step.runId)}" data-action="work-run" data-id="${escape(step.runId)}" title="Show this Run">${inner}</button>` : `<div class="step-box-body">${inner}</div>`;
  return `<li class="step-box" data-status="${step.status}" data-width="${width}"${step.status === 'current' || step.status === 'stopped' ? ' aria-current="step"' : ''}>${body}</li>`;
}

/** The row of steps at the top of a Work Item page: each box as wide as its step took, with its time and result. An agent's box opens its Run. */
export function stepsMarkup({ steps, agents }, now) {
  const widths = stepWidths(steps);
  const brief = agents.seconds !== null && agents.seconds < 3600;
  return `<ol class="step-row" aria-label="The steps of this Work Item">${steps.map((step, index) => stepMarkup(step, steps[index - 1], widths[index], { now, brief })).join('')}</ol>`;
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
 * @returns {string}
 */
export function doingMarkup(runs, health, now) {
  const working = runs.filter(run => run.state === 'running' && !run.shadow);
  return working.map(run => {
    const entry = health?.get(String(run.id));
    return entry?.data?.doing && !entry.error ? doingLine(run, entry.data.doing, working.length > 1, now) : '';
  }).join('');
}

/** How long the agents took from the hand-over to their last result, or have taken so far. Empty before the first one is asked. */
export function totalTime({ agents }, now) {
  if (agents.startedAt === null) return '';
  const time = agents.endedAt === null ? elapsedTag(agents.startedAt, now) : `<span class="num">${escape(duration(agents.seconds))}</span>`;
  return `<span class="work-status-total" title="From the hand-over to the last result of an agent">${time}</span>`;
}
