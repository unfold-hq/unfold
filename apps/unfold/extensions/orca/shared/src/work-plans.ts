// @ts-nocheck
import { answerNote, resumeOffer, waitingQuestion, waitingQuestions } from '../public/core/blackboard.js';
import { ownStepOf } from '../public/core/own-computer-rules.js';
import { ownWorkOf, ownWorkRefusal, ownWorkStage } from '../public/core/own-work.js';
import { detailReason } from '../public/core/reasons.js';
import { harnessRefusal, runningRuns, takeOverOf, takeOverRefusal } from '../public/core/take-over-rules.js';
import { cents, clip, demoSays, plain, quoted, usd } from './action-text.ts';

type Json = Record<string, any>;

/** Sends one change to Unfold's API as the person, with the confirmation they gave. */
export type SendChange = (path: string, body: Json, confirmation: string) => Promise<Json>;

/** What a finished change says to the person, and what Unfold answered. */
export type WorkDone = { said: string; result: Json };

/**
 * One change to a Work Item before it happens: `message` is the whole text the person agrees to, and `perform` makes
 * exactly that change. `commandId` lets Ploeg recognise a repeated request, so a retry never spends twice.
 */
export type WorkPlan = { message: string; perform(send: SendChange, confirmation: string, commandId: string): Promise<WorkDone> };

/** Why a Work Item cannot take a change as it stands. Nothing was sent. */
export class WorkRefused extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** A question a Work Item waits on, as {@link answerPlan} takes it. */
export type AskedQuestion = { id: string; text: string; role?: string; round?: number | null; beforeStart?: 'ask' | 'too_big' };

/** What all attempts of a Work Item spent. */
export const spentOf = (detail: Json): number => cents((detail.shifts ?? []).reduce((sum: number, shift: Json) => sum + (Number(shift.spentUsd) || 0), 0));

const route = (id: unknown, action: string) => `/api/ploeg/work-items/${id}/${action}`;
const refuse = (message: string, code = 'mcp_work_item_state'): never => { throw new WorkRefused(code, `${message} Nothing was changed.`); };
const openShift = (detail: Json): Json | undefined => ((detail.shifts ?? []) as Json[]).find(shift => !shift.closedAt);
const lastBudget = ({ item, shifts }: Json): unknown => item.latestShift?.budgetUsd ?? ((shifts ?? []) as Json[]).at(-1)?.budgetUsd;

/** Approves a proposal, so Ploeg queues it. */
export function approvePlan({ item }: Json, demo: boolean): WorkPlan {
  if (item.state !== 'proposed') refuse(`Work Item ${item.id} is ${plain(item.state)}, not proposed, so there is nothing to approve.`);
  return { message: `${demoSays(demo)}Approve ${quoted(item)}? Ploeg queues it for Team ${item.team}, and its Runs spend from Team ${item.team}'s budget.`, async perform(send, confirmation) {
    const result = await send(route(item.id, 'approve'), {}, confirmation);
    return { said: `Approved Work Item ${item.id}; it is ${plain(result.state)}.`, result };
  } };
}

/** Rejects a proposal with a reason, so Ploeg withdraws it. */
export function rejectPlan({ item }: Json, reason: string, demo: boolean): WorkPlan {
  if (item.state !== 'proposed') refuse(`Work Item ${item.id} is ${plain(item.state)}, not proposed, so there is nothing to reject.`);
  return { message: `${demoSays(demo)}Reject ${quoted(item)}? Ploeg withdraws the proposal with your reason; nothing runs and nothing is spent. Reason: ${clip(reason, 300)}`, async perform(send, confirmation) {
    const result = await send(route(item.id, 'reject'), { reason }, confirmation);
    return { said: `Rejected Work Item ${item.id}; it is ${plain(result.state)}.`, result };
  } };
}

