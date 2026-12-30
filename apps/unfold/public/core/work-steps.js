import { workStages } from './stages.js';
import { plural } from './format.js';
import { blockersOf } from './blockers.js';
import { budgetWaitOf } from './budget-wait.js';
import { waitsForForge } from './connection-words.js';
import { waitsForOwnComputer } from './own-computer-rules.js';
import { takenOverBy } from './hand-over.js';
import { readBeforeBuild, verdictOf } from './early-read.js';
import { finishedByItsPerson, ownWorkOf, ownWorkStage, whoDoesIt } from './own-work.js';
import { displayState, runFailure, outcomeOf, workItemState } from './states.js';

/** From how many seconds a pause between two agents is a step of its own, and how many steps show up to the last agent. */
const standardRow = Object.freeze({ longPause: 60, shown: 6 });

const moment = value => { const ms = Date.parse(String(value ?? '')); return Number.isFinite(ms) ? ms : null; };
const secondsBetween = (from, to) => from === null || to === null ? null : Math.max(0, (to - from) / 1000);
export const capital = value => `${value[0].toUpperCase()}${value.slice(1)}`;

const waitsToStart = state => state === 'queued' || state === 'ingested';

const queuedAgain = ['work_item.queued', 'work_item.requeued'];

function lastEvent(detail, actions, before = Infinity) {
  const times = (detail.events || []).filter(entry => actions.includes(entry.action)).map(entry => moment(entry.at)).filter(at => at !== null && at <= before);
  return times.length ? Math.max(...times) : null;
}

function attemptRuns(detail, shift) {
  if (!shift || (waitsToStart(detail.item.state) && shift.closedAt)) return [];
  return (detail.runs || [])
    .filter(run => run.shiftId === shift.id && !run.shadow && !(run.state === 'finished' && !run.startedAt))
    .sort((a, b) => (moment(a.startedAt) ?? Infinity) - (moment(b.startedAt) ?? Infinity) || Number(a.id) - Number(b.id));
}

function sameJob(group, run) {
  const last = group?.at(-1);
  return Boolean(last) && last.role === run.role && last.round === run.round && last.state === 'finished' && last.outcome !== 'stuck';
}

function groupByJob(runs) {
  const groups = [];
  for (const run of runs) if (sameJob(groups.at(-1), run)) groups.at(-1).push(run); else groups.push([run]);
  return groups;
}

function ending(run, detail) {
  if (run.state === 'stopped') return { status: 'failed', note: 'Stopped' };
  const failure = runFailure(run);
  if (failure) return { status: 'failed', note: failure.label };
  if (!run.writes && run.verdict) {
    const meta = verdictOf(run, detail);
    return { status: run.verdict === 'approve' || readBeforeBuild(run, detail) ? 'done' : 'attention', note: meta.short || meta.label };
  }
  if (takenOverBy(run, detail.runs)) return { status: 'attention', note: 'Handed over' };
  if (run.outcome === 'stuck' || run.askedPerson) return { status: 'attention', note: outcomeOf(run).short || outcomeOf(run).label };
  if (!run.writes && run.findings === '') return { status: 'attention', note: 'No report' };
  return { status: 'done', note: '' };
}

function agentStep(group, detail) {
  const run = group.at(-1);
  const base = { id: `run-${run.id}`, kind: 'agent', label: capital(run.role || 'agent'), runId: String(run.id), tries: group.length, startedAt: moment(group[0].startedAt) };
  if (run.state === 'finished' || run.state === 'stopped') return { ...base, ...ending(run, detail), endedAt: moment(run.finishedAt) };
  if (run.state === 'running') return { ...base, status: 'current', note: '', endedAt: null };
  return { ...base, status: 'current', note: waitsForOwnComputer(detail.item) ? 'Waits for its person' : 'Waiting for a worker', endedAt: null };
}

