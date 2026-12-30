/**
 * @typedef {{ by: string, name: string, mine: boolean, branch: string, startedAt: string, pullRequest: { number: number, url: string } | null, reviewWhenOpened: boolean, reviewRequestedAt: string | null, handedOverAt: string | null, canReview: boolean }} OwnWork
 * The work a person does, or did, on a Work Item themselves (Ploeg ADR-0227). `mine` says that it is the reader's own.
 * @typedef {'working' | 'open' | 'reading' | 'turn'} OwnWorkStage
 */

/** What each refusal of an own-work command means, in plain words (Ploeg ADR-0227). */
export const ownWorkRefusals = Object.freeze({
  invalid_own_work: 'Ploeg refused this: give the work a title of at most 200 characters, and a branch name that git takes.',
  invalid_pull_request: 'Give the number of the pull request, such as 57.',
  invalid_budget: 'The budget for a review is an amount above zero.',
  budget_above_limit: 'The budget is above what Unfold may give a Work Item.',
  agents_work_on_it: 'Agents work on this Work Item or are about to. Take control or cancel it first.',
  awaits_review: 'An agent’s pull request for this Work Item waits for a person. Review that one, or send it back.',
  another_persons_work: 'Somebody else does this themselves. Ask them, or assign the task to Ploeg to go on without them.',
  not_own_work: 'Nobody does this Work Item themselves any more. Refresh to see where it stands.',
  no_pull_request: 'Ploeg sees no open pull request of this work yet. Push the branch and open one, or name its number.',
  review_running: 'Ploeg is reading the pull request now. Wait until that is done.',
  pull_request_taken: 'That pull request belongs to another Work Item.',
  pull_request_not_open: 'That pull request is merged or closed. Name an open one.',
  pull_request_from_fork: 'That pull request comes from a fork, which Ploeg cannot read. Push the branch to the repository itself.',
  pull_request_not_found: 'The repository has no pull request with that number.',
  task_closed: 'The task is closed in its tracker. Open it there again first.',
  operator_owned: 'A session of an earlier Unfold ran this Work Item, so it cannot go on. Cancel it and start the work again.',
  state_changed: 'The Work Item changed since you looked. Refresh to see where it stands.',
  request_conflict: 'Ploeg already took different work under this request. Send the form again.',
  unknown_target: 'Ploeg does not know that repository. An administrator adds it under Connections.',
  target_not_ready: 'Agents cannot go on here yet: the repository is not ready for them. Connections shows what it needs.',
  team_forbidden: 'You cannot use that Team. Choose one of yours.',
  team_cannot_review: 'This Team has nobody who reads a pull request, so Ploeg cannot review it.',
  team_not_dispatched: 'This Team has no agents that can go on with it.',
  team_without_sponsor: 'Nobody stands for this Team yet, so its agents cannot start. An administrator names somebody.',
  unknown_connection: 'Ploeg does not let Unfold read this tracker, so it cannot take a task from it. An administrator allows that in Ploeg’s configuration (readTrackers).',
  permission_required: 'Ploeg does not let Unfold do this. An administrator allows it in Ploeg’s configuration.',
  tracker_unavailable: 'Ploeg could not read the task just now. Try again in a minute.',
  forge_unavailable: 'Ploeg could not read the pull request just now. Try again in a minute.',
});

/** The plain sentence for one refusal code, or '' for a code Unfold does not know. */
export function ownWorkRefusal(code) { return Object.hasOwn(ownWorkRefusals, code) ? ownWorkRefusals[code] : ''; }