/** Stops a Work Item for good: Ploeg withdraws it and ends its Runs. */
export function stopPlan(detail: Json, demo: boolean): WorkPlan {
  const { item } = detail;
  if (['done', 'withdrawn'].includes(item.state)) refuse(`Work Item ${item.id} is already ${plain(item.state)}.`);
  return { message: `${demoSays(demo)}Stop ${quoted(item)}, now ${plain(item.state)}? Ploeg withdraws it, stops its running Runs and blocks their model keys, so nothing more is spent. The ${usd(spentOf(detail))} spent so far stays spent.`, async perform(send, confirmation) {
    const result = await send(route(item.id, 'cancel'), {}, confirmation);
    const stopped = typeof result.stoppedRuns === 'number' ? ` ${result.stoppedRuns} running ${result.stoppedRuns === 1 ? 'Run' : 'Runs'} stopped.` : '';
    return { said: `Stopped Work Item ${item.id}; it is ${plain(result.state)}.${stopped}`, result };
  } };
}

/** Starts a Work Item over from Round 1, with an optional note for its Runs. */
export function retryPlan(detail: Json, note: string, demo: boolean): WorkPlan {
  const { item } = detail;
  if (!['needs_human', 'stale'].includes(item.state)) refuse(`Work Item ${item.id} is ${plain(item.state)}; Ploeg restarts only one that needs you or went stale.`);
  const budget = lastBudget(detail);
  const cost = typeof budget === 'number' ? `, up to ${usd(cents(budget))} like the last attempt` : '';
  return { message: `${demoSays(demo)}Restart ${quoted(item)} from Round 1${note ? ' with your note' : ''}? Ploeg opens a new attempt that spends from Team ${item.team}'s budget${cost}.${note ? ` Note: ${clip(note, 300)}` : ''}`, async perform(send, confirmation, commandId) {
    const result = await send(route(item.id, 'requeue'), { commandId, expectedState: item.state, ...(note ? { note } : {}) }, confirmation);
    return { said: `Restarted Work Item ${item.id} from Round ${result.fromRound ?? 1}; it is ${plain(result.state)}.`, result };
  } };
}

/** Sends a pull request that waits for review back with what is not right yet, so the agents go on with it. */
export function sendBackPlan(detail: Json, note: string, demo: boolean): WorkPlan {
  const { item } = detail;
  if (item.state !== 'awaiting_review') refuse(`Work Item ${item.id} is ${plain(item.state)}; only one that waits for a review can be sent back.`);
  const budget = lastBudget(detail);
  const cost = typeof budget === 'number' ? `, up to ${usd(cents(budget))} like the last attempt` : '';
  return { message: `${demoSays(demo)}Send ${quoted(item)} back? The agents go on with the same pull request, in a new attempt that spends from Team ${item.team}'s budget${cost}. Not right yet: ${clip(note, 300)}`, async perform(send, confirmation, commandId) {
    const result = await send(route(item.id, 'requeue'), { commandId, expectedState: item.state, note }, confirmation);
    return { said: `Sent Work Item ${item.id} back. The agents go on with what you wrote.`, result };
  } };
}

/** The question an answer goes to: the one named by `wanted`, else the oldest. Null when the Work Item waits on none. */
export function askedQuestion(detail: Json, wanted = ''): AskedQuestion | null {
  const listed: AskedQuestion[] = waitingQuestions(detail);
  if (wanted) return listed.find(entry => entry.id === wanted) ?? null;
  return listed[0] ?? waitingQuestion(detail, detailReason(detail));
}

/** Answers one question of a Work Item. `next` says what that sets in motion and may spend, for a client that asks with a form of its own. */
export type AnswerPlan = { next: string; message(text: string): string; perform(text: string, send: SendChange, confirmation: string, commandId: string): Promise<WorkDone> };