function withPauses(steps, longPause) {
  const out = [];
  for (const step of steps) {
    const previous = out.at(-1);
    const pause = previous ? secondsBetween(previous.endedAt, step.startedAt) : null;
    if (pause !== null && pause >= longPause) out.push({ id: `pause-${step.id}`, kind: 'wait', label: 'Waiting', status: 'done', note: '', startedAt: previous.endedAt, endedAt: step.startedAt });
    out.push(step.startedAt === null && previous ? { ...step, startedAt: previous.endedAt } : step);
  }
  return out;
}

function foldEarlier(steps, shown) {
  if (steps.length <= shown) return steps;
  const from = steps.length - shown + 1;
  const folded = steps.slice(0, from);
  const agents = folded.filter(step => step.kind === 'agent');
  return [{ id: 'earlier', kind: 'earlier', label: plural(agents.length, 'earlier agent'), status: 'done', note: '', startedAt: folded[0].startedAt, endedAt: folded.at(-1).endedAt, folded: agents }, ...steps.slice(from)];
}

function waitsFor(detail, otherwise) {
  if (blockersOf(detail.item).length) return 'For another task';
  if (budgetWaitOf(detail.item)) return 'For budget';
  const forge = waitsForForge(detail);
  return forge ? `For ${forge}` : otherwise;
}

function workingSteps(detail, shift, row) {
  const { item } = detail;
  const runs = attemptRuns(detail, shift);
  const firstStart = moment(runs[0]?.startedAt);
  const asked = lastEvent(detail, queuedAgain, firstStart ?? Infinity) ?? moment(runs.length ? shift.openedAt : item.updatedAt) ?? moment(item.createdAt);
  const waits = waitsToStart(item.state) || item.state === 'leased';
  const waiting = { id: 'waiting', kind: 'wait', label: 'Waiting', status: firstStart === null ? waits ? 'current' : 'done' : 'done', note: firstStart === null && waits ? waitsFor(detail, 'For a worker') : '', startedAt: asked, endedAt: firstStart };
  if (firstStart === null) return waits ? [waiting] : [];
  const steps = withPauses(groupByJob(runs).map(group => agentStep(group, detail)), row.longPause);
  if (waits && runs.every(run => run.state === 'finished' || run.state === 'stopped')) steps.push({ id: 'next', kind: 'wait', label: 'Waiting', status: 'current', note: waitsFor(detail, 'For the next agent'), startedAt: steps.at(-1).endedAt, endedAt: null });
  return foldEarlier([waiting, ...steps], row.shown);
}

const ahead = (id, label) => ({ id, kind: id, label, status: 'ahead', note: '', startedAt: null, endedAt: null });

function closingSteps(detail, shift, card, stages) {
  const { item } = detail;
  const { current, stopped } = stages;
  const status = Object.fromEntries(stages.stages.map(stage => [stage.id, stage.status]));
  const play = Array.isArray(card?.plays) ? card.plays.at(-1) ?? null : null;
  const handedOver = lastEvent(detail, ['work_item.awaiting_review']) ?? moment(shift?.closedAt) ?? moment(item.updatedAt);
  const ended = moment(shift?.closedAt) ?? moment(item.updatedAt);
  if (stopped) {
    const stop = { id: 'stopped', kind: 'stopped', label: workItemState(stopped).label, status: 'stopped', note: '', startedAt: lastEvent(detail, [`work_item.${stopped}`]) ?? ended, endedAt: null };
    return stopped === 'withdrawn' ? [stop] : [stop, ahead('review', 'Your review'), ahead('merged', 'Merged')];
  }
  if (status.deliver === 'skipped') return [{ id: 'finished', kind: 'finished', label: 'Done', status: 'done', note: 'No change to deliver', startedAt: null, endedAt: moment(item.updatedAt) }];
  const merged = moment(play?.mergedAt) ?? (item.state === 'done' ? moment(item.updatedAt) : null);
  const review = { id: 'review', kind: 'review', label: 'Your review', status: status.review === 'done' ? 'done' : status.review, note: '', startedAt: status.review === 'ahead' ? null : handedOver, endedAt: status.review === 'done' ? merged : null };
  if (merged !== null && displayState(item, detail.events) === 'reverted') return [review, { id: 'merged', kind: 'merged', label: 'Merged', status: 'done', note: '', startedAt: null, endedAt: merged }, { id: 'reverted', kind: 'reverted', label: 'Reverted', status: 'done', note: 'Taken out again', startedAt: null, endedAt: lastEvent(detail, ['pull_request.reverted']) }];
  if (current === 'deliver') return [review, { id: 'merged', kind: 'merged', label: 'Merged', status: 'done', note: '', startedAt: null, endedAt: merged }];
  if (status.deliver === 'done') return [review, { id: 'merged', kind: 'merged', label: 'Merged', status: 'done', note: deployedTo(card?.release), startedAt: null, endedAt: merged }];
  return [review, ahead('merged', 'Merged')];
}