/** The pull request a person names by its number or its address, or 0 when they name none. */
export function pullRequestNumberIn(text) {
  const said = String(text ?? '').trim();
  return Number(/^[#!]?([1-9][0-9]{0,9})$/.exec(said)?.[1] ?? /\/(?:pulls?|merge_requests)\/([1-9][0-9]{0,9})\/?$/.exec(said)?.[1] ?? 0);
}

const settled = new Set(['done', 'withdrawn']);
const inPloegsHands = new Set(['ingested', 'queued', 'leased', 'active']);

/**
 * The own work that stands on a Work Item now, or null when nobody does it themselves: it was handed over, it is
 * finished, or Ploeg is older.
 * @param {{ state?: string, ownWork?: OwnWork | null } | null | undefined} item
 * @returns {OwnWork | null}
 */
export function ownWorkOf(item) {
  const own = item?.ownWork;
  return own && !own.handedOverAt && !settled.has(item.state) ? own : null;
}

const delivered = new Set(['pr_opened', 'pr_updated']);

/**
 * The branch a person goes on with when they take on a Work Item and name none: the one an agent delivered on, else the
 * one somebody did it on before. '' when Ploeg makes a name from the title.
 * @param {{ item: any, runs?: any[], shifts?: any[] }} detail
 */
export function branchToGoOnWith({ item, runs = [], shifts = [] }) {
  if (item.state === 'done') return '';
  const last = runs.filter(run => run.writes && delivered.has(run.outcome)).sort((a, b) => Number(b.id) - Number(a.id))[0];
  return shifts.find(shift => last && shift.id === last.shiftId)?.branch || item.ownWork?.branch || '';
}

/** Whether a Work Item ended as the work of a person: they did it themselves and no agent took it over. */
export const finishedByItsPerson = item => Boolean(item?.ownWork && !item.ownWork.handedOverAt && item.state === 'done');

/**
 * Where own work stands: `working` without a pull request, `open` with one, `reading` while Ploeg reviews it, and
 * `turn` when that review sent it back. Null when nobody does the Work Item themselves.
 * @param {{ state?: string, ownWork?: OwnWork | null } | null | undefined} item
 * @returns {OwnWorkStage | null}
 */
export function ownWorkStage(item) {
  const own = ownWorkOf(item);
  if (!own) return null;
  if (item.state === 'awaiting_review') return 'open';
  if (inPloegsHands.has(item.state)) return 'reading';
  return own.pullRequest ? 'turn' : 'working';
}

/** The person as the reader knows them: "You", or their name. */
export const whoDoesIt = own => own.mine ? 'You' : own.name;

const theirs = own => own.mine ? 'your' : `${own.name}’s`;
const attemptAfterStart = (item, own) => {
  const shift = item.latestShift;
  return shift && Date.parse(shift.openedAt ?? shift.closedAt ?? '') >= Date.parse(own.startedAt) ? String(shift.closeReason ?? '') : String(item.closeReason ?? '');
};

const turnSentences = [
  [/^(?:ci_not_passed|checks_not_passed)$/, own => `CI did not pass on ${theirs(own)} pull request.`],
  [/^ci_not_finished$/, own => `CI did not finish in time on ${theirs(own)} pull request.`],
  [/^(?:budget|shared_budget)/i, own => `The review of ${theirs(own)} pull request ran out of budget.`],
  [/^(?:review_failed|run stuck)/i, own => `Ploeg could not finish its review of ${theirs(own)} pull request.`],
  [/^(?:plan_exhausted|fix_round_cap_reached)$/, own => `The reader asks for changes on ${theirs(own)} pull request.`],
];

/** Why own work came back to its person after a review, in one sentence. */
export function turnSentence(item) {
  const own = item.ownWork;
  const reason = attemptAfterStart(item, own);
  return turnSentences.find(([pattern]) => pattern.test(reason))?.[1](own) ?? `The review of ${theirs(own)} pull request ended without an approval.`;
}

const stageWords = Object.freeze({
  working: { chip: own => own.mine ? 'You’re on it' : `${own.name} is on it`, tone: 'live', glyph: 'user' },
  open: { chip: own => own.mine ? 'Your pull request is open' : `Pull request by ${own.name}`, tone: 'review', glyph: 'pull-request' },
  reading: { chip: own => own.mine ? 'Ploeg reads your pull request' : `Ploeg reads ${own.name}’s pull request`, tone: 'live', glyph: 'eye' },
  turn: { chip: own => own.mine ? 'Your turn' : `${own.name}’s turn`, tone: 'attention', glyph: 'user' },
});

/**
 * Own work in a few words, for a list, a badge or a heading. Null when nobody does the Work Item themselves.
 * @returns {{ stage: OwnWorkStage, chip: string, tone: string, glyph: string } | null}
 */
export function ownWorkWords(item) {
  const stage = ownWorkStage(item);
  if (!stage) return null;
  const { chip, tone, glyph } = stageWords[stage];
  return { stage, chip: chip(item.ownWork), tone, glyph };
}

/** Whether own work asks something of the reader now: a review sent their own pull request back. */
export const asksItsPerson = item => ownWorkStage(item) === 'turn' && item.ownWork.mine;

/** Whether the latest attempt of a Work Item is a review of the own work that stands on it now, not an attempt from before it. */
export function readSinceStart(item, shift) {
  const own = ownWorkOf(item);
  return Boolean(own && Date.parse(shift?.openedAt ?? '') >= Date.parse(own.startedAt));
}

const startable = new Set(['needs_human', 'stale']);

/**
 * Whether the reader can say "I do this myself" on a Work Item: they may change work, no agent is on it, no pull
 * request waits for a review and nobody else does it or took it over.
 * @param {{ item?: any, takeOver?: { state: string, by: string } | null, demo?: boolean } | null | undefined} detail
 * @param {{ id?: string, role?: string } | null} viewer
 */
export function offersOwnWork(detail, viewer) {
  const item = detail?.item;
  if (!viewer?.id || !viewer.role || viewer.role === 'viewer' || detail?.demo) return false;
  if (!item?.target || item.ownWork === undefined || ownWorkOf(item) || !startable.has(item.state)) return false;
  if (item.waitingForClient || item.createdKind === 'prepare_repository') return false;
  return detail.takeOver?.state !== 'yielding' && !(detail.takeOver?.state === 'taken_over' && detail.takeOver.by !== viewer.id);
}