/** Answers `question`, then resumes or restarts the Work Item once no other question waits. */
export function answerPlan(detail: Json, question: AskedQuestion, demo: boolean): AnswerPlan {
  const { item } = detail;
  const id = item.id;
  const remaining = waitingQuestions(detail).filter(entry => entry.id !== question.id);
  const offer = resumeOffer(detail);
  const resume = !remaining.length && question.id && offer?.readyAfter([question.id]) ? offer : null;
  const budget = lastBudget(detail);
  const next = remaining.length ? `${remaining.length} more ${remaining.length === 1 ? 'question waits' : 'questions wait'} after this one, so nothing restarts yet and nothing is spent.`
    : resume ? `Then Ploeg resumes Round ${resume.fromRound} on the same branch: this Round up to ${usd(cents(resume.roundCapUsd))}, in total up to ${usd(cents(resume.poolUsd))}, from Team ${item.team}'s budget.`
    : question.beforeStart ? `Then Ploeg starts it, spending from Team ${item.team}'s budget.`
    : `Then Ploeg starts it over, spending from Team ${item.team}'s budget${typeof budget === 'number' ? `, up to ${usd(cents(budget))} like the last attempt` : ''}.`;
  return { next, message: text => `${demoSays(demo)}Answer the question on ${quoted(item)}? ${next} Answer: ${clip(text, 300)}`, async perform(text, send, confirmation, commandId) {
    if (question.id) {
      try { await send(route(id, `questions/${encodeURIComponent(question.id)}/answer`), { commandId: `${commandId}-answer`, answer: text }, confirmation); }
      catch (error) { if (!/already answered/i.test(error instanceof Error ? error.message : '')) throw error; }
    }
    if (remaining.length) return { said: `Answered question ${question.id} on Work Item ${id}; ${remaining.length} more ${remaining.length === 1 ? 'waits' : 'wait'}: ${remaining.map(entry => entry.id).join(', ')}.`, result: { waiting: remaining.map(entry => entry.id), state: item.state } };
    const result = await send(route(id, 'requeue'), { commandId, expectedState: item.state, ...(resume ? { resume: true } : {}), ...(question.id ? {} : { note: answerNote(question, text) }) }, confirmation);
    return { said: `Answered and ${result.resumed ? 'resumed' : 'restarted'} Work Item ${id} from Round ${result.fromRound ?? 1}; it is ${plain(result.state)}.`, result };
  } };
}

/** Leaves a note for the next Run of a queued or running Work Item. */
export function notePlan(detail: Json, text: string, demo: boolean): WorkPlan {
  const { item } = detail;
  if (!['queued', 'leased', 'active'].includes(item.state)) refuse(`Work Item ${item.id} is ${plain(item.state)}; a note reaches only queued or running work.`);
  const open = openShift(detail);
  return { message: `${demoSays(demo)}Leave this note on ${quoted(item)} for its next Run? The Run working now can read it before it finishes, and the note costs nothing by itself. Note: ${clip(text, 300)}`, async perform(send, confirmation, commandId) {
    const result = await send(route(item.id, 'notes'), { commandId, text, ...(open?.id ? { expectedShiftId: String(open.id) } : {}) }, confirmation);
    return { said: result.demo ? 'The note was not stored.' : `Saved the note for Work Item ${item.id}'s next Run.`, result };
  } };
}

/** The Runs a person can stop at a safe point, or a refusal. */
function runningOf(detail: Json): { runs: Json[]; runId: string } {
  const held = takeOverOf(detail);
  if (held && ['yielding', 'taken_over'].includes(String(held.state))) refuse(takeOverRefusal('take_over_pending'), 'take_over_pending');
  const runs: Json[] = runningRuns(detail);
  if (!['leased', 'active'].includes(detail.item.state) || !runs.length) refuse(takeOverRefusal('nothing_running'), 'nothing_running');
  const harness = harnessRefusal(runs.map(run => run.harness));
  if (harness) refuse(harness, 'yield_unsupported');
  return { runs, runId: String(runs[0]!.id) };
}