const pullRequestSeen = ['work_item.own_pull_request_bound', 'work_item.awaiting_review'];

const readingShifts = detail => (detail.shifts || []).filter(shift => (moment(shift.openedAt) ?? -Infinity) >= moment(detail.item.ownWork.startedAt));

function readingSteps(detail, shift, row) {
  const { item } = detail;
  if (readingShifts(detail).includes(shift)) return workingSteps(detail, shift, row).map(step => step.id === 'next' && step.status === 'current' ? { ...step, note: 'For CI' } : step);
  return ownWorkStage(item) === 'reading' ? [{ id: 'waiting', kind: 'wait', label: 'Waiting', status: 'current', note: 'For a reader', startedAt: moment(item.updatedAt), endedAt: null }] : [];
}

function ownWorkSteps(detail, shift, card, row) {
  const { item } = detail;
  const own = item.ownWork;
  const stage = ownWorkStage(item);
  const started = moment(own.startedAt);
  const sentBack = readingShifts(detail).find(earlier => earlier !== shift && earlier.closedAt);
  const from = moment(sentBack?.closedAt) ?? started;
  const person = extra => ({ id: 'own', kind: 'own', label: whoDoesIt(own), status: 'done', note: '', startedAt: from, endedAt: null, ...extra });
  if (stage === 'working') return [person({ status: 'current' }), ahead('review', 'Review'), ahead('merged', 'Merged')];
  const reading = readingSteps(detail, shift, row);
  const opened = Math.min(...(detail.events || []).filter(entry => pullRequestSeen.includes(entry.action)).map(entry => moment(entry.at) ?? Infinity).filter(at => at >= from));
  const first = person({ endedAt: Number.isFinite(opened) ? opened : reading[0]?.startedAt ?? (stage === null ? moment(item.updatedAt) : null) });
  if (stage === 'turn') return [first, ...reading, person({ id: 'own-turn', status: 'current', note: 'To change', startedAt: moment(shift?.closedAt) ?? moment(item.updatedAt) }), ahead('review', 'Review'), ahead('merged', 'Merged')];
  if (stage === 'reading') return [first, ...reading, ahead('review', 'Review'), ahead('merged', 'Merged')];
  const closing = closingSteps(detail, shift, card, workStages(item, card));
  if (closing[0].id === 'finished') return [first, ...reading, { ...closing[0], note: own.pullRequest ? '' : 'Without a pull request' }];
  const [review, ...rest] = closing;
  return [first, ...reading, { ...review, label: own.mine ? 'Review' : review.label }, ...rest];
}

/** Where a deploy put the change, or nothing: Ploeg counts a merge as the release while no pipeline reports deploys. */
const deployedTo = release => release?.environment && release.source !== 'merge' ? `Live in ${release.environment}` : '';

const measured = (step, now) => ({ ...step, ...(step.folded ? { folded: step.folded.map(each => measured(each, now)) } : {}), seconds: step.startedAt === null ? null : secondsBetween(step.startedAt, step.endedAt ?? (['current', 'stopped'].includes(step.status) ? now : null)) });

