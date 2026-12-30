import { escape } from '../core/dom.js';
import { elapsedTag } from '../core/elapsed.js';
import { compactDuration, dateTime, dayKey, duration, plural, time as clockTime } from '../core/format.js';
import { icon } from '../core/icons.js';
import { actionAttrs, attr, idAttr } from './markup.js';

const glyphs = Object.freeze({ done: 'check', attention: 'alert', failed: 'x-circle', stopped: 'alert' });
const words = Object.freeze({ done: 'done', attention: 'needs attention', failed: 'failed', current: 'now', stopped: 'stopped', ahead: 'still to come' });
const briefRow = 3600;
const twelfths = 12;

/**
 * @typedef {object} TimedStep
 * @property {string} id
 * @property {'agent'|'wait'|'earlier'|string} kind `agent`, `wait` and `earlier` count for the widths; any other kind is a step of a person or the end.
 * @property {string} label
 * @property {'done'|'attention'|'failed'|'stopped'|'current'|'ahead'} status
 * @property {string} [by] A name under the label, such as the agent that did the step.
 * @property {{ mark: string, name: string }[]} [parts] What did it: each a mark, as markup, and its name.
 * @property {string} [note] A few words about what it did or waits for.
 * @property {number} [tries] How often it was tried; shown from two.
 * @property {boolean} [person] A person does it: its time is written short and its box asks for attention while it is now.
 * @property {number|null} seconds
 * @property {number|null} startedAt
 * @property {number|null} endedAt
 * @property {{ id?: string, action: string, data?: object, title?: string, open?: boolean, controls?: string }|null} [opens] What a press on the step does. `open` makes it a step that opens something below the row, which `controls` names.
 * @property {TimedStep[]} [folded] The steps an `earlier` step stands for.
 */

/** The width of every step in twelfths of the longest one, so a long step looks long and a short one stays readable. The time a person takes counts for nothing: it would push every agent aside. */
export function stepWidths(steps) {
  const weight = step => ['agent', 'wait', 'earlier'].includes(step.kind) ? step.seconds ?? 0 : 0;
  const longest = Math.max(0, ...steps.map(weight));
  return steps.map(step => longest ? Math.max(1, Math.round(weight(step) / longest * twelfths)) : 1);
}

function took(step, now) {
  if (step.seconds === null || step.seconds === undefined) return '';
  if (step.status === 'current' && !step.person) return elapsedTag(step.startedAt, now);
  return `<span class="num">${escape(step.person ? compactDuration(step.seconds) : step.seconds < 1 ? '< 1 s' : duration(step.seconds))}</span>`;
}

const shownAt = step => !step || step.status === 'ahead' ? null : step.startedAt ?? step.endedAt ?? null;

function startTime(step, previous, { now, brief }) {
  const at = shownAt(step);
  if (at === null) return '';
  const text = dayKey(at) === dayKey(shownAt(previous) ?? now) ? clockTime(at, { seconds: brief }) : dateTime(at);
  return `<time class="timed-steps-at num" datetime="${new Date(at).toISOString()}" title="${escape(dateTime(at))}">${escape(text)}</time>`;
}

function mark(step) {
  if (step.status === 'current') return '<span class="timed-steps-live" aria-hidden="true"></span>';
  return glyphs[step.status] ? icon(glyphs[step.status]) : '';
}

function builtFrom(parts = []) {
  return parts.length ? `<span class="timed-steps-parts">${parts.map(part => `<span class="timed-steps-part">${part.mark}<span>${escape(part.name)}</span></span>`).join('')}</span>` : '';
}

function pressed({ opens }) {
  const opened = opens.open === undefined ? '' : `${attr('aria-expanded', String(opens.open))}${opens.open ? attr('aria-controls', opens.controls) : ''}`;
  return `${idAttr(opens.id)}${actionAttrs(opens.action, opens.data)}${attr('title', opens.title)}${opened}`;
}

function foldedStep(step, now) {
  const inner = `${step.parts?.[0]?.mark ?? ''}<span class="timed-steps-folded-name">${escape(step.by || step.label)}</span><span class="timed-steps-folded-note">${escape(step.note ?? '')}</span>${took(step, now)}`;
  return `<li>${step.opens ? `<button type="button" class="timed-steps-folded"${pressed(step)}>${inner}</button>` : `<span class="timed-steps-folded">${inner}</span>`}</li>`;
}

function stepMarkup(step, previous, width, context) {
  const { now } = context;
  const note = [step.note, step.tries > 1 ? plural(step.tries, 'try', 'tries') : ''].filter(Boolean).join(' · ');
  const folded = step.folded?.length ? `<ul class="timed-steps-folds">${step.folded.map(each => foldedStep(each, now)).join('')}</ul>` : '';
  const inner = `<span class="timed-steps-label">${escape(step.label)}<span class="sr-only">, ${words[step.status]}</span></span>${step.by ? `<span class="timed-steps-by">${escape(step.by)}</span>` : ''}<span class="timed-steps-time">${mark(step)}${took(step, now)}</span>${builtFrom(step.parts)}${note ? `<span class="timed-steps-note">${escape(note)}</span>` : ''}${folded}${startTime(step, previous, context)}`;
  const body = step.opens && !folded ? `<button type="button" class="timed-steps-body"${pressed(step)}>${inner}</button>` : `<div class="timed-steps-body">${inner}</div>`;
  const isNow = ['current', 'stopped'].includes(step.status) ? ' aria-current="step"' : '';
  return `<li class="timed-steps-step" data-kind="${escape(step.kind)}" data-status="${step.status}"${step.person ? ' data-person' : ''} data-width="${width}"${isNow}>${body}</li>`;
}

/**
 * What happened one after the other, as one row: every step as wide as the time it took next to the others, with its
 * name, who did it, what that was built from, what came of it and when it started. A step that can be opened is a
 * button. On a narrow page the row stands upright, one step per line.
 * @param {TimedStep[]} steps
 * @param {{ label: string, now?: number, compact?: boolean }} options `label` names the row; `compact` draws a row of the past, smaller and without what built it.
 * @returns {string}
 */
export function timedSteps(steps, { label, now = Date.now(), compact = false }) {
  const widths = stepWidths(steps);
  const from = steps.find(step => step.startedAt !== null)?.startedAt ?? now;
  const to = steps.findLast(step => ['agent', 'wait', 'earlier'].includes(step.kind))?.endedAt ?? now;
  const context = { now, brief: (to - from) / 1000 < briefRow };
  const drawn = compact ? steps.map(step => ({ ...step, by: '', parts: [] })) : steps;
  return `<div class="timed-steps${compact ? ' is-compact' : ''}"><ol class="timed-steps-row" aria-label="${escape(label)}">${drawn.map((step, index) => stepMarkup(step, drawn[index - 1], widths[index], context)).join('')}</ol></div>`;
}