/** Asks the running Runs to stop at a safe point, so the person can finish the work. */
export function takeOverPlan(detail: Json, demo: boolean): WorkPlan {
  const { item } = detail;
  const { runs } = runningOf(detail);
  const open = openShift(detail);
  const branch = clip(open?.branch || item.latestShift?.branch || 'its branch', 200);
  const roles = runs.map(run => `the ${clip(run.role || 'agent', 40)} Run`).join(', ');
  return { message: `${demoSays(demo)}Take control of ${quoted(item)}? Ploeg asks ${roles} to stop at its next safe point, commits what the agent left uncommitted to ${branch} and pushes it without forcing, which updates an open pull request. The Work Item then waits for you and nothing more is spent until you hand it back.`, async perform(send, confirmation, commandId) {
    const result = await send(route(item.id, 'take-over'), { commandId, ...(open?.id ? { expectedShiftId: String(open.id) } : {}) }, confirmation);
    return { said: result.takeOver?.replayed ? `Ploeg had already asked Work Item ${item.id}'s Runs to stop.` : `Asked Work Item ${item.id}'s Runs to stop at their next safe point.`, result };
  } };
}

/** Stops the running agent at a safe point and lets a fresh one go on with what the person says. */
export function correctPlan(detail: Json, text: string, demo: boolean): WorkPlan {
  const { item } = detail;
  const { runId } = runningOf(detail);
  return { message: `${demoSays(demo)}Tell the agent of ${quoted(item)} this? It stops at its next safe point, keeps what it did on its branch, and a fresh agent goes on with your words, spending from the same budget. Your words: ${clip(text, 300)}`, async perform(send, confirmation) {
    const result = await send(route(item.id, 'correction'), { note: text, runId }, confirmation);
    return { said: result.demo ? 'The demo runs no agents, so nothing was told.' : `The agent of Work Item ${item.id} stops at a safe point and goes on with that.`, result };
  } };
}

/** Gives a taken-over Work Item back to Ploeg, with an optional note for its next Run. */
export function handBackPlan(detail: Json, note: string, demo: boolean): WorkPlan {
  const { item } = detail;
  const held = takeOverOf(detail);
  if (!held || held.state !== 'taken_over' || item.state !== 'needs_human') refuse(`Nobody holds Work Item ${item.id} after a take-over, so there is nothing to hand back.`);
  const offer = resumeOffer(detail);
  const cost = offer ? `: Round ${offer.fromRound} up to ${usd(cents(offer.roundCapUsd))}, in total up to ${usd(cents(offer.poolUsd))}, from Team ${item.team}'s budget` : `, spending from Team ${item.team}'s budget`;
  return { message: `${demoSays(demo)}Hand ${quoted(item)} back to Ploeg? It resumes on ${clip(held?.branch || 'the same branch', 200)} from the branch's head on the forge${cost}.${note ? ` Note: ${clip(note, 300)}` : ''}`, async perform(send, confirmation, commandId) {
    const result = await send(route(item.id, 'hand-back'), { commandId, ...(note ? { note } : {}) }, confirmation);
    return { said: `Handed Work Item ${item.id} back; Ploeg resumed Round ${result.fromRound ?? 1} and it is ${plain(result.state)}.`, result };
  } };
}

/** The work a person takes on themselves, as {@link ownWorkStartPlan} sends it: a Work Item, a tracker task or new work, called `named` in what they agree to. */
export type OwnWorkAsked = { named: string; body: Json };

/** Records that the person does work themselves (Ploeg ADR-0227): no agent starts, and nothing is spent unless Ploeg reads their pull request. */
export function ownWorkStartPlan({ named, body }: OwnWorkAsked, demo: boolean): WorkPlan {
  const review = body.reviewWhenOpened === true;
  return { message: `${demoSays(demo)}Do ${named} yourself? Unfold keeps it as your own work: no agent starts on it, and you get a branch to push to. ${review ? 'Once your pull request is open, an agent reads it, which spends from the Team\'s budget.' : 'Nothing is spent.'}`, async perform(send, confirmation, commandId) {
    const result = await send('/api/ploeg/own-work', { ...body, requestId: commandId }, confirmation);
    const from = result.baseBranch ? ` from ${clip(result.baseBranch, 200)}` : '';
    return { said: `Work Item ${result.workItem.id} is yours. Work on branch ${clip(result.branch, 200)}${from}${result.repository ? ` in ${clip(result.repository, 200)}` : ''}, push it and open a pull request; Unfold finds it by its branch.`, result };
  } };
}

