import { sessionProgress } from '../../public/core/progress.js';
import { blockerNames, blockersOf } from '../../public/core/blockers.js';
import { ownWorkOf } from '../../public/core/own-work.js';
import { listReason, type Reason } from '../../public/core/reasons.js';
import { costStatusWord } from '../../public/core/states.js';
import type { PloegCostStatus, PloegDetail, PloegRun, PloegState } from '../ploeg.ts';
import type { RunCard } from '../cards/assemble.ts';
import type { Event, Session } from '../types.ts';

/** How sure a brief's spend figure is: settled by Ploeg, still provisional, not reported, or a demo with no spend. */
export type BriefSpendStatus = PloegCostStatus | 'demo';

/** One Run as a brief shows it: what it did in words, never its prompt, tools, findings or failure detail. */
export type BriefRun = { role: string; round: number; state: PloegRun['state']; outcome: string | null; verdict: string | null; summary: string; problem: string; solution: string; startedAt: string | null; finishedAt: string | null };

/** One Role of the session that drives a Work Item, as the progress statechart labels it: never its summary or transcript. */
export type BriefStep = { role: string; mode: 'write' | 'read'; label: string; verdict: string | null; verdictRecorded: boolean };

/**
 * What the progress statechart (`public/core/progress.js`) says about the session that drives a Work Item, cut down to
 * the parts that are fixed vocabulary or Role names. A failure message, a blocker, a review note and tool activity are
 * left out, because they can carry internals. Every surface reads the same statechart, so an answer built from this
 * says what the UI says.
 */
export type BriefProgress = {
  phase: string;
  label: string;
  headline: string;
  next: string;
  stop: string | null;
  working: { role: string; round: number | null } | null;
  steps: BriefStep[];
  spend: { status: 'settled' | 'observed' | 'demo' | 'unknown'; text: string; note: string };
  actions: string[];
  pullRequest: number | null;
};

/** The session that drives a Work Item and its durable events, for the brief's progress. `viewer` hides mutating actions. */
export type BriefSession = { session: Session; events: Event[]; now: number; viewer: boolean };

/** The Client-safe projection of a Work Item that an Ask answers from (system ADR-0031). Built from an allow-list of fields, so a fact Ploeg adds later stays out until someone adds it here. */
export type WorkItemBrief = {
  workItemId: string;
  title: string;
  objective: string;
  state: PloegState;
  stateText: string;
  stoppedBecause: string | null;
  /**
   * What the Work Item page tells a person who may act: the next step for a stopped Work Item and the tasks a queued one
   * waits for. It names internal systems and other people's work, so only an internal asker gets it and `briefText` leaves it out.
   */
  internal: { nextStep: string | null; waitsFor: string };
  pullRequest: { number: number | null; status: 'open' | 'conflicted' | 'merged' | 'closed' | 'finished' | 'left' } | null;
  previews: { environment: string; since: string | null }[];
  runs: BriefRun[];
  spend: { status: BriefSpendStatus; deliveryUsd: number | null };
  progress: BriefProgress | null;
  updatedAt: string;
  truncated: boolean;
  demo: boolean;
};

const stateText: Record<PloegState, string> = {
  ingested: 'received, not queued yet',
  queued: 'in the queue, waiting to start',
  leased: 'being worked on now',
  awaiting_review: 'finished by the agents and waiting for a person to review the pull request',
  needs_human: 'stopped and waiting for a person',
  proposed: 'proposed and waiting for approval before any work starts',
  done: 'done',
  withdrawn: 'withdrawn; no more work will happen on it',
  stale: 'stopped, and Ploeg does not try again by itself',
};