/**
 * The latest attempt of a Work Item as the steps it went through, each with the time it took: the wait for a worker,
 * every agent in the order it worked, then your review and the merge. Times come from Ploeg's records only; a step
 * without one has `seconds: null`. Runs of one job after each other are one step with its number of `tries`, a pause of a
 * minute or longer is a step of its own, and more than six steps up to the last agent fold the oldest into one, which
 * holds its agents in `folded`. Work a person does themselves starts with that person, and the agents in its row only
 * read it.
 * @param {object} detail A Ploeg Work Item detail.
 * @param {object | null} card The delivery facts of the Work Item, when they loaded.
 * @param {number} now
 * @param {{ longPause: number, shown: number }} [row]
 * @returns {{ steps: { id: string, kind: string, label: string, status: 'done'|'attention'|'failed'|'current'|'stopped'|'ahead', note: string, startedAt: number|null, endedAt: number|null, seconds: number|null, runId?: string, tries?: number, folded?: object[] }[], agents: { startedAt: number|null, endedAt: number|null, seconds: number|null } }}
 */
export function workSteps(detail, card, now, row = standardRow) {
  const { item } = detail;
  const shift = detail.shifts?.[0] || item.latestShift || null;
  if (item.state === 'proposed') return { steps: [measured({ id: 'approval', kind: 'approval', label: 'Your approval', status: 'current', note: '', startedAt: moment(item.createdAt), endedAt: null }, now), ahead('agents', 'Agents'), ahead('review', 'Your review'), ahead('merged', 'Merged')].map(step => ({ seconds: null, ...step })), agents: { startedAt: null, endedAt: null, seconds: null } };
  if (ownWorkOf(item) || finishedByItsPerson(item)) {
    const steps = ownWorkSteps(detail, shift, card, row).map(step => measured(step, now));
    return { steps, agents: { startedAt: null, endedAt: null, seconds: null } };
  }
  const working = workingSteps(detail, shift, row).map(step => measured(step, now));
  const none = !working.some(step => step.kind === 'agent' || step.kind === 'earlier');
  const closing = closingSteps(detail, shift, card, workStages(item, card)).map(step => measured(step, now));
  const moving = working.some(step => step.status === 'current');
  const startedAt = working[0]?.startedAt ?? null;
  const endedAt = moving ? null : working.at(-1)?.endedAt ?? null;
  return {
    steps: [...working, ...(none && moving ? [measured(ahead('agents', 'Agents'), now)] : []), ...closing],
    agents: { startedAt, endedAt, seconds: secondsBetween(startedAt, moving ? now : endedAt) },
  };
}

/**
 * The attempts before the latest one, oldest first, each as the steps `workSteps` gives the latest: the wait, every
 * agent, the pauses. An attempt in which no agent started is left out. `n` counts from 1 in the order Ploeg opened them.
 * @param {object} detail A Ploeg Work Item detail with its Shifts newest first.
 * @param {number} now
 * @param {{ longPause: number, shown: number }} [row]
 * @returns {{ n: number, id: string, startedAt: number|null, endedAt: number|null, seconds: number|null, steps: object[] }[]}
 */
export function earlierAttempts(detail, now, row = standardRow) {
  const past = { ...detail, item: { ...detail.item, state: 'done' } };
  return (detail.shifts || []).slice(1).reverse()
    .map(shift => ({ shift, steps: workingSteps(past, shift, row).map(step => measured(step, now)) }))
    .filter(({ steps }) => steps.length)
    .map(({ shift, steps }, index) => {
      const startedAt = steps[0].startedAt;
      const endedAt = steps.at(-1).endedAt;
      return { n: index + 1, id: String(shift.id), startedAt, endedAt, seconds: secondsBetween(startedAt, endedAt), steps };
    });
}

/** The width of every step in twelfths of the longest one, so a long step looks long and a short one stays readable. The time a person takes counts for nothing: it would push every agent aside. */
export function stepWidths(steps) {
  const weight = step => ['agent', 'wait', 'earlier'].includes(step.kind) ? step.seconds ?? 0 : 0;
  const longest = Math.max(0, ...steps.map(weight));
  return steps.map(step => longest ? Math.max(1, Math.round(weight(step) / longest * 12)) : 1);
}