/** What a person can ask about work they do themselves. */
export const ownWorkActions = ['review', 'hand_over', 'finish'] as const;
export type OwnWorkAction = typeof ownWorkActions[number];

/** Says which pull request holds the person's own work, for one Ploeg did not find by its branch. */
export function ownPullRequestPlan({ item }: Json, number: number, demo: boolean): WorkPlan {
  const own = ownWorkOf(item);
  if (!own?.mine) refuse(ownWorkRefusal(own ? 'another_persons_work' : 'not_own_work'), own ? 'another_persons_work' : 'not_own_work');
  return { message: `${demoSays(demo)}Follow pull request #${number} for ${quoted(item)}${own!.pullRequest ? ` in place of #${own!.pullRequest.number}` : ''}? Merging it finishes the Work Item. Nothing is spent.`, async perform(send, confirmation) {
    const { ownWork } = await send(route(item.id, 'own-work/pull-request'), { number }, confirmation);
    return { said: `Unfold follows pull request #${number} for Work Item ${item.id} now.`, result: ownWork };
  } };
}

/** Sends one command about the person's own work: read the pull request, give the work to agents, or say it is done. `number` names a pull request Ploeg did not find by its branch. */
export function ownWorkPlan({ item }: Json, action: OwnWorkAction, number: number | null, demo: boolean): WorkPlan {
  const own = ownWorkOf(item);
  if (!own?.mine) refuse(ownWorkRefusal(own ? 'another_persons_work' : 'not_own_work'), own ? 'another_persons_work' : 'not_own_work');
  if (ownWorkStage(item) === 'reading' && action !== 'hand_over') refuse(ownWorkRefusal('review_running'), 'review_running');
  const pull = number ?? own!.pullRequest?.number ?? null;
  if (action === 'review' && !pull) refuse(ownWorkRefusal('no_pull_request'), 'no_pull_request');
  if (action === 'finish' && pull) refuse(`Pull request #${pull} is open, so the work is done once somebody merges it.`);
  const { asks, path, said } = {
    review: { asks: `Have pull request #${pull} of ${quoted(item)} read? An agent of Team ${item.team} reads it and writes its findings on it, which spends from the Team's budget.`, path: 'own-work/review', said: `An agent reads pull request #${pull} now. Its findings come as a comment there.` },
    hand_over: { asks: `Hand ${quoted(item)} to the agents of Team ${item.team}? ${pull ? `They go on from pull request #${pull}` : 'They start on a branch of their own, because there is no pull request yet'}, which spends from the Team's budget.`, path: 'own-work/hand-over', said: `Handed Work Item ${item.id} to the agents of Team ${item.team}.` },
    finish: { asks: `Finish ${quoted(item)} without a pull request? It becomes Done.`, path: 'own-work/finish', said: `Work Item ${item.id} is done.` },
  }[action];
  return { message: `${demoSays(demo)}${asks}`, async perform(send, confirmation) {
    if (number) await send(route(item.id, 'own-work/pull-request'), { number }, confirmation);
    const { ownWork } = await send(route(item.id, path), {}, confirmation);
    return { said, result: ownWork };
  } };
}


/** Has the cluster run the step that waits for a person's own computer. */
export function toClusterPlan(detail: Json, demo: boolean): WorkPlan {
  const { item } = detail;
  const step = ownStepOf(detail);
  if (!step) refuse(`No step of Work Item ${item.id} waits for a person's own computer.`, 'no_computer_run');
  return { message: `${demoSays(demo)}Run the ${step!.role || 'building'} step of ${quoted(item)} on the cluster? It goes on from what is pushed to the branch, and later Rounds run there too.`, async perform(send, confirmation) {
    const result = await send(route(item.id, 'computer-run/to-cluster'), {}, confirmation);
    return { said: `The cluster runs this step of Work Item ${item.id}.`, result };
  } };
}
