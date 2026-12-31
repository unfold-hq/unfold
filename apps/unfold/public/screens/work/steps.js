import { agentBuild, button, disclosure, note, stack, timedSteps } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { elapsedTag } from '../../core/elapsed.js';
import { compactDuration, dayKey, dayLabel, plural } from '../../core/format.js';
import { harnessMark, modelMark } from '../../core/harnesses.js';
import { starting } from '../../core/latest-output.js';
import { transcriptActivity } from '../../core/opened-skills.js';
import { openAgent, workAgents } from '../../core/work-agents.js';
import { earlierAttempts, workSteps } from '../../core/work-steps.js';

/** The id of the block that shows what the opened agent is built from. */
export const buildId = 'work-agent';

const shownEarlier = 2;
const row = Object.freeze({ longPause: 300, shown: 8 });
const doneByPeople = new Set(['review', 'approval', 'stopped', 'own']);

const partsOf = ({ harness, model }) => [
  harness ? { mark: harnessMark(harness.key), name: harness.name } : null,
  model ? { mark: modelMark(model.gatewayName || model.name), name: model.name } : null,
].filter(Boolean);

function opens(step, agent, open) {
  const data = { id: step.runId };
  if (agent) return { id: `work-step-${step.runId}`, action: 'work-agent', data, title: 'Show what this agent is built from', open: open === step.runId, controls: buildId };
  if (step.runId) return { id: `work-step-${step.runId}`, action: 'work-run', data, title: 'Show this Run in the log' };
  return step.kind === 'review' && step.status !== 'ahead' ? { action: 'work-section', data: { id: 'work-proof' }, title: 'Show the review' } : null;
}

function drawn(step, { agents = [], open = null } = {}) {
  const agent = agents.find(({ runId }) => runId === step.runId) ?? null;
  return {
    ...step,
    person: doneByPeople.has(step.kind),
    by: agent?.made?.name ?? '',
    parts: agent ? partsOf(agent) : [],
    note: agent?.did ?? step.note,
    opens: opens(step, agent, open),
    ...(step.folded ? { folded: step.folded.map(each => drawn(each, { agents, open })) } : {}),
  };
}

const day = (at, now) => at === null || dayKey(at) === dayKey(now) ? '' : dayLabel(at, now);

const head = (name, facts) => note({ html: [name ? `<strong>${escape(name)}</strong>` : '', ...facts].filter(Boolean).join(' · ') });

const inTotal = seconds => seconds === null ? '' : `${escape(compactDuration(seconds))} in total`;

function earlierRow(attempt, now) {
  const name = `Attempt ${attempt.n}`;
  return stack([head(name, [escape(day(attempt.startedAt, now)), inTotal(attempt.seconds)]), timedSteps(attempt.steps.map(step => drawn(step)), { label: `Steps of attempt ${attempt.n}`, now, compact: true })], { gap: 'xs' });
}

function earlierRows(attempts, id, now) {
  const folded = attempts.slice(0, Math.max(0, attempts.length - shownEarlier));
  return [
    folded.length ? disclosure({ summary: plural(folded.length, 'older attempt'), plain: true, id: `work-older-${id}`, body: stack(folded.map(attempt => earlierRow(attempt, now))) }) : '',
    ...attempts.slice(folded.length).map(attempt => earlierRow(attempt, now)),
  ];
}

function untilNow({ steps, agents }, now) {
  if (agents.seconds === null) return '';
  const moving = steps.some(step => step.status === 'current' && ['agent', 'wait'].includes(step.kind));
  return moving ? `${elapsedTag(agents.startedAt, now)} so far` : `${escape(compactDuration(agents.seconds))} until the agents were done`;
}

/**
 * What a working agent is at, from the health Unfold computed for its Run: the step of its own plan and its last
 * output, with a clock that runs on, so a silent agent shows as one. Empty while Unfold cannot read what it does.
 * @param {{ data: object|null, error: object|null }|null|undefined} health
 * @param {number} now
 * @returns {string}
 */
export function agentDoing(health, now) {
  const doing = health?.error ? null : health?.data?.doing;
  if (!doing) return '';
  const { step, output } = doing;
  const said = [step ? `${step.number} of ${step.of}: ${step.text}` : '', output && !(step && output.what === starting) ? output.what : ''].filter(Boolean).join(' · ');
  return note({ html: [said ? `<span data-private>${escape(said)}</span>` : '', output ? `${elapsedTag(output.at, now, 'Came')} since its last output` : ''].filter(Boolean).join(' · ') });
}

function withActivity(agent, transcripts) {
  return agent && !agent.own ? { ...agent, ...transcriptActivity(agent.equipment?.skills, transcripts?.get(agent.runId)) } : agent;
}

/**
 * The steps a Work Item went through, one row per attempt: the wait, every agent, your review and the merge. A press on
 * an agent of the latest attempt opens what it is built from under the row; where Ploeg does not say that, and in an
 * earlier attempt, it opens the log. The latest attempt comes last; more than two earlier attempts fold their oldest.
 * @param {object} detail A Ploeg Work Item detail.
 * @param {{ card?: object|null, now: number, openAgent?: string|null, roles?: object[], health?: Map<string, object>|null, transcripts?: Map<string, object>|null }} options `card` holds the delivery facts, when they loaded; `openAgent` is the Run a person opened, `roles` are the Roles of the Team, `health` has what Unfold read about every working Run and `transcripts` what every agent did, as far as it was read.
 * @returns {string}
 */
export function stepRows(detail, { card = null, now, openAgent: chosen = null, roles = [], health = null, transcripts = null }) {
  const opened = shift => Date.parse(shift.openedAt ?? '') || 0;
  const ordered = { ...detail, shifts: [...(detail.shifts ?? [])].sort((a, b) => opened(b) - opened(a)) };
  const work = workSteps(ordered, card, now, row);
  const agents = workAgents(work.steps, detail, roles);
  const agent = withActivity(openAgent(agents, chosen), transcripts);
  const earlier = earlierAttempts(ordered, now, row);
  const latest = timedSteps(work.steps.map(step => drawn(step, { agents, open: agent?.runId ?? null })), { label: earlier.length ? `Steps of attempt ${earlier.length + 1}, the latest` : 'Steps', now });
  const log = agent && !agent.waiting ? button({ label: 'See what it did', icon: 'eye', size: 'sm', action: 'work-run', data: { id: agent.runId } }) : '';
  const built = agent ? agentBuild(agent, { id: buildId, now, doing: agent.status === 'current' ? agentDoing(health?.get(agent.runId), now) : '', actions: log }) : '';
  return stack([
    ...earlierRows(earlier, detail.item.id, now),
    stack([head(earlier.length ? `Attempt ${earlier.length + 1}` : '', [escape(day(work.steps[0]?.startedAt ?? null, now)), untilNow(work, now)]), `<div>${latest}${built}</div>`], { gap: 'xs' }),
  ]);
}