const reasonText: Record<string, string> = {
  pool_exhausted: 'it used up its budget',
  budget_exhausted: 'its budget could not pay for the next round',
  budget_held: 'its budget is held for work whose cost is not settled yet',
  start_from_claude_code: 'its next run waits for a person to start it from their own Claude Code',
  run_on_own_computer: 'its next step waits until the person it acts for starts it on their own computer',
  person_question: 'an agent asked a question that only a person can answer',
  start_question: 'Ploeg asked a question about the task before starting it',
  start_too_big: 'Ploeg found the task too big for one pull request before starting it',
  run_stuck: 'an agent could not finish without a person',
  pull_request_closed: 'its pull request was closed without merging',
  approved_to_merge: 'the agents are done and a person has to merge the pull request',
  merged_untracked: 'its pull request was merged and its tracker item is still open',
  checks_not_passed: 'the checks did not pass on the pull request',
  ci_not_finished: 'the checks on the pull request did not finish in time',
  ci_not_passed: 'the checks did not pass on the pull request',
  taken_over: 'a person took it over',
  plan_removed: 'the plan of its team was removed',
  stale_infrastructure: 'the systems it runs on kept failing',
  stale_attempts: 'the agents failed on every attempt',
  operator_interrupted: 'the session working on it was interrupted',
  operator_expired: 'the session working on it lost contact',
  operator_paused: 'a person paused the session working on it',
  operator_waiting_input: 'the session working on it waits for an answer',
  plan_exhausted: 'every planned round of work ran without a change being approved',
  nothing_changed: 'the agent writing the change found nothing to change',
  review_failed: 'no agent could review it: the reviewer kept failing',
  credential_leak: 'a run leaked one of its credentials',
  shared_budget_spent: 'a model budget it shares with other work is spent',
  fix_round_cap_reached: 'its fix rounds ran out',
  budget_exhausted_before_fix_round: 'its budget ran out before another fix round',
  writing_run_failed_repeatedly: 'the agent writing the change kept failing',
  writing_run_killed_repeatedly: 'the cluster kept stopping the agent writing the change',
  operator_cancelled: 'the session working on it was cancelled',
  operator_failed: 'the session working on it failed',
  operator_admission_expired: 'the session meant to work on it never started',
  operator_adopted: 'a person took it over',
  withdrawn_by_operator: 'a person withdrew it',
  withdrawn_closed: 'its tracker item was closed',
  withdrawn_session_ended: 'the session that ran it ended',
  withdrawn_unassigned: 'it was unassigned in the tracker',
};

const answerable = new Set(['needs_human', 'stale']);

/** Whether the pull request the brief names is still open on the forge, when the card recorded it. */
function forgeState(item: PloegDetail['item'], card: RunCard | undefined): 'open' | 'merged' | 'closed' | null {
  const state = card?.plays?.find(play => play.number === item.pullRequest?.number)?.state;
  return state === 'open' || state === 'merged' || state === 'closed' ? state : null;
}

function pullRequestStatus(item: PloegDetail['item'], state: ReturnType<typeof forgeState>): NonNullable<WorkItemBrief['pullRequest']>['status'] {
  if (state === 'merged' || state === 'closed') return state;
  if (item.state === 'done') return 'finished';
  if (item.state === 'withdrawn') return 'left';
  return item.pullRequest?.mergeState === 'conflicted' ? 'conflicted' : 'open';
}

function nextStep(reason: Reason): string {
  if (reason.code === 'person_question') return 'Answer the question on the Work Item page. The agents then continue with your answer.';
  if (reason.code === 'pull_request_closed') return 'Leave it if you no longer want the change. To try again, assign the task to the Team again in its tracker.';
  return reason.action;
}

const limits = { objective: 4000, runText: 600, runs: 12, previews: 5 };
const code = /^[a-z][a-z0-9_-]{0,39}$/;
const askRole = 'ask';

function clip(value: unknown, max: number): [string, boolean] {
  const text = typeof value === 'string' ? value.replace(/\0/g, '').trim() : '';
  return text.length > max ? [`${text.slice(0, max - 1)}…`, true] : [text, false];
}

function word(value: unknown): string | null {
  return typeof value === 'string' && code.test(value) ? value : null;
}

