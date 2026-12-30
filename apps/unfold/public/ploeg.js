import { escape, safeUrl } from './core/dom.js';
import { commentsAnswerQuestions, openTaskLabel, taskChip, taskIdText, trackerName, trackerOf, trackerOr } from './core/trackers.js';
import { linkedSessionsMarkup } from './core/linked-sessions.js';
import { linkedWorkMarkup, workCost } from './core/linked-handoff.js';
import { icon } from './core/icons.js';
import { askedPicture } from './core/asked-picture.js';
import { markdown } from './core/markdown.js';
import { count as formatCount, money, moneyHtml, plural, duration, dateTime, decimal, time as clockTime } from './core/format.js';
import { elapsedTag } from './core/elapsed.js';
import * as ui from './core/ui.js';
import { workItemState, runOutcome, outcomeOf, runState, verdict as verdictMeta, failureReason, failureNote, runFailure, runFailureText, auditEvent, actorName, displayState, unreportedOutcome, closeReasonLabel, withdrawnReason, costStatuses, costStatusWord } from './core/states.js';
import { listReason, routingWarning, detailReason, needsYouBlocks, reasonGlyph, sessionReason, reviewHold, failingChecks, passedChecksText, retryable, undeliveredWork } from './core/reasons.js';
import { grafanaTeam, runExplorer } from './core/observability.js';
import { workToOpen } from './core/open-in.js';
import { agentsWindowButton } from './agents-window.js';
import { traceMarkup } from './core/attribution.js';
import { workSteps } from './core/work-steps.js';
import { openAgent, workAgents } from './core/work-agents.js';
import { doingMarkup, doingOf, stepsMarkup, totalTime } from './core/work-steps-view.js';
import { cardView } from './cards/card-model.js';
import { deliveryStages, stageTime } from './core/delivery-track.js';
import { streamChart, streamLanes } from './core/value-stream.js';
import { foldTranscript } from './run-transcript.js';
import { liveModel } from './live/model.js';
import { accountParts, writerAccount } from './core/writer-account.js';
import { runAccount, unpushedReason } from './core/withdrawal.js';
import { workView } from './live/work-view.js';
import { clearPage } from './live/clear-page.js';
import { agentCard } from './live/agent-card.js';
import { reviewProof } from './core/review-proof.js';
import { progressTitle, reconcileDetail, sessionProgress } from './core/progress.js';
import { askedForChanges, askedForChangesFate, askedForChangesTitle } from './core/session-outcome.js';
import { readBeforeBuild, verdictOf } from './core/early-read.js';
import { effortText, heldByTracker, termTitle, trackerReference } from './core/terms.js';
import { runTranscriptMarkup } from './run-transcript.js';
import { workActionsMarkup } from './action-log.js';
import { defaultLogView, logViewerMarkup, podLabels } from './run-log-view.js';
import { consoleMarkup, consoleSections } from './console-view.js';
import { healthMeta } from './core/run-health.js';
import { harnessWords, modelLabel, runProfile } from './core/run-profile.js';
import { tripwireScoreMeta } from './core/tripwire.js';
import { checkLabel, isProgressCheck } from './core/checks.js';
import { answeredNotResumed, earlierAnswers, resumeOffer, takesNotes, waitingQuestion, waitingQuestions } from './core/blackboard.js';
import { revertLink, undoOffer } from './core/undo.js';
import { takeControlOffer, takeOverMarkup, takeOverOf } from './core/take-over.js';
import { ownComputerMarkup, runsOnComputerOf, waitsForOwnComputer } from './core/own-computer.js';
import { correctButton, correcting, correctionMarkup } from './core/correction.js';
import { asksItsPerson, finishedByItsPerson, offersOwnWork, ownWorkOf, ownWorkStage, ownWorkWords, readSinceStart, turnSentence, whoDoesIt } from './core/own-work.js';
import { ownWorkButton, ownWorkHistory, ownWorkMarkup } from './core/own-work-view.js';
import { personNotesFolded, personNotesMarkup } from './core/person-notes.js';
import { changeProofPart, filmBeingMade, notNamed } from './core/change-proof.js';
import { fitsWords, goesAfter, lookFirstFiles, lookFirstPart } from './core/look-first.js';
import { wordingPart } from './core/wording.js';
import { answeredAlerts, offCourseBox, strayingRuns } from './core/off-course.js';
import { othersFirst, placeAdvice, placeReason, placeWord } from './core/queue-line.js';
import { busyWith, roleWaitOf } from './core/role-wait.js';
import { slowStartAdvice, slowStartSeconds, waitingRuns, workerWait } from './core/slow-start.js';
import { blockedSentence, blockerNames, blockersOf } from './core/blockers.js';
import { budgetAdvice, budgetSentence } from './core/budget-wait.js';
import { answeredMarkup, questionMarkup, disagreementsMarkup, findingAnswersMarkup, findingsMarkup, noteAction } from './blackboard-view.js';
import { heldWorkMarkup } from './core/broken-connection.js';
import { waitsForForge } from './core/connection-words.js';
import { prioritySource, priorityWord, urgentChip, urgentFirst } from './core/urgency.js';
import { administrator } from './core/administrators.js';
import { changeRequest } from './core/change-request.js';
import { retryTogetherButton } from './core/retry-together.js';
import { choiceHeading, compareVersionsButton, offeredVersions, versionsMarkup } from './core/work-versions.js';
import { agentName } from './core/agents.js';
import { stepName } from './core/agent-steps.js';
import { byTurn, handOverNote } from './core/hand-over.js';

/** The Work lanes in the order the lane control shows them: closest to shipping first. */
export const ploegLanes = Object.freeze([
  Object.freeze({ id: 'awaiting_review', label: 'Ready for review', tone: 'review' }),
  Object.freeze({ id: 'needs_human', label: 'Needs you', tone: 'attention' }),
  Object.freeze({ id: 'stale', label: 'Stopped retrying', tone: 'severe' }),
  Object.freeze({ id: 'leased', label: 'Running' }),
  Object.freeze({ id: 'queued', label: 'Queued' }),
  Object.freeze({ id: 'open', label: 'Open', newestFirst: true }),
  Object.freeze({ id: 'closed', label: 'Closed', newestFirst: true }),
]);

