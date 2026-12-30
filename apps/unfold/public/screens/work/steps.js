import { icon } from '../../core/icons.js';
import { elapsedTag } from '../../core/elapsed.js';
import { dayKey, dayLabel } from '../../core/format.js';
import { harnessMark } from '../../core/harnesses.js';
import { openAgent, workAgents } from '../../core/work-agents.js';
import { earlierAttempts, stepWidths, workSteps } from '../../core/work-steps.js';
import { agentCard } from '../../live/agent-card.js';
import { clock, cx, escape, span } from '../../live/parts.js';

const glyphs = Object.freeze({ done: 'check', attention: 'alert', failed: 'x', stopped: 'pause' });
const words = Object.freeze({ done: 'done', attention: 'needs attention', failed: 'failed', stopped: 'stopped', current: 'now', ahead: 'still to come' });
const shownEarlier = 2;
const row = Object.freeze({ longPause: 300, shown: 8 });

function took(step, now) {
  if (step.status === 'ahead') return '';
  if (step.status === 'current' && step.startedAt !== null) return elapsedTag(step.startedAt, now);
  return step.seconds === null ? '' : `<span class="num">${escape(span(step.seconds))}</span>`;
}

function mark(step) {
  if (step.status === 'current') return '<span class="wp-step-live" aria-hidden="true"></span>';
  return glyphs[step.status] ? icon(glyphs[step.status]) : '';
}

function target(step, agent, open) {
  if (agent) return ` id="work-step-${escape(step.runId)}" data-action="work-agent" data-id="${escape(step.runId)}" aria-expanded="${open === step.runId}"${open === step.runId ? ' aria-controls="work-agent"' : ''}`;
  if (step.runId) return ` data-action="work-run" data-id="${escape(step.runId)}"`;
  if (step.kind === 'review' && step.status !== 'ahead') return ' data-action="work-section" data-id="work-proof"';
  return '';
}

function stepBox(step, width, { now, agents = [], open = null }) {
  const agent = agents.find(({ runId }) => runId === step.runId) ?? null;
  const goes = target(step, agent, open);
  const tag = goes ? 'button' : 'div';
  const note = [step.note, step.tries > 1 ? `${step.tries} tries` : ''].filter(Boolean).join(' · ');
  const when = step.status === 'ahead' || step.startedAt === null ? '' : clock(step.startedAt);
  return `<li class="${cx('wp-step', `is-${step.status}`, `is-${step.kind}`, `wp-w${width}`)}"><${tag}${goes ? ' type="button"' : ''} class="wp-step-box"${goes}><span class="wp-step-name">${agent?.harness ? harnessMark(agent.harness.key) : ''}${escape(step.label)}</span><span class="wp-step-bar"><span class="wp-step-note">${escape(note)}</span><span class="wp-step-took">${took(step, now)}${mark(step)}</span></span><span class="wp-step-when">${escape(when)}</span><span class="sr-only">${escape(`, ${words[step.status]}`)}</span></${tag}></li>`;
}

function strip(steps, context, label) {
  const widths = stepWidths(steps);
  return `<ol class="wp-steps" aria-label="${escape(label)}">${steps.map((step, index) => stepBox(step, widths[index], context)).join('')}</ol>`;
}

const day = (at, now) => at === null || dayKey(at) === dayKey(now) ? '' : dayLabel(at, now);

function head(name, facts) {
  return `<p class="wp-attempt-head"><strong>${escape(name)}</strong>${facts.filter(Boolean).map(fact => `<span>${fact}</span>`).join('')}</p>`;
}

function earlierRow(attempt, now) {
  const facts = [escape(day(attempt.startedAt, now)), attempt.seconds === null ? '' : `<span class="num">${escape(span(attempt.seconds))}</span> in total`];
  return `<div class="wp-attempt is-earlier">${head(`Attempt ${attempt.n}`, facts)}${strip(attempt.steps, { now }, `Steps of attempt ${attempt.n}`)}</div>`;
}

/**
 * The steps a Work Item went through, as one row of boxes per attempt: the wait, every agent, your review and the merge.
 * A box is as wide as the time it took next to the others, names that time and how it ended, and has its start under it.
 * A click on an agent of the latest attempt opens what it is built from under the row; where Ploeg does not say that, and
 * in an earlier attempt, it opens the log. The latest attempt comes last and stays in view while the page scrolls; more
 * than two earlier attempts fold their oldest.
 * @param {object} detail A Ploeg Work Item detail.
 * @param {{ card?: object|null, now: number, openAgent?: string|null, roles?: object[] }} options `card` holds the delivery facts, when they loaded; `openAgent` is the Run a person opened and `roles` are the Roles of the Team.
 * @returns {string}
 */
export function stepRows(detail, { card = null, now, openAgent: chosen = null, roles = [] }) {
  const opened = shift => Date.parse(shift.openedAt ?? '') || 0;
  const ordered = { ...detail, shifts: [...(detail.shifts ?? [])].sort((a, b) => opened(b) - opened(a)) };
  const { steps, agents } = workSteps(ordered, card, now, row);
  const known = workAgents(steps, detail, roles);
  const agent = openAgent(known, chosen);
  const earlier = earlierAttempts(ordered, now, row);
  const folded = earlier.slice(0, Math.max(0, earlier.length - shownEarlier));
  const shown = earlier.slice(folded.length);
  const moving = steps.some(step => step.status === 'current' && ['agent', 'wait'].includes(step.kind));
  const total = agents.seconds === null ? '' : `<span class="num">${moving ? elapsedTag(agents.startedAt, now) : escape(span(agents.seconds))}</span> ${moving ? 'so far' : 'until the agents were done'}`;
  const older = folded.length ? `<details class="wp-older" id="wp-older-${escape(detail.item.id)}"><summary>${escape(`${folded.length} older ${folded.length === 1 ? 'attempt' : 'attempts'}`)}${icon('chevron-down')}</summary>${folded.map(attempt => earlierRow(attempt, now)).join('')}</details>` : '';
  const latest = `<div class="wp-attempt is-latest">${head(earlier.length ? `Attempt ${earlier.length + 1}` : 'Steps', [escape(day(steps[0]?.startedAt ?? null, now)), total])}${strip(steps, { now, agents: known, open: agent?.runId ?? null }, earlier.length ? `Steps of attempt ${earlier.length + 1}, the latest` : 'Steps')}</div>`;
  return `${older || shown.length ? `<div class="wp-earlier">${older}${shown.map(attempt => earlierRow(attempt, now)).join('')}</div>` : ''}<div class="wp-latest">${latest}</div>${agent ? agentCard(agent, { now }) : ''}`;
}