function spendOf(detail: PloegDetail, card: RunCard | undefined, runs: PloegRun[]): WorkItemBrief['spend'] {
  if (detail.demo || card?.demo) return { status: 'demo', deliveryUsd: null };
  if (card) {
    const { costStatus, usageComplete, costUsd } = card.totals;
    if (costStatus === 'not_reported' || typeof costUsd !== 'number') return { status: 'unknown', deliveryUsd: null };
    return { status: costStatus === 'observed' && usageComplete === true ? 'settled' : 'provisional', deliveryUsd: costUsd };
  }
  const costed = runs.filter(run => run.costStatus !== 'unknown' && typeof run.usage?.costUsd === 'number');
  if (!costed.length) return { status: 'unknown', deliveryUsd: null };
  const total = costed.reduce((sum, run) => sum + (run.usage?.costUsd ?? 0), 0);
  const status = costed.length < runs.length || costed.some(run => run.costStatus === 'observed') ? 'observed' : costed.some(run => run.costStatus === 'provisional') ? 'provisional' : 'settled';
  return { status, deliveryUsd: Math.round(total * 1e6) / 1e6 };
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

const sharedHeadline = new Set(['ready', 'preparing', 'working', 'asking', 'capturing', 'paused', 'stopped', 'review', 'changes_requested', 'cancelled']);
const fixedNext = new Set(['ready', 'preparing', 'working', 'asking', 'capturing', 'paused', 'review', 'changes_requested', 'cancelled']);
const fixedStop: Record<string, 'plain' | 'sentence'> = { reconciliation: 'plain', reconciliation_pending: 'plain', authority_lost: 'plain', restart: 'plain', paused: 'sentence', cancelled: 'sentence' };
const sessionOnlyActions = new Set(['open-session', 'cancel']);

/** The Client-safe part of the progress statechart for the session that drives a Work Item. Pure. */
export function briefProgress({ session, events, now, viewer }: BriefSession): BriefProgress {
  const progress = sessionProgress(session, { events, now, viewer });
  const label = progress.meta.label;
  const headline = sharedHeadline.has(progress.phase) ? progress.headline : label;
  const stopField = progress.reason ? fixedStop[progress.reason.code] : undefined;
  const stop = stopField && progress.reason ? text((progress.reason as Record<string, unknown>)[stopField]) : '';
  return {
    phase: progress.phase,
    label,
    headline: clip(headline, 300)[0],
    next: fixedNext.has(progress.phase) ? progress.next : '',
    stop: stop || null,
    working: progress.current ? { role: clip(progress.current.role, 60)[0], round: typeof progress.current.round === 'number' ? progress.current.round : null } : null,
    steps: progress.steps.map((step: { role: string; mode: 'write' | 'read'; label: string; verdict: { label: string; recorded: boolean } | null }): BriefStep => ({ role: clip(step.role, 60)[0], mode: step.mode, label: step.label, verdict: step.verdict?.label ?? null, verdictRecorded: Boolean(step.verdict?.recorded) })),
    spend: { status: progress.spend.status as BriefProgress['spend']['status'], text: progress.spend.text, note: progress.spend.note },
    actions: progress.actions.filter((action: { id: string }) => !sessionOnlyActions.has(action.id)).map((action: { label: string }) => action.label),
    pullRequest: typeof progress.change.pullRequest?.number === 'number' ? progress.change.pullRequest.number : null,
  };
}

/** Builds the brief for one Work Item from Ploeg's detail and, when available, its card and the session that drives it. Pure. Ask Runs are left out, so earlier questions never feed later answers. */
export function workItemBrief(detail: PloegDetail, card?: RunCard, session?: BriefSession): WorkItemBrief {
  const { item } = detail;
  let truncated = detail.truncated.runs;
  const [objective, objectiveCut] = clip(item.description, limits.objective);
  truncated ||= objectiveCut;
  const delivery = detail.runs.filter(run => run.role !== askRole);
  if (delivery.length > limits.runs) truncated = true;
  const runs = delivery.slice(-limits.runs).map((run): BriefRun => {
    const [summary, a] = clip(run.summary, limits.runText);
    const [problem, b] = clip(run.problem, limits.runText);
    const [solution, c] = clip(run.solution, limits.runText);
    truncated ||= a || b || c;
    return { role: word(run.role) ?? 'agent', round: run.round, state: run.state, outcome: word(run.outcome), verdict: word(run.verdict), summary, problem, solution, startedAt: run.startedAt, finishedAt: run.finishedAt };
  });
  const recorded = word(item.latestShift?.closeReason);
  const pullRequestState = forgeState(item, card);
  const reason = answerable.has(item.state) ? listReason({ ...item, pullRequestState }) : null;
  const stoppedBecause = reason ? reasonText[reason.code] ?? reasonText[recorded ?? ''] ?? null : item.state === 'withdrawn' && recorded ? reasonText[recorded] ?? null : null;
  const waitsFor = blockerNames(item);
  const pr = item.pullRequest;
  const deployments = card?.deployments ?? [];
  if (deployments.length > limits.previews) truncated = true;
  return {
    workItemId: item.id,
    title: clip(item.title, 300)[0],
    objective,
    state: item.state,
    stateText: item.state === 'leased' && !runs.some(run => run.state === 'running') && runs.some(run => run.state === 'pending') ? 'waiting for a worker to start its next run' : waitsFor ? blockersOf(item).length === 1 ? 'waiting until another task is done' : 'waiting until other tasks are done' : ownWorkOf(item) && item.state === 'needs_human' ? 'being done by a person, without agents' : stateText[item.state],
    stoppedBecause,
    internal: { nextStep: reason ? nextStep(reason) : null, waitsFor },
    pullRequest: pr ? { number: pr.number, status: pullRequestStatus(item, pullRequestState) } : null,
    previews: deployments.slice(0, limits.previews).map(deployment => ({ environment: clip(deployment.environment, 60)[0], since: deployment.firstDeployedAt })),
    runs,
    spend: spendOf(detail, card, delivery),
    progress: session ? briefProgress(session) : null,
    updatedAt: item.updatedAt,
    truncated,
    demo: Boolean(detail.demo || card?.demo),
  };
}

const pullRequestText: Record<NonNullable<WorkItemBrief['pullRequest']>['status'], string> = {
  open: 'open',
  conflicted: 'open, with merge conflicts',
  merged: 'merged',
  closed: 'closed without merging',
  finished: 'part of the finished work; the record does not say whether it was merged or closed',
  left: 'left as it was when the work was withdrawn; the record does not say whether it is still open',
};

const usd = (value: number) => `US$ ${value.toFixed(value < 1 ? 4 : 2)}`;

function progressLines(progress: BriefProgress | null): string[] {
  if (!progress) return [];
  return [
    `Progress as Unfold shows it: ${progress.label}${progress.headline === progress.label ? '' : ` (${progress.headline})`}.${progress.stop ? ` ${progress.stop}` : ''}`,
    progress.steps.length ? `Roles in the session: ${progress.steps.map(step => `${step.role} (${step.mode === 'read' ? 'reader' : 'writer'}) ${step.label.toLowerCase()}${step.verdict ? `, ${step.verdict.toLowerCase()}${step.verdictRecorded ? '' : ' in its transcript, not recorded'}` : ''}`).join('; ')}` : 'Roles in the session: none started yet',
    `Session spend as Unfold shows it: ${progress.spend.text}${progress.spend.note ? ` (${progress.spend.note})` : ''}`,
  ];
}

/** Renders a brief as the plain text a model answers from. Every value comes from the brief, so the text is as Client-safe as the brief. */
export function briefText(brief: WorkItemBrief): string {
  const lines = [
    `Work Item ${brief.workItemId}: ${brief.title}`,
    `State: ${brief.stateText}.${brief.stoppedBecause ? ` It stopped because ${brief.stoppedBecause}.` : ''}`,
    `Last updated: ${brief.updatedAt}`,
    brief.pullRequest ? `Pull request${brief.pullRequest.number === null ? '' : ` #${brief.pullRequest.number}`}: ${pullRequestText[brief.pullRequest.status]}` : 'Pull request: none yet',
    brief.previews.length ? `Previews: ${brief.previews.map(preview => `${preview.environment}${preview.since ? ` since ${preview.since}` : ''}`).join('; ')}` : 'Previews: none',
    `Spend on the work so far: ${brief.spend.status === 'demo' ? 'none, this is a demo' : brief.spend.deliveryUsd === null ? costStatusWord('unknown') : `${usd(brief.spend.deliveryUsd)} (${costStatusWord(brief.spend.status)})`}`,
    ...progressLines(brief.progress),
    '',
    'What was asked for:',
    brief.objective || '(no description)',
    '',
    brief.runs.length ? 'Runs, oldest first:' : 'Runs: none yet',
    ...brief.runs.map(run => [
      `- ${run.role}, round ${run.round}, ${run.state}${run.outcome ? `, outcome ${run.outcome}` : ''}${run.verdict ? `, verdict ${run.verdict}` : ''}${run.finishedAt ? `, finished ${run.finishedAt}` : run.startedAt ? `, started ${run.startedAt}` : ''}`,
      run.summary ? `  Summary: ${run.summary}` : '',
      run.problem ? `  Problem: ${run.problem}` : '',
      run.solution ? `  Solution: ${run.solution}` : '',
    ].filter(Boolean).join('\n')),
  ];
  if (brief.truncated) lines.push('', 'Some of this record was shortened.');
  return lines.join('\n');
}