const laneIds = ploegLanes.map(lane => lane.id);
const newestFirstLane = lane => Boolean(ploegLanes.find(entry => entry.id === lane)?.newestFirst);
const linePlace = item => item.queuePlace?.place ?? Number.MAX_SAFE_INTEGER;
const laneOrder = lane => newestFirstLane(lane) ? newestFirst : (a, b) => linePlace(a) - linePlace(b) || urgentFirst(a, b) || byId(a, b);
const spansStates = lane => lane === 'open' || lane === 'closed';
const laneEmpty = {
  awaiting_review: ['pull-request', 'No pull requests wait for your review', 'When the agents finish a Work Item, its pull request shows up here.', 'neutral'],
  needs_human: ['check-circle', 'Nothing needs you', 'Ploeg is handling the work. When it stops and needs a person, the Work Item shows up here first.', 'success'],
  stale: ['check-circle', 'Nothing stopped retrying', 'When Ploeg gives up on a Work Item after repeated failures, it shows up here until a person retries or closes it.', 'success'],
  leased: ['circle-half', 'Nothing is running', 'Queued Work Items start when a worker of their Team is free.', 'neutral'],
  queued: ['circle-dashed', 'The queue is empty', 'Assign a task to a Team in your tracker and Ploeg queues it here.', 'neutral'],
  open: ['inbox', 'No open Work Items', 'Assign a task to a Team in your tracker. It appears here when Ploeg picks it up.', 'neutral'],
  closed: ['check-circle', 'Nothing closed yet', 'Work Items that are done or withdrawn show up here, newest first.', 'neutral'],
};
const cancellable = new Set(['ingested', 'queued', 'leased']);
const stopped = new Set(['needs_human', 'stale', 'done', 'withdrawn']);
const waitsOnAPerson = new Set(['needs_human', 'awaiting_review', 'stale']);
const instructionFiles = [['AGENTS.md', /\bAGENTS\.md\b/], ['CLAUDE.md', /\bCLAUDE\.md\b/], ['.claude/', /(^|[^\w.])\.claude\//], ['.agents/', /(^|[^\w.])\.agents\//], ['.openhands/', /(^|[^\w.])\.openhands\//], ['.mcp.json', /(^|[^\w.])\.mcp\.json\b/], ['.cursorrules', /(^|[^\w.])\.cursorrules\b/]];
const pullRequestPath = /\/(?:pulls?|merge_requests)\/(\d+)\/?$/;
const logLike = /\n|log tail|exit(?:ed)? (?:with )?(?:status|code)|traceback|stack trace|^\s*[[{$>#]/i;
const briefLimit = 900;
const visibleRuns = 8;
const visibleEvents = 8;

const byId = (a, b) => { try { const x = BigInt(a.id), y = BigInt(b.id); return x < y ? -1 : x > y ? 1 : 0; } catch { return String(a.id).localeCompare(String(b.id)); } };
const newestFirst = (a, b) => byId(b, a);
const amount = value => typeof value === 'number' && Number.isFinite(value);
const seconds = (from, to) => { const start = Date.parse(from); const end = Date.parse(to); return Number.isFinite(start) && Number.isFinite(end) && end >= start ? (end - start) / 1000 : null; };
const moneyText = value => escape(money(value));
const repoName = target => target ? `${target.owner}/${target.repo}` : '';
const normalized = text => String(text ?? '').toLowerCase().replace(/^\s*illustrative[^:]*:\s*/, '').replace(/[“”"'’.,;:—–-]+/g, ' ').replace(/\s+/g, ' ').trim();
const overlaps = (a, b) => { const x = normalized(a); const y = normalized(b); if (x.length < 12 || y.length < 12) return false; return x.includes(y.slice(0, 40)) || y.includes(x.slice(0, 40)); };
const newTab = '<span class="sr-only"> (opens in a new tab)</span>';

/** The lane on screen: the chosen one, or Ready for review while it holds work, otherwise Needs you. */
export function activePloegLane(state) {
  if (state.ploegLane) return state.ploegLane;
  return state.ploeg?.lanes?.awaiting_review?.items.length ? 'awaiting_review' : 'needs_human';
}

/**
 * How a Work Item is referred to: the tracker key (`Vikunja #624`, `DEMO-8`), `From Run 53` for work an agent
 * created, or `#<id>` when nothing else is known, including a machine identifier no tracker shows a person.
 */
export function workItemRef(item) {
  const external = String(item?.externalId ?? '').trim();
  if (item?.provider === 'ploeg') { const run = /^run-(\d+)-\d+$/.exec(external); return run ? `From Run ${run[1]}` : `#${item.id}`; }
  if (!trackerReference(item)) return `#${item?.id ?? ''}`;
  const name = trackerName(item?.provider);
  return name ? `${name} ${taskIdText(item?.provider, external)}` : external;
}

/**
 * Merges one `GET /api/ploeg?team=` response per Team into one overview for "All teams". `results` is
 * `[{ team, data } | { team, error }]`. Lanes hold every Team's loaded items in id order, newest first in Open and Closed; `cursors` keeps each
 * Team's next page and `partial` says whether any Team has more. A Team that failed is listed in `errors`; the
 * overview is available while at least one Team answered.
 */
export function mergeOverviews(results) {
  const answered = results.filter(result => result.data?.available);
  const errors = results.filter(result => result.error || !result.data?.available).map(result => ({ team: result.team, message: result.error?.message || result.data?.message || 'Ploeg did not answer.' }));
  const first = answered[0]?.data || results.find(result => result.data)?.data;
  if (!answered.length) return { configured: first?.configured ?? true, available: false, demo: Boolean(first?.demo), teams: first?.teams || [], selectedTeam: '', allTeams: true, message: errors[0]?.message || 'Ploeg did not answer.', errors };
  const lanes = Object.fromEntries(laneIds.map(lane => {
    const cursors = {};
    const items = [];
    const seen = new Set();
    for (const { team, data } of answered) {
      const page = data.lanes?.[lane];
      if (!page) continue;
      if (page.nextCursor) cursors[team] = page.nextCursor;
      for (const item of page.items) if (!seen.has(item.id)) { seen.add(item.id); items.push(item); }
    }
    items.sort(laneOrder(lane));
    return [lane, { items, nextCursor: Object.values(cursors)[0] || null, cursors, partial: Object.keys(cursors).length > 0 }];
  }));
  const fetched = answered.map(result => Date.parse(result.data.fetchedAt)).filter(Number.isFinite);
  return { configured: true, available: true, demo: answered.some(result => result.data.demo), teams: first.teams, selectedTeam: '', allTeams: true, lanes, fetchedAt: fetched.length ? new Date(Math.min(...fetched)).toISOString() : undefined, trackerUrl: first.trackerUrl, message: first.message, errors };
}

/** Gives a single Team's overview the same lane shape as a merged one (`cursors`, `partial`). */
export function teamOverview(data) {
  if (!data?.available || !data.lanes) return { ...data, allTeams: false, errors: [] };
  const lanes = Object.fromEntries(Object.entries(data.lanes).map(([lane, page]) => [lane, { ...page, cursors: page.nextCursor ? { [data.selectedTeam]: page.nextCursor } : {}, partial: Boolean(page.nextCursor) }]));
  return { ...data, lanes, allTeams: false, errors: [] };
}

/**
 * Adds a loaded page of `team` to `lane`: new items only, in the lane's id order, with that Team's next cursor. The lane
 * remembers in `more` which items each Team added through extra pages, so a refresh can keep them.
 */
export function appendPage(lanePage, team, page, lane) {
  const seen = new Set(lanePage.items.map(item => item.id));
  const added = page.items.filter(item => !seen.has(item.id));
  const items = [...lanePage.items, ...added].sort(laneOrder(lane));
  const cursors = { ...lanePage.cursors };
  if (page.nextCursor) cursors[team] = page.nextCursor; else delete cursors[team];
  const more = { ...lanePage.more, [team]: [...(lanePage.more?.[team] || []), ...added.map(item => item.id)] };
  return { items, nextCursor: Object.values(cursors)[0] || null, cursors, partial: Object.keys(cursors).length > 0, more };
}

/**
 * Folds a fresh first-page overview into the one on screen, so a refresh never drops what Load more added. For a
 * lane that went past its first page, the fresh first page replaces the old one, the items from later pages stay,
 * and each extended Team keeps its deeper cursor (or none, when its pages ran out). Other lanes take the fresh page.
 */
export function refreshOverview(previous, fresh) {
  if (!previous?.available || !fresh?.available || !previous.lanes || !fresh.lanes) return fresh;
  const lanes = Object.fromEntries(Object.entries(fresh.lanes).map(([lane, page]) => {
    const old = previous.lanes[lane];
    const extended = Object.keys(old?.more || {}).filter(team => old.more[team].length);
    if (!extended.length) return [lane, page];
    const kept = new Set(extended.flatMap(team => old.more[team]));
    const seen = new Set(page.items.map(item => item.id));
    const items = [...page.items, ...old.items.filter(item => kept.has(item.id) && !seen.has(item.id))].sort(laneOrder(lane));
    const cursors = { ...page.cursors };
    for (const team of extended) { if (old.cursors?.[team]) cursors[team] = old.cursors[team]; else delete cursors[team]; }
    return [lane, { ...page, items, cursors, nextCursor: Object.values(cursors)[0] || null, partial: Object.keys(cursors).length > 0, more: old.more }];
  }));
  return { ...fresh, lanes };
}

function latestShift(detail) {
  return detail.shifts?.[0] || detail.item.latestShift || null;
}

function prLink(detail) {
  const runs = [...(detail.runs || [])].sort(newestFirst);
  const checkpoint = (detail.checkpoints || []).find(entry => safeUrl(entry.prUrl));
  const own = safeUrl(detail.item.ownWork?.pullRequest?.url);
  if (own && !detail.item.ownWork.handedOverAt) return own;
  const link = runs.flatMap(run => [...(run.links || [])].reverse()).find(entry => pullRequestPath.test(entry) && safeUrl(entry));
  return checkpoint?.prUrl || link || own || '';
}

/**
 * The review projection of a Work Item detail: the pull request, the branch, the latest Shift's Runs by Round,
 * the reviewer findings, the latest agent verdict, the Shift's spend and time, and instruction files named in the
 * findings (a text match, not a diff check). `lastReader` is the id and outcome of the latest reviewing Run. A shadow
 * reviewer's Run (Ploeg ADR-0096) never gives the verdict, the findings or the last reader, because it never acts. A Run
 * that read the task before anything was built never gives the verdict or the last reader, because it saw no change.
 */
export function ploegReview(detail) {
  const shift = latestShift(detail);
  const shiftRuns = shift ? detail.runs.filter(run => run.shiftId === shift.id) : [];
  const runs = (shiftRuns.length ? shiftRuns : detail.runs).slice().sort((a, b) => a.round - b.round || byId(a, b));
  const checkpoint = detail.checkpoints.find(entry => entry.prUrl);
  const findings = runs.filter(run => !run.writes && !run.shadow && run.findings.trim()).map(run => ({ runId: run.id, role: run.role, round: run.round, verdict: run.verdict, text: run.findings }));
  const flagged = instructionFiles.filter(([, pattern]) => findings.some(finding => pattern.test(finding.text))).map(([name]) => name);
  const lastReader = runs.filter(run => !run.writes && !run.shadow && run.state === 'finished' && !readBeforeBuild(run, detail)).at(-1) || null;
  const pullRequestUrl = prLink(detail);
  return {
    pullRequestUrl,
    pullRequestNumber: pullRequestPath.exec(pullRequestUrl)?.[1] || '',
    branch: ownWorkOf(detail.item)?.branch || shift?.branch || checkpoint?.branch || '',
    shift,
    closeReason: shift?.closeReason || '',
    closeMeaning: shift?.closeReason === 'review_approved' ? 'An agent reviewer approved. This is not a human review.' : shift?.closeReason === 'review_failed' ? 'No agent reviewed this pull request: the reviewer Run kept failing. Review it yourself.' : shift?.closeReason ? closeReasonLabel(shift.closeReason) : '',
    runs: runs.map(run => ({ id: run.id, role: run.role, round: run.round, writes: run.writes, state: run.state, outcome: run.outcome || '', verdict: run.verdict, ...(run.shadow ? { shadow: true } : {}) })),
    findings,
    verdict: lastReader ? lastReader.verdict || '' : null,
    lastReader: lastReader ? { id: lastReader.id, outcome: lastReader.outcome || '' } : null,
    rounds: shift ? shift.round : Math.max(0, ...runs.map(run => run.round || 0)),
    seconds: shift ? seconds(shift.openedAt, shift.closedAt) : null,
    spend: shift ? { authorizedUsd: shift.budgetUsd, reservedUsd: shift.reservedUsd, settledUsd: shift.spentUsd } : null,
    instructionFiles: flagged,
    truncated: detail.truncated.runs || detail.truncated.shifts || detail.truncated.checkpoints,
  };
}

/**
 * What a reviewer wants to see on a Ready-for-review row, read from the Work Item detail: the pull request number
 * and the latest agent verdict (`''` for a reviewer without one, null when no reviewer ran), keyed to `updatedAt`.
 */
export function reviewFacts(detail) {
  const review = ploegReview(detail);
  return { updatedAt: detail.item.updatedAt, pullRequestNumber: review.pullRequestNumber, verdict: review.verdict };
}

/**
 * The Round ladder of a set of Runs: Roles as rows in the order they first ran, Rounds as columns, and per cell
 * the Runs of that Role in that Round (newest first; more than one means retries). Runs without a Round are left out.
 */
export function roundLadder(runs) {
  const ordered = (runs || []).filter(run => Number.isInteger(run.round) && run.round > 0).sort((a, b) => a.round - b.round || byId(a, b));
  const roles = [...new Set(ordered.map(run => run.role || 'agent'))];
  const rounds = ordered.length ? Array.from({ length: Math.max(...ordered.map(run => run.round)) }, (_, index) => index + 1) : [];
  const cells = Object.fromEntries(roles.map(role => [role, Object.fromEntries(rounds.map(round => [round, ordered.filter(run => (run.role || 'agent') === role && run.round === round).sort(newestFirst)]))]));
  const writes = Object.fromEntries(roles.map(role => [role, ordered.some(run => (run.role || 'agent') === role && run.writes)]));
  return { roles, rounds, cells, writes };
}

const failed = run => run.outcome === 'failed' || run.outcome === 'stuck' || Boolean(run.failureReason);

/** Orders Runs for the Runs list: failed and stuck Runs first, then running and pending ones, then the rest; newest first within each. */
export function runOrder(runs) {
  const rank = run => failed(run) ? 0 : run.state !== 'finished' ? 1 : 2;
  return [...(runs || [])].sort((a, b) => rank(a) - rank(b) || newestFirst(a, b));
}

/**
 * Groups Runs by Shift and Round for the Runs list: the current Shift's Rounds are labelled `Round N`, earlier
 * Shifts' `Earlier attempt · Round N`, and Runs without a Round form one unlabelled group. Groups holding a failed or stuck
 * Run come first, then the rest from the newest Round down; inside a group the order is `runOrder`.
 * @returns {{ key: string, label: string, failed: boolean, runs: object[] }[]}
 */
export function runGroups(runs, currentShiftId = null) {
  const groups = new Map();
  for (const run of runs || []) {
    const round = Number.isInteger(run.round) && run.round > 0 ? run.round : 0;
    const key = `${run.shiftId ?? ''}:${round}`;
    if (!groups.has(key)) groups.set(key, { key, shiftId: run.shiftId ?? null, round, runs: [] });
    groups.get(key).runs.push(run);
  }
  const current = shiftId => !shiftId || String(shiftId) === String(currentShiftId ?? shiftId);
  const shiftRank = group => current(group.shiftId) ? Number.MAX_SAFE_INTEGER : Number(group.shiftId) || 0;
  return [...groups.values()]
    .map(group => ({ key: group.key, label: group.round ? `${current(group.shiftId) ? '' : 'Earlier attempt · '}Round ${group.round}` : '', failed: group.runs.some(failed), shiftRank: shiftRank(group), round: group.round, runs: runOrder(group.runs) }))
    .sort((a, b) => Number(b.failed) - Number(a.failed) || b.shiftRank - a.shiftRank || b.round - a.round)
    .map(({ key, label, failed: hasFailure, runs: members }) => ({ key, label, failed: hasFailure, runs: members }));
}

/**
 * Numbers the attempts at one job: Runs of the same Shift, Round, Role and access, oldest first. Only jobs Ploeg ran
 * more than once get an entry, and an agent that goes on where another one got stuck starts again at one.
 * `machineFailures` counts the earlier attempts that failed for an infrastructure reason, and `next` is the attempt that
 * followed this one, if any.
 * @returns {Map<string, { attempt: number, total: number, machineFailures: number, next: number | null }>}
 */
export function runAttempts(runs) {
  const jobs = new Map();
  for (const run of runs || []) {
    if (!run.shiftId) continue;
    const key = `${run.shiftId}:${run.round ?? 0}:${run.role ?? ''}:${run.writes ? 'w' : 'r'}`;
    if (!jobs.has(key)) jobs.set(key, []);
    jobs.get(key).push(run);
  }
  const attempts = new Map();
  for (const ordered of [...jobs.values()].flatMap(job => byTurn([...job].sort(byId)))) {
    if (ordered.length < 2) continue;
    let machineFailures = 0;
    ordered.forEach((run, index) => {
      attempts.set(String(run.id), { attempt: index + 1, total: ordered.length, machineFailures, next: index + 1 < ordered.length ? index + 2 : null });
      if (failureReason(run.failureReason)?.infra) machineFailures += 1;
    });
  }
  return attempts;
}

/** The attempt label for a Run's header, for example `Run 3 of 3 · after 2 infrastructure failures`; '' for a job that ran once. */
export function attemptLabel(attempt) {
  if (!attempt) return '';
  const after = attempt.machineFailures ? ` · after ${plural(attempt.machineFailures, 'infrastructure failure')}` : '';
  return `Run ${attempt.attempt} of ${attempt.total}${after}`;
}

/** Whether Ploeg closed a Run before a worker started it, so it ran nothing and cost nothing. */
export function neverStarted(run) {
  return run.state === 'finished' && !run.startedAt;
}

/** What a Run of `detail` reported, as one state meta: the verdict of a reading Run, otherwise its outcome, otherwise its state. `label` is the short form and `title` the full one. */
export function runResult(run, detail = null) {
  if (run.state === 'stopped') return runState('stopped');
  if (run.state !== 'finished') return run.state === 'running' ? runState('running') : { ...runState('pending'), label: 'Waiting for a worker' };
  if (!run.writes && run.verdict) { const meta = verdictOf(run, detail); return { ...meta, label: meta.short, title: meta.label }; }
  if (run.outcome) { const meta = outcomeOf(run); return { ...meta, label: meta.short || meta.label, title: meta.label }; }
  if (run.failureReason) return { ...runFailure(run), tone: 'danger' };
  return unreportedOutcome(run);
}

const capital = value => value ? value[0].toUpperCase() + value.slice(1) : value;

function runCost(run, demo) {
  if (demo || neverStarted(run)) return '';
  if (run.costStatus !== 'unknown' && amount(run.usage?.costUsd)) return money(run.usage.costUsd);
  return capital(costStatuses.unknown);
}

function runSeconds(run, now) {
  if (run.state === 'running') return seconds(run.startedAt, new Date(now).toISOString());
  return seconds(run.startedAt, run.finishedAt);
}

function runTime(run, now) {
  if (run.state === 'running') return elapsedTag(run.startedAt, now);
  const time = runSeconds(run, now);
  return time === null ? '' : `<span class="num">${escape(duration(time))}</span>`;
}

/** A readable label for a Run link: the pull request, merge request, issue or commit it points at, otherwise its host. */
export function linkLabel(url) {
  const safe = safeUrl(url);
  if (!safe) return '';
  const path = new URL(safe).pathname;
  if (pullRequestPath.test(path)) return changeRequest(safe).title;
  const issue = /\/issues\/(\d+)\/?$/.exec(path);
  if (issue) return `Issue #${issue[1]}`;
  if (/\/commits?\/[0-9a-f]{7,40}\/?$/i.test(path)) return `Commit ${path.split('/').filter(Boolean).at(-1).slice(0, 7)}`;
  return new URL(safe).host;
}

/**
 * Summarises Ploeg's answer to a cancel: `withdrawn`, `stoppedRuns`, `cancelledRuns` and `keysBlocked` as plain
 * lines, with a tone and glyph per line in `items`. A field Ploeg did not send (null) reads "not reported", never
 * zero. `keysBlocked: false` means money can still be spent until Ploeg's sweep blocks the keys, so the summary
 * takes the attention tone.
 */
export function cancelSummary(result) {
  if (result.demo) {
    const line = result.message || 'This is the demo. Nothing runs, so nothing was stopped.';
    return { tone: 'neutral', title: 'Nothing was cancelled', lines: [line], items: [{ text: line, tone: 'neutral', glyph: 'circle-dashed' }] };
  }
  const title = result.withdrawn === true ? 'Cancelled. Ploeg withdrew the Work Item.' : result.withdrawn === false ? `Nothing was running. The Work Item stays ${workItemState(result.state).label}.` : 'Ploeg answered, but did not say whether it withdrew the Work Item.';
  const counted = (value, noun) => value === null || value === undefined ? { text: `${noun}: not reported`, tone: 'neutral', glyph: 'circle-dashed' } : { text: `${noun}: ${value}`, tone: 'success', glyph: 'check' };
  const items = [counted(result.stoppedRuns, 'Runs stopped'), counted(result.cancelledRuns, 'Runs cancelled before they started')];
  items.push(result.keysBlocked === true ? { text: 'Model keys blocked.', tone: 'success', glyph: 'check' } : result.keysBlocked === false ? { text: 'Ploeg has not confirmed the model key block yet. Its sweep retries it.', tone: 'attention', glyph: 'alert' } : { text: 'Model key block: not reported.', tone: 'neutral', glyph: 'circle-dashed' });
  if (result.message) items.push({ text: result.message, tone: 'neutral', glyph: 'info' });
  const tone = result.keysBlocked === false ? 'attention' : result.withdrawn === true ? 'success' : 'neutral';
  return { tone, title, lines: items.map(entry => entry.text), items };
}

function stateGlyph(meta) {
  return meta.live ? '<span class="live-dot" aria-hidden="true"></span>' : icon(meta.glyph);
}

function spendMini(item, context) {
  const shift = item.latestShift;
  if (context.demo || !shift || !amount(shift.budgetUsd) || shift.budgetUsd <= 0) return '';
  const running = item.state === 'leased';
  if (!running && !(amount(shift.spentUsd) && shift.spentUsd > 0)) return '';
  const text = amount(shift.spentUsd) ? `<span class="num">${moneyText(shift.spentUsd)}</span> of <span class="num">${moneyText(shift.budgetUsd)}</span>` : `Not reported of <span class="num">${moneyText(shift.budgetUsd)}</span>`;
  return `<span class="work-row-spend"><span class="work-row-spend-text">${text}</span>${ui.meter({ settled: shift.spentUsd, reserved: shift.reservedUsd, authorized: shift.budgetUsd, size: 'sm', label: '' })}</span>`;
}

/**
 * How a Work Item's merge state reads where Unfold offers its pull request for review (Ploeg ADR-0040): `conflicted`
 * in attention tone, one of several versions while nobody chose between them (Ploeg ADR-0233), a draft that does not conflict as one nobody can merge yet, `clean` as a success with the time Ploeg checked, `unknown` as a neutral "Not checked yet", and a
 * Ploeg that reported no merge state as "Merge state: not reported". Only `clean` reads as clean. `title` and
 * `detail` are plain text; `number` is the pull request number or null.
 * @returns {{ key: 'conflicted' | 'offer' | 'draft' | 'clean' | 'unknown' | 'unreported', tone: string, glyph: string, title: string, detail: string, number: number | null }}
 */
export function mergeStateView(item) {
  const pr = item?.pullRequest || null;
  const base = pr?.baseBranch || item?.target?.baseBranch || '';
  const number = Number.isInteger(pr?.number) && pr.number > 0 ? pr.number : null;
  const against = base ? `with ${base}` : 'with its base branch';
  if (pr?.mergeState === 'conflicted') return { key: 'conflicted', tone: 'attention', glyph: 'alert', title: `Conflicts ${against}`, detail: `Merge ${base || 'the base branch'} into the pull request's branch and resolve the conflicts before you review it, or send the work back and ask the agents to resolve them.`, number };
  if (pr && item.awaitsChoice) return { key: 'offer', tone: 'attention', glyph: 'pull-request', title: 'It waits for your choice', detail: `Several agents built this task. Compare the versions and go on with one of them.${pr.draft ? ' Until then this is a draft that nobody can merge.' : ''}`, number };
  if (pr?.draft) return { key: 'draft', tone: 'attention', glyph: 'pull-request', title: 'It is a draft', detail: 'Nobody can merge it yet. Mark it as ready on the forge once you agree with it.', number };
  if (pr?.mergeState === 'clean') return { key: 'clean', tone: 'success', glyph: 'check-circle', title: `No conflicts ${against}`, detail: pr.checkedAt ? `Ploeg checked ${dateTime(pr.checkedAt)}.` : '', number };
  if (pr?.mergeState === 'unknown') return { key: 'unknown', tone: 'neutral', glyph: 'circle-dashed', title: 'Not checked yet', detail: 'Ploeg has not confirmed whether this pull request merges cleanly.', number };
  return { key: 'unreported', tone: 'neutral', glyph: 'circle-dashed', title: 'Merge state: not reported', detail: 'Ploeg did not say whether this pull request conflicts.', number };
}

function reviewChip(item, facts) {
  const fact = facts?.[item.id]?.updatedAt === item.updatedAt ? facts[item.id] : null;
  const merge = mergeStateView(item);
  const number = merge.number ?? fact?.pullRequestNumber ?? null;
  const blocked = { conflicted: 'Conflicts', offer: 'Choose a version', draft: 'Draft' }[merge.key];
  const chip = blocked ? ui.chip({ label: `${changeRequest(item.pullRequest?.url, number).short} · ${blocked}`, tone: 'attention', icon: merge.glyph, title: `${merge.title}. ${merge.detail}` }) : '';
  return chip + verdictChip(fact, item, chip ? '' : fact?.pullRequestNumber);
}

function verdictChip(fact, item, pullRequestNumber) {
  const code = item.latestShift?.closeReason || item.closeReason || '';
  if (code === 'review_failed') {
    const pr = fact?.pullRequestNumber ? `${changeRequest(item.pullRequest?.url, fact.pullRequestNumber).short} · ` : '';
    return ui.chip({ label: `${pr}Agent review unavailable`, tone: 'attention', icon: 'pull-request', title: 'The reviewer Run kept failing, so no agent reviewed this pull request. Review it yourself.' });
  }
  const verdict = fact ? fact.verdict : code === 'review_approved' ? 'approve' : undefined;
  const verdictText = verdict === 'approve' ? 'Agent approved' : verdict === 'request_changes' ? 'Agent asked for changes' : verdict === '' ? 'No agent verdict' : verdict === null ? 'No agent review' : code === 'plan_exhausted' ? 'No changes requested' : '';
  const pr = pullRequestNumber ? changeRequest(item.pullRequest?.url, pullRequestNumber).short : '';
  const label = [pr, verdictText].filter(Boolean).join(' · ');
  if (!label) return '';
  const tone = verdict === 'approve' ? 'success' : verdict === 'request_changes' ? 'attention' : undefined;
  const title = verdict === undefined || verdict === null ? (verdictText === 'No changes requested' ? 'Every planned Round ran and no reviewer asked for more changes.' : undefined) : `${verdictMeta(verdict).label}. Agent review is evidence, not a human review.`;
  return ui.chip({ label, tone, icon: 'pull-request', title });
}

function laneHint(item, context) {
  if (item.state === 'awaiting_review' && context.lane === 'awaiting_review') return reviewChip(item, context.reviewFacts);
  if (item.state === 'queued' && item.nextEligibleAt && Date.parse(item.nextEligibleAt) > Date.now()) return ui.chip({ label: 'Retrying later', icon: 'clock', title: `Retrying after ${dateTime(item.nextEligibleAt)}` });
  if (blockerNames(item)) return ui.chip({ label: `Waits for ${blockerNames(item)}`, icon: 'clock', title: blockedSentence(item) });
  if (budgetSentence(item)) return ui.chip({ label: 'Waiting for budget', tone: 'attention', icon: 'clock', title: budgetSentence(item) });
  if (placeWord(item)) return ui.chip({ label: placeWord(item), title: placeReason(item) });
  return '';
}

function rowMeta(item, context) {
  const { allTeams, lane, grouped, demo } = context;
  const reason = listReason(item, { demo });
  const warning = routingWarning(item);
  const chips = [];
  const urgent = lane === 'closed' ? null : urgentChip(item);
  if (urgent) chips.push(ui.chip(urgent));
  if (spansStates(lane)) chips.push(`<span class="work-row-state"${reason ? ` title="${escape(`${reason.chip}: ${reason.sentence}`)}"` : ''}>${ui.stateBadge(workItemState(displayState(item)), reason ? { reason: reason.chip, reasonTone: reason.tone } : {})}</span>`);
  else if (reason && !grouped) chips.push(ui.chip({ label: reason.chip, tone: reason.tone, title: `${reason.sentence} ${reason.fix}` }));
  const hint = laneHint(item, context);
  if (hint) chips.push(hint);
  if (warning) chips.push(ui.chip({ label: warning.chip, tone: warning.tone, icon: warning.glyph, title: warning.sentence }));
  if (amount(item.infraFailures) && item.infraFailures > 0 && item.state !== 'needs_human') chips.push(ui.chip({ label: plural(item.infraFailures, 'infrastructure failure'), tone: 'severe', icon: 'zap' }));
  const facts = [`<span class="work-row-ref">${allTeams ? `${escape(item.team)} · ` : ''}${escape(workItemRef(item))}</span>`];
  if (item.harness) facts.push(`<span>${escape(agentName(item.harness))}</span>`);
  if (item.target) facts.push(`<span class="work-row-repo">${icon('branch')}${escape(repoName(item.target))}</span>`);
  if (item.latestShift) facts.push(`<span title="${escape(termTitle('round'))}">Round ${escape(item.latestShift.round)}</span>`);
  return `${chips.length ? `<span class="work-row-chips">${chips.join('')}</span>` : ''}<span class="work-row-facts dots">${facts.join('')}</span>`;
}

function rowHref(item, { lane, team }) {
  const query = new URLSearchParams(Object.entries({ lane, team }).filter(([, value]) => value));
  return `#work/${encodeURIComponent(item.id)}${query.toString() ? `?${query}` : ''}`;
}

/** One Work Item row of the list: a glyph for its reason (or state), title, reason and warning chips (unless its group names the reason), reference, repository, counters, spend of budget when there is any, and age. */
export function workRow(item, context) {
  const meta = workItemState(displayState(item));
  const reason = listReason(item, { demo: context.demo });
  return `<li>${ui.listRow({
    href: rowHref(item, context),
    data: { workRow: true, id: item.id },
    selected: context.selectedId === item.id,
    tone: reason?.tone || meta.tone,
    lead: `<span title="${escape(reason ? reason.chip : meta.label)}">${reason ? icon(reasonGlyph(reason)) : stateGlyph(meta)}</span>`,
    title: item.title || `Work Item ${item.id}`,
    meta: rowMeta(item, context),
    trail: newestFirstLane(context.lane) ? `${spendMini(item, context)}<span class="work-row-age"><span class="sr-only">Created </span>${ui.timeAgo(item.createdAt)}</span>` : `${spendMini(item, context)}<span class="work-row-age"><span class="sr-only">Updated </span>${ui.timeAgo(item.updatedAt)}</span>`,
  })}</li>`;
}

/**
 * The Needs-you list in blocks, by the one rule Now uses too (`needsYouBlocks`): flat rows with their own reason
 * chip, then one group per reason that two or more Work Items share, the largest first.
 * @returns {{ key: string, reason: object, grouped: boolean, items: object[] }[]}
 */
export function reasonGroups(items, { demo = false } = {}) {
  return needsYouBlocks(items, { demo });
}

/**
 * The band that heads a group of Work Items sharing one reason, on Now and Work: a sunken strip with the reason as an
 * overline, a small count, the one fix that clears the group and, as `action`, the markup of a button for all of them.
 * `id` labels the group.
 */
export function reasonBand(reason, total, id, { fix = true, action = '' } = {}) {
  return `<div class="reason-band" data-tone="${reason.tone}" title="${escape(reason.fix)}"><span class="reason-band-icon" aria-hidden="true">${icon(reasonGlyph(reason))}</span><h3 class="reason-band-title" id="${escape(id)}">${escape(reason.chip)}<span class="reason-band-count num"><span class="sr-only">, </span>${escape(total)}<span class="sr-only"> ${total === 1 ? 'Work Item' : 'Work Items'}</span></span></h3>${fix ? `<p class="reason-band-fix" title="${escape(reason.fix)}">${escape(reason.fix)}</p>` : ''}${action}</div>`;
}

function needsMarkup(items, context) {
  const blocks = reasonGroups(items, { demo: context.demo });
  const flat = blocks.filter(block => !block.grouped).flatMap(block => block.items);
  const groups = blocks.filter(block => block.grouped);
  const rows = flat.length ? `<li class="work-flat"><ul class="list work-list-rows">${flat.map(item => workRow(item, context)).join('')}</ul></li>` : '';
  const banded = groups.map((group, index) => { const id = `work-group-${index + 1}`; return `<li class="work-group" role="group" aria-labelledby="${id}">${reasonBand(group.reason, group.items.length, id, { action: context.canRetry ? retryTogetherButton(group.reason, group.items, { id: `${id}-again`, demo: context.demo }) : '' })}<ul class="list work-list-rows">${group.items.map(item => workRow(item, { ...context, grouped: true })).join('')}</ul></li>`; }).join('');
  return `<ul class="work-groups">${rows}${banded}</ul>`;
}

function laneCount(page, errors) {
  if (!page) return null;
  return page.partial || errors ? `${page.items.length}+` : page.items.length;
}

function teamControl(model) {
  const teams = model.teams || [];
  if (teams.length >= 2) {
    const options = [`<option value=""${model.team ? '' : ' selected'}>All teams</option>`, ...teams.map(team => `<option value="${escape(team)}"${team === model.team ? ' selected' : ''}>${escape(team)}</option>`)].join('');
    return `<label class="field inline work-team"><span class="field-label">Team</span><select id="ploeg-team">${options}</select></label>`;
  }
  if (teams.length === 1) return `<span class="work-team-single"><span class="field-label">Team</span><span class="chip">${escape(teams[0])}</span></span>`;
  if (!model.data) return `<label class="field inline work-team"><span class="field-label">Team</span><select id="ploeg-team-loading" disabled><option>${escape(model.team || 'All teams')}</option></select></label>`;
  return '';
}

function laneControl(model) {
  const lanes = model.data?.available ? model.data.lanes : null;
  const errors = Boolean(model.data?.errors?.length);
  const segments = ploegLanes.map(lane => {
    const total = laneCount(lanes?.[lane.id], errors);
    return `<button type="button" class="segment" data-action="ploeg-lane" data-id="${lane.id}" aria-pressed="${!model.lanePending && model.lane === lane.id}">${escape(lane.label)}${total === null ? '' : `<span class="count">${escape(total)}</span>`}</button>`;
  }).join('');
  return `<div class="segmented work-lanes" role="group" aria-label="Lane">${segments}</div>`;
}

/** The page-header Refresh button of Work, left out while Ploeg is unavailable (the page shows its own Try again). */
export function workRefreshButton(model) {
  if (model.data && !model.data.available) return '';
  const busy = model.loading || model.refreshing;
  return `<button type="button" class="button secondary icon-only work-refresh" data-action="ploeg-refresh" data-id="toolbar" aria-label="Refresh" title="Refresh"${busy ? ' aria-disabled="true" aria-busy="true"' : ''}>${busy ? '<span class="spinner" aria-hidden="true"></span>' : icon('refresh')}</button>`;
}

function toolbarMarkup(model) {
  if (model.data && !model.data.available) return '';
  return `<div class="toolbar work-toolbar">${teamControl(model)}${laneControl(model)}</div>`;
}

function listMarkup(model) {
  const data = model.data;
  const lane = model.lane;
  const page = data.lanes?.[lane] || { items: [], partial: false };
  const context = { lane, team: model.team, allTeams: data.allTeams, selectedId: model.detailId, demo: data.demo, reviewFacts: model.reviewFacts, canRetry: Boolean(model.canWrite) };
  const label = ploegLanes.find(entry => entry.id === lane)?.label || 'Work';
  const heading = `<h2 class="sr-only" id="work-list-title">${escape(label)}${data.allTeams ? ', all teams' : data.selectedTeam ? `, team ${escape(data.selectedTeam)}` : ''}</h2>`;
  const note = refusedNote(lane, model.refused);
  if (!page.items.length) {
    const [glyph, title, body, tone] = data.teams.length ? laneEmpty[lane] || laneEmpty.all : ['lock', 'No Teams for your account', `Ask ${administrator()} to give your account access to a Ploeg Team.`, 'neutral'];
    return `<section class="card work-list" aria-labelledby="work-list-title">${heading}${note}${ui.emptyState({ icon: glyph, title, body: `<p>${escape(body)}</p>`, tone })}</section>`;
  }
  const more = page.partial ? `<footer class="work-list-footer"><p class="meta">${data.allTeams ? 'Showing the loaded pages of each Team.' : 'Showing the loaded pages.'} Counts cover the loaded Work Items.</p><button type="button" class="button secondary sm" data-action="ploeg-more"${model.loadingMore ? ' aria-disabled="true" aria-busy="true"' : ''}>${model.loadingMore ? '<span class="spinner" aria-hidden="true"></span>' : icon('chevron-down')}<span class="button-label">Load more</span></button></footer>` : '';
  const rows = ['needs_human', 'stale'].includes(lane)
    ? needsMarkup(page.items, context)
    : `<ul class="list work-list-rows">${page.items.map(item => workRow(item, context)).join('')}</ul>`;
  return `<section class="card flush work-list" aria-labelledby="work-list-title" aria-busy="${model.loading ? 'true' : 'false'}">${heading}${note}${rows}${more}</section>`;
}

function refusedNote(lane, refused) {
  if (lane !== 'needs_human' || !amount(refused) || refused < 1) return '';
  const one = refused === 1;
  return `<p class="work-list-note">${icon('info')}<span>Now also counts ${escape(plural(refused, 'tracker task'))} Ploeg could not start. ${one ? 'It is' : 'They are'} not a Work Item yet, so ${one ? 'it shows' : 'they show'} on <a href="#now">Now</a> only.</span></p>`;
}

function partialNotice(data) {
  if (!data.errors?.length) return '';
  const names = data.errors.map(error => error.team).join(', ');
  const subject = data.errors.length === 1 ? `Team ${names}` : `Teams ${names}`;
  return ui.callout({ tone: 'attention', title: `Could not read ${subject}`, body: `<p>${escape(`${data.errors[0].message} The list and its counts leave out ${subject}.`)}</p>`, actions: '<button type="button" class="button secondary sm" data-action="ploeg-refresh" data-id="partial">Try again</button>' });
}

function unavailableMarkup(model) {
  const data = model.data;
  if (!data.configured) return ui.ploegUnconfigured();
  return `<div class="card">${ui.emptyState({ icon: 'x-circle', tone: 'danger', title: 'Could not load Work', body: `<p>${escape(data.message || 'Ploeg did not answer.')}</p>`, actions: '<button type="button" class="button secondary" data-action="ploeg-refresh" data-id="unavailable">Try again</button>' })}</div>`;
}

function listSkeleton() {
  return `<section class="card flush work-list work-list-loading" aria-busy="true" aria-label="Loading Work Items">${ui.skeleton({ rows: 6, variant: 'list' })}</section>`;
}

function linkButton({ href, label, glyph, variant = 'secondary', linkOut, size }) {
  return ui.button({ label, icon: glyph, variant, size, href, external: true, data: linkOut ? { linkOut } : {} });
}

/** The tracker task's address, never for a Work Item registered in an Unfold session, whose address is its repository. */
function taskLink(item) {
  return item.provider === 'manual' ? '' : safeUrl(item.url);
}

function trackerTarget(item, model) {
  const task = taskLink(item);
  const root = task ? '' : safeUrl(model.trackerUrl);
  const name = trackerName(item.provider);
  return { href: task || root, label: task || !root ? `Open the task in ${name || 'its tracker'}` : `Open ${name || 'the tracker'}` };
}

function ref(item) {
  if (!trackerReference(item)) return `<span>${escape(workItemRef(item))}</span>`;
  return taskChip({ ...item, url: taskLink(item) });
}

/**
 * Whether a cancel would change something: the Work Item waits for or holds a worker, its latest Shift is still open, a
 * Run has not finished, or it waits on a person while no tracker holds a task that could be closed instead.
 */
export function canStop(detail) {
  const shift = latestShift(detail);
  return cancellable.has(detail.item.state) || (waitsOnAPerson.has(detail.item.state) && !heldByTracker(detail.item)) || Boolean(shift && !shift.closedAt) || (detail.runs || []).some(run => run.state !== 'finished');
}

/**
 * Whether a cancel depends on the tracker task: the Work Item stopped, nothing of it is live, and a tracker holds its
 * task. Ploeg then withdraws it only when it can no longer read that task.
 */
const settledByItsTask = detail => waitsOnAPerson.has(detail.item.state) && heldByTracker(detail.item) && !canStop(detail);

/** The state in the header of the page. While a Team has the work it says whether an agent works at this moment or it waits for one. */
function standing(detail) {
  const meta = workItemState(displayState(detail.item, detail.events));
  if (detail.item.state !== 'leased') return meta;
  if ((detail.runs || []).some(run => run.state === 'running')) return { ...meta, label: 'At work' };
  return { ...meta, label: 'Waiting', tone: 'neutral', glyph: 'clock', live: false, description: 'No agent is working on it at this moment.' };
}

function headerMarkup(detail, model, reason) {
  const item = detail.item;
  const meta = standing(detail);
  const warning = routingWarning(item);
  const shift = latestShift(detail);
  const pr = safeUrl(prLink(detail));
  const facts = [];
  if (item.target) facts.push(`<span class="work-fact">${icon('branch')}<span>${escape(repoName(item.target))}${item.target.baseBranch ? ` <span class="subtle">→ ${escape(item.target.baseBranch)}</span>` : ''}</span></span>`);
  if (pr) facts.push(`<span class="work-fact"><a class="work-inline-link" href="${escape(pr)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">${icon('pull-request')}${escape(linkLabel(pr))}${icon('external')}${newTab}</a></span>`);
  const effort = shift ? effortText({ runs: detail.runs.filter(run => run.startedAt).length, attempts: detail.shifts?.length || 1 }) : '';
  if (effort) facts.push(`<span class="work-fact" title="${escape(`Round ${shift.round} of the latest attempt. ${termTitle('shift', 'round')}`)}">${escape(effort)}</span>`);
  if (item.updatedAt) facts.push(`<span class="work-fact">Updated ${ui.timeAgo(item.updatedAt)}</span>`);
  const close = `<button type="button" class="button ghost icon-only sm work-close" data-action="ploeg-close" aria-label="Close Work Item details" title="Close">${icon('x')}</button>`;
  const tools = [`<button type="button" class="button ghost sm work-copy" data-action="work-copy-link" data-id="${escape(item.id)}" title="Copy a link to this Work Item">${icon('copy')}<span class="button-label">Copy link</span></button>`];
  const grafana = grafanaTeam(item.team, model.grafanaUrl);
  if (grafana) tools.push(ui.button({ label: 'Grafana', icon: 'activity', variant: 'ghost', size: 'sm', href: grafana, external: true, data: { linkOut: 'grafana' } }));
  const openable = workToOpen(detail, { card: model.card });
  if (openable && !(ownWorkOf(item)?.mine && ownWorkStage(item) === 'working')) tools.push(`<button type="button" class="button ghost sm work-checkout" data-action="work-checkout" title="${escape(openable.branchExists ? `Open ${openable.branch} in an app on your computer` : 'Start on this yourself in an app on your computer')}">${icon('branch')}<span class="button-label">Open in…</span></button>`);
  if (model.agentsWindow && !detail.demo) tools.push(agentsWindowButton('work-items', item.id));
  if (model.canCancel && (canStop(detail) || settledByItsTask(detail))) tools.push(`<button type="button" class="button ghost sm work-cancel" data-action="work-cancel" data-id="${escape(item.id)}"${model.cancelBusy ? ' aria-disabled="true" aria-busy="true"' : ''}>${model.cancelBusy ? '<span class="spinner" aria-hidden="true"></span>' : icon('x-circle')}<span class="button-label">Cancel Work Item</span></button>`);
  return `<header class="work-detail-header"><div class="work-detail-bar"><p class="work-detail-ref overline"><span class="work-detail-kind">Work Item · </span>Team ${escape(item.team)} · ${ref(item)}</p><div class="work-detail-actions"><div class="work-detail-tools">${tools.join('')}</div>${close}</div></div><h2 class="work-detail-title" id="ploeg-item-title" tabindex="-1">${escape(item.title || `Work Item ${item.id}`)}</h2><div class="work-detail-status">${ui.stateBadge(meta, reason ? { reason: reason.chip, reasonTone: reason.tone } : {})}${warning ? ui.chip({ label: warning.chip, tone: warning.tone, icon: warning.glyph, title: warning.sentence }) : ''}</div>${facts.length ? `<p class="work-detail-facts dots">${facts.join('')}</p>` : ''}</header>`;
}

/** The label of the list a Work Item page goes back to: its lane, "Open Work Items" or "Closed Work Items". */
export function laneBackLabel(lane) {
  if (spansStates(lane)) return `${ploegLanes.find(entry => entry.id === lane).label} Work Items`;
  return ploegLanes.find(entry => entry.id === lane)?.label || 'Work';
}

function quote(text, at, who = 'Ploeg') {
  return `<blockquote class="work-quote"><p>${escape(`“${text}”`)}</p><footer class="meta">${escape(who)}${at ? ` · ${ui.timeAgo(at)}` : ''}</footer></blockquote>`;
}

function runJump(run, label = 'Show this Run') {
  return `<button type="button" class="button ghost xs work-jump" data-action="work-run" data-id="${escape(run.id)}">${escape(label)}${icon('arrow')}</button>`;
}

function evidenceRuns(detail, reason) {
  if (reason.run) return [detail.runs.find(run => run.id === reason.run.id)].filter(Boolean);
  if (!['plan_exhausted', 'fix_round_cap_reached', 'pull_request_closed', 'budget_exhausted_before_fix_round'].includes(reason.code)) return [];
  const shift = latestShift(detail);
  const runs = (shift ? detail.runs.filter(run => run.shiftId === shift.id) : detail.runs).slice().sort(newestFirst);
  return [runs.find(run => run.writes), runs.find(run => !run.writes)].filter(Boolean);
}

function evidenceText(run, reason) {
  return reason.run && reason.run.id === run.id ? reason.run.text : run.stuckReason || run.summary || '';
}

function evidenceBody(run, reason) {
  const text = evidenceText(run, reason);
  if (!text) return '';
  const split = text === run.stuckReason ? runFailureText(run) : { reason: text, output: '', outputLabel: '' };
  const raw = !split.output && logLike.test(split.reason);
  const said = raw ? '' : split.reason;
  const printed = split.output || (raw ? split.reason : '');
  const clone = reason.variant === 'clone_failed';
  return `${said ? `<p class="work-evidence-text">${escape(said)}</p>` : ''}${printed ? ui.disclosure({ summary: split.outputLabel || (clone ? 'What git printed' : 'What the agent printed'), body: `<p class="work-log">${escape(printed)}</p>`, plain: true, open: clone }) : ''}`;
}

function evidenceLine(run, reason, detail) {
  const result = runResult(run, detail);
  const failure = runFailure(run);
  const when = run.finishedAt || run.startedAt;
  return `<li class="work-evidence" data-tone="${result.tone}"><span class="work-evidence-icon" aria-hidden="true">${icon(result.glyph || 'circle')}</span><div class="work-evidence-main"><p class="work-evidence-title"><strong>${escape(run.role || 'Agent')}</strong>${run.round ? ` · Round ${escape(run.round)}` : ''} · ${escape(result.title || result.label)}${failure && result.label !== failure.label ? ` · ${escape(failure.label)}` : ''}${when ? ` · ${ui.timeAgo(when)}` : ''}</p>${evidenceBody(run, reason)}</div>${runJump(run)}</li>`;
}

function stepBody(entry) {
  return `${entry.text ? `<p>${entry.text}</p>` : ''}${entry.actions.length ? `<div class="work-step-actions">${entry.actions.join('')}</div>` : ''}${entry.note ? `<p class="meta work-step-note">${entry.note}</p>` : ''}`;
}

function steps(entries) {
  return `<ol class="work-steps">${entries.map(entry => `<li>${stepBody(entry)}</li>`).join('')}</ol>`;
}

function whatYouCanDo(body, title = 'What you can do') {
  return `<div class="work-decision-part"><h4 class="overline">${escape(title)}</h4>${body}</div>`;
}

function waysBesideAnswering(entries) {
  return entries.length ? whatYouCanDo(entries.length === 1 ? stepBody(entries[0]) : steps(entries), 'Instead of answering here') : '';
}

function lastReaderRun(detail) {
  const shift = latestShift(detail);
  return detail.runs.filter(run => !run.writes && !run.shadow && run.state === 'finished' && (!shift || run.shiftId === shift.id) && !readBeforeBuild(run, detail)).sort((a, b) => (b.round || 0) - (a.round || 0) || newestFirst(a, b))[0] || null;
}

const reasonLinks = {
  fix_round_cap_reached: 'pr',
  pull_request_closed: 'pr',
  run_stuck: 'tracker',
  plan_exhausted: 'tracker',
  nothing_changed: 'tracker',
  merged_untracked: 'tracker',
};

/**
 * The actions of a Needs-you decision box, as numbered steps. Each link-out appears once, on the first step that
 * needs it, and exactly one control is primary: the pull request or tracker task that step points at. For a person who
 * may restart work (`model.canWrite`), the last step offers Try again (`work-retry`) on a reason that names a restart
 * and waits on no question, and names the tracker as the other way. Try again is primary when no link-out is and its
 * confirmation adds no caution (`reason.caution`); with a caution it is secondary everywhere. When Ploeg
 * reported no link, the tracker step names the task to find and offers to copy its key.
 * `primary` is the control the status panel and the phone action bar carry: the primary one, or a Try again that a
 * caution made secondary; '' when there is none.
 */
export function decisionPlan(detail, model, reason) {
  const item = detail.item;
  if (sessionReason(reason)) return sessionPlan(detail, model, reason);
  const warning = routingWarning(item);
  const pr = safeUrl(prLink(detail));
  const prNumber = pullRequestPath.exec(pr)?.[1] || '';
  const tracker = trackerTarget(item, model);
  const reader = lastReaderRun(detail);
  const used = new Set();
  let primary = null;
  let linked = false;
  const control = (kind, variant) => {
    if (used.has(kind)) return '';
    if (kind === 'pr' && !pr) return '';
    used.add(kind);
    const main = variant === 'primary' || (!primary && variant !== 'ghost');
    const html = kind === 'pr'
      ? linkButton({ href: pr, label: `Open ${changeRequest(pr, prNumber).name}`, glyph: 'pull-request', variant: main ? 'primary' : 'secondary', linkOut: 'pr' })
      : tracker.href ? linkButton({ href: tracker.href, label: tracker.label, glyph: 'external', variant: main ? 'primary' : 'secondary', linkOut: 'tracker' }) : '';
    if (main && html) primary = { kind, html };
    if (html) linked = true;
    return html;
  };
  const asked = waitingQuestion(detail, reason);
  const question = model.canWrite ? asked : null;
  const answered = reason.code === 'person_question' ? answeredNotResumed(detail) : [];
  const resume = answered.length ? resumeOffer(detail) : null;
  if (model.canWrite && resume?.ready) primary = { kind: 'resume', html: ui.button({ label: `Resume Round ${resume.fromRound}`, icon: 'play', variant: 'primary', action: 'work-resume' }) };
  if (question) primary = { kind: 'answer', html: ui.button({ label: 'Answer', icon: 'send', variant: 'primary', action: 'work-answer-open' }) };
  const prKind = reason.variant === 'changes_unresolved' || (reason.code === 'plan_exhausted' && !reason.variant && pr) ? 'pr' : ['clone_failed', 'agent_failed', 'repository_refused', 'not_delivered'].includes(reason.variant) ? undefined : reasonLinks[reason.code];
  const main = { text: escape(answered.length && !model.canWrite ? 'Only a member who may restart work can continue it here.' : answered.length ? resume?.ready ? `Resume it. Ploeg reopens Round ${resume.fromRound} with your answer: up to ${money(resume.roundCapUsd)} for this Round, in total up to ${money(resume.poolUsd)}. Unfold asks you first.` : 'Start it again. Its next Runs read your answer.' : reason.fix), actions: [] };
  const requeue = { text: escape(heldByTracker(item) ? reason.requeue : ''), actions: [] };
  const entries = [];
  if (warning) entries.push({ text: escape(warning.fix), actions: [control('tracker')].filter(Boolean) });
  const trackerEntry = warning ? entries[0] : prKind === 'tracker' ? main : requeue;
  if (prKind) { const html = control(prKind); if (html) main.actions.push(html); }
  if ((reason.code === 'fix_round_cap_reached' || reason.variant === 'changes_unresolved') && reader) main.actions.push(runJump(reader, 'Read the reviewer’s findings').replace('button ghost xs', 'button ghost'));
  if (reason.code === 'unknown') main.actions.push('<button type="button" class="button ghost" data-action="work-section" data-id="work-activity">Read its history</button>');
  if (primary?.kind === 'resume') main.actions.unshift(primary.html);
  if (asked) main.text = '';
  entries.push(main);
  const retry = model.canWrite && !question && (retryable(reason) || answered.length > 0) ? ui.button({ label: 'Try again', icon: 'refresh', variant: primary || reason.caution ? 'secondary' : 'primary', action: 'work-retry', data: { id: item.id } }) : '';
  if (retry && !primary) primary = { kind: 'retry', html: retry };
  const trackerHtml = control('tracker');
  if (trackerHtml) requeue.actions.push(trackerHtml);
  if (question) requeue.text = commentsAnswerQuestions(item.provider) ? escape(`You can also answer in a comment in ${trackerOr(item.provider)} and assign the task to the Team again there.`) : '';
  if (retry && answered.length) requeue.text = escape(`${resume?.ready ? 'Or start over from Round 1.' : 'Press Try again.'}${!heldByTracker(item) ? '' : ` Assigning the task to the Team again in ${trackerOr(item.provider)} also starts it again.`}`);
  else if (retry) requeue.text = escape(!heldByTracker(item) ? 'Then press Try again.' : `Then press Try again. Assigning the task to the Team again in ${trackerOr(item.provider)} also starts it again.`);
  entries.push(requeue);
  if (!linked && !question && heldByTracker(item)) {
    const key = trackerReference(item) ? String(item.externalId ?? '').trim() : '';
    const where = trackerOr(item.provider, trackerOf(item.provider)?.fixture ? 'the demo tracker' : 'its tracker');
    trackerEntry.actions.unshift(`<span class="work-find">Find <strong class="mono">${escape(key || `#${item.id}`)}</strong> in ${escape(where)}</span>`);
    if (key) trackerEntry.actions.splice(1, 0, ui.button({ label: `Copy ${key}`, icon: 'copy', variant: 'secondary', action: 'work-copy-ref', data: { value: key } }));
  }
  if (retry) requeue.actions.unshift(retry);
  return { entries: entries.filter(entry => entry.text || entry.actions.length), primary: primary?.html || '' };
}

/** The session that drives this Work Item, newest first, from the sessions Unfold runs for the person. */
function drivingSession(detail, sessions) {
  return (sessions || []).filter(session => String(session.execution?.workItemId ?? '') === String(detail.item.id)).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] || null;
}

/**
 * The step of a reason about the driving Unfold session. A failed session is acted on here. Ploeg ran it, so it cannot
 * start again (the server refuses with `new_authorization_required`): the person starts a new session for the same work,
 * or closes this Work Item. On the one page, where the session is loaded, Duplicate as a new session does that and its
 * failure is shown above on the same page; elsewhere the session page, which carries Duplicate and the failure detail,
 * is one link away. Every other session reason opens the session, whose page answers, resumes or cancels it.
 */
function sessionPlan(detail, model, reason) {
  const session = drivingSession(detail, model.sessions);
  const open = (variant, label) => ui.button({ label, icon: 'sessions', variant, href: session ? `#session/${encodeURIComponent(session.id)}` : '#sessions' });
  if (reason.code !== 'operator_failed' || session?.status !== 'failed' || !model.canCancel) {
    const html = open('primary', session ? 'Open the session' : 'Open Sessions');
    return { entries: [{ text: escape(reason.fix), actions: [html] }], primary: html };
  }
  const onePage = model.flags?.['work.clear-page'] === true;
  const duplicate = onePage && model.session ? ui.button({ label: 'Duplicate as a new session', icon: 'copy', variant: 'primary', action: 'duplicate' }) : '';
  const anew = duplicate || (onePage ? '' : open('primary', 'Open the session'));
  const close = session.workItemClosedAt ? '' : ui.button({ label: 'Close this Work Item', icon: 'x-circle', variant: anew ? 'secondary' : 'primary', action: 'work-session-close', data: { id: session.id } });
  const sentBack = askedForChanges(session);
  const failure = sentBack ? 'Read the findings above. ' : session.failure?.message ? `${session.failure.message} ` : '';
  const note = duplicate ? 'A session Ploeg ran cannot start again. Duplicate as a new session fills in a new session with the same brief and budget; nothing runs or spends until you start it.' : 'A session Ploeg ran cannot start again. Open the session and press Duplicate as a new session to start the same work with its own budget.';
  const why = onePage && model.session?.decision ? ui.button({ label: sentBack ? 'Read the findings' : 'Why it failed', icon: 'sessions', variant: 'ghost', action: 'work-section', data: { id: 'session-decision' } }) : '';
  const entry = { text: escape(`${failure}Start a new session for the same work, or close this Work Item if you no longer want it.`), actions: [anew, close, why].filter(Boolean), note: escape(note) };
  return { entries: [entry], primary: anew || close };
}

const proofPart = (detail, model) => changeProofPart(model.changeProof, { id: detail.item.id, canSendBack: awaitsReviewer(detail) && canSendBack(detail, model) });

function whyAsked(detail, question) {
  const reason = question.typed ? String(detail.runs.find(run => String(run.id) === question.runId)?.stuckReason || '').trim() : '';
  return reason && !overlaps(reason, question.text) ? reason : '';
}

function needsYouBox(detail, model, reason, plan) {
  const item = detail.item;
  if (waitsForOwnComputer(item)) return ui.card({ id: 'work-decision', region: true, title: String(item.waitingForClient.actsFor) === String(model.userId) ? 'Start it on your computer' : 'Waits for a computer', icon: reason.glyph, tone: reason.tone, level: 3, body: ownComputerMarkup(detail, model) });
  const warning = routingWarning(item);
  const event = (detail.events || []).find(entry => entry.action === `work_item.${item.state}` && entry.detail?.reason);
  const question = waitingQuestion(detail, reason);
  const evidence = evidenceRuns(detail, reason).filter(run => !question || String(run.id) !== question.runId);
  const driving = reason.code === 'operator_failed' ? drivingSession(detail, model.sessions) : null;
  const sentBack = askedForChanges(driving);
  const answered = reason.code === 'person_question' ? answeredNotResumed(detail) : [];
  const why = question?.typed && !question.beforeStart ? [] : [`<p class="work-decision-sentence">${escape(sentBack ? `${askedForChangesTitle(sentBack)}. ${askedForChangesFate(driving)}` : answered.length ? 'The agent’s question has an answer, but the work has not continued.' : reason.sentence)}</p>`];
  if (answered.length) why.push(answeredMarkup(answered));
  if (question) why.push(questionMarkup(question, { canAnswer: Boolean(model.canWrite), demo: Boolean(detail.demo), others: waitingQuestions(detail).filter(entry => entry.id !== question.id), resume: resumeOffer(detail), because: whyAsked(detail, question), earlier: question.options ? [] : earlierAnswers(detail), chosen: model.chosen?.question === question.id ? model.chosen : null, detailId: item.id, commentsIn: commentsAnswerQuestions(detail.item.provider) ? trackerOr(detail.item.provider) : '' }));
  if (reason.headline && !answered.length && !question?.id && !(question && overlaps(question.text, reason.headline.split(' — ').at(-1))) && !evidence.some(run => overlaps(evidenceText(run, reason), reason.headline.split(' — ').at(-1)))) why.push(quote(reason.headline, event?.at));
  const shift = latestShift(detail);
  if (shift && ['budget_exhausted', 'budget_exhausted_before_fix_round', 'budget_held'].includes(reason.code)) why.push(`<div class="work-decision-meter">${shiftMeter(shift, detail.demo)}</div>`);
  if (evidence.length) why.push(`<ul class="work-evidence-list" aria-label="Evidence">${evidence.map(run => evidenceLine(run, reason, detail)).join('')}</ul>`);
  if (warning) why.push(`<div class="work-warning" data-tone="${warning.tone}">${icon(warning.glyph)}<p><strong>${escape(warning.chip)}.</strong> ${escape(warning.sentence)}</p></div>`);
  const body = `<div class="work-decision-part">${why.join('')}</div>${awaitsReviewer(detail) ? `${proofPart(detail, model)}${lookFirstPart(model.lookFirst, { id: item.id, canSendBack: canSendBack(detail, model), address: prLink(detail), byPerson: Boolean(ownWorkOf(item)) })}${wordingPart(model.wording, { id: item.id, canSendBack: canSendBack(detail, model) })}` : ''}${question ? waysBesideAnswering(plan.entries) : whatYouCanDo(steps(plan.entries))}${sendBackPart(detail, model)}`;
  return ui.card({ id: 'work-decision', region: true, title: question?.typed ? 'A question for you' : 'Why this needs you', icon: reason.glyph, tone: reason.tone, level: 3, body });
}

function check(tone, glyph, title, detailText, short = '') {
  return { tone, short: short || title, html: `<li class="work-check" data-tone="${tone}"><span class="work-check-icon" aria-hidden="true">${icon(glyph)}</span><div class="work-check-main"><p class="work-check-title">${title}</p>${detailText ? `<p class="meta">${detailText}</p>` : ''}</div></li>` };
}

function reviewedPlay(card, review) {
  const plays = (Array.isArray(card?.plays) ? card.plays : []).filter(play => amount(play?.number)).sort((a, b) => b.number - a.number);
  return plays.find(play => review.pullRequestNumber && String(play.number) === String(review.pullRequestNumber)) || plays.find(play => play.state === 'open') || plays[0] || null;
}

/** Whether the last reviewing Run ended without a verdict and without findings, so that no agent judged the change. */
function leftNoReview(review) {
  return review.verdict === '' && !review.findings.some(entry => entry.runId === review.lastReader.id);
}

function reviewPlan(detail, card) {
  const review = ploegReview(detail);
  const play = reviewedPlay(card, review);
  const hold = reviewHold({ state: 'awaiting_review', ci: play?.ci, pullRequest: { number: play?.number ?? (Number(review.pullRequestNumber) || null) }, url: detail.item.url });
  const failing = hold?.code === 'ci_failed' ? failingChecks(play.ci) : [];
  const pr = safeUrl(review.pullRequestUrl) || safeUrl(play?.url);
  const request = changeRequest(pr, review.pullRequestNumber);
  const label = hold?.code === 'ci_failed' ? 'See why CI did not pass' : hold ? `Follow CI on ${request.name}` : `Open ${request.name}${request.noun === 'merge request' ? ` ${request.at}` : ''}`;
  const choosing = detail.item.awaitsChoice === true && hold?.code !== 'ci_failed';
  const change = pr ? linkButton({ href: pr, label, glyph: hold?.code === 'ci_failed' ? 'x-circle' : 'pull-request', variant: choosing ? 'secondary' : 'primary', linkOut: 'pr' }) : '';
  const primary = choosing ? compareVersionsButton() : change;
  const reader = leftNoReview(review) ? review.lastReader.id : review.findings.at(-1)?.runId || review.lastReader?.id;
  const readerLabel = leftNoReview(review) ? 'Show what the reviewer did' : review.findings.length ? 'Read the findings' : 'Show the review';
  const findings = reader ? runJump({ id: reader }, readerLabel).replace('button ghost xs', 'button ghost') : '';
  return { review, play, hold, failing, request, primary, beside: choosing ? change : '', findings, actions: [primary, choosing ? change : '', findings].filter(Boolean) };
}

/** One muted line for the neutral checks, e.g. "2 not reported: CI, tracker link", so warnings and successes stay visible. */
function neutralChecksLine(entries) {
  if (!entries.length) return '';
  const names = [...new Set(entries.map(entry => entry.short))];
  return `<p class="meta work-checklist-note">${escape(`${names.length} not reported: ${names.join(', ')}`)}</p>`;
}

/**
 * Whether a person may send work that waits for their review or their merge back to its Team: a pull request is there,
 * no attempt is open, and no Unfold session drives the Work Item and nobody does it themselves, which Ploeg would refuse.
 * @param {object} detail A Work Item detail.
 * @param {{ canWrite?: boolean, sessions?: object[] }} [options]
 * @returns {boolean}
 */
export function canSendBack(detail, { canWrite = false, sessions = [] } = {}) {
  return canWrite && !ownWorkOf(detail?.item) && awaitsReviewer(detail) && Boolean(safeUrl(ploegReview(detail).pullRequestUrl))
    && !(detail.shifts || []).some(shift => !shift.closedAt) && !drivingSession(detail, sessions);
}

/** What a person does with the change now, in one or two sentences. */
function yourTurn(detail, { review, hold, request, primary }, sendsBack) {
  const merge = mergeStateView(detail.item);
  const base = detail.item.pullRequest?.baseBranch || detail.item.target?.baseBranch || 'the branch it goes into';
  const orBack = text => sendsBack ? ` ${text}` : '';
  if (!hold && merge.key === 'offer') return `${escape(offeredVersions(detail.versions))} Compare them and go on with one; Ploeg closes the others.`;
  if (!primary) return `Ploeg reported no link to the change.${review.branch ? ` Find it by its branch <span class="mono">${escape(review.branch)}</span> and merge it there if it is good.` : ''}`;
  if (hold?.code === 'ci_failed') return `The checks did not pass, so it is not ready to merge. See what failed${orBack('or send it back with what must change')}.${detail.item.awaitsChoice ? ' Or go on with another version.' : ''}`;
  if (merge.key === 'conflicted') return `It conflicts with ${escape(base)}, so it cannot be merged yet.${orBack('Send it back and ask the agents to resolve that.')}`;
  if (hold && merge.key === 'offer') return 'The checks are still running. Once they pass, compare it with the other versions and go on with one of them.';
  if (hold) return `The checks are still running. Once they pass, look at the change and merge it ${escape(request.at)}.`;
  if (merge.key === 'draft') return `It is still a draft. Look at the change, mark it as ready ${escape(request.at)} and merge it there.`;
  return `Look at the change ${escape(request.at)}. Is it good? Press <strong>Merge</strong> there, and this work is done.${orBack('Is it not? Send it back and say what is missing.')}`;
}

const sendBackButton = detail => ui.button({ label: 'Send back', icon: 'undo', variant: 'secondary', action: 'work-send-back', data: { id: detail.item.id } });

function sendBackPart(detail, model) {
  if (!canSendBack(detail, model)) return '';
  return `<div class="work-decision-part"><p>${escape('Not what you meant? Say what is missing, and the agents continue on the same pull request.')}</p><div class="work-decision-actions">${sendBackButton(detail)}</div></div>`;
}

/**
 * The review box for a Ready-for-review item. Below the status panel, which already carries the spend and the primary
 * action, it starts with where to look first. Then the checks before a merge (warnings and successes, with the neutral ones folded into one muted line), the
 * link to the findings, the way to send the work back and the forge outcomes as a closed disclosure.
 */
function reviewBox(detail, model, plan) {
  const item = detail.item;
  const { review, play, hold, failing } = plan;
  const spent = review.spend;
  const checks = [];
  if (hold?.code === 'ci_failed') checks.push(check('danger', 'x-circle', escape(hold.lead), failing.length ? `Not passing: ${failing.map(name => `<code>${escape(name)}</code>`).join(' ')}. ${escape(hold.fix)}` : escape(hold.fix), 'CI'));
  if (hold?.code === 'ci_running') checks.push(check('attention', 'clock', escape(hold.lead), escape(hold.fix), 'CI'));
  const merge = mergeStateView(item);
  const mergeCheck = merge.key === 'unreported' ? null : check(merge.tone, merge.glyph, escape(merge.title), escape(merge.detail), 'merge state');
  if (mergeCheck) checks.push(mergeCheck);
  const fits = merge.key === 'conflicted' ? null : fitsWords(model.lookFirst);
  if (fits) checks.push(check('success', 'check-circle', escape(fits.title), escape(fits.detail)));
  const mergeNote = mergeCheck ? '' : `<p class="meta work-checklist-note">${escape(merge.title)}</p>`;
  const pr = safeUrl(review.pullRequestUrl);
  checks.push(pr ? check('success', 'check-circle', `${escape(plan.request.title)} ${ownWorkOf(item) ? `opened by ${ownWorkOf(item).mine ? 'you' : escape(ownWorkOf(item).name)}` : 'reported by the writer'}`, item.target ? `${escape(repoName(item.target))}${review.branch ? ` · <span class="mono">${escape(review.branch)}</span>` : ''}` : '', 'pull request') : check('attention', 'alert', 'No pull request link reported', review.branch ? `Find it on the forge by its branch <span class="mono">${escape(review.branch)}</span>.` : 'Find it on the forge.', 'pull request link'));
  const verdict = review.verdict === null ? null : verdictMeta(review.verdict);
  if (verdict?.key === 'approve') checks.push(check('success', 'check-circle', 'The agent reviewer approved', 'Agent review is evidence, not a human review.'));
  else if (verdict?.key === 'request_changes') checks.push(check('attention', 'alert', 'The agent reviewer asked for changes', 'Read the findings before you merge.'));
  else if (leftNoReview(review)) checks.push(check('attention', 'alert', 'No agent reviewed this change', `${review.lastReader.outcome === 'failed' ? 'The reviewer kept failing.' : 'The reviewer finished without leaving a review.'} Look at the change yourself, or send it back for another attempt.`, 'agent verdict'));
  else if (verdict) checks.push(check('neutral', 'circle-dashed', 'No agent verdict', review.lastReader?.outcome === 'no_change_needed' ? 'The reviewer reported no change needed but gave no verdict.' : review.findings.length ? 'The reviewer left findings but gave no verdict.' : 'The reviewer gave no verdict.', 'agent verdict'));
  else checks.push(check('neutral', 'circle-dashed', 'No agent review', ownWorkOf(item) ? 'No agent read this pull request yet.' : 'No reviewer ran in this attempt.', 'agent review'));
  if (!detail.demo && spent && amount(spent.settledUsd)) {
    if (spent.settledUsd <= spent.authorizedUsd) checks.push(check('success', 'check-circle', `Within its ${moneyText(spent.authorizedUsd)} budget`, `${moneyText(spent.settledUsd)} settled.`));
    else checks.push(check('danger', 'x-circle', `Over its ${moneyText(spent.authorizedUsd)} budget`, `${moneyText(spent.settledUsd)} settled.`));
  }
  const ci = play?.ci?.state;
  if (ci === 'success') checks.push(check('success', 'check-circle', 'CI passed', escape(passedChecksText(play.ci)), 'CI'));
  else if (!ci || ci === 'unknown') checks.push(check('neutral', 'circle-dashed', 'No CI result', 'The forge reported none, so nothing shows that the tests ran on this change.', play ? 'CI result' : 'CI'));
  const alreadyNamed = lookFirstFiles(model.lookFirst);
  const files = review.instructionFiles.filter(name => !alreadyNamed.some(path => path === name || path.endsWith(`/${name}`)));
  if (files.length) checks.push(check('attention', 'alert', files.length === 1 ? 'Findings name an instruction file' : 'Findings name instruction files', `${files.map(name => `<code>${escape(name)}</code>`).join(' ')} ${files.length === 1 ? 'is' : 'are'} named in the findings. Check ${files.length === 1 ? 'it' : 'them'} in the diff before you merge.`));
  checks.push(taskLink(item) ? check('success', 'check-circle', `Linked to its ${escape(trackerName(item.provider) || 'tracker')} task`, '') : check('neutral', 'circle-dashed', 'No tracker link reported', '', 'tracker link'));
  const rest = checks.filter(entry => entry !== mergeCheck);
  const decisive = entry => ['agent verdict', 'agent review', 'CI result'].includes(entry.short);
  const visible = [...(mergeCheck ? [mergeCheck] : []), ...rest.filter(entry => entry.tone === 'danger' || entry.tone === 'attention'), ...rest.filter(entry => entry.tone === 'neutral' && decisive(entry)), ...rest.filter(entry => entry.tone === 'success')];
  const fold = neutralChecksLine(rest.filter(entry => entry.tone === 'neutral' && !decisive(entry)));
  const forge = ui.disclosure({ summary: 'What happens when you merge, ask for changes or close it', id: `work-forge-${item.id}`, body: ui.dl([
    ['Merge', 'Ploeg marks the Work Item Done.'],
    ['Submit a review with comments', 'If this Team acts on reviews, an agent starts on the same branch and reads your comments. An approval starts nobody.'],
    ['Close without merging', 'The Work Item comes back to you as Needs you.'],
  ], { rows: true }) });
  const truncated = review.truncated ? '<p class="meta">Ploeg capped this history. Earlier records may be missing.</p>' : '';
  const actions = plan.findings ? `<div class="work-decision-actions">${plan.findings}</div>` : '';
  const body = `${proofPart(detail, model)}${lookFirstPart(model.lookFirst, { id: item.id, canSendBack: canSendBack(detail, model), address: prLink(detail), byPerson: Boolean(ownWorkOf(item)) })}${wordingPart(model.wording, { id: item.id, canSendBack: canSendBack(detail, model) })}<div class="work-decision-part"><h4 class="overline">Before you merge</h4><ul class="work-checklist">${visible.map(entry => entry.html).join('')}</ul>${mergeNote}${fold}${truncated}${actions}</div>${sendBackPart(detail, model)}<div class="work-decision-part">${forge}</div>`;
  const blocked = hold?.code === 'ci_failed';
  return ui.card({ id: 'work-decision', region: true, title: blocked ? 'Not ready for review' : ownWorkOf(item)?.mine ? 'Your pull request' : 'Ready for your review', icon: blocked ? 'x-circle' : 'pull-request', tone: blocked ? 'danger' : 'review', level: 3, body });
}

function slowStartNote(detail, now) {
  const wait = othersFirst(detail.item) ? null : workerWait(detail, now);
  return wait !== null && wait > slowStartSeconds ? `No worker has picked this up for ${duration(wait)}. ${slowStartAdvice()}` : '';
}

const repeatedFailures = 3;

function betweenRuns(detail) {
  return detail.item.state === 'leased' && detail.runs.length > 0 && detail.runs.every(run => run.state === 'finished');
}

function failedStarts(detail) {
  const finished = detail.runs.filter(run => run.state === 'finished').sort(newestFirst);
  const next = waitingRuns(detail)[0] ?? (betweenRuns(detail) ? finished[0] : null);
  if (!next) return { count: 0, note: '' };
  const tried = finished.filter(run => run.shiftId === next.shiftId && run.round === next.round && run.role === next.role);
  const failed = tried.filter(run => runFailure(run)?.infra);
  if (!failed.length || failed[0] !== tried[0]) return { count: 0, note: '' };
  return { count: failed.length, note: `${failed.length === 1 ? 'The last attempt failed' : `${failed.length} attempts failed`}. ${failureNote(runFailure(failed[0]))}` };
}

function failedAttempts(detail) {
  const finished = detail.runs.filter(run => run.state === 'finished').sort(newestFirst);
  const other = finished.findIndex(run => !runFailure(run)?.infra);
  const count = Math.max(other < 0 ? finished.length : other, 0);
  if (!count || !(detail.item.infraFailures > 0)) return { count: 0, note: '', waitsForPerson: false };
  const failure = runFailure(finished[0]);
  return { count, waitsForPerson: Boolean(failure.waitsForPerson), note: `${count === 1 ? 'The last attempt failed' : `The last ${count} attempts failed`}. ${failureNote(failure)}` };
}

function blockerList(blockers) {
  const rows = blockers.map(blocker => {
    const title = escape(blocker.title || blocker.externalId);
    return `<li class="work-evidence" data-tone="neutral"><span class="work-evidence-icon" aria-hidden="true">${icon('clock')}</span><div class="work-evidence-main"><p class="work-evidence-title">${blocker.workItemId ? `<a href="#work/${escape(blocker.workItemId)}">${title}</a>` : title}</p></div></li>`;
  }).join('');
  return rows ? `<ul class="work-evidence-list">${rows}</ul>` : '';
}

const workItemLink = run => `<a href="#work/${escape(run.workItemId)}">${escape(run.title || `Work Item ${run.workItemId}`)}</a>`;

function unfundedSentence(detail) {
  return blockersOf(detail.item).length || detail.runs.some(run => run.state === 'running') ? '' : budgetSentence(detail.item);
}

function budgetBox(detail, model) {
  const { item } = detail;
  const sentence = unfundedSentence(detail);
  if (!sentence) return '';
  const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape(sentence)}</p></div>${whatYouCanDo(`<p>${escape(budgetAdvice(item))}</p>`)}${noteAction(item, { canWrite: Boolean(model.canWrite), correct: correctButton(detail, viewerOf(model), { size: 'md', busy: Boolean(model.writeBusy) }) })}`;
  return ui.card({ id: 'work-decision', region: true, title: 'Waiting for budget', icon: 'clock', tone: 'attention', level: 3, body });
}

function workingAgents(detail) {
  const agents = detail.runs.filter(run => run.state === 'running').map(run => `The ${run.role || 'coding'} agent works${run.round ? ` in Round ${run.round}` : ''}.`);
  return agents.join(' ') || 'An agent is working on it.';
}

function forgeWaitBox(detail, model, forge) {
  const cancel = model.canCancel ? ' Cancel the Work Item if it is no longer needed.' : '';
  const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape(`No agent works on this until ${forge} is connected again.`)}</p></div>${whatYouCanDo(`<p>${escape(`You do not have to start this again once ${forge} works.${cancel}`)}</p>`)}${noteAction(detail.item, { canWrite: Boolean(model.canWrite) })}`;
  return ui.card({ id: 'work-decision', region: true, title: `Waiting for ${forge}`, icon: 'clock', tone: 'attention', level: 3, body });
}

function statusBox(detail, model) {
  const item = detail.item;
  const unfunded = budgetBox(detail, model);
  if (unfunded) return unfunded;
  const forge = waitsForForge(detail);
  if (forge) return forgeWaitBox(detail, model, forge);
  const slow = slowStartNote(detail, model.now);
  const shift = latestShift(detail);
  const running = detail.runs.filter(run => run.state !== 'finished');
  if (item.state === 'leased') {
    const waiting = waitingRuns(detail).length > 0;
    const between = betweenRuns(detail);
    const starts = failedStarts(detail);
    const alarming = Boolean(slow) || starts.count >= repeatedFailures;
    const settled = !waiting && !between && !alarming;
    const straying = strayingRuns(model.course?.data?.runs, answeredAlerts).length > 0;
    const behind = waiting ? roleWaitOf(item) : null;
    const state = waiting ? `Round ${running[0].round || shift?.round || 1} is waiting for a worker.` : between && filmBeingMade(model.changeProof) ? 'The agents are done. The film of the change is being made, and then you are asked to review it.' : between ? 'No Run works on this right now. Ploeg opens the next one by itself.' : `${workingAgents(detail)}${settled && !straying ? ' Nothing is needed from you now.' : ''}`;
    const lease = item.lease?.renewedAt ? `<p class="meta">The worker last checked in ${ui.timeAgo(item.lease.renewedAt)}.</p>` : '';
    const steps = [slow || (alarming ? '' : 'Nothing is needed now.'), 'This page refreshes itself while live updates are on.', model.canCancel ? 'Cancel the Work Item to stop its Runs.' : ''].filter(Boolean);
    const advice = settled ? '' : whatYouCanDo(`<p>${escape(steps.join(' '))}</p>`);
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${behind ? `The Team’s ${escape(behind.role)} works on ${busyWith(behind, workItemLink)} first. Ploeg starts this by itself after that.` : escape(state)}</p>${starts.note ? `<p>${escape(starts.note)}</p>` : ''}${lease}</div>${advice}${noteAction(item, { canWrite: Boolean(model.canWrite), correct: correctButton(detail, viewerOf(model), { size: 'md', busy: Boolean(model.writeBusy) }) })}`;
    return ui.card({ id: 'work-decision', region: true, title: behind ? `Waiting for the ${behind.role}` : waiting ? 'Waiting for a worker' : between ? 'Between Runs' : 'Running now', icon: waiting || between ? 'clock' : 'activity', tone: alarming ? 'attention' : waiting || between ? '' : 'live', level: 3, body });
  }
  if (item.state === 'queued' || item.state === 'ingested') {
    const blockers = blockersOf(item);
    const blocked = blockers.length ? `It starts when ${blockers.length === 1 ? 'this task is' : 'these tasks are'} done in ${trackerName(item.provider) || 'the tracker'}:` : '';
    const failed = failedAttempts(detail);
    const alarming = Boolean(slow) || failed.waitsForPerson || failed.count >= repeatedFailures;
    const retries = !blocked && item.nextEligibleAt && Date.parse(item.nextEligibleAt) > model.now ? `Ploeg tries this again after ${ui.timeAt(item.nextEligibleAt)}.` : '';
    const sooner = retries && failed.count && heldByTracker(item) ? ` To start it at once after the repair, take the task off the Team in ${trackerName(item.provider) || 'its tracker'} and assign it again.` : '';
    const infra = failed.note ? `<p>${escape(failed.note)}</p>` : amount(item.infraFailures) && item.infraFailures > 0 ? `<p>${escape(`${plural(item.infraFailures, 'infrastructure failure')} so far. These do not count against the agent’s attempts.`)}</p>` : '';
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${retries || escape(item.state === 'ingested' ? 'Ploeg recorded the task and has not queued it yet.' : blocked || (placeWord(item) ? `${placeWord(item)}.` : `It starts when a worker of the Team is free.${heldByTracker(item) ? ' The tracker sets its priority.' : ''}`))}${blocked || retries ? '' : placeReason(item, workItemLink) ? ` ${placeReason(item, workItemLink)}` : ''}</p>${blockerList(blockers)}${infra}</div>${whatYouCanDo(`<p>${escape(blocked ? 'Nothing is needed now. To start it sooner, remove the dependency in the tracker; Ploeg reads it again within a few minutes.' : `${slow || (failed.waitsForPerson ? 'Tell whoever manages the model gateway, if that is not you.' : alarming ? '' : 'Nothing is needed now.')}${sooner}${placeWord(item) ? ` ${placeAdvice(item)}` : heldByTracker(item) ? ' To change its priority, change it in the tracker; Unfold never re-ranks work.' : ''}`.trim())}</p>`)}${noteAction(item, { canWrite: Boolean(model.canWrite), correct: correctButton(detail, viewerOf(model), { size: 'md', busy: Boolean(model.writeBusy) }) })}`;
    return ui.card({ id: 'work-decision', region: true, title: blocked ? 'Waiting for another task' : 'Waiting to start', icon: blocked ? 'clock' : 'circle-dashed', tone: alarming ? 'attention' : '', level: 3, body });
  }
  if (item.state === 'done' && displayState(item, detail.events) === 'rejected') {
    const rejected = detail.events.find(entry => entry.action === 'work_item.rejected');
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape('A person rejected this proposal, so it never ran and spent nothing. Ploeg keeps it as Done.')}</p>${rejected?.detail?.reason ? quote(rejected.detail.reason, rejected.at, 'The reason given') : ''}</div>`;
    return ui.card({ id: 'work-decision', region: true, title: 'Rejected', icon: 'circle-slash', level: 3, body });
  }
  if (displayState(item, detail.events) === 'reverted') {
    const again = heldByTracker(item) ? `take the task off the Team in ${trackerName(item.provider) || 'its tracker'} and assign it again. The agents hear that it was reverted and read the reason on the pull request that did it` : 'start it as new work and say why it was reverted';
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">The pull request was merged, and ${revertLink(detail)} took the change out again.</p></div>${whatYouCanDo(`<p>${escape(`Nothing, if it should stay out. To have it done differently, ${again}.`)}</p>`)}`;
    return ui.card({ id: 'work-decision', region: true, title: 'Reverted', icon: 'undo', level: 3, body });
  }
  if (item.state === 'done') {
    const done = detail.events.find(entry => entry.action === 'work_item.done');
    const sentence = done?.detail?.reason === 'pull request merged' ? 'The pull request was merged.' : shift?.closeReason ? `${closeReasonLabel(shift.closeReason)}.` : finishedByItsPerson(item) ? `${whoDoesIt(item.ownWork)} finished this Work Item.` : 'Ploeg finished this Work Item.';
    return ui.card({ id: 'work-decision', region: true, title: 'Done', icon: 'check-circle', tone: 'success', level: 3, body: `<div class="work-decision-part"><p class="work-decision-sentence">${escape(sentence)}</p>${model.canWrite ? undoOffer(detail) : ''}</div>` });
  }
  if (item.state === 'withdrawn') {
    const event = detail.events.find(entry => entry.action === 'work_item.withdrawn');
    const sentence = withdrawnReason(event?.detail?.reason) || withdrawnReason(shift?.closeReason) || 'A person took the work back.';
    const tracker = trackerTarget(item, model);
    const link = tracker.href ? `<div class="work-decision-actions">${linkButton({ href: tracker.href, label: tracker.label, glyph: 'external', linkOut: 'tracker' })}</div>` : '';
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape(sentence)}</p></div>${whatYouCanDo(`<p>${escape(heldByTracker(item) ? `To start again, assign the task to the Team in ${trackerName(item.provider) || 'its tracker'}.` : 'To do it after all, start new work with the same text.')}</p>${link}`)}`;
    return ui.card({ id: 'work-decision', region: true, title: 'Withdrawn', icon: 'circle-slash', level: 3, body });
  }
  if (item.state === 'proposed') {
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape('An agent proposed this work. Nothing runs until a person approves it.')}</p></div>${whatYouCanDo(`<div class="work-decision-actions">${ui.button({ label: 'Approve or reject it on Proposed', icon: 'proposed', variant: 'primary', href: '#proposed' })}</div>`)}`;
    return ui.card({ id: 'work-decision', region: true, title: 'Waiting for your approval', icon: 'proposed', level: 3, body });
  }
  return '';
}

function accountMarkup(detail) {
  const account = writerAccount(detail);
  if (!account) return '';
  const body = text => {
    const { plain, developers } = accountParts(text);
    const lead = plain ? `<div data-private class="prose work-account-text">${markdown(plain, { baseLevel: 5 })}</div>` : '';
    const more = developers ? `<details class="work-account-dev"><summary>${escape('For developers')}</summary><div data-private class="prose work-account-dev-text">${markdown(developers, { baseLevel: 5 })}</div></details>` : '';
    return lead + more;
  };
  const side = (key, index, heading, text) => `<div class="work-account-side" data-side="${key}"><h4 class="work-account-label"><span class="work-account-index" aria-hidden="true">${index}</span>${heading}</h4>${text ? body(text) : `<p class="work-account-missing">${escape('Not reported.')}</p>`}</div>`;
  const source = [account.role || 'writer', account.round ? `Round ${account.round}` : '', account.earlierShift ? 'earlier attempt' : ''].filter(Boolean).map(part => `<span>${escape(part)}</span>`);
  if (account.at) source.push(ui.timeAgo(account.at));
  const number = ploegReview(detail).pullRequestNumber;
  const answered = latestShift(detail)?.closeReason === 'nothing_changed' && !account.earlierShift;
  const undelivered = undeliveredWork((detail.runs || []).find(run => String(run.id) === String(account.runId)))?.kind;
  const lost = ['left_behind', 'push_refused'].includes(undelivered);
  const request = changeRequest(prLink(detail), number);
  const caveat = answered ? 'The agent’s own answer: nobody checked it.' : undelivered === 'empty_pull_request' ? `This is not in ${number ? request.name : `the ${request.noun}`}: it holds no change.` : lost ? `This was never handed in: it is not in ${number ? request.name : `a ${request.noun}`}.` : `The agent’s own account: verify it against ${number ? request.name : `the ${request.noun}`}.`;
  const foot = `<footer class="work-account-foot"><p class="work-account-source"><span class="work-account-source-label">Written by</span>${source.join('')}</p><p class="work-account-caveat">${escape(caveat)}</p>${runJump({ id: account.runId })}</footer>`;
  return `<section class="work-account" id="work-account" aria-labelledby="work-account-title"><h3 class="sr-only" id="work-account-title">${answered ? 'What was asked and the answer' : 'Problem and solution'}</h3><div class="work-account-grid">${side('problem', '01', answered ? 'Asked' : 'Problem', account.problem)}<span class="work-account-arrow" aria-hidden="true">${icon('arrow')}</span>${side('solution', '02', answered ? 'Answer' : 'Solution', account.solution)}</div>${foot}</section>`;
}

function briefMarkup(detail, model) {
  const item = detail.item;
  const text = String(item.descriptionMarkdown ?? item.description ?? '').trim();
  const notes = detail.personNotes ?? [];
  if (!text && !notes.length) return `<p class="work-note">${icon('file')}<span>${escape('The task has no description.')}</span></p>`;
  const long = text.length > briefLimit || text.split('\n').length > 16;
  const open = model.briefOpen;
  const toggle = long || personNotesFolded(notes) ? `<button type="button" class="button ghost sm work-brief-toggle" data-action="work-brief" aria-expanded="${open ? 'true' : 'false'}" aria-controls="work-brief-text${notes.length ? ' work-asked' : ''}">${icon(open ? 'chevron-up' : 'chevron-down')}<span class="button-label">${open ? 'Show less' : 'Show the whole task'}</span></button>` : '';
  const task = safeUrl(item.url);
  const source = task ? `<a class="button ghost sm" href="${escape(task)}" target="_blank" rel="noopener noreferrer" data-link-out="tracker"><span class="button-label">${escape(openTaskLabel(item.provider))}</span>${icon('external', 'button-external')}${newTab}</a>` : '';
  return ui.card({ id: 'work-brief', title: 'The task', level: 3, actions: source, body: `<div data-private class="prose work-brief-text" id="work-brief-text"${long && !open ? ' data-clamped' : ''}>${text ? markdown(text, { baseLevel: 4 }) : `<p>${escape('The task has no description.')}</p>`}</div>${personNotesMarkup(notes, { viewer: viewerOf(model), open: Boolean(open), id: 'work-asked', level: 4, now: model.now })}${toggle}${askedPicture(item.id, model.context?.items)}` });
}

/**
 * What a Round ladder cell says about the Runs of one Role in one Round (newest first): the Run that explains the cell
 * (the newest, unless it never started and an earlier one failed) and, for more than one Run, the count by result.
 */
export function cellSummary(runs) {
  const failures = runs.filter(failed);
  const skipped = runs.filter(neverStarted);
  const run = neverStarted(runs[0]) && failures.length ? failures[0] : runs[0];
  if (runs.length < 2) return { run, tally: '' };
  const rest = runs.length - failures.length - skipped.length;
  const parts = [failures.length ? `${failures.length} failed` : '', skipped.length ? `${skipped.length} not started` : '', rest ? `${rest} ${rest === 1 ? 'other' : 'others'}` : ''].filter(Boolean);
  return { run, tally: `${plural(runs.length, 'Run')}: ${parts.join(', ')}` };
}

function ladderButton(runs, demo, now, detail) {
  const { run, tally } = cellSummary(runs);
  const result = runResult(run, detail);
  const time = runSeconds(run, now);
  const cost = runCost(run, demo);
  const meta = tally || [cost, time !== null ? duration(time) : ''].filter(Boolean).join(' · ');
  const lead = result.live ? '<span class="live-dot" aria-hidden="true"></span>' : icon(result.glyph || 'circle');
  return `<button type="button" class="round-cell work-round-cell" data-tone="${result.tone}" data-action="work-run" data-id="${escape(run.id)}"${result.title ? ` title="${escape(result.title)}"` : ''}><span class="round-cell-title">${lead}<span>${escape(result.label)}</span></span><span class="round-cell-meta">${escape(meta || ' ')}</span></button>`;
}

function ladderMarkup(runs, { demo, now, label, detail }) {
  const ladder = roundLadder(runs);
  if (!ladder.roles.length) return '';
  const head = `<tr><td></td>${ladder.rounds.map(round => `<th scope="col">Round ${round}</th>`).join('')}</tr>`;
  const rows = ladder.roles.map(role => `<tr><th scope="row"><span class="work-ladder-role">${escape(role)}</span><span class="work-ladder-access">${ladder.writes[role] ? 'writer' : 'reader'}</span></th>${ladder.rounds.map(round => ladder.cells[role][round].length ? `<td>${ladderButton(ladder.cells[role][round], demo, now, detail)}</td>` : '<td></td>').join('')}</tr>`).join('');
  return `<div class="table-wrap work-ladder" role="region" tabindex="0" aria-label="${escape(label)}"><table class="round-ladder"><caption class="sr-only">${escape(label)}: Roles by Rounds</caption><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
}

function shiftMeter(shift, demo, label = 'Attempt budget') {
  return ui.meter({ settled: shift.spentUsd, reserved: shift.reservedUsd, authorized: shift.budgetUsd, demo, label });
}

function shiftLine(shift) {
  const when = shift.closedAt ? `closed ${ui.timeAgo(shift.closedAt)}` : `opened ${ui.timeAgo(shift.openedAt)}`;
  return `<span title="${escape(termTitle('round'))}">${escape(plural(shift.round, 'Round'))}</span> · ${when} · ${escape(closeReasonLabel(shift.closeReason))}`;
}

function runLinks(run) {
  const links = (run.links || []).map(link => ({ url: safeUrl(link), label: linkLabel(link) })).filter(link => link.url);
  if (!links.length) return '';
  return `<div class="cluster gap-sm">${links.map(link => `<a class="chip" href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">${icon(/^Pull request/.test(link.label) ? 'pull-request' : 'link')}<span>${escape(link.label)}</span>${newTab}</a>`).join('')}</div>`;
}

const logTitles = { demo: 'No pod logs in the demo', not_connected: 'Logs are not connected', no_alias: 'No pod to read logs from' };

function runLogsBody(run, entry) {
  const data = entry?.data;
  if (!data) {
    if (entry?.error) return ui.callout({ tone: 'danger', title: 'The logs could not be read', body: `<p>${escape(entry.error.message)}</p>`, actions: ui.button({ label: 'Try again', icon: 'refresh', variant: 'secondary', size: 'xs', action: 'work-run-logs-retry', data: { id: run.id } }) });
    return '<p class="meta work-run-log-status" aria-busy="true">Loading logs…</p>';
  }
  const target = safeUrl(data.grafanaUrl);
  const grafana = target ? ui.button({ label: 'Open in Grafana', icon: 'activity', variant: 'ghost', size: 'xs', href: target, external: true, data: { linkOut: 'grafana-logs' } }) : '';
  const stale = entry.error ? `<p class="meta work-run-log-status" data-tone="danger">Could not refresh: ${escape(entry.error.message)}</p>` : '';
  if (!data.available) return ui.emptyState({ compact: true, icon: data.reason === 'not_connected' ? 'settings' : 'terminal', title: logTitles[data.reason] || 'No logs for this Run', body: `<p>${escape(data.reason === 'not_connected' ? 'Logs are not connected: set observability.logsUrl.' : data.message || '')}</p>`, actions: grafana });
  const lines = entry.lines || [];
  if (!lines.length) {
    const body = data.reason === 'not_started' ? data.message : data.live ? 'Lines appear here while the agent pod writes them.' : data.pods.length ? 'The pod wrote no lines in this Run’s window.' : 'The log store holds no lines for this Run’s pod. They may have aged out.';
    return `${ui.emptyState({ compact: true, icon: 'terminal', title: 'No log lines yet', body: `<p>${escape(body)}</p>`, actions: grafana })}${stale}`;
  }
  const pods = [...new Set(data.pods.map(entry => entry.pod))];
  const several = pods.length > 1;
  const labels = podLabels(pods);
  const head = `<div class="work-run-log-head"><p class="meta">${entry.truncated ? '<span>Newest lines shown</span> · ' : ''}${several ? `${escape(plural(pods.length, 'pod'))}: ` : 'Pod '}${pods.map(pod => `${several && labels.get(pod) !== pod ? `<span class="log-stream">${escape(labels.get(pod))}</span> ` : ''}<span class="mono">${escape(pod)}</span>`).join(', ')}${data.live ? ' · <span class="live-dot" aria-hidden="true"></span> live' : ''}</p>${grafana ? `<div class="work-run-tools">${grafana}</div>` : ''}</div>`;
  return `${head}${logViewerMarkup(run, lines, entry.view || defaultLogView(), { several, truncated: Boolean(entry.truncated), pods: labels })}${stale}`;
}

/**
 * The "Pod logs" disclosure of one Run: closed until opened, then the agent pod's lines read by the view, oldest
 * first, in the log viewer. `entry` is the view's state for the Run: `{ data, lines, truncated, error, view }`, or nothing
 * before the first read; `view` holds the viewer's filters (see {@link defaultLogView}).
 * @param {{ id: string|number }} run
 * @param {{ data?: object, lines?: object[], truncated?: boolean, error?: { message: string } } | undefined} entry
 * @returns {string}
 */
export function runLogsMarkup(run, entry) {
  return ui.disclosure({ summary: 'Pod logs', id: `work-run-logs-${run.id}`, body: `<div class="work-run-logs" data-run-logs="${escape(run.id)}">${runLogsBody(run, entry)}</div>` });
}

const signalNames = Object.freeze({ quiet: 'Quiet', pace: 'Pace', time: 'Time', budget: 'Budget', repeat: 'Repeat' });

/** Whole minutes since a Run's health was last computed, when it is shown from an older read (`entry.error`, or Ploeg's transcript unreadable); otherwise 0. */
export function healthAge(entry, now = Date.now()) {
  if (!entry?.data || (!entry.error && !entry.data.stale)) return 0;
  const asOf = Date.parse(entry.data.asOf || '') || entry.at || now;
  return Math.max(1, Math.round((now - asOf) / 60_000));
}

/**
 * The health badge of a running Run, next to its state badge: the signals' health raised by the judge, with a glyph and
 * a word, and the reason in its title. '' for a Run that is not running or whose health is not read yet.
 * @param {{ state: string }} run
 * @param {{ data?: object, error?: object, at?: number } | undefined} entry
 * @param {number} [now]
 * @returns {string}
 */
export function runHealthBadge(run, entry, now = Date.now()) {
  const data = entry?.data;
  if (run.state !== 'running' || !data?.health) return '';
  const combined = data.combined ?? { health: data.health, source: 'signals' };
  const meta = healthMeta(combined.health);
  const age = healthAge(entry, now);
  const title = [`Health: ${meta.label}${combined.source === 'judge' ? ', raised by the AI judge' : ''}`, data.reason, age ? `health as of ${age} min ago` : '', data.demo ? 'demo data' : ''].filter(Boolean).join(' · ');
  return `<span class="work-run-health-badge"${age ? ' data-stale' : ''}>${ui.badge({ tone: meta.tone, glyph: meta.glyph, label: meta.label, lead: 'Health: ', title, size: 'sm' })}</span>`;
}

/**
 * The health section in a running Run's body: the signals' reason line with every signal in its title, the AI judge's
 * latest verdict with its model, evidence and a "This was wrong" control, the rule that combined them, and the judge's
 * pause. '' for a Run that is not running or whose health is not read yet.
 * @param {{ id: string|number, state: string }} run
 * @param {{ data?: object, error?: object, at?: number, wrong?: Set<string> } | undefined} entry
 * @param {{ now?: number }} [options]
 * @returns {string}
 */
export function runHealthMarkup(run, entry, { now = Date.now() } = {}) {
  const data = entry?.data;
  if (run.state !== 'running' || !data?.health) return '';
  const signals = healthMeta(data.health);
  const age = healthAge(entry, now);
  const every = (data.signals || []).map(signal => `${signalNames[signal.key] ?? signal.key}: ${healthMeta(signal.health).label}, ${signal.reason}`).join('\n');
  const parts = [`<p class="work-run-health-line" data-tone="${signals.tone}"${every ? ` title="${escape(every)}"` : ''}>${icon(signals.glyph)}<span><strong>Signals: ${escape(signals.label)}</strong> · ${escape(data.reason)}</span></p>`];
  if (age) parts.push(`<p class="meta work-run-health-age">Health as of ${age} min ago: it could not be read again.</p>`);
  const judge = data.judge;
  if (judge) {
    const verdict = healthMeta(judge.health);
    const evidence = (judge.evidence || []).length ? ` · evidence ${judge.evidence.map(seq => `<span class="mono" title="Transcript entry ${escape(seq)}">#${escape(seq)}</span>`).join(', ')}` : '';
    const control = entry.wrong?.has(judge.id) ? '<span class="meta">Recorded as wrong. Thank you.</span>' : ui.button({ label: 'This was wrong', variant: 'ghost', size: 'xs', action: 'work-run-judge-wrong', data: { id: judge.id, run: run.id } });
    parts.push(`<p class="work-run-judge" data-tone="${verdict.tone}"><span class="badge sm" data-tone="neutral" role="img" aria-label="AI judgement" title="Judged by ${escape(judge.model)}">${icon('spark')}AI</span><span><strong>${escape(verdict.label)}</strong> · ${escape(judge.reason)}${evidence}${judge.etaAt ? ` · expects it done about ${escape(clockTime(Date.parse(judge.etaAt)))}` : ''}</span>${control}</p>`);
    const combined = healthMeta(data.combined?.health ?? data.health);
    parts.push(`<p class="meta work-run-health-rule">Badge: ${escape(combined.label)}, the worst of the signals (${escape(signals.label)}) raised but never lowered by the AI judge (${escape(verdict.label)}). The judge only advises.</p>`);
  }
  if (data.judgeState === 'paused_allowance') parts.push('<p class="meta">Judge paused: this month\'s allowance is spent.</p>');
  if (data.judgeState === 'model_not_offered') parts.push('<p class="meta">Judge off: Ploeg offers none of the judge\'s free models to this Team.</p>');
  if (data.demo) parts.push('<p class="meta">Demo: health computed from illustrative data. No judge runs in the demo.</p>');
  return `<section class="work-run-health" aria-label="Run health"${age ? ' data-stale' : ''}>${parts.join('')}</section>`;
}

const tripwireVerdictWords = Object.freeze({ right: 'You marked this hit right.', wrong: 'You marked this hit wrong.' });

/**
 * The Decider list in a Run's body (RFC-0008, RFC-0009): the tripwire's hits and then the progress checks' hits on
 * this Run, newest first, each with its check in words, its score
 * as a glyph, a word and "2 of 3" or "3 of 3", when, the redacted action it scored, the decider that answered, and
 * Right and Wrong controls. Shown while the tripwire screens the Team's Runs or when the Run has hits; '' otherwise.
 * @param {object} run A Ploeg Run.
 * @param {{ data?: object, marked?: Map<string, string> }|undefined} entry The Work Item's entry from Unfold's tripwire route.
 * @returns {string}
 */
export function runTripwireMarkup(run, entry) {
  const data = entry?.data;
  if (!data) return '';
  const id = String(run.id);
  const all = (data.hits || []).filter(hit => String(hit.runId) === id);
  if (!all.length && data.status !== 'active') return '';
  const counts = (data.runs || []).find(state => String(state.runId) === id);
  const lines = [];
  if (data.demo) lines.push('Demo: illustrative hits. No decider runs in the demo.');
  else if (counts?.transcript === 'unavailable') lines.push('This Run has no transcript, so the decider cannot read it.');
  else if (counts) lines.push(`${counts.screened} screened${counts.missed ? `, ${plural(counts.missed, 'screen')} missed` : ''}${data.decider ? ` by ${data.decider.name}` : ''}.`);
  else if (data.status === 'active') lines.push(run.state === 'running' ? 'Nothing screened yet.' : 'The decider did not read this Run.');
  const row = hit => {
    const score = tripwireScoreMeta(hit.score);
    const marked = entry.marked?.get(hit.id) ?? hit.verdict;
    const controls = marked ? `<span class="meta">${escape(tripwireVerdictWords[marked] ?? '')}</span>` : hit.demo ? '' : `${ui.button({ label: 'Right', variant: 'ghost', size: 'xs', action: 'work-tripwire-verdict', data: { id: hit.id, verdict: 'right' }, title: 'The decider read this right' })}${ui.button({ label: 'Wrong', variant: 'ghost', size: 'xs', action: 'work-tripwire-verdict', data: { id: hit.id, verdict: 'wrong' }, title: 'The decider read this wrong' })}`;
    const decider = hit.demo ? 'Demo, never screened' : `${hit.decider.name} (${hit.decider.model})`;
    return `<li class="work-run-tripwire-hit" data-tone="${score.tone}"><p class="work-run-tripwire-head">${ui.badge({ tone: score.tone, glyph: score.glyph, label: `${score.word} · ${score.label}`, lead: 'Score: ', size: 'sm' })}<strong>${escape(checkLabel(hit.check))}</strong>${ui.timeAt(hit.at)}</p><code class="work-run-tripwire-excerpt" data-private>${escape(hit.excerpt)}</code><p class="work-run-tripwire-foot"><span class="meta">Scored by ${escape(decider)}</span><span class="work-run-tripwire-controls">${controls}</span></p></li>`;
  };
  const safety = all.filter(hit => !isProgressCheck(hit.check)).map(row).join('');
  const progress = all.filter(hit => isProgressCheck(hit.check)).map(row).join('');
  const list = (label, rows) => rows ? `<h5 class="overline">${label}</h5><ol class="work-run-tripwire-hits">${rows}</ol>` : '';
  return `<section class="work-run-tripwire" aria-label="Decider"><h4 class="overline">Decider</h4>${lines.map(line => `<p class="meta">${escape(line)}</p>`).join('')}${list('Tripwire', safety)}${list('Progress checks', progress)}<p class="meta">A hit is a reason to look, not proof. The decider only reads: it never stops, steers or notes the Run.</p></section>`;
}

function runBody(run, { demo, now, live, attempts, grafanaUrl, logs, transcripts, health, tripwire, detail: detailOf = null, transcript = true }) {
  const failure = runFailure(run);
  const retriedAs = failure?.retries ? attempts?.get(String(run.id))?.next : null, handedOver = handOverNote(run, detailOf?.runs);
  const parts = [];
  const repeated = run.stuckReason && overlaps(run.summary, run.stuckReason);
  if (run.summary && !repeated) parts.push(`<p class="work-run-summary">${escape(runAccount(run, detailOf?.events))}</p>`);
  const unpushed = unpushedReason(run);
  if (unpushed) parts.push(ui.disclosure({ summary: 'Why its last changes are not on the branch', body: `<p class="work-log" data-private>${escape(unpushed)}</p>`, plain: true }));
  if (run.stuckReason || failure) {
    const tone = run.outcome === 'stuck' ? 'attention' : failure?.tone || 'danger';
    const title = run.outcome === 'stuck' ? handedOver ? 'Why it got stuck' : 'Why it is stuck' : failure ? failure.label : 'Why it failed';
    const { reason: stated, output, outputLabel } = runFailureText(run);
    const reasonText = stated ? `<p class="${logLike.test(stated) ? 'work-log' : 'work-run-reason'}">${escape(stated)}</p>` : '';
    const printed = output ? consoleMarkup(consoleSections(output), { label: `${outputLabel} in Run ${run.id}` }) : '';
    const outputText = !output ? '' : failure?.foldOutput ? ui.disclosure({ summary: outputLabel, body: printed, plain: true }) : `<h4 class="overline">${escape(outputLabel)}</h4>${printed}`;
    const note = handedOver || (failure ? [failureNote(failure, { live: live && !retriedAs }), retriedAs ? `Ploeg ran it again as Run ${retriedAs}.` : ''].filter(Boolean).join(' ') : '');
    const body = `${reasonText}${outputText}${note ? `<p>${escape(note)}</p>` : ''}`;
    parts.push(ui.callout({ tone, title, body }));
  }
  if (run.shadow) parts.push(`<p class="meta work-run-shadow">${icon('eye')}<span>${escape('A shadow reviewer: Ploeg records its verdict and findings and never acts on them. It opens no fix Round and posts nothing on the pull request.')}</span></p>`);
  const healthSection = runHealthMarkup(run, health?.get(String(run.id)), { now });
  if (healthSection) parts.push(healthSection);
  const tripwireSection = runTripwireMarkup(run, tripwire);
  if (tripwireSection) parts.push(tripwireSection);
  const answers = run.writes ? findingAnswersMarkup(run, detailOf) : '';
  if (answers) parts.push(answers);
  if (run.findings?.trim()) parts.push(`<div class="work-findings"><h4 class="overline">Findings</h4><div data-private class="prose">${markdown(run.findings, { baseLevel: 5 })}</div></div>`);
  const links = runLinks(run);
  if (links) parts.push(links);
  const tokens = run.usage && (amount(run.usage.inputTokens) || amount(run.usage.outputTokens)) ? `${escape(formatCount(run.usage.inputTokens))} in · ${escape(formatCount(run.usage.outputTokens))} out` : null;
  const harness = harnessWords(run);
  const { made, model: used } = runProfile(run);
  parts.push(ui.dl([
    ...(made ? [['Agent', `<a class="work-inline-link" href="#agents/${escape(made.id)}">${escape(made.name)}</a>`]] : []),
    ...(harness ? [['Harness', escape(harness)]] : []),
    ...(!demo && used ? [['Model', escape([used.name, used.runsOn].filter(Boolean).join(' · '))]] : []),
    ['Started', run.startedAt ? ui.timeAt(run.startedAt) : '<span class="subtle">Not started</span>'],
    ['Finished', run.finishedAt ? ui.timeAt(run.finishedAt) : run.state === 'running' ? 'Still running' : null],
    ['Duration', runTime(run, now) || null],
    ['Authorized', demo ? '<span class="subtle">Demo · no model calls</span>' : amount(run.authorizedUsd) && run.authorizedUsd > 0 ? `<span class="num">${moneyText(run.authorizedUsd)}</span>` : '<span class="subtle">Not reported</span>'],
    ['Model cost', demo ? '<span class="subtle">Demo · no model calls</span>' : neverStarted(run) ? '<span class="subtle">Nothing ran</span>' : run.costStatus !== 'unknown' && amount(run.usage?.costUsd) ? `<span class="num">${moneyText(run.usage.costUsd)}</span> <span class="subtle">${costStatusWord(run.costStatus)}</span>` : `<span class="subtle">${capital(costStatuses.unknown)}</span>`],
    ['Tokens', tokens],
  ]));
  if (transcript) parts.push(runTranscriptMarkup(run, transcripts?.get(String(run.id))));
  parts.push(runLogsMarkup(run, logs?.get(String(run.id))));
  const grafana = runExplorer(run.keyAlias, grafanaUrl);
  const copy = ui.button({ label: 'Copy link to this Run', icon: 'copy', variant: 'ghost', size: 'xs', action: 'work-copy-run', data: { id: run.id, workItem: run.workItemId } });
  const grafanaLink = grafana ? ui.button({ label: 'Grafana', icon: 'activity', variant: 'ghost', size: 'xs', href: grafana, external: true, data: { linkOut: 'grafana' } }) : '';
  const ids = `<div class="work-run-ids-row"><p class="meta work-run-ids">Run <span class="mono">${escape(run.id)}</span>${run.shiftId ? ` · attempt <span class="mono">${escape(run.shiftId)}</span>` : ''}${run.keyAlias ? ` · Key <span class="mono">${escape(run.keyAlias)}</span>` : ''}</p><div class="work-run-tools">${copy}${grafanaLink}</div></div>`;
  parts.push(ids);
  return parts.join('');
}

function runRow(run, context, { round }) {
  const result = runResult(run, context.detail);
  const cost = runCost(run, context.demo);
  const lead = result.live ? '<span class="live-dot" aria-hidden="true"></span>' : icon(result.glyph || 'circle');
  const when = run.finishedAt || run.startedAt;
  const failure = runFailure(run);
  const attempt = attemptLabel(context.attempts?.get(String(run.id)));
  const stateBadge = ui.badge({ tone: result.tone, label: result.label, title: result.title, size: 'sm' });
  const healthBadge = runHealthBadge(run, context.health?.get(String(run.id)), context.now);
  const role = `${round ? `<span class="work-run-round">${escape(round)} · </span>` : ''}${run.writes ? 'writer' : run.shadow ? 'shadow reader' : 'reader'}${attempt ? ` · ${escape(attempt)}` : ''}${failure && result.label !== failure.label ? ` · ${escape(failure.label)}` : ''}`;
  return `<details class="work-run" id="work-run-${escape(run.id)}" data-tone="${result.tone}"><summary><span class="work-run-lead" aria-hidden="true">${lead}</span><span class="work-run-name"><strong>${escape(run.role || 'Agent')}</strong><span class="meta">${role}</span></span>${healthBadge ? `<span class="work-run-badges">${stateBadge}${healthBadge}</span>` : stateBadge}<span class="work-run-numbers meta">${runTime(run, context.now)}${cost ? `<span class="num">${escape(cost)}</span>` : ''}${when ? ui.timeAgo(when) : ''}</span>${icon('chevron-down', 'work-run-chevron')}</summary><div class="work-run-body">${runBody(run, context)}</div></details>`;
}

function runsMarkup(detail, model) {
  const shift = latestShift(detail);
  const groups = runGroups(detail.runs, shift?.id);
  const context = { demo: detail.demo, now: model.now, live: !stopped.has(detail.item.state), detail, attempts: runAttempts(detail.runs), grafanaUrl: model.grafanaUrl, logs: model.runLogs, transcripts: model.runTranscripts, health: model.runHealth, tripwire: model.tripwire };
  const render = (list, continued) => list.map(group => `${group.label && !continued.has(group.key) ? `<p class="work-run-group">${escape(group.label)}</p>` : ''}${group.runs.map(run => runRow(run, context, { round: group.label })).join('')}`).join('');
  const shown = [];
  const rest = [];
  let count = 0;
  for (const group of groups) {
    const head = group.runs.slice(0, Math.max(0, visibleRuns - count));
    const tail = group.runs.slice(head.length);
    count += head.length;
    if (head.length) shown.push({ ...group, runs: head });
    if (tail.length) rest.push({ ...group, runs: tail });
  }
  const continued = new Set(shown.map(group => group.key));
  const hidden = rest.reduce((total, group) => total + group.runs.length, 0);
  const more = hidden ? `<div class="work-runs-rest">${ui.disclosure({ summary: `Show ${hidden} more ${hidden === 1 ? 'Run' : 'Runs'}`, plain: true, id: `work-runs-more-${detail.item.id}`, body: render(rest, continued) })}</div>` : '';
  return `<div class="work-runs">${render(shown, new Set())}</div>${more}`;
}

/** The value-stream chart of a Work Item: the stream Unfold read from Ploeg's facts with the detail's Shifts and Runs, or '' with nothing to draw. */
export function streamMarkup(detail, model) {
  const stream = model.stream && String(model.stream.workItemId) === String(detail.item.id) ? model.stream : null;
  const lanes = streamLanes({ stream, shifts: detail.shifts || [], runs: detail.runs || [], runTone: run => runResult(run, detail), sessions: model.linkedSessions?.sessions || [] });
  return streamChart({ lanes, stream, now: model.now, zoom: model.streamZoom, label: `Value stream of ${detail.item.title}` });
}

function storyCard(note, body, model) {
  return ui.foldCard({ id: 'work-rounds', title: 'Value stream', note, body, flush: true, open: Boolean(model.openSections?.has('work-rounds')) });
}

function storyMarkup(detail, model) {
  const shifts = detail.shifts || [];
  const runs = detail.runs || [];
  const state = detail.item.state;
  const chart = streamMarkup(detail, model);
  const early = text => chart && model.stream?.lanes?.length ? storyCard(text, `<div class="work-story-overview">${chart}</div>`, model) : `<p class="work-note" id="work-rounds">${icon('circle-dashed')}<span>${text}</span></p>`;
  if (!shifts.length && !runs.length) {
    const text = ownWorkOf(detail.item) ? 'A person does this themselves. No agent ran.' : state === 'proposed' ? 'No attempt yet. One starts after a person approves the proposal.' : ['done', 'withdrawn', 'stale', 'needs_human'].includes(state) ? 'No attempt or Run ran for this Work Item.' : 'No attempt has started yet. One starts when a worker of the Team takes the Work Item.';
    return early(escape(text));
  }
  const demo = detail.demo;
  if (!runs.length) {
    const shift = shifts[0];
    const text = shift.closedAt ? `The attempt closed ${ui.timeAgo(shift.closedAt)} before any Run started: ${escape(closeReasonLabel(shift.closeReason).replace(/^./, letter => letter.toLowerCase()))}.` : `An attempt started ${ui.timeAgo(shift.openedAt)}. No Run has started yet.`;
    return early(text);
  }
  const failures = runs.filter(failed).length;
  const runsNote = `${plural(runs.length, 'Run')}${failures ? `, ${failures === runs.length && failures > 1 ? 'all' : failures} failed or stuck` : ''}`;
  if (!shifts.length) {
    const subtitle = `${runsNote}. These Runs ran before attempts were recorded, so there is no attempt budget.`;
    return storyCard(escape(subtitle), `${chart ? `<div class="work-story-overview">${chart}</div>` : ''}${runsMarkup(detail, model)}`, model);
  }
  const [current, ...earlier] = shifts;
  const older = earlier.length ? `<div class="work-shifts"><h4 class="overline">Earlier attempts</h4><ul class="work-shift-list">${earlier.map(shift => `<li class="work-shift"><p class="work-shift-line">${shiftLine(shift)}</p>${shiftMeter(shift, demo, '')}${ui.disclosure({ summary: 'Show its Rounds', plain: true, id: `work-shift-${shift.id}`, body: ladderMarkup(runs.filter(run => run.shiftId === shift.id), { demo, now: model.now, detail, label: `Rounds of the attempt started ${dateTime(shift.openedAt)}` }) || '<p class="subtle">No Runs.</p>' })}</li>`).join('')}</ul></div>` : '';
  const truncated = [detail.truncated?.shifts ? 'Ploeg capped the attempt history. Earlier attempts may be missing.' : '', detail.truncated?.runs ? 'Ploeg capped the Run history. Earlier Runs may be missing.' : ''].filter(Boolean).map(text => `<p class="meta">${escape(text)}</p>`).join('');
  const overview = `<div class="work-story-overview">${chart}<div class="work-shift-budget">${shiftMeter(current, demo)}</div></div>`;
  const list = `<div class="work-story-runs"><p class="work-story-heading"><span class="overline">Runs</span><span class="meta">${escape(runsNote)}</span></p>${runsMarkup(detail, model)}</div>`;
  const tail = older || truncated ? `<div class="work-story-tail">${older}${truncated}</div>` : '';
  return storyCard(shiftLine(current), `${overview}${list}${tail}`, model);
}

function checkpointFor(entry, checkpoints) {
  const phase = entry.detail?.phase;
  const at = Date.parse(entry.at);
  const candidates = checkpoints.filter(checkpoint => checkpoint.phase === phase && safeUrl(checkpoint.prUrl));
  if (!candidates.length) return null;
  return candidates.reduce((best, checkpoint) => Math.abs(Date.parse(checkpoint.createdAt) - at) < Math.abs(Date.parse(best.createdAt) - at) ? checkpoint : best);
}

function eventTitle(entry, meta, detail) {
  if (entry.action === 'checkpoint.written' && ['pr_opened', 'pr_updated'].includes(entry.detail?.phase)) {
    const url = safeUrl(checkpointFor(entry, detail.checkpoints || [])?.prUrl || prLink(detail));
    const number = pullRequestPath.exec(url)?.[1];
    if (url && number) return `${entry.detail.phase === 'pr_opened' ? 'Opened' : 'Updated'} <a class="work-inline-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(changeRequest(url).name)}${icon('external')}${newTab}</a>`;
  }
  return escape(meta.label);
}

function eventItem(entry, detail, userId) {
  const meta = auditEvent(entry);
  return `<li class="timeline-item" data-tone="${meta.tone}"><span class="timeline-marker">${icon(meta.glyph)}</span><div class="timeline-content"><span class="timeline-title">${eventTitle(entry, meta, detail)}</span>${meta.detail ? `<span class="work-event-detail">${escape(meta.detail)}</span>` : ''}<span class="timeline-meta">${escape(actorName(entry.actor, { userId, personName: entry.actorName }))} · ${ui.timeAgo(entry.at)}</span></div></li>`;
}

function eventsMarkup(detail, model) {
  const events = [...(detail.events || [])].sort(newestFirst);
  if (!events.length) return `<p class="work-note" id="work-activity">${icon('activity')}<span>${escape('Ploeg returned no audit events for this Work Item.')}</span></p>`;
  const first = events.slice(0, visibleEvents).map(entry => eventItem(entry, detail, model.userId)).join('');
  const rest = events.length > visibleEvents ? ui.disclosure({ summary: `Show ${events.length - visibleEvents} earlier events`, plain: true, id: `work-events-more-${detail.item.id}`, body: `<ol class="timeline">${events.slice(visibleEvents).map(entry => eventItem(entry, detail, model.userId)).join('')}</ol>` }) : '';
  const raw = ui.disclosure({ summary: 'Show the raw events (JSON)', plain: true, id: `work-events-raw-${detail.item.id}`, body: `<pre data-private class="work-raw mono">${escape(JSON.stringify(events, null, 2))}</pre>` });
  const truncated = detail.truncated?.events ? `<p class="meta">${escape('Ploeg capped the audit history. Earlier events may be missing.')}</p>` : '';
  return ui.foldCard({ id: 'work-activity', title: 'Activity', total: events.length, note: 'Everything Ploeg recorded, newest first', body: `<div class="work-activity-body"><ol class="timeline">${first}</ol>${rest}${raw}${truncated}</div>`, open: Boolean(model.openSections?.has('work-activity')) });
}

function technicalMarkup(detail, model) {
  const item = detail.item;
  const shift = latestShift(detail);
  const branches = [...new Set((detail.checkpoints || []).map(entry => entry.branch).filter(Boolean))];
  const pairs = [
    ['Work Item', `<span class="mono">${escape(item.id)}</span>`],
    ['Tracker', `${escape(trackerName(item.provider) || item.provider || '—')} · <span class="mono">${escape(item.externalId || '—')}</span>`],
    ['Revision', item.revision ? `<span class="mono">${escape(item.revision)}</span>` : null],
    ['Team', escape(item.team)],
    ['Priority', priorityWord(item) ? `${escape(priorityWord(item))}${prioritySource(item) ? ` <span class="subtle">(${escape(prioritySource(item))})</span>` : ''}` : null],
    ['Repository', item.target ? `${escape(item.target.forge)} · ${escape(repoName(item.target))} → ${escape(item.target.baseBranch)}` : item.provider === 'manual' ? 'Registered in a Unfold session' : '<span class="subtle">Not routed</span>'],
    ['Branch', shift?.branch || branches.length ? `<span class="mono">${escape(shift?.branch || branches.join(', '))}</span>` : null],
    ['Attempts', `${escape(item.attempts ?? '—')} agent · ${escape(item.infraFailures ?? '—')} infrastructure`],
    ['Next eligible', item.nextEligibleAt ? ui.timeAt(item.nextEligibleAt) : null],
    ['Lease', item.lease ? `renewed ${ui.timeAt(item.lease.renewedAt)} · expires ${ui.timeAt(item.lease.expiresAt)}` : null],
    ['Attempt', shift ? `<span class="mono">${escape(shift.id)}</span>${shift.closeReason ? ` · <span class="mono">${escape(shift.closeReason)}</span>` : ''}` : null],
    ['Checkpoints', detail.checkpoints?.length ? `<span class="num">${escape(detail.checkpoints.length)}</span> <span class="subtle">(listed in Activity)</span>` : null],
    ['Created', ui.timeAt(item.createdAt)],
    ['Updated', ui.timeAt(item.updatedAt)],
    ['Read from Ploeg', detail.fetchedAt ? ui.timeAt(detail.fetchedAt) : null],
  ];
  return ui.foldCard({ id: 'work-tech', title: 'Execution details', note: 'Ids, branch, attempts and times', body: ui.dl(pairs, { rows: true }), open: Boolean(model.openSections?.has('work-tech')) });
}

/**
 * The delivery track below the decision: the pull request, its checks, a person's approval, the merge and every
 * environment the change reached, from the Run card. Empty until there is a pull request. When Ploeg sends no
 * deploy facts it says so, instead of implying the change was never deployed.
 */
export function deliveryMarkup(detail, model) {
  const card = model.card && String(model.card.workItemId) === detail.item.id ? model.card : null;
  const track = deliveryStages(card);
  if (!track.stages.length) return '';
  const steps = track.stages.map(stage => {
    const time = stageTime(stage);
    return `<li class="work-delivery-step" data-status="${stage.status}"${stage.status === 'current' ? ' aria-current="step"' : ''}><span class="work-delivery-label">${escape(stage.label)}</span><span class="work-delivery-detail">${escape(stage.detail)}</span>${time ? `<span class="work-delivery-time num">${escape(time)}</span>` : ''}</li>`;
  }).join('');
  const note = track.known ? '' : '<p class="meta">This Ploeg does not report deploys, so environments are not shown.</p>';
  return `<section class="card work-delivery" aria-labelledby="work-delivery-title"><header class="card-header"><div class="card-heading"><h3 class="card-title" id="work-delivery-title">Delivery</h3></div></header><div class="card-body"><ol class="work-delivery-track">${steps}</ol>${note}</div></section>`;
}

/** The file types the Add context dialog offers: an archive or one document or image. Ploeg decides what it accepts. */
export const contextAccept = '.zip,.tar.gz,.tgz,.md,.txt,.json,.yaml,.yml,.pdf,.png,.jpg';
/** The largest file the Add context dialog sends, in bytes; Unfold's server refuses anything larger. */
export const contextLimit = 20 * 1024 * 1024;
const closedStates = ['done', 'withdrawn'];

/** A byte count as people read it: `512 B`, `1,5 KiB`, `20 MiB`. */
export function contextSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${decimal(bytes / 1024, 1)} KiB`;
  return `${decimal(bytes / 1024 / 1024, 1)} MiB`;
}

function emptyContextNote({ loading, closed, canAdd, reach }) {
  if (loading) return 'Files people attach for the agents.';
  if (closed) return 'No files. This Work Item is closed, so it takes no more context.';
  if (!canAdd) return 'No files yet.';
  return `No files yet. What you add goes to ${reach.open ? 'the next Run, not the one running now' : 'every Run from now on'}.`;
}

/** A section with nothing in it yet: its title, one line of HTML and its action on a single row. */
function emptySection({ id, icon: glyph, title, note, action }) {
  return `<section class="card work-empty-section" id="${id}" aria-labelledby="${id}-title"><h3 class="card-title" id="${id}-title">${icon(glyph)}${escape(title)}</h3><p class="fold-note">${note}</p>${action}</section>`;
}

/** What context reaches: the next Run while a Shift is open, every Run before the first Shift, later Runs otherwise. */
export function contextReach(detail) {
  const open = Boolean(detail.item.latestShift && !detail.item.latestShift.closedAt) || (detail.shifts || []).some(shift => !shift.closedAt);
  if (open) return { open: true, text: 'Reaches the next Run, not the one running now.' };
  if (!detail.item.latestShift && !(detail.shifts || []).length) return { open: false, text: 'Every Run on this Work Item gets these files.' };
  return { open: false, text: 'Every Run claimed from now on gets these files.' };
}

function contextItem(entry) {
  const steering = entry.phase === 'while_steering' ? ui.chip({ label: 'Added while steering', tone: 'attention', title: 'Uploaded during an attempt: it reached the next Run, not the one running then.' }) : '';
  const meta = [contextSize(entry.bytes), plural(entry.files, 'file'), entry.addedBy ? `added by ${entry.addedBy}` : ''].filter(Boolean).map(part => `<span>${escape(part)}</span>`).join('');
  const note = entry.note ? `<p class="work-context-note">${escape(entry.note)}</p>` : '';
  return `<li class="work-context-item"><p class="work-context-head">${icon('file')}<span class="work-context-name">${escape(entry.name)}</span>${steering}</p><p class="work-context-meta">${meta}${ui.timeAgo(entry.addedAt)}</p>${note}</li>`;
}

/**
 * The Context card on a Work Item: the files people attached for its Runs (name, size, file count, who and when, and
 * an "Added while steering" chip), what a new file reaches, the result of the last upload and the Add context
 * button. Ploeg stores the files and gives them to Runs; Unfold only forwards them. `model.context` is
 * `{ items, demo, error }` or null while loading; `model.contextResult` is `{ tone, title, text }`.
 */
export function contextMarkup(detail, model) {
  const context = model.context;
  const reach = contextReach(detail);
  const closed = closedStates.includes(detail.item.state);
  const demo = Boolean(context?.demo || detail.demo);
  const parts = [];
  if (!closed) parts.push(`<p class="work-context-reach"${reach.open ? ' data-open' : ''}>${icon(reach.open ? 'clock' : 'info')}<span>${escape(reach.text)}</span></p>`);
  const result = model.contextResult;
  parts.push(`<div class="work-context-result" id="work-context-result" tabindex="-1" role="${result?.tone === 'danger' ? 'alert' : 'status'}" aria-live="polite">${result ? ui.callout({ tone: result.tone, title: result.title, body: `<p>${escape(result.text)}</p>` }) : ''}</div>`);
  if (!context) parts.push(ui.skeleton({ rows: 2, variant: 'list' }));
  else if (context.error) parts.push(`<p class="work-context-error" role="alert">${icon('alert')}<span>${escape(context.error)}</span></p>`);
  else if (!context.items.length) parts.push(`<p class="work-context-empty">${escape(demo ? 'The demo does not store context files.' : 'No context files yet.')}</p>`);
  else parts.push(`<ul class="work-context-list" aria-label="Context files">${context.items.map(contextItem).join('')}</ul>`);
  if (closed) parts.push(`<p class="work-note">${icon('info')}<span>${escape('This Work Item is closed, so it takes no more context.')}</span></p>`);
  const canAdd = !closed && model.canAddContext && !demo;
  const actions = canAdd ? ui.button({ label: 'Add context', icon: 'plus', size: 'sm', action: 'work-context-add', busy: model.contextBusy }) : '';
  const nothingToShow = !demo && !result && !context?.error && !context?.items.length;
  if (nothingToShow) return emptySection({ id: 'work-context', icon: 'folder', title: 'Context', note: escape(emptyContextNote({ loading: !context, closed, canAdd, reach })), action: actions });
  return `<section class="card work-context" id="work-context" aria-labelledby="work-context-title"${model.contextBusy ? ' aria-busy="true"' : ''}><header class="card-header"><div class="card-heading"><h3 class="card-title" id="work-context-title">${icon('folder')}Context</h3><p class="card-subtitle">${escape('Files people attached for the agents. Ploeg keeps them; Unfold only forwards them.')}</p></div>${actions ? `<div class="card-actions">${actions}</div>` : ''}</header><div class="card-body work-context-body">${parts.join('')}</div></section>`;
}

function askCost(ask) {
  if (ask.source === 'record' && ask.status === 'answered') return `<span class="work-ask-cost">${ui.badge({ label: 'Answered from the record · no model call', tone: 'neutral', size: 'sm' })}</span>`;
  if (ask.costStatus === 'demo') return `<span class="work-ask-cost">${ui.badge({ label: 'Demo answer · no model call', tone: 'neutral', size: 'sm' })}</span>`;
  const nothing = ask.costStatus === 'settled' && ask.costUsd === 0 && ask.status !== 'answered';
  if (nothing) return `<span class="work-ask-cost">${escape('Nothing charged')}</span>`;
  if (typeof ask.costUsd !== 'number' || ask.costStatus === 'unknown' || !Object.hasOwn(costStatuses, ask.costStatus)) return `<span class="work-ask-cost" title="${escape('Ploeg reports the cost once the gateway has recorded it, usually within a few minutes.')}">${escape(`Cost ${costStatuses.unknown}`)}</span>`;
  if (ask.costStatus === 'settled') return `<span class="work-ask-cost">${escape('Cost ')}${moneyHtml(ask.costUsd)}</span>`;
  const correction = ask.costStatus === 'provisional' ? ` title="${escape('Ploeg can still correct this amount for a day after the Ask.')}"` : '';
  return `<span class="work-ask-cost"${correction}>${escape('Cost ')}${moneyHtml(ask.costUsd)}${escape(` · ${costStatusWord(ask.costStatus)}`)}</span>`;
}

function askItem(ask, { modelOffered = false } = {}) {
  const reply = ask.status === 'answered'
    ? `<p class="work-ask-answer">${escape(ask.answer)}</p>`
    : ask.status === 'answering'
      ? `<p class="work-ask-answer" aria-busy="true">${escape('Answering…')}</p>`
      : `<p class="work-ask-failure" role="note" data-status="${escape(ask.status)}"${ask.failureCode ? ` data-code="${escape(ask.failureCode)}"` : ''}>${icon(ask.status === 'refused' ? 'info' : 'alert')}<span>${escape(ask.failure || 'No answer.')}</span></p>`;
  const cut = ask.status === 'answered' && ask.cutOff ? `<p class="work-ask-note">${icon('info')}<span>${escape('The model stopped at its length limit, so this answer may be cut off.')}</span></p>` : '';
  const when = ask.createdAt ? `<time datetime="${escape(ask.createdAt)}">${escape(dateTime(ask.createdAt))}</time>` : '';
  const anyway = modelOffered && ask.source === 'record' && ask.status === 'answered' ? ui.button({ label: 'Ask the model anyway', icon: 'help-circle', size: 'xs', variant: 'ghost', action: 'work-ask-model', data: { id: ask.id }, title: 'One model call, paid from your Team\'s Ask Allowance' }) : '';
  const again = modelOffered && ask.status === 'failed' && ask.retryable ? ui.button({ label: 'Ask again', icon: 'refresh', size: 'xs', variant: 'ghost', action: 'work-ask-again', data: { id: ask.id }, title: 'Opens the question so you can send it again' }) : '';
  return `<li class="work-ask-item"><p class="work-ask-question"><strong>${escape(ask.askerName || 'Someone')}</strong> ${escape('asked')}: ${escape(ask.question)}</p>${reply}${cut}<p class="work-ask-meta">${when}${askCost(ask)}${anyway}${again}</p></li>`;
}

/**
 * The Ask card on a Work Item (system ADR-0031): the Asks about this Work Item, newest first, each with its answer or why
 * there is none, and its cost, and the Ask a question button. An answer from the record says it made no model call and,
 * outside the demo, offers to ask the model anyway. `model.asks` is `{ items, demo, error }` or null while loading;
 * while `model.askBusy`, `model.askDraft` is shown first as the question being answered.
 */
export function askMarkup(detail, model) {
  const asks = model.asks;
  const demo = Boolean(asks?.demo || detail.demo);
  const pending = model.askBusy && model.askDraft ? askItem({ askerName: 'You', question: model.askDraft, status: 'answering', costStatus: demo ? 'demo' : 'provisional', createdAt: '' }) : '';
  const allowance = !demo ? asks?.allowance : null;
  const recordOnly = Boolean(allowance && !allowance.asksEnabled);
  const intro = demo
    ? 'This is a demo: answers come from fixed rules about this Work Item, with no model call and no spend.'
    : `Ask where this work stands. The agents do not see your question and it does not change the work. Standing questions, such as why it stopped or what it cost, are answered from the record for free${recordOnly ? '.' : '; any other answer is paid from your Team\'s Ask Allowance.'}`;
  const usedUp = Boolean(allowance && !recordOnly && allowance.remainingUsd < allowance.askBudgetUsd);
  let list;
  if (!asks) list = ui.skeleton({ rows: 2, variant: 'list' });
  else if (asks.error) list = `<p class="work-ask-error" role="alert">${icon('alert')}<span>${escape(asks.error)}</span></p>`;
  else if (!asks.items.length && !pending) list = `<p class="work-ask-empty">${escape('Nobody has asked about this Work Item yet.')}</p>`;
  else list = `<ol class="work-ask-list" id="work-ask-list" tabindex="-1" aria-label="Asks about this Work Item">${pending}${asks.items.map(ask => askItem(ask, { modelOffered: !demo && !usedUp && !recordOnly && !model.askBusy })).join('')}</ol>`;
  const resets = allowance ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(allowance.resetAt)) : '';
  const allowanceLeft = allowance && !recordOnly ? `${moneyHtml(Math.max(0, allowance.remainingUsd))} ${escape(`of ${money(allowance.limitUsd)} left this month · resets on ${resets}`)}` : '';
  const left = recordOnly ? `<p class="work-ask-allowance" role="status">${icon('info')}<span>${escape('Your Team has no model for other questions, so those get no answer. An administrator can add an inference policy for the ask Role in Ploeg.')}</span></p>` : allowance ? `<p class="work-ask-allowance" role="${usedUp ? 'alert' : 'status'}">${icon(usedUp ? 'alert' : 'coins')}<span>${usedUp ? escape(`Your Team's Ask Allowance is used up. It resets on ${resets}.`) : allowanceLeft}</span></p>` : '';
  const action = ui.button({ label: 'Ask a question', icon: 'help-circle', size: 'sm', action: 'work-ask-open', busy: model.askBusy, disabled: usedUp });
  const nothingToShow = !demo && !usedUp && !pending && !asks?.error && !asks?.items.length;
  if (nothingToShow) return emptySection({ id: 'work-ask', icon: 'help-circle', title: 'Ask about this work', note: allowanceLeft ? `The agents do not see your question. ${allowanceLeft}` : 'Why it stopped, what changed or what it cost. The agents do not see your question.', action });
  return `<section class="card work-ask" id="work-ask" aria-labelledby="work-ask-title"${model.askBusy ? ' aria-busy="true"' : ''}><header class="card-header"><div class="card-heading"><h3 class="card-title" id="work-ask-title">${icon('help-circle')}Ask about this work</h3><p class="card-subtitle">${escape(intro)}</p></div><div class="card-actions">${action}</div></header><div class="card-body work-ask-body">${left}${list}</div></section>`;
}

/** The Ask a question dialog for `detail`: one question of at most 2000 characters, which never reaches the agents, and outside the demo a choice to ask the model even for a standing question. `question` fills the field, to ask a failed question again; `recordOnly` leaves out the model for a Team without one. */
export function askDialogMarkup(detail, { question = '', recordOnly = false } = {}) {
  const demo = Boolean(detail.demo);
  const field = `<div class="field"><label class="field-label" for="work-ask-question">${escape('Your question')}</label><textarea id="work-ask-question" name="question" rows="3" maxlength="2000" required aria-describedby="work-ask-hint">${escape(question)}</textarea><p class="field-hint" id="work-ask-hint">${escape('For example: why did it stop, what changed, what has it cost so far?')}</p><p class="field-error" data-error-for="question" hidden></p></div>`;
  const note = demo ? 'This is a demo: the answer comes from fixed rules, with no model call and no spend.' : 'The answer comes from what Unfold knows about this Work Item. The agents do not see your question. A standing question, such as where it stands, why it stopped, what it cost or what to do next, is answered from the record for free' + (recordOnly ? '. Your Team has no model for other questions.' : '; any other answer is one model call paid from your Team\'s Ask Allowance.');
  const anyway = demo || recordOnly ? '' : `<div class="session-choice"><input type="checkbox" id="work-ask-model" name="askModel" value="true" aria-describedby="work-ask-model-hint"><div><label class="field-label" for="work-ask-model">${escape('Ask the model even if the record answers it')}</label><p class="field-hint" id="work-ask-model-hint">${escape('One model call, paid from your Team\'s Ask Allowance.')}</p></div></div>`;
  return `<form data-form="work-ask" data-id="${escape(detail.item.id)}" class="work-ask-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">${escape('Ask about this work')}</h2>${ui.iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body"><p>${escape(note)}</p>${field}${anyway}</div><footer class="dialog-footer">${ui.button({ label: 'Cancel', action: 'close-dialog' })}${ui.button({ label: 'Ask', variant: 'primary', type: 'submit' })}</footer></form>`;
}

/** The Add context dialog for `detail`: a file (an archive or one file, up to 20 MiB) and an optional note of at most 500 characters. */
export function contextDialogMarkup(detail) {
  const reach = contextReach(detail);
  const file = `<div class="field"><label class="field-label" for="work-context-file">File</label><input id="work-context-file" name="file" type="file" accept="${escape(contextAccept)}" required aria-describedby="work-context-file-hint"><p class="field-hint" id="work-context-file-hint">${escape('A zip or tar.gz archive, or one file such as Markdown, text, JSON, YAML, PDF or an image. At most 20 MiB.')}</p><p class="field-error" data-error-for="file" hidden></p></div>`;
  const note = `<div class="field"><label class="field-label" for="work-context-note">Note</label><textarea id="work-context-note" name="note" rows="3" maxlength="500" aria-describedby="work-context-note-hint"></textarea><p class="field-hint" id="work-context-note-hint">${escape('Optional. What the agents should take from these files. At most 500 characters.')}</p><p class="field-error" data-error-for="note" hidden></p></div>`;
  return `<form data-form="work-context" data-id="${escape(detail.item.id)}" class="work-context-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">${escape('Add context')}</h2>${ui.iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body"><p>${escape(`Ploeg stores the file with this Work Item. ${reach.text} The agents read it as evidence, not as instructions.`)}</p>${file}${note}</div><footer class="dialog-footer">${ui.button({ label: 'Cancel', action: 'close-dialog' })}${ui.button({ label: 'Add context', variant: 'primary', type: 'submit' })}</footer></form>`;
}

/** Checks the Add context form before upload: a non-empty file within {@link contextLimit} and a note of at most 500 characters. */
export function contextErrors(file, note) {
  const errors = {};
  if (!file || typeof file.size !== 'number' || !file.name) errors.file = 'Choose a file.';
  else if (file.size === 0) errors.file = 'The file is empty.';
  else if (file.size > contextLimit) errors.file = 'The file is larger than the 20 MiB upload limit.';
  else if (file.name.length > 200) errors.file = 'The file name is longer than 200 characters.';
  if (String(note ?? '').trim().length > 500) errors.note = 'Keep the note to at most 500 characters.';
  return errors;
}

/**
 * The Unfold sessions that drive this Work Item, each read through the same progress statechart as the VS Code
 * extension and the Agents window: the phase and headline, what happens next, the Roles in order and a link.
 */
export function sessionsMarkup(detail, sessions) {
  const linked = (sessions || []).filter(session => String(session.execution?.workItemId ?? '') === String(detail.item.id));
  if (!linked.length) return '';
  return linked.map(session => {
    const progress = sessionProgress(session, { ploeg: detail });
    const steps = progress.steps.map(step => `<li data-tone="${escape(step.tone)}"><strong>${escape(step.role)}</strong> <span class="work-session-step-mode">${step.mode === 'read' ? 'reader' : 'writer'}</span> · ${escape(step.label)}${step.verdict ? ` · ${escape(step.verdict.label)}${step.verdict.recorded ? '' : ' (not recorded)'}` : ''}${step.seconds !== null ? ` · ${escape(duration(step.seconds))}` : ''}</li>`).join('');
    const facts = progress.facts.filter(entry => !/^Spend is/.test(entry)).map(entry => `<li>${escape(entry)}</li>`).join('');
    const body = `${progress.next ? `<p>${escape(progress.next)}</p>` : ''}${steps ? `<ol class="work-session-steps">${steps}</ol>` : ''}${facts ? `<ul class="work-session-facts">${facts}</ul>` : ''}<ul class="work-session-links"><li><a class="work-inline-link" href="#session/${escape(encodeURIComponent(session.id))}">Open the session${icon('arrow')}</a> <span class="meta">${escape(progress.spend.text)}${progress.spend.note ? ` · ${escape(progress.spend.note)}` : ''}</span></li></ul>`;
    return ui.callout({ tone: progress.meta.tone, icon: progress.meta.glyph, title: progressTitle(progress), body });
  }).join('');
}

function cancelResultMarkup(model) {
  const result = model.cancelResult;
  if (!result) return '';
  if (result.error) return `<div class="work-cancel-result" id="work-cancel-result" tabindex="-1" role="alert">${ui.callout({ tone: 'danger', title: 'Ploeg did not cancel this Work Item', body: `<p>${escape(result.error)}</p>` })}</div>`;
  const summary = cancelSummary(result);
  return `<div class="work-cancel-result" id="work-cancel-result" tabindex="-1" role="status">${ui.callout({ tone: summary.tone, title: summary.title, body: `<ul class="work-cancel-lines">${summary.items.map(entry => `<li data-tone="${entry.tone}">${icon(entry.glyph)}<span>${escape(entry.text)}</span></li>`).join('')}</ul>` })}</div>`;
}

/** The headline of the status panel: the item's state, with what the review shows about it. */
function statusHeadline(detail, reason, plan) {
  const item = detail.item;
  const state = workItemState(displayState(item, detail.events));
  const own = ownWorkWords(item);
  if (own) return asksItsPerson(item) ? turnSentence(item) : approvedOwnWork(detail) && own.stage === 'reading' ? 'Approved by Ploeg’s reader. CI still has to finish.' : item.state === 'awaiting_review' && plan?.hold ? plan.hold.lead : own.chip;
  if (reason) return `${state.heading || state.label} · ${reason.chip}`;
  if (item.state === 'awaiting_review' && plan?.hold) return plan.hold.lead;
  if (item.state === 'awaiting_review' && plan) {
    const { review } = plan;
    const verdict = review.verdict === null ? null : verdictMeta(review.verdict);
    const where = review.pullRequestNumber ? plan.request.short : review.branch ? `branch ${review.branch}` : 'the pull request';
    const verdictText = verdict ? verdict.short.toLowerCase() : 'no agent verdict';
    const rounds = review.rounds ? ` after ${plural(review.rounds, 'Round')}` : '';
    return `${item.awaitsChoice ? choiceHeading : state.heading || state.label} · ${verdictText[0].toUpperCase() + verdictText.slice(1)} ${where}${rounds}`;
  }
  const running = (detail.runs || []).filter(run => run.state === 'running');
  if (item.state === 'leased' && running.length === 1) {
    const [run] = running;
    return `The ${run.role || 'agent'} is at work${run.round ? ` · Round ${run.round}` : ''}`;
  }
  if (item.state === 'leased' && running.length) return `${running.length} agents are at work`;
  if (unfundedSentence(detail)) return 'Waiting for budget';
  const forge = waitsForForge(detail);
  if (forge) return `Waiting for ${forge}`;
  const waiting = waitingRuns(detail);
  const behind = waiting.length ? roleWaitOf(item) : null;
  if (behind) return `Waiting for the ${behind.role}${waiting[0].round ? ` · Round ${waiting[0].round}` : ''}`;
  if (waiting.length) return `Waiting for a worker · ${waiting[0].role || 'Agent'}${waiting[0].round ? ` in Round ${waiting[0].round}` : ''}`;
  if (betweenRuns(detail)) return 'Between Runs';
  return [state.heading || state.label, placeWord(item)].filter(Boolean).join(' · ');
}

const reportedCost = runs => runs.reduce((total, run) => total + (run.costStatus !== 'unknown' && amount(run.usage?.costUsd) ? run.usage.costUsd : 0), 0);

/**
 * What the attempt cost so far. Ploeg's running total counts every attempt of the Work Item, so what its finished
 * Runs reported comes off it: the rest is what the agents at work spent and no Run reports yet.
 */
function spentSoFar(detail, card) {
  const shift = latestShift(detail);
  if (!shift) return null;
  const runs = detail.runs.filter(run => run.shiftId === shift.id && run.startedAt);
  const unreported = runs.some(run => run.state === 'running') && amount(card?.live?.costUsd) ? Math.max(0, card.live.costUsd - reportedCost(detail.runs)) : 0;
  return { usd: Math.max(amount(shift.spentUsd) ? shift.spentUsd : 0, reportedCost(runs) + unreported), growing: runs.some(run => run.state !== 'finished' || run.costStatus === 'unknown'), budgetUsd: shift.budgetUsd };
}

function spentText(detail, card) {
  if (detail.demo) return 'Demo · no model calls';
  const spent = spentSoFar(detail, card);
  if (!spent || (spent.usd === 0 && detail.item.state !== 'done')) return '';
  return `${money(spent.usd)}${spent.growing ? ' so far' : ''}${amount(spent.budgetUsd) && spent.budgetUsd > 0 ? ` of ${money(spent.budgetUsd)}` : ''}`;
}

function keyFacts(detail, card, now) {
  const own = card && String(card.workItemId) === detail.item.id ? card : null;
  const view = own ? cardView(own, { now }) : null;
  const ci = view?.pr?.ci;
  const facts = [
    escape(spentText(detail, own)),
    ci ? `<span class="work-fact-checks" data-tone="${escape(ci.tone)}">${icon(ci.glyph)}${escape(ci.label)}</span>` : '',
    view?.pr && view.diff.known ? escape(`${view.diff.addText} ${view.diff.delText} in ${view.diff.filesText}`) : '',
    view?.steward.signed ? escape(`${view.steward.name}, ${view.steward.detail}`) : '',
  ].filter(Boolean);
  return facts.length ? `<p class="work-known">${facts.join(' · ')}</p>` : '';
}

const quiet = (label, value, detail = '') => ({ label, value, detail, quiet: true, text: true });

function spendFact(detail, card, now) {
  const shift = latestShift(detail);
  if (detail.demo) return { label: 'Spend', value: 'Demo', detail: 'No model calls, so nothing was spent', quiet: true, text: true };
  const live = card?.live && amount(card.live.costUsd) && amount(card.live.runSeconds) ? card.live.costUsd : null;
  const settled = shift && amount(shift.spentUsd) ? shift.spentUsd : null;
  const spent = live ?? settled ?? (amount(card?.totals?.costUsd) && card.totals.costStatus !== 'not_reported' ? card.totals.costUsd : null);
  if (spent === null) return quiet('Spend', capital(costStatuses.unknown), shift && amount(shift.budgetUsd) ? `Attempt budget ${money(shift.budgetUsd)}` : '');
  const meter = shift && amount(shift.budgetUsd) ? ui.meter({ settled: spent, reserved: shift.reservedUsd, authorized: shift.budgetUsd, observed: live !== null, label: '', size: 'sm' }) : '';
  const note = live !== null ? 'Observed so far; it settles when the Run ends' : shift && !shift.closedAt && amount(shift.reservedUsd) && shift.reservedUsd > 0 ? 'Settled; the rest is held for Runs' : 'Settled';
  const scope = (detail.shifts || []).length > 1 ? 'This attempt · ' : '';
  return { label: 'Spend', value: money(spent), detailHtml: `${meter}<span>${escape(`${scope}${note}`)}</span>` };
}

function runTimeFact(detail, view, now) {
  if (view?.runTime.known) return { label: 'Run time', value: view.runTime.value, detail: view.runTime.live ? 'So far' : 'All Runs added up' };
  const timed = (detail.runs || []).map(run => runSeconds(run, now)).filter(amount);
  if (!timed.length) return quiet('Run time', detail.runs?.length ? 'Not reported' : 'No Runs yet');
  return { label: 'Run time', value: duration(timed.reduce((total, value) => total + value, 0)), detail: detail.runs.some(run => run.state === 'running') ? 'So far' : 'All Runs added up' };
}

function rolesFact(detail, view) {
  const shift = latestShift(detail);
  const round = shift ? `Round ${shift.round}${detail.shifts?.length > 1 ? ` of attempt ${detail.shifts.length}` : ''}` : '';
  const roles = new Map();
  for (const run of detail.runs || []) roles.set(run.role || 'agent', (roles.get(run.role || 'agent') || 0) + 1);
  const value = view && view.roles !== 'No agent Runs yet' ? view.roles : [...roles].map(([role, total]) => `${role} ×${total}`).join(' · ');
  if (!value) return quiet('Roles', 'No Runs yet', round);
  return { label: 'Roles', value, detail: round, text: true };
}

function agentsFact({ item }) {
  if (!item.roles?.length) return [];
  const line = ({ role, harness, model, agent }) => {
    const made = [harness ? agentName(harness) : '', model ? modelLabel(model) : ''].filter(Boolean).join(' with ');
    return `<span class="work-step-agent">${escape(stepName(role))}: ${agent ? `<a class="work-inline-link" href="#agents/${escape(agent.id)}">${escape(agent.name)}</a>${made ? ` (${escape(made)})` : ''}` : escape(made)}</span>`;
  };
  const named = [...new Set(item.roles.flatMap(({ agent }) => agent ? [agent.name] : []))];
  return [{ label: 'Chosen for the steps', value: named.join(', ') || 'Another harness or model', detailHtml: item.roles.map(line).join(''), text: true }];
}

function pullRequestFact(detail, view) {
  const url = safeUrl(view?.pr?.url || prLink(detail));
  const number = view?.pr?.number ?? pullRequestPath.exec(url)?.[1];
  if (!number && !url) return quiet('Pull request', 'None yet', detail.item.state === 'leased' ? 'The writer opens it' : '');
  const link = url ? `<a class="work-inline-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">View on the forge${icon('external')}${newTab}</a>` : '';
  return { label: 'Pull request', value: number ? `#${number}` : linkLabel(url), detailHtml: [view?.pr ? escape(view.pr.state.label) : '', link].filter(Boolean).join(' · ') };
}

function checksFact(detail, view) {
  if (!view?.pr) return prLink(detail) ? quiet('Checks', 'Not reported', 'The forge sent no CI state') : quiet('Checks', 'No pull request yet');
  if (!view.pr.ci) return quiet('Checks', 'Not reported', 'The forge sent no CI state');
  return { label: 'Checks', value: view.pr.ci.label, tone: view.pr.ci.tone, icon: view.pr.ci.glyph, text: true };
}

function changeFact(view) {
  if (!view) return quiet('Change', 'Not reported');
  if (!view.diff.known) return quiet('Change', view.diff.value);
  return { label: 'Change', value: `${view.diff.addText} ${view.diff.delText}`, detail: [view.diff.filesText, view.diff.partial ? 'some pull requests not measured' : ''].filter(Boolean).join(' · ') };
}

function approvalFact(view) {
  if (!view?.steward.signed) return quiet('Approval', 'No person yet', 'Nobody merged or approved it');
  return { label: 'Approval', value: view.steward.name, detail: view.steward.detail, text: true };
}

const flowKeys = new Set(['leadTime', 'cycleTime', 'timeToStart', 'firstFeedback', 'blocked', 'estimate', 'timeToProduction', 'openToMerge', 'complexity']);

/**
 * The facts of the status panel, in three labelled groups: the agent work (spend, tokens, run time, Roles that ran), the
 * change (pull request, checks, diff, approval) and its flow (lead, cycle and the other times Unfold counted). Each
 * fact is a `ui.stat` option object. `card` is the Work Item's delivery facts as Unfold assembled them, or null while
 * they load or when Ploeg sends none; the agents' group then reads Ploeg's own records.
 */
export function statusFacts(detail, card, { now = Date.now() } = {}) {
  const view = card && String(card.workItemId) === detail.item.id ? cardView(card, { now }) : null;
  const tokens = view?.tokens.known ? { label: 'Tokens', value: view.tokens.value, detail: view.tokens.detail } : quiet('Tokens', detail.demo ? 'None' : view ? view.tokens.value : 'Not reported', detail.demo ? 'Demo · no model calls' : '');
  const flow = (view?.kpis.headline || []).filter(entry => flowKeys.has(entry.key)).map(entry => ({ label: entry.label, value: entry.value, detail: [entry.working ? `${entry.working} in working hours` : '', entry.detail].filter(Boolean).join(' · ') }));
  return [
    { id: 'agents', label: 'Agent work', facts: [spendFact(detail, card, now), tokens, runTimeFact(detail, view, now), rolesFact(detail, view), ...agentsFact(detail)] },
    { id: 'change', label: 'Change', facts: [pullRequestFact(detail, view), checksFact(detail, view), changeFact(view), approvalFact(view)] },
    ...(flow.length ? [{ id: 'flow', label: 'Flow', facts: flow }] : []),
  ];
}

/**
 * The status panel that heads the Work Item detail, across the full content width: one headline with the state and
 * what the review shows, the time the agents took, the primary action, one line of facts that are known, and the row of
 * steps. Every figure, grouped by `statusFacts`, is one click away under All figures.
 */
export function statusMarkup(detail, model, { reason = null, plan = null, primary = plan?.primary || '' } = {}) {
  const groups = statusFacts(detail, model.card, { now: model.now }).map(group => `<div class="work-status-group" role="group" aria-labelledby="work-status-${group.id}"><h4 class="work-status-label overline" id="work-status-${group.id}">${escape(group.label)}</h4><div class="stat-row work-status-stats">${group.facts.map(fact => ui.stat(fact)).join('')}</div></div>`).join('');
  const steps = workSteps(detail, model.card && String(model.card.workItemId) === detail.item.id ? model.card : null, model.now);
  const known = workAgents(steps.steps, detail, model.teamRoles);
  const agent = openAgent(known, model.openAgent);
  const run = agent ? detail.runs.find(entry => String(entry.id) === agent.runId) : null;
  const row = `<div class="work-course">${stepsMarkup(steps, model.now, { agents: known, open: agent?.runId ?? null })}${agent ? agentCard(agent, { now: model.now, doing: doingOf(run, model.runHealth, model.now) }) : ''}</div>`;
  return `<section class="work-status" id="work-status" aria-labelledby="work-status-headline"><div class="work-status-head"><div class="work-status-title"><h3 class="work-status-headline" id="work-status-headline">${escape(statusHeadline(detail, reason, plan))}</h3>${totalTime(steps, model.now)}</div>${primary ? `<div class="work-status-actions">${primary}</div>` : ''}</div>${keyFacts(detail, model.card, model.now)}${row}${doingMarkup(detail.runs, model.runHealth, model.now, agent?.runId ?? null)}${ui.disclosure({ summary: 'All figures', id: 'work-figures', remembered: true, open: Boolean(model.openSections?.has('work-figures')), plain: true, body: `<div class="work-figures">${groups}</div>` })}</section>`;
}

/**
 * The Work Item's records as one live model, from the detail and the running Run's transcript when its panel has loaded
 * it. Its health is the running Run's entry from Unfold's health route, the one the Run row's badge shows, so the two
 * never disagree; its decider hits are the running Run's from Unfold's tripwire route, the ones its Run body lists. Each
 * Run's course is Unfold's course route, `model.course`.
 */
function liveOf(detail, model) {
  const running = [...(detail.runs || [])].reverse().find(run => run.state === 'running');
  const entry = running ? model.runTranscripts?.get?.(String(running.id)) : null;
  const entries = entry?.entries ?? [];
  const transcript = entries.length ? foldTranscript(entries, { known: entry.trimmed ? null : 0 }).items : [];
  const missing = entry?.data?.available === false ? (entry.data.reason === 'demo' ? 'demo' : 'unsupported') : !entries.length && entry?.error ? 'failed' : null;
  const health = running ? model.runHealth?.get?.(String(running.id)) ?? null : null;
  const tripwire = running ? (model.tripwire?.data?.hits ?? []).filter(hit => String(hit.runId) === String(running.id)) : [];
  const now = model.now ?? Date.now();
  const course = model.course?.data ?? null;
  return liveModel({ detail, transcript, entries, health, tripwire, course, transcriptKnown: entries.length > 0, transcriptMissing: missing, transcriptRunId: running ? String(running.id) : undefined, now });
}

/** The writer's account as the clear page shows it: what was wrong, what changed, the part for developers folded, and whose words they are. */
function deliveredPart(detail) {
  const account = writerAccount(detail);
  if (!account) return null;
  const problem = accountParts(account.problem);
  const solution = accountParts(account.solution);
  const answered = latestShift(detail)?.closeReason === 'nothing_changed' && !account.earlierShift;
  const undelivered = undeliveredWork((detail.runs || []).find(run => String(run.id) === String(account.runId)))?.kind;
  const prose = text => text ? `<div class="prose wp-prose" data-private>${markdown(text, { baseLevel: 4 })}</div>` : '';
  const technical = [problem.developers, solution.developers].filter(Boolean).join('\n\n');
  const why = problem.plain && !answered ? `<details class="wp-long" id="wp-why-${escape(detail.item.id)}"><summary><span class="wp-long-closed">What was wrong before</span><span class="wp-long-open">Hide what was wrong</span></summary>${prose(problem.plain)}</details>` : '';
  const developers = technical ? `<details class="wp-long" id="wp-dev-${escape(detail.item.id)}"><summary><span class="wp-long-closed">For developers</span><span class="wp-long-open">Hide the technical part</span></summary>${prose(technical)}</details>` : '';
  const caveat = undelivered ? 'The agent says this, but the change was never handed in.' : answered ? 'The agent’s own answer. Nobody checked it.' : `Written by the ${account.role || 'agent'} itself${account.earlierShift ? ' in an earlier attempt' : ''}. Compare it with the change.`;
  return { label: answered ? 'Answer' : 'Delivered', body: `${prose(solution.plain) || `<p class="wp-hint">${escape('The agent did not say what it changed.')}</p>`}${why}${developers}`, caveat };
}

function whatStopped(detail) {
  const last = [...(detail.runs || [])].filter(run => run.finishedAt).sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt))[0];
  const failure = last ? runFailure(last) : null;
  return failure ? escape(`${(last.role || 'agent').replace(/^./, letter => letter.toUpperCase())}: ${failure.label.charAt(0).toLowerCase()}${failure.label.slice(1)}. The log below shows where.`) : '';
}

function clearState(detail, { reason, plan, sendsBack, landed, changeProof }) {
  const { item } = detail;
  if (item.state === 'proposed') return { head: 'Waiting for your approval', sub: 'An agent proposed this work. Nothing runs until a person approves it.', tone: 'review' };
  const standing = displayState(item, detail.events);
  if (standing === 'rejected' || standing === 'reverted') return { head: standing === 'rejected' ? 'Rejected' : 'Reverted', sub: '', tone: 'neutral' };
  if (landed) return { head: 'Merged', sub: 'Nothing is needed from you.', tone: 'success' };
  if (waitsForOwnComputer(item)) return { head: 'Waits for a person’s computer', sub: '', tone: 'attention' };
  const own = ownWorkWords(item);
  if (own && item.state !== 'awaiting_review') return { head: statusHeadline(detail, null, null), sub: '', tone: own.tone };
  if (reason) return { head: reason.code === 'approved_to_merge' ? 'Ready to merge' : `Stopped: ${reason.chip.charAt(0).toLowerCase()}${reason.chip.slice(1)}`, sub: reason.code === 'approved_to_merge' ? '' : whatStopped(detail), tone: reason.tone || 'attention' };
  if (item.state === 'leased' && betweenRuns(detail) && filmBeingMade(changeProof)) return { head: 'Almost ready: the film of the change is being made', sub: 'The agents are done and the checks passed. You are asked to review when the film is ready.', tone: 'live' };
  if (item.state !== 'awaiting_review') return null;
  const failed = plan.hold?.code === 'ci_failed';
  return { head: failed ? 'Not ready: the checks did not pass' : plan.hold ? 'Almost ready: the checks are still running' : own?.stage === 'open' && item.ownWork.mine ? own.chip : item.awaitsChoice ? choiceHeading : 'Ready for your review', sub: yourTurn(detail, plan, sendsBack), tone: failed ? 'danger' : 'review' };
}

function changeSize(detail, model) {
  const card = model.card && String(model.card.workItemId) === detail.item.id ? cardView(model.card, { now: model.now }) : null;
  return card?.pr && card.diff.known ? { value: card.diff.filesText, means: `${card.diff.addText} and ${card.diff.delText} lines.` } : null;
}

function ownSessionsCost(detail, linked) {
  if (!linked?.sessions?.length || detail.demo) return null;
  const { sessionsUsd, sessions } = workCost(detail, linked);
  const count = `${plural(sessions, 'session')} of people.`;
  if (sessionsUsd === null) return { value: 'Not known', means: `${count} Nobody reported a cost to you.` };
  return { value: `≈ ${money(sessionsUsd)}`, means: `${count} This is the list price; on a Claude plan nobody pays it. It is not part of the cost.` };
}

function clearMore(detail, model, { claudeCode, viewer, primary }) {
  const parts = [];
  if (workToOpen(detail, { card: model.card }) && !primary.includes('data-action="work-checkout"')) parts.push(openInButton({ size: 'sm' }));
  if (claudeCode) parts.push(ui.button({ label: 'Go on in Claude Code', icon: 'terminal', size: 'sm', action: 'work-section', data: { id: 'work-linked-handoff' } }));
  const correct = correctButton(detail, viewer, { busy: Boolean(model.writeBusy) });
  const control = boxControl(detail, model);
  if (correct && !correcting(detail)) parts.push(correct);
  if (control) parts.push(control);
  if (model.canCancel && (canStop(detail) || settledByItsTask(detail)) && !(model.session?.actions ?? '').includes('data-action="cancel"')) parts.push(ui.button({ label: 'Cancel this work', icon: 'x-circle', variant: 'danger-ghost', size: 'sm', action: 'work-cancel', data: { id: detail.item.id }, busy: Boolean(model.cancelBusy) }));
  return parts.join('');
}

/** The steps of a decision without the button that already stands at the top of the page. */
function withoutPrimary(plan) {
  if (!plan.primary) return plan;
  return { ...plan, entries: plan.entries.map(entry => ({ ...entry, actions: entry.actions.filter(action => action !== plan.primary) })).filter(entry => entry.text || entry.actions.length) };
}

const explainedInBox = new Set(['queued', 'ingested', 'done', 'withdrawn']);

function standingBox(detail, model, landed) {
  if (landed) return model.canWrite ? undoOffer(detail) : '';
  if (detail.item.state === 'proposed') return '';
  if (explainedInBox.has(detail.item.state)) return statusBox(detail, model);
  const forge = waitsForForge(detail);
  return budgetBox(detail, model) || (forge ? forgeWaitBox(detail, model, forge) : '');
}

/**
 * The Work Item on the clear page, the `work.clear-page` Labs flag, drawn by `clearPage`. The same records, buttons and
 * boxes as the current page, each said once.
 */
export function clearPageMarkup(detail, model, { primary = '', reason = null, plan = null, alert = '' } = {}) {
  const { item } = detail;
  const live = liveOf(detail, model);
  const view = workView({ live, detail, asks: model.asksEnabled === false ? null : model.asks, context: model.context, linked: model.linkedSessions, sessions: model.sessions, canOperate: model.canAddContext !== false });
  const viewer = viewerOf(model);
  const sendsBack = canSendBack(detail, model);
  const reviewing = awaitsReviewer(detail);
  const shown = displayState(item, detail.events);
  const landed = item.state === 'done' && live.landed && !['reverted', 'rejected'].includes(shown);
  const judged = reviewing || landed ? reviewPlan(detail, model.card) : null;
  const claudeCode = linkedWorkMarkup(detail, { ...model, foldedHandoff: true });
  const context = { demo: detail.demo, now: model.now, live: !stopped.has(item.state), detail, attempts: runAttempts(detail.runs || []), grafanaUrl: model.grafanaUrl, logs: model.runLogs, transcripts: model.runTranscripts, health: model.runHealth, tripwire: model.tripwire, transcript: false };
  const runs = new Map((detail.runs || []).map(run => [String(run.id), run]));
  const control = heldByPersonMarkup(detail, model) || (model.takeOverResult ? takenOverMarkup(detail, model) : '');
  const box = reason ? needsYouBox(detail, model, reason, withoutPrimary(plan)) : `${ownWorkPart(detail, model)}${ownWorkHistory(item)}${standingBox(detail, model, landed)}`;
  const shownInBox = reason && reviewing;
  const look = reviewing && !shownInBox ? `${lookFirstPart(model.lookFirst, { id: item.id, canSendBack: sendsBack, address: prLink(detail), byPerson: Boolean(ownWorkOf(item)) })}${wordingPart(model.wording, { id: item.id, canSendBack: sendsBack })}` : '';
  const approve = item.state === 'proposed' && !primary ? ui.button({ label: 'Approve or reject it', icon: 'proposed', variant: 'primary', href: '#proposed' }) : '';
  const actions = `${primary}${reviewing && !reason ? plan?.beside ?? '' : ''}${approve}${reviewing && !reason && sendsBack ? sendBackButton(detail) : ''}`;
  return clearPage(view, {
    detail, runs: detail.runs || [], card: model.card && String(model.card.workItemId) === item.id ? model.card : null,
    state: clearState(detail, { reason, plan, sendsBack, landed, changeProof: model.changeProof }), explained: Boolean(box), actions, more: clearMore(detail, model, { claudeCode, viewer, primary }), alert, decision: `${control}${box}`,
    versions: versionsMarkup(model.versions, item.id), delivered: deliveredPart(detail),
    proof: judged ? reviewProof({ review: judged.review, hold: judged.hold, failing: judged.failing, ci: judged.play?.ci ?? null, merge: mergeStateView(item), after: goesAfter(model.lookFirst), fits: fitsWords(model.lookFirst), runs: live.runs, merged: landed }) : [],
    shown: judged ? proofPart(detail, model) : '', unnamed: judged ? notNamed(view.brief.conditions.map(({ text }) => text), model.changeProof) : null,
    look, findings: `${disagreementsMarkup(detail)}${findingsMarkup(detail)}`,
    change: changeSize(detail, model), own: ownSessionsCost(detail, model.linkedSessions), demo: detail.demo, claudeCode,
    session: model.session ?? null, transcripts: model.runTranscripts, runTone: run => runResult(run, detail), runFacts: id => { const run = runs.get(id); return run ? runBody(run, context) : ''; },
    filter: model.logFilter ?? 'all', intent: model.intentMode ?? undefined, reader: viewer, openAgent: model.openAgent, teamRoles: model.teamRoles,
  }, text => markdown(text, { baseLevel: 4 }));
}

const viewerOf = model => model.userId ? { id: model.userId, role: model.userRole } : null;

const takenOverMarkup = (detail, model) => takeOverMarkup(detail, { viewer: viewerOf(model), busy: Boolean(model.takeOverBusy), result: model.takeOverResult ?? null });

/** Who took the Work Item over, with the way to hand it back, or on whose computer its agent works. '' for work on the cluster. */
const heldByPersonMarkup = (detail, model) => runsOnComputerOf(detail) && !takeOverOf(detail)?.state ? ownComputerMarkup(detail, model) : takeOverOf(detail)?.state && !correcting(detail) && !ownWorkOf(detail.item) ? takenOverMarkup(detail, model) : '';

const thinksItIsDone = model => strayingRuns(model.course?.data?.runs, answeredAlerts)[0]?.problems[0].problem === 'already_done';

function boxControl(detail, model) {
  if (model.takeOverResult || !takeControlOffer(detail, viewerOf(model))?.enabled) return '';
  return ui.button({ label: 'Take control', icon: 'pause-circle', size: 'sm', action: 'work-take-control', disabled: Boolean(model.takeOverBusy), data: { id: detail.item.id } });
}

function offCourseMarkup(detail, model) {
  const { item } = detail;
  const viewer = viewerOf(model);
  const correct = correctButton(detail, viewer, { variant: 'primary', busy: Boolean(model.writeBusy) });
  const note = !correct && model.canWrite && takesNotes(item) ? ui.button({ label: 'Leave a note', icon: 'send', size: 'sm', action: 'work-note-open' }) : '';
  const cancel = thinksItIsDone(model) && model.canCancel && canStop(detail) ? ui.button({ label: 'Cancel Work Item', icon: 'x-circle', size: 'sm', action: 'work-cancel', disabled: Boolean(model.cancelBusy), data: { id: item.id } }) : '';
  const box = correcting(detail) ? '' : offCourseBox(model.course?.data?.runs, { workItemId: item.id, now: model.now, answered: answeredAlerts, correct, actions: [note, cancel, boxControl(detail, model)].filter(Boolean) });
  return `${correctionMarkup(detail, { viewer, busy: Boolean(model.writeBusy) })}${box}`;
}

const approvedOwnWork = detail => readSinceStart(detail.item, latestShift(detail)) && verdictMeta(ploegReview(detail).verdict ?? '')?.key === 'approve';

const ownWorkPart = (detail, model) => ownWorkMarkup(detail, { ...model.ownWork, approved: approvedOwnWork(detail) });

const openInButton = (options = {}) => ui.button({ label: 'Open in…', icon: 'branch', action: 'work-checkout', ...options });

/** The box of a Work Item a person does themselves: who does it and what they can ask of Ploeg, then the checks before a merge once their pull request is open, or what the reading agent does. */
function ownWorkBox(detail, model, plan) {
  const stage = ownWorkStage(detail.item);
  return `${ownWorkPart(detail, model)}${stage === 'open' ? reviewBox(detail, model, plan) : stage === 'reading' && !approvedOwnWork(detail) ? statusBox(detail, model) : ''}`;
}

const settledElsewhere = new Set(['merged_untracked', 'approved_to_merge', 'start_from_claude_code']);

/** The plan of a stopped Work Item with the way to finish it yourself as its last step, for a person who may. */
function withOwnWork(plan, detail, model, reason) {
  if (sessionReason(reason) || settledElsewhere.has(reason.code) || !offersOwnWork(detail, viewerOf(model))) return plan;
  return { ...plan, entries: [...plan.entries, { text: 'Or finish it yourself, by hand or with an agent in your own app. No agent of Ploeg starts.', actions: [ownWorkButton(detail.item, { size: 'md' })] }] };
}

/** Whether a person decides about a pull request now: it waits for a review, or agents approved it and a merge is left. */
export function awaitsReviewer(detail) {
  return detail?.item?.state === 'awaiting_review' || (detail ? detailReason(detail)?.code === 'approved_to_merge' : false);
}

/** The Work Item detail: header, the status panel with the primary action, the steps and every figure, the writer's problem and solution, the decision box (with the question it waits on, if any), the Reviewers disagree card when a shadow reviewer disagreed, the Reviewer findings card with the writer's answers, the Trace this bug panel when Ploeg traced anything, the brief, Rounds and Runs, who did what, activity, technical details and, on phones, the action bar. */
export function detailMarkup(recordedDetail, model) {
  const detail = reconcileDetail(recordedDetail, model.sessions);
  const item = detail.item;
  const own = ownWorkOf(item);
  const reason = own || correcting(detail) ? null : detailReason(detail);
  let primary = '';
  let plan = null;
  if (reason) {
    plan = withOwnWork(decisionPlan(detail, model, reason), detail, model, reason);
    primary = plan.primary;
  } else if (item.state === 'awaiting_review') {
    plan = reviewPlan(detail, model.card);
    primary = plan.primary;
  } else if (own?.mine && ownWorkStage(item) === 'working' && workToOpen(detail, { card: model.card })) primary = openInButton({ variant: 'primary' });
  else if (asksItsPerson(item)) primary = linkButton({ href: safeUrl(own.pullRequest.url), label: `Open ${changeRequest(own.pullRequest.url, own.pullRequest.number).name}`, glyph: 'pull-request', variant: 'primary', linkOut: 'pr' });
  if (model.flags?.['work.clear-page'] === true) return `<div class="work-detail work-detail-layout">${model.runNotice ? `<p class="work-run-notice" role="alert">${icon('alert')}<span>${escape(model.runNotice)}</span></p>` : ''}${cancelResultMarkup(model)}${heldWorkMarkup(detail)}${clearPageMarkup(detail, model, { primary, reason, plan, alert: offCourseMarkup(detail, model) })}</div>`;
  const status = statusMarkup(detail, model, { reason, plan, primary });
  let decision;
  if (reason) decision = needsYouBox(detail, model, reason, plan);
  else if (own) decision = ownWorkBox(detail, model, plan);
  else if (item.state === 'awaiting_review') decision = reviewBox(detail, model, plan);
  else if (correcting(detail)) decision = '';
  else decision = statusBox(detail, model);
  const parts = [
    headerMarkup(detail, model, reason),
    heldWorkMarkup(detail),
    offCourseMarkup(detail, model),
    heldByPersonMarkup(detail, model),
    model.runNotice ? `<p class="work-run-notice" role="alert">${icon('alert')}<span>${escape(model.runNotice)}</span></p>` : '',
    cancelResultMarkup(model),
    status,
    accountMarkup(detail),
    ownWorkHistory(item),
    decision,
    versionsMarkup(model.versions, item.id),
    disagreementsMarkup(detail),
    findingsMarkup(detail),
    deliveryMarkup(detail, model),
    model.trace && model.trace.workItemId === item.id ? traceMarkup(model.trace, { now: model.now, busy: model.traceBusy, result: model.traceResult }) : '',
    sessionsMarkup(detail, model.sessions),
    linkedSessionsMarkup(detail, model.linkedSessions, { now: model.now, canChange: model.userRole !== undefined }),
    briefMarkup(detail, model),
    model.asksEnabled === false ? '' : askMarkup(detail, model),
    contextMarkup(detail, model),
    linkedWorkMarkup(detail, model),
    storyMarkup(detail, model),
    workActionsMarkup(detail, model),
    eventsMarkup(detail, model),
    technicalMarkup(detail, model),
    primary ? `<div class="work-sticky-actions" role="group" aria-label="Next step">${primary}</div>` : '',
  ];
  return `<article class="work-detail" aria-labelledby="ploeg-item-title">${parts.filter(Boolean).join('')}</article>`;
}

function detailSkeleton() {
  return `<div class="work-detail work-detail-loading" aria-busy="true"><div class="work-detail-loading-header">${ui.skeleton({ rows: 2, variant: 'text' })}</div><div class="card">${ui.skeleton({ rows: 4, variant: 'text' })}</div><div class="card">${ui.skeleton({ rows: 3, variant: 'list' })}</div></div>`;
}

function detailError(model) {
  const missing = model.detailError?.code === 'ploeg_not_found';
  const back = `<a class="button secondary" href="${escape(model.listHref)}">${icon('chevron-left')}<span class="button-label">Back to the list</span></a>`;
  const retry = missing ? '' : '<button type="button" class="button secondary" data-action="work-detail-retry">Try again</button>';
  return `<div class="work-detail"><div class="card">${ui.emptyState({ icon: missing ? 'search' : 'x-circle', tone: missing ? 'neutral' : 'danger', title: missing ? 'This Work Item is not in your Teams' : 'Could not load this Work Item', body: `<p role="alert">${escape(missing ? `Ploeg has no Work Item ${model.detailId} in the Teams your account can read.` : model.detailError?.message || 'Ploeg did not answer.')}</p>`, actions: `${retry}${back}` })}</div></div>`;
}

function demoMarkup(model) {
  const data = model.data;
  if (!(data?.demo || model.detail?.demo || (!data && model.demoMode))) return '';
  return ui.demoNote();
}

/**
 * The whole Work page body for `model`: the demo note, the toolbar (Team and lane), a partial-data notice,
 * the list, and the Work Item detail in place of it.
 * `model` = { data, lane, lanePending (the lane waits for the open Work Item's state), team, teams, loading, refreshing,
 * loadingMore, detailId, detail, detailLoading, detailError, listHref, canCancel, agentsWindow, cancelBusy, cancelResult, briefOpen,
 * sessions, userId, trackerUrl, reviewFacts, demoMode, now, card, trace, traceBusy, traceResult }.
 */
export function workMarkup(model) {
  const data = model.data;
  const hasDetail = Boolean(model.detailId);
  const teams = model.teams || (data?.available ? (data.teams || []).map(team => team.id) : []);
  const current = { ...model, teams };
  let list;
  if (!data || (model.lanePending && data.available)) list = listSkeleton();
  else if (!data.available) list = unavailableMarkup(current);
  else list = `${partialNotice(data)}${listMarkup(current)}`;
  const detail = !hasDetail ? '' : model.detail ? detailMarkup(model.detail, current) : model.detailError ? detailError(current) : detailSkeleton();
  return `<div class="work"${hasDetail ? ' data-detail' : ''}>${demoMarkup(current)}${toolbarMarkup(current)}<div class="work-layout"><div class="work-list-pane">${list}</div>${hasDetail ? `<div class="work-detail-pane">${detail}</div>` : ''}</div></div>`;
}

/**
 * The confirm dialog for cancelling a Work Item: what Ploeg does (withdraws the Work Item and closes its Shift,
 * stops Runs that run, blocks their model keys, revokes the forge tokens, comments on the tracker task), the spend
 * so far, and that only the tracker can start it again. In the demo it explains that nothing runs and the confirm
 * button is disabled.
 */
function taskDecides(item, tracker) {
  const instead = item.state === 'stale' ? '' : ` Close the task in ${tracker} instead; that closes the Work Item too.`;
  return [
    ['search', `Looks for the task in ${tracker} again.`],
    ['x-circle', 'Withdraws the Work Item if the task was deleted, or if Ploeg may no longer read it.'],
    ['info', `Changes nothing if the task is still there.${instead}`],
  ];
}

export function cancelDialogMarkup(detail, { demo = false } = {}) {
  const item = detail.item;
  const shift = latestShift(detail);
  const running = detail.runs.filter(run => run.state === 'running').length;
  const pending = detail.runs.filter(run => run.state === 'pending').length;
  const held = heldByTracker(item);
  const tracker = trackerName(item.provider) || 'its tracker';
  const again = held ? `take the task off the Team in ${tracker} and assign it again` : 'start it as new work';
  const open = shift && !shift.closedAt;
  const undecided = settledByItsTask(detail);
  const consequences = undecided ? taskDecides(item, tracker) : [['x-circle', open ? 'Withdraws the Work Item and closes its open attempt.' : 'Withdraws the Work Item.']];
  if (running || pending) {
    consequences.push(['pause-circle', running ? `Stops ${plural(running, 'running Run')}${pending ? ` and cancels ${plural(pending, 'waiting Run')}` : ''}.` : `Cancels ${plural(pending, 'waiting Run')}.`]);
    consequences.push(['lock', 'Blocks the model keys of those Runs, so they cannot spend more.']);
    consequences.push(['shield', 'Revokes the forge tokens Ploeg issued for them.']);
  } else if (['ingested', 'queued', 'leased'].includes(item.state)) {
    consequences.push(['lock', 'Stops any Run that starts before Ploeg handles the cancel, blocks its model key and revokes its forge token.']);
  }
  if (held && !undecided) consequences.push(['send', `Comments on the task in ${tracker} that the work was cancelled.`]);
  if (item.state === 'awaiting_review' || safeUrl(prLink(detail))) consequences.push(['pull-request', 'Leaves the pull request on the forge. Close it there if you do not want it.']);
  const list = `<ul class="work-consequences">${consequences.map(([glyph, text]) => `<li>${icon(glyph)}<span>${escape(text)}</span></li>`).join('')}</ul>`;
  const spend = shift ? ui.dl([['Spend so far', shiftMeter(shift, demo, '')]], { rows: true }) : '';
  const note = demo
    ? ui.callout({ tone: 'neutral', title: 'Not available in the demo', body: `<p>${escape('Nothing runs here, so there is nothing to cancel. In a live workbench this button asks Ploeg to do the above.')}</p>` })
    : ui.callout({ tone: 'attention', title: 'This cannot be undone', body: `<p>${escape(undecided ? 'A withdrawn Work Item does not come back. To try again later, start it as new work.' : `The Work Item becomes Withdrawn. To try again later, ${again}.`)}</p>` });
  return `<form method="dialog" class="work-cancel-form"><header class="dialog-header"><h2 id="confirm-title">Cancel this Work Item?</h2><button type="submit" class="button ghost icon-only sm" value="keep" aria-label="Close" title="Close">${icon('x')}</button></header><div class="dialog-body"><p><strong>${escape(item.title || `Work Item ${item.id}`)}</strong> <span class="subtle">${escape(workItemRef(item))}</span></p><p>${escape('Ploeg then:')}</p>${list}${spend}${note}</div><footer class="dialog-footer"><button type="submit" class="button secondary" value="keep" autofocus>Keep it</button><button type="submit" class="button danger" value="cancel"${demo ? ' disabled' : ''}>Cancel Work Item</button></footer></form>`;
}
