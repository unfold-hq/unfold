import { ploegAttribution } from './action-records.ts';
import type { PersonProof } from './person-proof.ts';
import { personTokenSettings } from './person-tokens.ts';
import { logPloegWarning, personUnprovenCode, unprovenAnswer, unprovenMessage, type PloegAttribution } from './ploeg-attribution.ts';
import { legacyServed, type PloegCompatibility, type PloegContractGate, type PloegContractRequirement, type PloegServed, type PloegServedContract } from './ploeg-compatibility.ts';
import type { AppConfig, User } from './types.ts';
import { ploegDemo } from './ploeg-demo.ts';
import { DemoPloegPort } from './ploeg-demo-port.ts';
import type { PloegContextUpload, PloegPort, PloegProofFile } from './ploeg-port.ts';
import { readPloegFile } from './ploeg-file.ts';
import { connectKinds } from './connect-kinds.ts';
import { knownModels } from './known-models.ts';
import { teamsGiven } from './ploeg-teams.ts';
import { runEquipment, type RunEquipment } from './ploeg-equipment.ts';
import { chosenRoles, roleFacts, runMadeAgent, type ChosenRole, type MadeAgent, type RoleChoice, type RoleFacts } from './ploeg-role-choices.ts';
import { takeOverRefusal } from '../public/core/take-over.js';
import { ownWorkOf } from '../public/core/own-work.js';
import { answerTaken, answerTakenRefused, type AnswerTaken } from './answer-taken.ts';
import { choiceRefused, chosenPullRequest, versionChoice, type VersionChoice, type VersionChosen } from './version-choice.ts';
import { ownWork, ownWorkAnswer, ownWorkRefused, seenBy, waitsOnReader, type OwnWork, type OwnWorkAnswer, type OwnWorkCommand, type OwnWorkStart } from './ploeg-own-work.ts';
import { descriptionMarkdown } from './rich-text.ts';
import { cardKpis, playKpis } from './card-kpis.ts';
import { sourceTaskUrl, type TaskSourceConfig } from './tasks.ts';
import { TenantScope } from './tenant-scope.ts';
import { FactsError, parseFactsPage, parseFactsResponse, type FactsPage, type FactsPullRequest, type WorkItemFacts } from './cards/facts.ts';
import { CrackError } from './cards/cracks.ts';
import { valueStream, type ValueStream } from './value-stream.ts';
import type { CardService, CommentRequest, CommentResult, FactsQuery } from './cards/service.ts';
import { readRunLogs, RunLogsError, type RunLogs } from './run-logs.ts';
import { askedSince, PersonNotesReader, type PersonNote } from './person-notes.ts';
import { AgentWorkError, parseAgentsWork, parseRunSteps, runStepFilters, runStepLimits, unavailableAgents, unavailableSteps, withStepText, type AgentsWork, type RunStepFilter, type RunSteps } from './agent-work.ts';
import { parseTranscriptPage, transcriptCursor, transcriptLimits, TranscriptError, unavailableTranscript, type RunTranscript } from './run-transcript.ts';
import { budgetWait, hasSpend, type BudgetWait } from './budget-wait.ts';
import { queuePlaces, type QueuePlace } from './queue-place.ts';
import { failuresInARow, quietSeconds, teamStarts, ticketStarts, type CappedTickets, type TicketStarts, type WaitingTicket } from './ticket-starts.ts';
import { slowStartSeconds, workerWait } from '../public/core/slow-start.js';
import { KeptReads } from './kept-reads.ts';
import { changeLines } from '../public/core/writer-account.js';
import { budgetAdvice, budgetSentence, needsHigherCap } from '../public/core/budget-wait.js';
import { onePerPullRequest } from '../public/core/pull-request-rows.js';
import { pathRulesOf } from './review/path-rules.ts';
import type { MergeOrder, PullRequestBeside, PullRequestFit } from './review/merge-order.ts';
import { changesBeside, type WaitingChange } from './review/same-files.ts';
import type { NamedChange } from './review/look-first.ts';
import { teamSpendCap, type TeamSpendCap } from './hand-off-spend.ts';
import type { RunCardFlow, RunCardPipeline, RunCardShape, PloegPlayCITiming, PloegPlayShape, PloegPlayTimeline } from './card-kpis.ts';

export type PloegState = 'ingested' | 'queued' | 'leased' | 'done' | 'needs_human' | 'awaiting_review' | 'stale' | 'withdrawn' | 'proposed';
/** An agent a Role may work with (Ploeg ADR-0098): the `key` an admission names it by, and whether the Role uses it when nobody chooses. */
export type PloegRoleAgent = { key: string; standard: boolean; qualified: boolean; /** That the Role may run on a person's own computer with it (Ploeg ADR-0232). */ ownComputer?: true };
export type PloegTeam = { id: string; paused: boolean | null; queueDepth: number; roles: ({ id: string; queueDepth: number; harness?: string | null; agents?: PloegRoleAgent[] } & RoleFacts)[]; assignees: string[]; pinnedScopes: string[]; spendCap?: TeamSpendCap | null; prepareCapUsd?: number; /** How many versions of one task Ploeg takes, the first included; absent from a Ploeg that knows no versions. */ maxVersions?: number; /** That Ploeg takes a choice per Role for work of this Team (Ploeg ADR-0216). */ roleChoices?: true; /** That a choice can name who goes on with a stuck Role (Ploeg ADR-0222). */ handOver?: true; /** That a List can name other agents for tasks with a label (Ploeg ADR-0223). */ rolesByLabel?: true; /** That a choice can name an agent to try next to the one it is for (Ploeg ADR-0224). */ trials?: true };
export type PloegTrackerItems = { items: PloegItem[]; supported: boolean; message?: string };
export type PloegShift = { id: string; workItemId: string; team: string; branch: string; round: number; budgetUsd: number; spentUsd: number; reservedUsd: number; openedAt: string; closedAt: string | null; closeReason: string };
/** The Runs of one Team and Role that work while another Work Item's Run of that Role waits, the longest working first. */
export type PloegRoleWait = { role: string; runs: { workItemId: string; title: string; startedAt: string | null }[] };
export type PloegItem = { id: string; provider: string; externalId: string; revision: string; team: string; state: PloegState; title: string; description: string; url: string; priority: number; attempts: number; infraFailures: number; nextEligibleAt: string | null; createdAt: string; updatedAt: string; target: { forge: string; owner: string; repo: string; baseBranch: string } | null; latestShift: PloegShift | null; lease: { expiresAt: string; renewedAt: string } | null; pullRequest?: PloegPullRequest | null; sourceWorkItemId?: string; /** The agent somebody chose for it; absent when each Role uses its own. */ harness?: string; /** What somebody chose for single steps; absent when nobody did. */ roles?: ChosenRole[]; /** The first version of the task it is another version of (Ploeg ADR-0215). */ versionOf?: string; /** That it is one of several versions and nobody chose yet which one to go on with (Ploeg ADR-0233); absent from a Ploeg that takes no choice. */ awaitsChoice?: boolean; /** That its agent changed nothing and answered instead, and that a person may finish it on that answer (Ploeg ADR-0236); absent from a Ploeg that cannot. */ awaitsAnswerTaken?: boolean; createdKind?: string; ready?: boolean; waitingForClient?: PloegClientWait | null; waitingFor?: PloegBlocker[]; premiseCheck?: PloegPremiseCheck | null; /** The Team spend cap that keeps its next Run from starting; absent when no cap does. */ budgetWait?: BudgetWait; /** Its place in its Team's line while it is queued; absent when it waits for something else or Unfold could not read the whole line. */ queuePlace?: QueuePlace; /** The Runs of its Team that keep the Role its next Run needs busy; absent when none do. */ roleWait?: PloegRoleWait; /** The work a person does or did on it themselves (Ploeg ADR-0227); null when nobody did, absent from an older Ploeg. */ ownWork?: OwnWork | null };
/** What Ploeg's check before the first Run said (Ploeg ADR-0123): the question for a person (`ask`) or a suggested split (`too_big`). `verdict` is null while no attempt answered. `question` and `reason` are model output about tracker text. */
export type PloegPremiseCheck = { verdict: string | null; question: string; reason: string; checkedAt: string | null };
/** A tracker task a Work Item waits for that is not done (Ploeg ADR-0123). `workItemId` is Ploeg's own Work Item for it, or null. `title` is tracker text. */
export type PloegBlocker = { provider: string; externalId: string; title: string; workItemId: string | null };
/** A client-carried Run that waits for the person it acts for: to start it from their own Claude Code (Ploeg ADR-0112), or with `runsOn` to start it on their own computer (Ploeg ADR-0232). */
export type PloegClientWait = { reason: 'start_from_claude_code'; harness?: string; runsOn?: 'own-computer'; message: string; actsFor: string | null; handedBy: string | null; runId: string; role: string; round: number; writes: boolean };
/** A manual-origin Work Item to admit (Ploeg ADR-0102): the Team, the registered target key, and what it asks for. `budgetUsd` caps one attempt; it only ever lowers what Ploeg allows. `harness` names the agent the Roles that may use it work with (Ploeg ADR-0098); the others keep their own. `versionOf` makes it another version of that Work Item's task (Ploeg ADR-0215). `roles` holds what a person chose for single Roles, which wins from `harness` (Ploeg ADR-0216). */
export type PloegAdmission = { requestId: string; team: string; target: string; title: string; description: string; budgetUsd?: number; harness?: string; roles?: RoleChoice[]; versionOf?: string };
/** A `prepare_repository` Work Item to admit (Ploeg ADR-0194): no title or brief, which Ploeg owns, and the cap a person confirmed as `budgetUsd`. */
export type PloegPrepareAdmission = { requestId: string; team: string; target: string; budgetUsd: number };
export type PloegAdmitted = { id: string; team: string; state: string; shiftId: string | null; budgetUsd: number; poolUsd: number | null; created: boolean; replayed: boolean };
/** What a person's claim of a client-carried Run answers: the Run, what to dispatch with their own Claude Code, and the Run credential. */
export type PloegClientClaim = { run: { id: string; workItemId: string; shiftId: string; team: string; role: string; round: number; writes: boolean; actsFor: string }; dispatch: { environmentId: string; ref: string; branch: string; baseBranch: string; repository: { forge: string; owner: string; repo: string }; title: string; reference: string; prompt: string }; credential: { runToken: string; controlToken: string | null; workerId: string | null; deadline: string } };
/** Whether a Work Item's pull request merges into its base branch, as Ploeg's review poll last confirmed it (Ploeg ADR-0040). */
export type PloegMergeState = 'clean' | 'conflicted' | 'unknown';
/** A Work Item's pull request as Ploeg reports it. `mergeState` is null when Ploeg did not report one; `number`, `baseBranch` and `checkedAt` are null when unknown. `mergedAt` is there once it merged, and `draft` while the forge lets nobody merge it. */
/** The pull request Ploeg opened for a Work Item. `agentVerdict` is the verdict of the latest reading Run of its latest Shift, absent when that Run gave none. `fit` is there when Ploeg merged it on trial with the other open ones. */
export type PloegPullRequest = { url: string; number: number | null; mergeState: PloegMergeState | null; baseBranch: string | null; headSha: string; checkedAt: string | null; draft?: true; mergedAt?: string; agentVerdict?: 'approve' | 'request_changes' | 'inconclusive'; fit?: PullRequestFit };
/** `askedPerson` marks a Run that ended with a question to a person; Ploeg records its outcome as `no_change_needed`. */
export type PloegAskingRun = { askedPerson?: true };
export type PloegRun = { id: string; workItemId: string; shiftId: string | null; team: string; role: string; round: number; writes: boolean; state: 'pending' | 'running' | 'finished'; startedAt: string | null; finishedAt: string | null; expiresAt: string | null; outcome: string | null; summary: string; stuckReason: string; links: string[]; findings: string; verdict: string; problem: string; solution: string; failureReason: string | null; authorizedUsd: number; usage: { inputTokens?: number; outputTokens?: number; costUsd?: number; cacheReadInputTokens?: number; models?: string[] } | null; costStatus: PloegCostStatus; keyAlias: string | null; limits?: PloegRunLimits; harness?: string | null; harnessProfile?: string | null; harnessVersion?: string | null; configuredModel?: string; insteadOf?: string; agent?: MadeAgent; equipment?: RunEquipment } & PloegAskingRun & PloegBlackboardRun;
/** A shadow reviewer's Run (Ploeg ADR-0096) carries `shadow: true`; any other Run leaves it out. */
export type PloegBlackboardRun = { shadow?: true };
/** A finding raised by id on a Work Item, with the writer's answer (Ploeg ADR-0121, ploeg-hq/ploeg#180). */
export type PloegFinding = { id: string; shiftId: string | null; runId: string; role: string; round: number; lastRaisedRound: number; shadow: boolean; severity?: 'blocking' | 'should_fix' | 'nit'; title: string; body?: string; path?: string; line?: number; answer: { status: PloegFindingAnswerStatus; reason?: string; runId: string; role: string; round: number } | null; unanswered: boolean };
export type PloegFindingAnswerStatus = typeof findingAnswerStatuses[number];
/** A question a Run of the Work Item asked (Ploeg ADR-0121). `waitingForPerson` marks one to a person nobody answered. */
export type PloegQuestion = { id: string; shiftId: string | null; runId: string; role: string; round: number; to: 'person' | 'reviewer' | 'next_run'; text: string; answer: string | null; answeredBy: string | null; waitingForPerson: boolean; options?: PloegQuestionOption[]; background?: string };
/** An answer a Run offers a person: the answer, what follows from it and whether the Run advises it. */
export type PloegQuestionOption = { answer: string; consequence: string; advised: boolean };
/** What a person answered on another Work Item of the same pull request, such as the one a rebase works for. */
export type PloegEarlierAnswer = { workItemId: string; questionId: string; text: string; answer: string; answeredAt: string | null };
/** A review Round whose shadow reviewer gave another verdict than the acting readers (Ploeg ADR-0121). */
export type PloegReviewDisagreement = { shiftId: string; round: number; shadowRunId: string; shadowRole: string; primaryVerdict: PloegDisagreementVerdict; shadowVerdict: PloegDisagreementVerdict };
export type PloegDisagreementVerdict = 'approve' | 'request_changes' | 'none';
/** What a Run's agent said to the agents of other Work Items while it worked (Ploeg ADR-0220). `to` is the Work Item in the agent's own words, such as #41, or empty for whoever it concerns. */
export type PloegSaid = { id: string; runId: string; role: string; round: number; to: string; text: string; saidAt: string };
/** What a Work Item detail adds on the blackboard (Ploeg ADR-0121). Each list is absent from an older ploegd. `liveMessages` says whether agents talk while they work there. */
export type PloegBlackboard = { liveMessages?: boolean; messages?: PloegSaid[]; findings?: PloegFinding[]; questions?: PloegQuestion[]; earlierAnswers?: PloegEarlierAnswer[]; reviewDisagreements?: PloegReviewDisagreement[]; resume?: PloegResumeOffer | null; takeOver?: PloegTakeOver | null };
/** What resuming a Work Item parked on a question would do (Ploeg ADR-0121): the Round it reopens and what it may spend. */
export type PloegResumeOffer = { shiftId: string; askedRound: number; fromRound: number; roundCapUsd: number; poolUsd: number; ready: boolean; waitingQuestionIds: string[]; reason?: 'question_for_person' | 'taken_over' };
/** A person's take-over of a Work Item's running Runs (Ploeg ADR-0142): `yielding` until they stop at a safe point, `taken_over` while the person holds it, `handed_back` after their resume, `ended` when the Shift closed another way first. */
export type PloegTakeOver = { id: string; state: 'yielding' | 'taken_over' | 'handed_back' | 'ended'; by: string; shiftId: string; round: number; branch: string; requestedAt: string; yieldedAt: string | null; commit: string | null; workInProgress: string | null; pushed: boolean | null; detail: string | null; handedBackAt: string | null; handedBackShiftId: string | null };
/** What a take-over asks of Ploeg: the command id a retry reuses, the Shift the person saw, and, for an administrator acting for someone, the person it is done for. */
export type PloegTakeOverCommand = { commandId: string; expectedShiftId?: string; actFor?: string };
/** Ploeg's 202 answer to a take-over: the Runs it asked to yield and the Runs nobody had claimed that it cancelled. */
export type PloegTakeOverStarted = { id: string; workItemId: string; shiftId: string; round: number; branch: string; state: PloegTakeOver['state']; runs: { id: string; role: string }[]; cancelledPendingRuns: number; commandId: string; replayed: boolean };
/** Ploeg's answer to a stored question answer (Ploeg ADR-0121). */
export type PloegQuestionAnswered = { workItemId: string; questionId: string; commandId: string; replayed: boolean; demo: boolean };
/** The limits that stop a Run, as Ploeg records them when its prompt starts (RFC-0007, ploeg-hq/ploeg#160): the prompt and idle limits in seconds and when the prompt started. Absent for an older Ploeg; a limit Ploeg did not set is absent. */
export type PloegRunLimits = { promptSeconds?: number; idleSeconds?: number; promptStartedAt: string };
export type PloegCheckpoint = { id: string; workItemId: string; phase: string; branch: string; prUrl: string; createdAt: string; nodeName: string; podUid: string };
/** `actorName` is the name of the Unfold account behind an `operator:` actor, added by the route that hands the event to a page. */
export type PloegEvent = { id: string; at: string; actor: string; actorName?: string; action: string; workItemId: string; team: string; detail: Record<string, unknown> };
export type PloegPresentedItem = PloegItem & { descriptionMarkdown: string };
/** One version of a task that several agents build, each in a Work Item of its own (Ploeg ADR-0215). `harness` is the agent somebody chose for it, or null for the Team's own. */
export type PloegVersion = { workItemId: string; harness: string | null; state: PloegState; /** That a trial made it, not a person who asked for it (Ploeg ADR-0224). */ trial: boolean; /** Who chose it to go on with, and when; null when nobody did. */ choice: VersionChoice | null };
export type PloegDetail = { item: PloegItem; shifts: PloegShift[]; runs: PloegRun[]; checkpoints: PloegCheckpoint[]; events: PloegEvent[]; truncated: { shifts: boolean; runs: boolean; checkpoints: boolean; events: boolean }; revertedBy?: PloegRevert; versions?: PloegVersion[]; demo?: boolean; fetchedAt?: string } & PloegBlackboard;
/** The merged pull request that took a Work Item's own merged change out again. */
export type PloegRevert = { number: number; mergedAt: string | null };
export type PloegLane = 'awaiting_review' | 'needs_human' | 'stale' | 'leased' | 'queued' | 'open' | 'closed';
/** What a Work Item list asks Ploeg for: one state, a lane that spans several (`open`, `closed`, newest first) or every Work Item. */
export type PloegItemFilter = PloegState | 'open' | 'closed' | 'all';
export type PloegPage = { items: PloegItem[]; nextCursor: string | null };
export type PloegPresentedPage = { items: PloegPresentedItem[]; nextCursor: string | null };
export type PloegWindow = '24h' | '7d' | '30d';
export type PloegWorkCounts = Record<'queued' | 'leased' | 'awaitingReview' | 'needsHuman' | 'proposed' | 'withdrawn' | 'done' | 'stale', number>;
export type PloegRunCounts = Record<'pending' | 'running' | 'finished' | 'failed' | 'stuck', number>;
export type PloegSpend = { settledUsd: number; reservedUsd: number };
/** What came of merging pull requests on trial with the others open (Ploeg ADR-0226). `tried` counts the deliveries, the next four those that shared a file with another, and `conflictedInReview` how often a delivered one came to conflict with its base branch later. */
export type PloegFitCounts = Record<'tried' | 'fits' | 'fitsAfterTurn' | 'conflicts' | 'conflictsAfterTurn' | 'conflictedInReview', number>;
/** `fits` is there when Ploeg counts it. */
export type PloegTeamSummary = { team: string; workItems: PloegWorkCounts; runs: PloegRunCounts; spend: PloegSpend; lastActivityAt: string | null; fits?: PloegFitCounts };
/** A Run whose hold Ploeg cannot release; `workItemId` is null for a Run outside any Work Item, such as a chat message (Ploeg ADR-0115). */
export type PloegUnsettledAccount = { runId: string; workItemId: string | null; team: string; accountState: 'minting' | 'issued' | 'unknown' | 'blocked'; heldUsd: number; since: string };
/** Finished Runs whose budget hold Ploeg cannot release, oldest first, with their count and held total summed from exactly these rows. */
export type PloegUnsettled = { count: number; heldUsd: number; accounts: PloegUnsettledAccount[] };
export type PloegSummary = { demo: boolean; window: PloegWindow; generatedAt: string; teams: PloegTeamSummary[]; totals: { workItems: PloegWorkCounts; runs: PloegRunCounts; spend: PloegSpend; fits?: PloegFitCounts }; unsettled: PloegUnsettled | null; unsettledError: { code: string; message: string } | null; fetchedAt: string };
export type PloegRunRow = { id: string; workItemId: string; workItemTitle: string; externalRef: string; team: string; role: string; round: number; writes: boolean; state: string; outcome: string; verdict: string; failureReason: string; startedAt: string | null; finishedAt: string | null; durationSeconds: number | null; authorizedUsd: number | null; settledUsd: number | null; observedUsd: number | null; reservedModels: string[]; usage: { inputTokens: number | null; outputTokens: number | null; models: string[] } | null; insteadOf?: string; shadow?: true } & Pick<PloegRun, 'harness' | 'harnessProfile' | 'harnessVersion' | 'configuredModel' | 'agent'> & PloegAskingRun;
/** The finished Runs of a period, newest first, as far as `truncated` says all of them were read. */
export type PloegRunsBetween = { runs: PloegRunRow[]; truncated: boolean };
export type PloegRunsPage = { demo: boolean; runs: PloegRunRow[]; nextBefore: string | null; fetchedAt: string };
export type PloegActivityEvent = PloegEvent & { workItemTitle: string };
export type PloegEventsPage = { demo: boolean; events: PloegActivityEvent[]; nextCursor: string | null; fetchedAt: string };
export type PloegProposedItem = PloegPresentedItem & { sourceTitle: string };
export type PloegProposedPage = { demo: boolean; items: PloegProposedItem[]; truncated: boolean; fetchedAt: string };
export type PloegNowShift = Pick<PloegShift, 'round' | 'branch' | 'closeReason' | 'budgetUsd' | 'spentUsd' | 'reservedUsd' | 'closedAt'>;
/** The combined CI status Ploeg last captured on a pull request's head commit, and each check's state. */
export type PloegNowCI = { state: string; checks: { context: string; state: string }[] };
/** Another open change in the same files as a row on Now, and where the row stands to it: they fit, the row goes in after it or before it, or nobody knows. */
export type PloegNowSameFiles = NamedChange & { order: MergeOrder };
/** A waiting or active Work Item on Now. `ci` is the CI on its pull request's head, read for the first awaiting_review rows only; absent when not read, null when the forge reported none. */
export type PloegNowItem = Pick<PloegItem, 'harness' | 'versionOf' | 'awaitsChoice' | 'id' | 'team' | 'state' | 'title' | 'url' | 'createdAt' | 'updatedAt' | 'provider' | 'externalId' | 'priority' | 'attempts' | 'infraFailures' | 'target' | 'pullRequest' | 'premiseCheck' | 'waitingForClient' | 'ownWork'> & { closeReason: string | null; latestShift: PloegNowShift | null; spentUsd: number | null; pullRequestUrl: string; pullRequestState?: 'open' | 'merged' | 'closed' | null; ci?: PloegNowCI | null; question?: PloegNowQuestion; disagreement?: PloegNowDisagreement; waitingFor?: PloegBlocker[]; roleWait?: PloegRoleWait; budgetWait?: BudgetWait; queuePlace?: QueuePlace; /** The writer's own account of the change on one line, on the rows whose review Now reads, and its answer on a row it changed nothing for; agent text. */ change?: string; /** What the writer says is missing, on the same rows; agent text. */ notDone?: string; /** The other rows whose open pull request changes one of the same code files. */ sameFiles?: PloegNowSameFiles[]; /** Why the agents stopped, in one sentence, where the detail says more than the close reason of the row does. */ stopped?: string } & Partial<Pick<PloegProposedItem, 'sourceWorkItemId' | 'sourceTitle' | 'createdKind' | 'ready'>>;
/** The question a needs_human row on Now waits on: a typed question to a person, or the stuck reason standing in for one. Read from the detail of the first needs_human rows only. */
export type PloegNowQuestion = { id: string; text: string; typed: boolean; role: string; round: number | null; runId: string; beforeStart?: 'ask' | 'too_big' };
/** The latest Round of a waiting row where a shadow reviewer's verdict differs from the acting reviewers', from the Runs Now already lists (no detail read), so an older disagreement is not shown. Run rows carry no Shift, so Rounds of different Shifts count as one. */
export type PloegNowDisagreement = { round: number; acting: string; shadow: string };
/** Why Ploeg's routing refused a tracker task (Ploeg ADR-0038), or why its intake gate did not start it (Ploeg ADR-0187: `team_unknown`, `team_missing`, `team_cannot_write`, `budget_exhausted`, `harness_refuses_repository`). `unclassified` is a refusal Ploeg recorded before it named codes, or a code this Unfold does not know; its `reason` explains it. */
export type PloegRefusalCode = 'label_missing' | 'label_not_allowed' | 'label_unregistered' | 'multiple_labels' | 'labels_unread' | 'no_board_rule' | 'target_not_ready' | 'team_unknown' | 'team_missing' | 'team_cannot_write' | 'budget_exhausted' | 'harness_refuses_repository' | 'binding_paused' | 'unclassified';
/** A tracker task Ploeg could not start because routing refused it. It is not a Work Item: none exists. `board` names the task source whose provider and project match the task, or is empty; `link` says whether `url` is the task itself, the tracker's root or absent. */
export type PloegRefusal = { provider: string; externalId: string; externalScope: string; team: string; title: string; labels: string[]; code: PloegRefusalCode; reason: string; allowedLabels: string[]; refusedAt: string; board: string; url: string; link: 'task' | 'tracker' | 'none' };
/** A repository Ploeg can route work to (Ploeg ADR-0129): a registered target keyed by its target key, or one a board names directly, keyed `owner/name@branch`. `lastForgeEventAt` is when its forge last sent Ploeg an event in the last `eventWindowDays`. */
export type PloegConnectionRepository = { key: string; label: string | null; forge: string; owner: string; repo: string; baseBranch: string; readiness: 'ready' | 'not_ready' | 'unknown'; reason: string; lastForgeEventAt: string | null; boards: string[]; prepareAvailable?: boolean };
/** An Unfold task source that shows a board's tasks, and whether its Ploeg target is one the board routes to. */
export type PloegConnectionSource = { id: string; name: string; target: string; routed: boolean };
/** A tracker board Ploeg routes (Ploeg ADR-0129), with its tracker webhook, whether each Team's tracker user can see it, and the Unfold task sources that show it. */
export type PloegConnectionBoard = { tracker: string; name: string; projectId: string | null; team: string | null; repository: string | null; default: string | null; allow: string[]; webhook: 'present' | 'undelivered' | 'missing' | 'unreadable' | 'unresolved' | 'unchecked'; teams: { team: string; assignees: { username: string; shared: boolean | null }[] }[]; sources: PloegConnectionSource[] };
/** How every board and repository is wired. `supported` is false for a Ploeg that predates the connections read; `unrouted` lists the Unfold task sources that hand work to Ploeg on a board Ploeg does not route. */
export type PloegConnections = { demo: boolean; supported: boolean; checkedAt: string | null; eventWindowDays: number; repositories: PloegConnectionRepository[]; boards: PloegConnectionBoard[]; unrouted: { id: string; name: string; provider: string; project: string }[]; fetchedAt: string };
/** A board Ploeg routes from its static file, with the repositories it routes to: the pinned or default one first, then the allowed ones. */
export type PloegRoute = { tracker: string; project: string; targets: { forge: string; owner: string; repo: string; baseBranch: string }[] };
export type PloegNowGroup = 'waiting' | 'active' | 'running' | 'recent' | 'refused';
export type PloegNow = { demo: boolean; teams: string[]; waiting: PloegNowItem[]; /** Work people do themselves that asks nothing of the caller now: their own, and others' without an open pull request. In `waiting` once it does. */ own: PloegNowItem[]; active: PloegNowItem[]; refused: PloegRefusal[]; running: PloegRunRow[]; recent: PloegRunRow[]; runningTruncated: boolean; recentTruncated: boolean; truncatedStates: PloegNowTruncatedState[]; errors: Partial<Record<PloegNowGroup, string>>; fetchedAt: string };
export type PloegNowTruncatedState = 'awaiting_review' | 'needs_human' | 'proposed' | 'leased' | 'queued';
/** How many Work Items Now reads per team and state before it marks that state truncated. */
export const nowStateCap = 200;
/** How many waiting Work Items of each kind Now reads pull request facts for, per read, the latest changed first as the page lists them: ready for review, and approved by the agent reviewers. */
export const reviewRowsRead = 10;
const questionRowsRead = 10;
const budgetEventsRead = 100;
const waitingRowsRead = 5;
const questionTextLimit = 1000;
type Blackboard = {
  waitingQuestion(detail: unknown, reason: unknown): PloegNowQuestion | null;
  disagreementSummary(runs: unknown, reported?: unknown): PloegNowDisagreement | null;
};
const blackboard = await import(new URL('../public/core/blackboard.js', import.meta.url).href) as Blackboard;
const reasonsModule = await import(new URL('../public/core/reasons.js', import.meta.url).href) as { detailReason(detail: unknown): { sentence: string; variant: string | null } | null };
export type PloegDecision = 'approve' | 'reject' | 'cancel';
export type PloegDecisionResult = { workItemId: string; team: string; state: string; demo: boolean };
/** When a person attached a context file: before the Work Item's first Shift, or while a Shift was open (steering). */
export type PloegContextPhase = 'before_start' | 'while_steering';
/** One context file attached to a Ploeg Work Item, as Ploeg stored it. Its bytes stay in Ploeg; Unfold never executes with them. */
export type PloegContextItem = { id: string; workItemId: string; name: string; mediaType: string; sha256: string; bytes: number; files: number; note: string; addedBy: string; addedAt: string; phase: PloegContextPhase };
/** The context attached to one Work Item, in the order Ploeg added it. The demo stores none. */
export type PloegContextList = { workItemId: string; context: PloegContextItem[]; demo: boolean };
/** What an upload returns: the stored item, and `created: false` when Ploeg already held the same file for this Work Item. */
export type PloegContextAdded = { context: PloegContextItem; created: boolean; demo: false };
/** The largest context file Unfold forwards to Ploeg, in bytes (20 MiB, Ploeg's default per-upload limit). */
export const contextUploadLimit = 20 * 1024 * 1024;
/** What the deterministic demo answers an upload: it keeps nothing and says so. */
export const demoContextRefusal = 'The demo does not store context files.';
/** What the deterministic demo answers a note: it stores nothing and says so. */
export const demoNoteRefusal = 'Illustrative demo: Ploeg stored no note and no Run will read it.';
/** What a requeue asks of Ploeg (Ploeg ADR-0044): the command id a retry reuses, the state the person saw, and an optional note and pool. Ploeg restarts from Round 1. */
export type PloegRequeueCommand = { commandId: string; expectedState: PloegState; note?: string; poolUsd?: number; resume?: boolean; actFor?: string };
/** Ploeg's answer to a requeue: the new state and pool, and whether it replayed an earlier command with the same id. */
export type PloegRequeued = { workItemId: string; team: string; state: string; fromRound: number; poolUsd: number | null; commandId: string | null; replayed: boolean; demo: boolean; resumed?: boolean };
/** What a note asks of Ploeg (Ploeg ADR-0068): the command id a retry reuses, the instruction, and the Shift the person saw open, if any. */
export type PloegNoteCommand = { commandId: string; text: string; expectedShiftId?: string };
/** Ploeg's answer to a note: the Shift it was stored against and whether it replayed an earlier command with the same id. */
export type PloegNoted = { workItemId: string; noteId: string; commandId: string; shiftId: string | null; replayed: boolean };
/** What guards a cancel: the command id a retry reuses and the Shift the person saw open, if any. A Ploeg that refuses a cancel body withdraws unguarded. */
export type PloegCancelGuard = { commandId: string; expectedShiftId?: string };
export type PloegCancellation = PloegDecisionResult & { withdrawn: boolean | null; shiftId: string | null; cancelledRuns: number | null; stoppedRuns: number | null; keysBlocked: boolean | null; message: string; pullRequest?: PloegCancelledPullRequest | null };
/** The pull request a cancelled `prepare_repository` Work Item had opened, and whether Ploeg closed it (Ploeg ADR-0194 section 7). */
export type PloegCancelledPullRequest = { url: string; state: 'open' | 'closed' };
/** Which Runs to list. `before` is the cursor of an earlier page; `until`, an ISO time, starts the list there instead of at the newest Run. */
export type PloegRunFilter = { team?: string; state?: string; outcome?: string; before?: string; until?: string };
/** Which audit events to list, newest first with `before` or `until` as in `PloegRunFilter`, or oldest first after `after`. */
export type PloegEventFilter = { team?: string; before?: string; after?: string; until?: string };
export type RunCardStyle = { skin: string; theme: string | null };
export type RunCardCheck = { context: string; state: string };
export type RunCardReview = { reviewer: string; state: string; receivedAt: string | null; headSha: string };
export type RunCardPlay = { number: number; url: string; state: string; shiftId: string | null; branch: string; headSha: string; mergeCommitSha: string; mergedAt: string | null; mergedBy: string; closedAt: string | null; additions?: number; deletions?: number; changedFiles?: number; ci: { state: string; checks: RunCardCheck[]; headSha: string; capturedAt: string | null } | null; reviews: RunCardReview[]; deployments?: RunCardDeployment[]; timeline?: PloegPlayTimeline | null; ciTiming?: PloegPlayCITiming | null; shape?: PloegPlayShape | null };
export type RunCardRole = { role: string; writes: boolean | null; runs?: number; costUsd?: number; inputTokens?: number; outputTokens?: number };
export type RunCardTotals = { costStatus: 'observed' | 'reserved' | 'not_reported'; usageComplete: boolean | null; firstRunAt: string | null; lastRunAt: string | null } & Partial<Record<'costUsd' | 'authorizedUsd' | 'inputTokens' | 'outputTokens' | 'cacheReadInputTokens' | 'cacheCreationInputTokens' | 'turns' | 'toolCalls' | 'runs' | 'failedRuns' | 'rounds' | 'shifts' | 'runSeconds', number>>;
export type RunCardEvent = { at: string; kind: string; actor: string; detail: Record<string, string | number | boolean> };
/** The first deploy of a Work Item's merged plays to one environment. */
export type RunCardDeployment = { environment: string; firstDeployedAt: string | null; sha: string; url: string };
/** When the latest merged play reached production (`deploy`), or its merge when the project reports no deploys (`merge`). */
export type RunCardRelease = { at: string; source: string; environment: string };
/** The Work Item's usage so far while a Run is running (Ploeg ADR-0049): what finished Runs recorded plus the gateway's running total. A cost or token figure Ploeg could not read is absent. */
export type RunCardLive = { runningRuns: number; observedAt: string | null; runSeconds: number; usageComplete: boolean } & Partial<Record<'costUsd' | 'inputTokens' | 'outputTokens', number>>;
/** The facts a card's grade used, per subgrade (card contract P2b). `null` is a fact Ploeg does not know; `notCollected` names every input Ploeg has no source for yet, as `subgrade.input`. `missing` (formula 2026.3, Ploeg ADR-0061) names the inputs Ploeg can collect but has no fact for on this card, and is absent when Ploeg did not send it. */
export type RunCardGradeInputs = { reliability: { crackWeight: number | null; reverted: boolean | null }; durability: { daysLive: number | null; liveSince: string | null; reverts: number | null; hotfixes: number | null; survival: number | null }; delivery: { budgetShare: number | null; defectBounces: number | null; extraPlays: number | null; failedRuns: number | null }; review: { ciFirstGreen: boolean | null; findings: number | null; changeRequests: number | null; reviewRounds: number | null; reworkRounds: number | null }; notCollected: string[]; missing?: string[] };
/** A card's grade (card contract P2b): Ploeg computes it with a versioned formula (2026.1, 2026.2 with cracks, reverts and hotfixes, or 2026.3 counting rework rounds and missing inputs); Unfold only displays it. `inputs` is absent when Ploeg sent none or a shape Unfold cannot read. */
export type RunCardGrade = { formula: string; overall: number; provisional: boolean; subgrades: Partial<Record<'reliability' | 'durability' | 'delivery' | 'review', number>>; label: 'black' | 'gold' | null; qualifiers: string[]; inputs?: RunCardGradeInputs };
/** One confirmed crack (card contract P3): a bug traced back to this card, and its mend when someone fixed it. `weight`, `warranty` and the mend's `confirmedAt` stay absent when Ploeg does not send them. */
export type RunCardCrack = { id: string; bug: { workItemId: string | null; ref: string; title: string } | null; severity: string; share: string; discovery: string; proposedAt: string | null; confirmedAt: string | null; confirmedBy: string[]; disputed: boolean; weight?: number; warranty?: 'full' | 'half' | 'history'; mended: { at: string | null; by: string; pr: number | null; bySteward: boolean; confirmedAt?: string | null } | null };
/** A card's condition (card contract P3): cracked while a confirmed crack is open, mended once every crack was fixed. */
export type RunCardCondition = { state: 'cracked' | 'mended'; cracks: RunCardCrack[] };
/** A delivery gate on the Work Item's board (Ploeg ADR-0051). */
export type PloegGate = 'development' | 'test' | 'acceptance' | 'done';
/** Where the Work Item stands on its board's delivery gates and how it got there (Ploeg ADR-0051). `rightFirstTime` counts, per gate after development that the Work Item entered, the defect and unknown bounces that left it. */
export type RunCardGates = { current: PloegGate; history: { gate: PloegGate; enteredAt: string; leftAt: string | null }[]; bounces: { from: PloegGate; to: PloegGate; at: string; reason: string; actor: string }[]; rightFirstTime: Partial<Record<'test' | 'acceptance' | 'done', number>> };
/** The card's place in its epic's set (Ploeg ADR-0053). `children` is listed on the epic's own card only; `position` is null there. */
export type RunCardSet = { role: 'epic' | 'child'; epic: { workItemId: string | null; ref: string; title: string }; position: number | null; size: number; children: { workItemId: string; title: string; state: string; settled: boolean; cracked: boolean }[]; complete: boolean };
/** A Run card: one per Work Item, its pull requests as plays, as Unfold assembles it from Ploeg's delivery facts (root ADR-0030). Facts only; an unknown value is absent or null, never zero. `finish` is always `matte`; the browser derives the finish from `release`. `grade`, `condition`, `gates` and `set` are validated, and a shape the browser cannot read becomes null. `deployments`, `release`, `live`, `gates`, `evolved`, `set`, `flow`, `pipeline` and `shape`, and a play's `timeline`, `ciTiming` and `shape`, are absent when the card has none, and an unreadable one is null. */
export type RunCard = { workItemId: string; title: string; externalRef: string; url: string; team: string; target: { forge: string; owner: string; repo: string } | null; style: RunCardStyle; state: string; finish: 'matte'; grade: RunCardGrade | null; condition: RunCardCondition | null; steward: { name: string; source: string } | null; roster: { name: string; roles: string[] }[]; roles: RunCardRole[]; /** @deprecated The same list as `roles`, sent for one release (system ADR-0036). */ crew: RunCardRole[]; plays: RunCardPlay[]; totals: RunCardTotals; events: RunCardEvent[]; deployments?: RunCardDeployment[]; release?: RunCardRelease | null; live?: RunCardLive | null; gates?: RunCardGates | null; evolved?: true; set?: RunCardSet | null; flow?: RunCardFlow | null; pipeline?: RunCardPipeline | null; shape?: RunCardShape | null; demo: boolean };
export type RunCardView = { card: RunCard; demo: boolean; fetchedAt: string };
/** A Work Item named in an attribution. */
export type PloegCrackItem = { workItemId: string; title: string; externalRef: string };
/** The state of an attribution (Ploeg ADR-0052): proposed by the fixer, confirmed by a second person, disputed by the steward, unlinked by a referee, or evolved when the requirement changed. */
export type PloegCrackState = 'proposed' | 'confirmed' | 'disputed' | 'unlinked' | 'evolved';
/** One attribution of a bug Work Item to the card whose play caused it (Ploeg ADR-0052), as the crack API shows it. */
export type PloegCrack = { id: string; team: string; state: PloegCrackState; card: PloegCrackItem; bug: PloegCrackItem; play: number | null; severity: string | null; share: string | null; discovery: string | null; steward: string | null; note: string | null; proposedBy: string; proposedAt: string; confirmedBy: string[]; confirmedAt: string | null; disputeUntil: string | null; disputed: boolean; disputedBy: string | null; disputedAt: string | null; disputeReason: string | null; resolvedBy: string | null; resolvedAt: string | null; resolution: 'upheld' | 'unlinked' | null; evolvedBy: string | null; evolvedAt: string | null; mended: { at: string; by: string; pr: number; bySteward: boolean; confirmedAt: string | null; reopenedAt: string | null } | null };
/** An earlier merged play that touched a path the bug's fix touched. Ploeg only proposes it; a crack needs people. */
export type PloegCrackCandidate = { card: PloegCrackItem; play: number; repo: string; mergedAt: string; mergedBy: string; sharedFiles: number; share: number; files: string[]; reverted: boolean; attribution: PloegCrackState | null };
/** The candidates for a bug Work Item's cause: plays merged between `since` and `until`, the bug's creation. */
export type PloegCrackCandidates = { bug: PloegCrackItem; fixFiles: number; fixFilesTruncated: boolean; since: string; until: string; candidates: PloegCrackCandidate[] };
/** The caller in the attribution flow: the forge login Ploeg compares with stewards and proposers, whether they may take a step at all, and why not. */
export type PloegAttributionViewer = { login: string | null; canAct: boolean; reason: string };
export type PloegCracksView = { workItemId: string; cracks: PloegCrack[]; viewer: PloegAttributionViewer; demo: boolean; fetchedAt: string };
export type PloegCrackCandidatesView = { workItemId: string; crackCandidates: PloegCrackCandidates; demo: boolean; fetchedAt: string };
/** An attribution step: `propose` and `evolved` act on a bug Work Item, `confirm`, `dispute` and `resolve` on one of its cracks. */
export type PloegAttributionStep = 'propose' | 'evolved' | 'confirm' | 'dispute' | 'resolve';
/** What an attribution step returns: the attribution as Ploeg recorded it, or in the demo as Ploeg would record it, with nothing kept. */
export type PloegAttributionResult = { crack: PloegCrack; demo: boolean; message: string };
/** Cards for a binder or team page, and where they came from: Ploeg's card list, a bounded scan of recent Work Items, or the demo. */
export type RunCardList = { cards: RunCard[]; source: { kind: 'list' | 'scan' | 'demo'; scanned: number; truncated: boolean } };
export type PloegOverview ={ configured: boolean; available: boolean; demo: boolean; teams: PloegTeam[]; selectedTeam?: string; lanes?: Record<PloegLane, PloegPresentedPage>; fetchedAt?: string; trackerUrl?: string; message: string };

export class PloegError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.name = 'PloegError'; this.status = status; this.code = code; }
}

/** Unfold refused to send a call because the connected Ploeg does not serve a contract major this Unfold requires (system ADR-0044). Nothing reached Ploeg. */
export class PloegContractIncompatible extends PloegError {
  readonly unfold: string;
  readonly ploeg: string | null;
  readonly missing: PloegContractRequirement[];
  readonly served: PloegServedContract[];
  constructor(status: Extract<PloegCompatibility, { state: 'incompatible' }>) {
    super(503, 'ploeg_contract_incompatible', `Managed actions are paused, so Unfold sent nothing to Ploeg. ${status.message}`);
    this.name = 'PloegContractIncompatible'; this.unfold = status.unfold; this.ploeg = status.ploeg; this.missing = status.missing; this.served = status.served;
  }
}

/** The refusal for a call to Ploeg while `gate` reports an incompatible Ploeg, or undefined while calls may be sent. */
export function contractRefusal(gate: PloegContractGate | undefined): PloegContractIncompatible | undefined {
  const status = gate?.status;
  return status?.state === 'incompatible' ? new PloegContractIncompatible(status) : undefined;
}

/**
 * Ploeg's own refusal of an operator call made for an onboarding step, as Ploeg answered it: its status, code and
 * message, and the rest of its `error` object in `detail` (failed checks, the static entry that routes a Scope, the
 * binding that already exists), so the step can show what Ploeg checked.
 */
export class PloegOperatorRefusal extends PloegError {
  readonly detail: Record<string, unknown>;
  constructor(status: number, code: string, message: string, detail: Record<string, unknown>) { super(status, code, message); this.name = 'PloegOperatorRefusal'; this.detail = detail; }
}

/** What an onboarding step's read route told Unfold: Ploeg serves the step, it does not, it could not be asked (null), or it serves the step and refused the read with this code. */
export type StepRead = boolean | null | { refused: string };

/** Ploeg refused an Ask because the scope's Ask Allowance cannot cover another one (system ADR-0031, Ploeg ADR-0082). `resetAt` is when the next period opens. */
export class AskAllowanceUsedUp extends PloegError {
  readonly resetAt: string;
  constructor(resetAt: string) { super(402, 'allowance_exhausted', 'Ask Allowance used up.'); this.name = 'AskAllowanceUsedUp'; this.resetAt = resetAt; }
}
/** A Team's Ask Allowance for the current month, as Ploeg reports it. */
export type PloegAskAllowance = { limitUsd: number; settledUsd: number; heldUsd: number; remainingUsd: number; resetAt: string; askCount: number; askBudgetUsd: number; asksEnabled: boolean };
/** Ploeg refused a chat message because the scope's chat allowance cannot cover it (Ploeg ADR-0115, Unfold ADR 0049, proposed). `resetAt` is when the next period opens. */
export class ChatAllowanceUsedUp extends PloegError {
  readonly resetAt: string;
  readonly allowance: PloegChatAllowance | null;
  constructor(resetAt: string, allowance: PloegChatAllowance | null = null) { super(402, 'allowance_exhausted', 'Chat allowance used up.'); this.name = 'ChatAllowanceUsedUp'; this.resetAt = resetAt; this.allowance = allowance; }
}
/** A scope's chat allowance for the current period, as Ploeg reports it with `purpose: "chat"`. */
export type PloegChatAllowance = { scopeKind: string; scopeId: string; periodStart: string; resetAt: string; limitUsd: number; settledUsd: number; heldUsd: number; remainingUsd: number; chatCount: number; chatBudgetUsd: number; chatsEnabled: boolean };
/** An admitted chat message: Ploeg's chat record, its key capped at `budgetUsd`, the models it may call, and the allowance after admission. `key` is shown once. */
export type PloegChatGrant = { chatId: string; runId: string; team: string; budgetUsd: number; key: string; models: string[]; expiresAt: string; allowance: PloegChatAllowance | null };
/** A chat message's state and spend as Ploeg last read it. */
export type PloegChatRecord = { chatId: string; state: 'open' | 'finished' | 'expired'; costStatus: PloegCostStatus; usd: number | null };
/** An admitted Ask's key and allowance. `key` is shown once; Unfold calls its own gateway with it. */
export type PloegAskGrant = { askId: string; key: string; models: string[]; expiresAt: string; allowance: PloegAskAllowance | null };
/** How sure a cost figure from Ploeg is (system ADR-0036): still moving, settled once but correctable, final, or not known. */
export type PloegCostStatus = 'observed' | 'provisional' | 'settled' | 'unknown';
/** An Ask's spend as Ploeg last read it. */
export type PloegAskSpend = { state: 'open' | 'finished' | 'expired'; costStatus: PloegCostStatus; usd: number | null };

const askRole = 'ask';
const sessionRole = 'operator';
const states: PloegState[] = ['ingested', 'queued', 'leased', 'done', 'needs_human', 'awaiting_review', 'stale', 'withdrawn', 'proposed'];
/** The Hold a Ploeg record reports: `heldUsd` since system ADR-0036, `reservedUsd` from an older Ploeg. */
export function heldUsd(data: Record<string, unknown>): unknown { return data.heldUsd ?? data.reservedUsd; }
/** Work Item states a newer Ploeg sends under a new name (system ADR-0036), read as the name this client uses until every Ploeg it talks to sends the new one. */
export const ploegStateAliases: Readonly<Record<string, PloegState>> = Object.freeze({ active: 'leased' });
/** Reads a Work Item state from Ploeg, accepting `active` as the newer name of `leased`; undefined for a state this client does not know. */
export function ploegState(value: unknown): PloegState | undefined {
  if (typeof value !== 'string') return undefined;
  if (Object.hasOwn(ploegStateAliases, value)) return ploegStateAliases[value];
  return states.includes(value as PloegState) ? value as PloegState : undefined;
}
const runStates: PloegRun['state'][] = ['pending', 'running', 'finished'];
const costStatuses: PloegCostStatus[] = ['observed', 'provisional', 'settled', 'unknown'];
const runCostStatuses = costStatuses;
const askStates: PloegAskSpend['state'][] = ['open', 'finished', 'expired'];
const askCostStatuses = costStatuses;
const closedStates: PloegState[] = ['done', 'withdrawn'];
const spanningFilters: Record<'open' | 'closed' | 'all', PloegState[]> = { open: states.filter(state => !closedStates.includes(state)), closed: closedStates, all: states };
const newestFirstFilters = new Set<PloegItemFilter>(['open', 'closed']);
/** The providers Ploeg records on work that did not come from a tracker: its own follow-ups and readings, and work an operator admitted. */
const untrackedProviders: ReadonlySet<string> = new Set(['ploeg', 'manual']);
const trackerTaskPages = 5;
const invalid = () => new PloegError(502, 'ploeg_response', 'Ploeg returned an unsupported operator response.');
const errorCode = (value: unknown): string | undefined => { const code = (value as { code?: unknown } | null | undefined)?.code; return typeof code === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(code) ? code : undefined; };
/** Logs why an operator request failed without an answer Unfold could read: the route, never its query or the error's message, which may carry response data. */
function logUnreachable(path: string, method: string, error: unknown, elapsedMs: number): void {
  const name = error instanceof Error && /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : 'unknown';
  const cause = errorCode(error instanceof Error ? error.cause : undefined) ?? errorCode(error);
  console.error(JSON.stringify({ level: 'warn', event: 'ploeg.unreachable', method, route: path.split('?')[0].slice(0, 200), error: name, ...(cause ? { cause } : {}), elapsedMs }));
}
function logCredentialRefused(path: string, method: string): void {
  console.error(JSON.stringify({ level: 'warn', event: 'ploeg.credential_refused', method, route: path.split('?')[0].slice(0, 200) }));
}
const forgeLogin = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const identifier = (value: unknown): string => { if (typeof value !== 'string' || !/^[1-9][0-9]{0,19}$/.test(value)) throw invalid(); return value; };
function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid(); return value as Record<string, unknown>; }
function field(value: unknown, max = 512): string { if (typeof value !== 'string' || value.length > max || value.includes('\0')) throw invalid(); return value; }
function numeric(value: unknown, integer = false): number { if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (integer && !Number.isSafeInteger(value))) throw invalid(); return value; }
function boolean(value: unknown): boolean { if (typeof value !== 'boolean') throw invalid(); return value; }
function nullable<T>(value: unknown, parse: (value: unknown) => T): T | null { return value === null ? null : parse(value); }
function optionalText(value: unknown, max: number): string { return value === undefined ? '' : field(value, max); }
function timestamp(value: unknown): string { const text = field(value, 64); if (!text || !Number.isFinite(Date.parse(text))) throw invalid(); return text; }
function array<T>(value: unknown, parse: (value: unknown) => T, max = 500): T[] { if (!Array.isArray(value) || value.length > max) throw invalid(); return value.map(parse); }
function link(value: unknown): string {
  const text = field(value, 4096);
  if (!text) return '';
  try {
    const url = new URL(text);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || [...url.searchParams.keys()].some(key => /token|password|secret|api.?key|signature/i.test(key))) return '';
    return url.href;
  } catch { return ''; }
}
function envelope(value: unknown, versions: unknown[] = ['1.0']): Record<string, unknown> { const data = record(value); if (!versions.includes(data.schemaVersion)) throw invalid(); return data; }
const refusalCodes: PloegRefusalCode[] = ['label_missing', 'label_not_allowed', 'label_unregistered', 'multiple_labels', 'labels_unread', 'no_board_rule', 'target_not_ready', 'binding_paused', 'unclassified'];
const refusalCodesAhead: PloegRefusalCode[] = ['team_unknown', 'team_missing', 'team_cannot_write', 'budget_exhausted', 'harness_refuses_repository'];
function routeRefusal(value: unknown): Omit<PloegRefusal, 'board' | 'url' | 'link'> {
  const data = record(value);
  const code = field(data.code, 64);
  return { provider: field(data.provider, 128), externalId: field(data.externalId, 256), externalScope: field(data.externalScope, 512), team: field(data.team, 128), title: field(data.title, 4096), labels: array(data.labels, entry => field(entry, 512), 200), code: (refusalCodes as string[]).includes(code) || (refusalCodesAhead as string[]).includes(code) ? code as PloegRefusalCode : 'unclassified', reason: field(data.reason, 4096), allowedLabels: array(data.allowedLabels, entry => field(entry, 512), 200), refusedAt: timestamp(data.refusedAt) };
}
const readinessValues: PloegConnectionRepository['readiness'][] = ['ready', 'not_ready', 'unknown'];
const webhookValues: PloegConnectionBoard['webhook'][] = ['present', 'undelivered', 'missing', 'unreadable', 'unresolved', 'unchecked'];
function known<T extends string>(value: unknown, values: T[], fallback: T): T { const text = field(value, 64); return (values as string[]).includes(text) ? text as T : fallback; }
function connectionRepository(value: unknown): PloegConnectionRepository {
  const data = record(value);
  return { key: field(data.key, 512), label: nullable(data.label, entry => field(entry, 256)), forge: field(data.forge, 128), owner: field(data.owner, 256), repo: field(data.repo, 256), baseBranch: field(data.baseBranch, 256), readiness: known(data.readiness, readinessValues, 'unknown'), reason: field(data.reason, 4096), lastForgeEventAt: nullable(data.lastForgeEventAt, timestamp), boards: array(data.boards, entry => field(entry, 512), 500), ...(typeof data.prepareAvailable === 'boolean' ? { prepareAvailable: data.prepareAvailable } : {}) };
}
function connectionBoard(value: unknown): Omit<PloegConnectionBoard, 'sources'> {
  const data = record(value);
  const text = (entry: unknown) => field(entry, 512);
  return { tracker: field(data.tracker, 64), name: field(data.name, 512), projectId: nullable(data.projectId, text), team: nullable(data.team, text), repository: nullable(data.repository, text), default: nullable(data.default, text), allow: array(data.allow, text, 200), webhook: known(data.webhook, webhookValues, 'unchecked'), teams: array(data.teams, entry => { const t = record(entry); return { team: field(t.team, 128), assignees: array(t.assignees, raw => { const a = record(raw); return { username: field(a.username, 256), shared: nullable(a.shared, boolean) }; }, 100) }; }, 100) };
}
const targetText = (target: { owner: string; repo: string; baseBranch: string }) => `${target.owner}/${target.repo}${target.baseBranch ? `@${target.baseBranch}` : ''}`;
function team(value: unknown): PloegTeam {
  const data = record(value);
  return { id: field(data.id, 100), paused: nullable(data.paused, boolean), queueDepth: numeric(data.queueDepth, true), roles: array(data.roles, value => { const role = record(value); return { id: field(role.id, 100), queueDepth: numeric(role.queueDepth, true), ...roleHarness(role.harness), ...roleAgents(role.harnesses), ...roleFacts(role) }; }, 100), assignees: data.assignees === undefined || data.assignees === null ? [] : array(data.assignees, value => field(value, 256), 100).filter(Boolean), pinnedScopes: data.pinnedScopes === undefined || data.pinnedScopes === null ? [] : array(data.pinnedScopes, value => field(value, 256), 500).filter(Boolean), ...spendCapOf(data.spendCap), ...prepareCapOf(data.prepareRepository), ...maxVersionsOf(data.maxVersions), ...(data.roleChoices === true ? { roleChoices: true as const } : {}), ...(data.handOver === true ? { handOver: true as const } : {}), ...(data.rolesByLabel === true ? { rolesByLabel: true as const } : {}), ...(data.trials === true ? { trials: true as const } : {}) };
}
const harnessKey = /^[a-z0-9][a-z0-9._-]{0,63}(\/[a-z0-9][a-z0-9._-]{0,63})?$/;
function roleHarness(value: unknown): { harness?: string | null } {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object') return { harness: null };
  const { name } = record(value);
  return { harness: typeof name === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(name) ? name : null };
}
/** The key under which a Ploeg before 0.2.0-rc.298 offered a person's own agent without a sandbox (Ploeg ADR-0230). Unfold never offers that. */
const personAsHarness = 'own-computer';
function roleAgents(value: unknown): { agents?: PloegRoleAgent[] } {
  if (!Array.isArray(value)) return {};
  return { agents: value.slice(0, 50).flatMap(entry => {
    const { key, qualification, default: standard, ownComputer } = record(entry);
    return typeof key === 'string' && harnessKey.test(key) && key !== personAsHarness ? [{ key, standard: standard === true, qualified: qualification === 'qualified', ...(ownComputer === true ? { ownComputer } : {}) }] : [];
  }) };
}
function maxVersionsOf(value: unknown): { maxVersions?: number } { return Number.isSafeInteger(value) && (value as number) > 1 ? { maxVersions: value as number } : {}; }
function spendCapOf(value: unknown): { spendCap?: TeamSpendCap | null } { const cap = teamSpendCap(value); return cap === undefined ? {} : { spendCap: cap }; }
function prepareCapOf(value: unknown): { prepareCapUsd?: number } { const cap = record(value ?? {}).maxBudgetUsd; return typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? { prepareCapUsd: cap } : {}; }
function shift(value: unknown): PloegShift {
  const data = record(value);
  return { id: identifier(data.id), workItemId: identifier(data.workItemId), team: field(data.team, 100), branch: field(data.branch), round: numeric(data.round, true), budgetUsd: numeric(data.budgetUsd), spentUsd: numeric(data.spentUsd), reservedUsd: numeric(heldUsd(data)), openedAt: timestamp(data.openedAt), closedAt: nullable(data.closedAt, timestamp), closeReason: field(data.closeReason, 16000) };
}
function blocker(value: unknown): PloegBlocker {
  const data = record(value);
  return { provider: field(data.provider, 100), externalId: field(data.externalId, 512), title: field(data.title, 4096), workItemId: nullable(data.workItemId, identifier) };
}
function item(value: unknown): PloegItem {
  const data = record(value);
  const state = ploegState(data.state);
  if (!state || typeof data.priority !== 'number' || !Number.isSafeInteger(data.priority)) throw invalid();
  const result = { id: identifier(data.id), provider: field(data.provider, 100), externalId: field(data.externalId, 512), revision: field(data.revision, 512), team: field(data.team, 100), state, title: field(data.title, 4096), description: field(data.description, 16384), url: link(data.url), priority: data.priority, attempts: numeric(data.attempts, true), infraFailures: numeric(data.infraFailures, true), nextEligibleAt: nullable(data.nextEligibleAt, timestamp), createdAt: timestamp(data.createdAt), updatedAt: timestamp(data.updatedAt), target: nullable(data.target, value => { const target = record(value); return { forge: field(target.forge, 100), owner: field(target.owner), repo: field(target.repo), baseBranch: field(target.baseBranch) }; }), latestShift: nullable(data.latestShift, shift), lease: nullable(data.lease, value => { const lease = record(value); return { expiresAt: timestamp(lease.expiresAt), renewedAt: timestamp(lease.renewedAt) }; }), ...(data.pullRequest === undefined ? {} : { pullRequest: nullable(data.pullRequest, pullRequest) }) };
  if (result.latestShift && (result.latestShift.workItemId !== result.id || result.latestShift.team !== result.team)) throw invalid();
  return { ...result, ...provenance(data), ...versionFacts(data), ...answerFacts(data), ...chosenRoles(data.roles), ...(data.waitingForClient === undefined ? {} : { waitingForClient: nullable(data.waitingForClient, clientWait) }), ...(data.waitingFor === undefined ? {} : { waitingFor: array(data.waitingFor, blocker, 50) }), ...(data.premiseCheck === undefined ? {} : { premiseCheck: nullable(data.premiseCheck, premiseCheck) }), ...(data.ownWork === undefined ? {} : { ownWork: ownWork(data.ownWork) }) };
}
function premiseCheck(value: unknown): PloegPremiseCheck {
  const data = record(value);
  return { verdict: nullable(data.verdict, entry => field(entry, 32)), question: field(data.question, 4096), reason: field(data.reason, 4096), checkedAt: nullable(data.checkedAt, timestamp) };
}
function clientWait(value: unknown): PloegClientWait {
  const data = record(value);
  if (data.reason !== 'start_from_claude_code') throw invalid();
  return { reason: 'start_from_claude_code', ...(typeof data.harness === 'string' && data.harness ? { harness: field(data.harness, 128) } : {}), ...(data.runsOn === 'own-computer' ? { runsOn: data.runsOn } : {}), message: field(data.message, 4096), actsFor: nullable(data.actsFor, entry => field(entry, 256)), handedBy: nullable(data.handedBy, entry => field(entry, 256)), runId: identifier(typeof data.runId === 'number' ? String(data.runId) : data.runId), role: field(data.role, 100), round: numeric(data.round, true), writes: boolean(data.writes) };
}
const mergeStates: PloegMergeState[] = ['clean', 'conflicted', 'unknown'];
const agentVerdicts = ['approve', 'request_changes', 'inconclusive'] as const;
/** The values of each enum in Ploeg's operator contract that this client accepts; `test/ploeg-contract.test.ts` checks them against Ploeg's published schema. */
const findingAnswerStatuses = ['fixed', 'disagree', 'out_of_scope', 'deferred'] as const;
export const ploegAccepted = Object.freeze({ findingAnswerStatuses, workItemStates: [...states, ...Object.keys(ploegStateAliases)], runStates, runCostStatuses, askStates, askCostStatuses, mergeStates, refusalCodes, refusalCodesAhead });
function pullRequestBeside(value: unknown): PullRequestBeside {
  const data = record(value);
  const paths = (entry: unknown) => entry === undefined ? [] : array(entry, path => field(path, 4096), 20);
  return { number: numeric(data.number, true), url: data.url === undefined ? '' : link(data.url), head: field(data.head, 128), shared: paths(data.shared), conflicts: paths(data.conflicts), goesFirst: data.goesFirst === true };
}
function pullRequestFit(value: unknown): PullRequestFit {
  const data = record(value);
  const asked = data.asked === undefined || data.asked === null ? [] : array(data.asked, number => numeric(number, true), 20);
  return { headSha: field(data.headSha, 128), checkedAt: timestamp(data.checkedAt), untried: numeric(data.untried, true), beside: array(data.beside, pullRequestBeside, 50), ...(asked.length ? { asked } : {}) };
}
function pullRequest(value: unknown): PloegPullRequest {
  const data = record(value);
  const number = data.number === undefined || data.number === null ? null : numeric(data.number, true);
  if (number === 0) throw invalid();
  const mergeState = data.mergeState === undefined ? null : field(data.mergeState, 32);
  const agentVerdict = agentVerdicts.find(entry => entry === data.agentVerdict);
  return { url: data.url === undefined ? '' : link(data.url), number, mergeState: mergeStates.includes(mergeState as PloegMergeState) ? mergeState as PloegMergeState : null, baseBranch: data.baseBranch === undefined || data.baseBranch === null ? null : field(data.baseBranch, 1024) || null, headSha: optionalText(data.headSha, 128), checkedAt: data.checkedAt === undefined || data.checkedAt === null ? null : timestamp(data.checkedAt), ...(data.draft === true ? { draft: true as const } : {}), ...(data.mergedAt === undefined || data.mergedAt === null ? {} : { mergedAt: timestamp(data.mergedAt) }), ...(agentVerdict ? { agentVerdict } : {}), ...(data.fit === undefined || data.fit === null ? {} : { fit: pullRequestFit(data.fit) }) };
}
/** The first version of the task a Work Item works on: itself, unless it is another version. */
export const taskOf = ({ id, versionOf }: Pick<PloegItem, 'id' | 'versionOf'>): string => versionOf ?? id;
const chosenHarness = (value: unknown) => typeof value === 'string' && harnessKey.test(value) ? value : null;
const answerFacts = ({ awaitsAnswerTaken }: Record<string, unknown>): Pick<PloegItem, 'awaitsAnswerTaken'> => typeof awaitsAnswerTaken === 'boolean' ? { awaitsAnswerTaken } : {};
function versionFacts({ harness, versionOf, awaitsChoice }: Record<string, unknown>): Pick<PloegItem, 'harness' | 'versionOf' | 'awaitsChoice'> {
  const chosen = chosenHarness(harness), first = ref(versionOf);
  return { ...(chosen ? { harness: chosen } : {}), ...(first ? { versionOf: first } : {}), ...(typeof awaitsChoice === 'boolean' ? { awaitsChoice } : {}) };
}
function versionsOf(value: unknown): { versions?: PloegVersion[] } {
  const versions = entries(value, 50).flatMap(entry => {
    const workItemId = ref(entry.workItemId), state = ploegState(entry.state);
    return workItemId && state ? [{ workItemId, harness: chosenHarness(entry.harness), state, trial: Boolean(shortText(entry.trial, 64)), choice: versionChoice(entry) }] : [];
  });
  return versions.length > 1 ? { versions } : {};
}
function provenance(data: Record<string, unknown>): Pick<PloegItem, 'sourceWorkItemId' | 'createdKind' | 'ready'> {
  const source = data.sourceWorkItemId ?? data.source_work_item_id;
  const kind = data.createdKind ?? data.kind;
  const sourceId = typeof source === 'string' && /^[1-9][0-9]{0,19}$/.test(source) ? source : typeof source === 'number' && Number.isSafeInteger(source) && source > 0 ? String(source) : undefined;
  return { ...(sourceId ? { sourceWorkItemId: sourceId } : {}), ...(typeof kind === 'string' && /^[a-z_]{1,32}$/.test(kind) ? { createdKind: kind } : {}), ...(typeof data.ready === 'boolean' ? { ready: data.ready } : {}) };
}
const reportedCacheReads = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? { cacheReadInputTokens: value } : {};
const reportedModels = (value: unknown) => {
  const models = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).filter(model => model.trim() && model.length <= 256) : [];
  return models.length ? { models } : {};
};
function run(value: unknown): PloegRun {
  const data = record(value);
  if (!(runStates as string[]).includes(data.state as string) || !(runCostStatuses as string[]).includes(data.costStatus as string)) throw invalid();
  const usage = nullable(data.usage, (value): NonNullable<PloegRun['usage']> => { const usage = record(value); return { ...Object.fromEntries(['inputTokens', 'outputTokens', 'costUsd'].filter(key => usage[key] !== undefined).map(key => [key, numeric(usage[key], key !== 'costUsd')])), ...reportedCacheReads(usage.cacheReadInputTokens), ...reportedModels(usage.modelUsage) }; });
  if (data.costStatus !== 'unknown' && usage?.costUsd === undefined) throw invalid();
  return { id: identifier(data.id), workItemId: identifier(data.workItemId), shiftId: nullable(data.shiftId, identifier), team: field(data.team, 100), role: field(data.role, 100), round: numeric(data.round, true), writes: boolean(data.writes), state: data.state as PloegRun['state'], startedAt: nullable(data.startedAt, timestamp), finishedAt: nullable(data.finishedAt, timestamp), expiresAt: nullable(data.expiresAt, timestamp), outcome: nullable(data.outcome, value => field(value, 100)), summary: field(data.summary, 64000), stuckReason: field(data.stuckReason, 16000), links: array(data.links, link, 100).filter(Boolean), findings: field(data.findings, 64000), verdict: field(data.verdict, 100), problem: optionalText(data.problem, 16000), solution: optionalText(data.solution, 16000), failureReason: nullable(data.failureReason, value => field(value, 16000)), authorizedUsd: numeric(data.authorizedUsd), usage, costStatus: data.costStatus as PloegRun['costStatus'], keyAlias: nullable(data.keyAlias, value => field(value, 512)), ...limitsOf(data.limits), ...harnessOf(data.harness), ...harnessDetailOf(data), ...configuredModelOf(data), ...insteadOfModel(data), ...runMadeAgent(data.agent), ...runEquipment(data.equipment), ...blackboardOf(data) };
}
function markAsking<T extends { id: string }>(entry: T, askingRuns: ReadonlySet<string>): T & PloegAskingRun { return askingRuns.has(entry.id) ? { ...entry, askedPerson: true } : entry; }
const questionRecipients = ['person', 'reviewer', 'next_run'] as const;
const findingSeverities = ['blocking', 'should_fix', 'nit'] as const;
const disagreementVerdicts = ['approve', 'request_changes', 'none'] as const;
const runId = /^[1-9][0-9]{0,18}$/;
function pick<T extends string>(value: unknown, allowed: readonly T[]): T | null { return typeof value === 'string' && allowed.includes(value as T) ? value as T : null; }
function shortText(value: unknown, max: number): string { return typeof value === 'string' && value.trim() && value.length <= max && !value.includes('\0') ? value.trim() : ''; }
function wholeNumber(value: unknown): number | null { return Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : null; }
function ref(value: unknown): string { const text = typeof value === 'number' ? String(value) : value; return typeof text === 'string' && runId.test(text) ? text : ''; }
function entries(value: unknown, limit: number): Record<string, unknown>[] { return Array.isArray(value) ? value.slice(0, limit).filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry)) : []; }
function blackboardOf(data: Record<string, unknown>): PloegBlackboardRun {
  return data.shadow === true ? { shadow: true } : {};
}
function finding(data: Record<string, unknown>): PloegFinding | null {
  const id = shortText(data.id, 128), title = shortText(data.title, 4096), run = ref(data.runId), round = wholeNumber(data.round);
  if (!id || !title || !run || round === null) return null;
  const answerData = data.answer && typeof data.answer === 'object' && !Array.isArray(data.answer) ? data.answer as Record<string, unknown> : null;
  const status = answerData ? pick(answerData.status, findingAnswerStatuses) : null;
  const answer = answerData && status && ref(answerData.runId) ? { status, ...(shortText(answerData.reason, 4096) ? { reason: shortText(answerData.reason, 4096) } : {}), runId: ref(answerData.runId), role: shortText(answerData.role, 100), round: wholeNumber(answerData.round) ?? 0 } : null;
  const severity = pick(data.severity, findingSeverities);
  const line = wholeNumber(data.line);
  return { id, shiftId: ref(data.shiftId) || null, runId: run, role: shortText(data.role, 100), round, lastRaisedRound: wholeNumber(data.lastRaisedRound) ?? round, shadow: data.shadow === true, ...(severity ? { severity } : {}), title, ...(shortText(data.body, 16000) ? { body: shortText(data.body, 16000) } : {}), ...(shortText(data.path, 1024) ? { path: shortText(data.path, 1024) } : {}), ...(line ? { line } : {}), answer, unanswered: !answer && data.unanswered === true };
}
function saidMessage(data: Record<string, unknown>): PloegSaid | null {
  const id = ref(data.id), runId = ref(data.runId), text = shortText(data.text, 2000), saidAt = moment(data.saidAt);
  return id && runId && text && saidAt ? { id, runId, role: shortText(data.role, 100), round: wholeNumber(data.round) ?? 0, to: shortText(data.to, 64), text, saidAt } : null;
}
function questionOptions(value: unknown): PloegQuestionOption[] {
  const options = entries(value, 4).map(entry => ({ answer: shortText(entry.answer, 1000), consequence: shortText(entry.consequence, 2000), advised: entry.advised === true })).filter(option => option.answer);
  return options.length > 1 ? options : [];
}
function earlierAnswer(data: Record<string, unknown>): PloegEarlierAnswer | null {
  const workItemId = ref(data.workItemId), questionId = shortText(data.questionId, 128), text = shortText(data.text, 4096), answer = shortText(data.answer, 4096);
  return workItemId && questionId && text && answer ? { workItemId, questionId, text, answer, answeredAt: moment(data.answeredAt) } : null;
}
function question(data: Record<string, unknown>): PloegQuestion | null {
  const id = shortText(data.id, 128), text = shortText(data.text, 4096), run = ref(data.runId), to = pick(data.to, questionRecipients);
  if (!id || !text || !run || !to) return null;
  const options = questionOptions(data.options), background = shortText(data.background, 8000);
  return { id, shiftId: ref(data.shiftId) || null, runId: run, role: shortText(data.role, 100), round: wholeNumber(data.round) ?? 0, to, text, answer: shortText(data.answer, 4096) || null, answeredBy: shortText(data.answeredBy, 256) || null, waitingForPerson: data.waitingForPerson === true, ...(options.length ? { options } : {}), ...(background ? { background } : {}) };
}
function disagreement(data: Record<string, unknown>): PloegReviewDisagreement | null {
  const shiftId = ref(data.shiftId), shadowRunId = ref(data.shadowRunId), round = wholeNumber(data.round);
  const primaryVerdict = pick(data.primaryVerdict, disagreementVerdicts), shadowVerdict = pick(data.shadowVerdict, disagreementVerdicts);
  if (!shiftId || !shadowRunId || round === null || !primaryVerdict || !shadowVerdict) return null;
  return { shiftId, round, shadowRunId, shadowRole: shortText(data.shadowRole, 100), primaryVerdict, shadowVerdict };
}
function resumeOffer(value: unknown): PloegResumeOffer | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const shiftId = ref(data.shiftId), askedRound = wholeNumber(data.askedRound), fromRound = wholeNumber(data.fromRound);
  const money = (entry: unknown) => typeof entry === 'number' && Number.isFinite(entry) && entry >= 0 ? entry : null;
  const roundCapUsd = money(data.roundCapUsd), poolUsd = money(data.poolUsd);
  if (!shiftId || !askedRound || !fromRound || roundCapUsd === null || poolUsd === null || typeof data.ready !== 'boolean') return null;
  const waitingQuestionIds = Array.isArray(data.waitingQuestionIds) ? data.waitingQuestionIds.filter((entry): entry is string => typeof entry === 'string' && /^q[1-9][0-9]{0,18}-[1-9][0-9]{0,3}$/.test(entry)).slice(0, 50) : [];
  const reason = pick(data.reason, resumeReasons);

  return { shiftId, askedRound, fromRound, roundCapUsd, poolUsd, ready: data.ready, waitingQuestionIds, ...(reason ? { reason } : {}) };
}
const takeOverStates = ['yielding', 'taken_over', 'handed_back', 'ended'] as const;
const resumeReasons = ['question_for_person', 'taken_over'] as const;
const commitSha = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
/** Reads a Work Item's take-over (Ploeg ADR-0142); null when Ploeg sent none or one Unfold cannot read. */
export function takeOverOf(value: unknown): PloegTakeOver | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const id = ref(data.id), shiftId = ref(data.shiftId), round = wholeNumber(data.round);
  const state = pick(data.state, takeOverStates);
  const by = shortText(data.by, 256), requestedAt = moment(data.requestedAt);
  if (!id || !shiftId || round === null || !state || !by || !requestedAt) return null;
  const sha = (entry: unknown) => typeof entry === 'string' && commitSha.test(entry) ? entry : null;
  return { id, state, by, shiftId, round, branch: shortText(data.branch, 512), requestedAt, yieldedAt: moment(data.yieldedAt), commit: sha(data.commit), workInProgress: sha(data.workInProgress), pushed: typeof data.pushed === 'boolean' ? data.pushed : null, detail: shortText(data.detail, 4096) || null, handedBackAt: moment(data.handedBackAt), handedBackShiftId: ref(data.handedBackShiftId) || null };
}
function moment(value: unknown): string | null { return typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value)) ? value : null; }
function harnessOf(value: unknown): { harness?: string | null } {
  if (value === undefined) return {};
  return { harness: typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(value) ? value : null };
}
function harnessDetailOf({ harnessProfile, harnessVersion }: Record<string, unknown>): Pick<PloegRun, 'harnessProfile' | 'harnessVersion'> {
  return {
    ...(typeof harnessProfile === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(harnessProfile) ? { harnessProfile } : {}),
    ...(typeof harnessVersion === 'string' && harnessVersion.trim() ? { harnessVersion: harnessVersion.trim().slice(0, 128) } : {}),
  };
}
/** Reads the blackboard lists of a Work Item detail (Ploeg ADR-0121), each only when Ploeg sent it, dropping entries Unfold cannot read. */
function blackboardDetail(data: Record<string, unknown>): PloegBlackboard {
  const out: PloegBlackboard = {};
  if (Array.isArray(data.findings)) out.findings = entries(data.findings, 500).map(finding).filter((entry): entry is PloegFinding => entry !== null);
  if (Array.isArray(data.questions)) out.questions = entries(data.questions, 200).map(question).filter((entry): entry is PloegQuestion => entry !== null);
  if (Array.isArray(data.earlierAnswers)) out.earlierAnswers = entries(data.earlierAnswers, 10).map(earlierAnswer).filter((entry): entry is PloegEarlierAnswer => entry !== null);
  if (typeof data.liveMessages === 'boolean') out.liveMessages = data.liveMessages;
  if (Array.isArray(data.messages)) out.messages = entries(data.messages, 500).map(saidMessage).filter((entry): entry is PloegSaid => entry !== null);
  if (data.resume !== undefined) out.resume = resumeOffer(data.resume);
  if (data.takeOver !== undefined) out.takeOver = takeOverOf(data.takeOver);
  if (Array.isArray(data.reviewDisagreements)) out.reviewDisagreements = entries(data.reviewDisagreements, 200).map(disagreement).filter((entry): entry is PloegReviewDisagreement => entry !== null);
  return out;
}
function limitsOf(value: unknown): { limits?: PloegRunLimits } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const data = value as Record<string, unknown>;
  if (typeof data.promptStartedAt !== 'string' || data.promptStartedAt.length > 64 || !Number.isFinite(Date.parse(data.promptStartedAt))) return {};
  const seconds = (entry: unknown) => typeof entry === 'number' && Number.isFinite(entry) && entry > 0 && entry <= 604_800 ? entry : undefined;
  const promptSeconds = seconds(data.promptSeconds), idleSeconds = seconds(data.idleSeconds);
  return { limits: { ...(promptSeconds ? { promptSeconds } : {}), ...(idleSeconds ? { idleSeconds } : {}), promptStartedAt: data.promptStartedAt } };
}
function checkpoint(value: unknown): PloegCheckpoint { const data = record(value); return { id: identifier(data.id), workItemId: identifier(data.workItemId), phase: field(data.phase, 100), branch: field(data.branch), prUrl: link(data.prUrl), createdAt: timestamp(data.createdAt), nodeName: field(data.nodeName), podUid: field(data.podUid) }; }
function attributionOf(value: unknown): Record<string, string> {
  const data = record(value);
  return Object.fromEntries(['consumer', 'actor', 'actingUser', 'via', 'confirmation'].filter(key => data[key] !== undefined).map(key => [key, field(data[key], 256)]));
}
function auditDetail(value: unknown): Record<string, unknown> {
  const data = record(value);
  const parsers: Record<string, (value: unknown) => unknown> = { shiftId: identifier, round: value => numeric(value, true), role: value => field(value, 100), writes: boolean, authorizedUsd: numeric, phase: value => field(value, 100), reason: value => field(value, 4096), closed: value => value === true, infraFailures: value => numeric(value, true), attribution: attributionOf, harness: value => field(value, 64), actsFor: value => field(value, 256) };
  return Object.fromEntries(Object.entries(parsers).filter(([key]) => data[key] !== undefined).map(([key, parse]) => [key, parse(data[key])]));
}
function event(value: unknown): PloegEvent { const data = record(value); return { id: identifier(data.id), at: timestamp(data.at), actor: field(data.actor, 256), action: field(data.action, 256), workItemId: identifier(data.workItemId), team: field(data.team, 100), detail: record(auditDetail(data.detail)) }; }
export const ploegWindows: PloegWindow[] = ['24h', '7d', '30d'];
const workKeys = ['queued', 'leased', 'awaitingReview', 'needsHuman', 'proposed', 'withdrawn', 'done', 'stale'] as const;
const runKeys = ['pending', 'running', 'finished', 'failed', 'stuck'] as const;
const fitKeys = ['tried', 'fits', 'fitsAfterTurn', 'conflicts', 'conflictsAfterTurn', 'conflictedInReview'] as const;
const decisionKinds: PloegDecision[] = ['approve', 'reject', 'cancel'];
const pageSize = 25;
/** The rows of an earlier page, larger than the first so that a list reaches the start of a time range in few reads. */
const olderPageSize = 100;
/** The rows of one read when a whole period of Runs is added up, the most Ploeg returns at once. */
const runsPerRead = 200;
/** The rows read at each step of the search for a time, enough to find one that has a time. */
const probeSize = 5;
/** The waiting Runs of one Team read to put its queue in order. With more, no Work Item gets a place. */
const waitingRunsRead = 100;
type Dated = { id: string; at: string | null };
/** The time a list starts at, from its `until`, which excludes the cursor of an earlier page. */
function startOfList({ until, before }: { until?: string; before?: string }): number {
  const start = until && until.length <= 40 && /^\d{4}-\d{2}-\d{2}T/.test(until) ? Date.parse(until) : NaN;
  if (before || !Number.isFinite(start)) throw new PloegError(400, 'ploeg_filter', 'Choose a page cursor, or a time to start at as an ISO time.');
  return start;
}
/**
 * The `before` cursor with which a newest-first list of Ploeg starts at `until`, or undefined when nothing in it is
 * newer. Ploeg pages by id and not by time; ids grow with time, so this halves the ids until it holds the oldest entry
 * after `until`. `newestBefore` reads the newest entries before a cursor. An entry without a time, such as a Run that
 * never started, says nothing about the ids around it and is passed over.
 */
export async function cursorAt(until: number, newestBefore: (cursor?: string) => Promise<Dated[]>): Promise<string | undefined> {
  const newestAfter = async (cursor?: string) => {
    const dated = (await newestBefore(cursor)).find(entry => entry.at !== null);
    return dated && Date.parse(dated.at!) > until ? BigInt(dated.id) : undefined;
  };
  let after = await newestAfter();
  if (after === undefined) return undefined;
  for (let older = 0n; after - older > 1n;) {
    const middle: bigint = (older + after) / 2n;
    const found = await newestAfter(String(middle + 1n));
    if (found === undefined) older = middle; else after = found;
  }
  return String(after);
}
function token(value: unknown): string { if (value === null || value === undefined || value === '') return ''; const text = field(value, 64); if (!/^[a-z][a-z0-9_]*$/.test(text)) throw invalid(); return text; }
function counts<K extends string>(value: unknown, keys: readonly K[]): Record<K, number> { const data = record(value); return Object.fromEntries(keys.map(key => [key, numeric(data[key], true)])) as Record<K, number>; }
function spend(value: unknown): PloegSpend { const data = record(value); return { settledUsd: numeric(data.settledUsd), reservedUsd: numeric(heldUsd(data)) }; }
function workCounts(value: unknown): Record<typeof workKeys[number], number> { const data = record(value); return counts({ ...data, leased: data.active ?? data.leased }, workKeys); }
function teamSummary(value: unknown): PloegTeamSummary { const data = record(value); return { team: field(data.team, 100), workItems: workCounts(data.workItems), runs: counts(data.runs, runKeys), spend: spend(data.spend), lastActivityAt: nullable(data.lastActivityAt, timestamp), ...(data.fits === undefined || data.fits === null ? {} : { fits: counts(data.fits, fitKeys) }) }; }
/** Sums per-team summaries into totals for exactly the teams a caller may see. */
export function summaryTotals(teams: PloegTeamSummary[]): PloegSummary['totals'] {
  const add = <K extends string>(keys: readonly K[], counted: Record<K, number>[]) => Object.fromEntries(keys.map(key => [key, counted.reduce((sum, entry) => sum + entry[key], 0)])) as Record<K, number>;
  const fits = teams.flatMap(team => team.fits ?? []);
  return { workItems: add(workKeys, teams.map(team => team.workItems)), runs: add(runKeys, teams.map(team => team.runs)), spend: add(['settledUsd', 'reservedUsd'] as const, teams.map(team => team.spend)), ...(fits.length ? { fits: add(fitKeys, fits) } : {}) };
}
const unsettledStates = ['minting', 'issued', 'unknown', 'blocked'] as const;
function unsettledAccount(value: unknown): PloegUnsettledAccount {
  const data = record(value);
  const state = oneOf(data.accountState, unsettledStates);
  if (!state) throw invalid();
  return { runId: identifier(data.runId), workItemId: data.workItemId === null || data.workItemId === undefined ? null : identifier(data.workItemId), team: field(data.team, 100), accountState: state, heldUsd: numeric(data.heldUsd), since: timestamp(data.since) };
}
/** Sums unsettled accounts into the count and held total a caller sees. */
export function unsettledTotals(accounts: PloegUnsettledAccount[]): PloegUnsettled {
  return { count: accounts.length, heldUsd: Math.round(accounts.reduce((sum, entry) => sum + entry.heldUsd, 0) * 10000) / 10000, accounts };
}
/** The model a Run's Role is set to use, known from the moment the Run starts. */
function configuredModelOf({ configuredModel }: Record<string, unknown>): { configuredModel?: string } {
  return typeof configuredModel === 'string' && configuredModel.trim() && configuredModel.length <= 256 ? { configuredModel: configuredModel.trim() } : {};
}
/** The model a Run is set to use, only when Ploeg says the gateway answered it with another one. */
function insteadOfModel(data: Record<string, unknown>): { insteadOf?: string } {
  return data.modelMismatch === true && typeof data.configuredModel === 'string' && data.configuredModel.trim() ? { insteadOf: field(data.configuredModel, 256) } : {};
}
function runRow(value: unknown): PloegRunRow {
  const data = record(value);
  const text = (entry: unknown, max: number) => entry === null || entry === undefined ? '' : field(entry, max);
  const count = (entry: unknown) => entry === null || entry === undefined ? null : numeric(entry, true);
  const usage = nullable(data.usage ?? null, entry => { const usage = record(entry); return { inputTokens: count(usage.inputTokens), outputTokens: count(usage.outputTokens), models: usage.models === undefined || usage.models === null ? [] : array(usage.models, model => field(model, 200), 20) }; });
  const state = token(data.state);
  if (!state) throw invalid();
  return { id: identifier(data.id), workItemId: identifier(data.workItemId), workItemTitle: text(data.workItemTitle, 4096), externalRef: text(data.externalRef, 512), team: field(data.team, 100), role: field(data.role, 100), round: numeric(data.round, true), writes: boolean(data.writes), state, outcome: token(data.outcome), verdict: token(data.verdict), failureReason: text(data.failureReason, 16000), startedAt: nullable(data.startedAt ?? null, timestamp), finishedAt: nullable(data.finishedAt ?? null, timestamp), durationSeconds: nullable(data.durationSeconds ?? null, value => numeric(value)), authorizedUsd: nullable(data.authorizedUsd ?? null, value => numeric(value)), settledUsd: nullable(data.settledUsd ?? null, value => numeric(value)), observedUsd: nullable(data.observedUsd ?? null, value => numeric(value)), reservedModels: data.reservedModels === undefined || data.reservedModels === null ? [] : array(data.reservedModels, model => field(model, 200), 32), usage, ...harnessOf(data.harness), ...harnessDetailOf(data), ...(data.shadow === true ? { shadow: true as const } : {}), ...configuredModelOf(data), ...insteadOfModel(data), ...runMadeAgent(data.agent) };
}
const pullRequestPath = /\/(?:pulls?|merge_requests)\/\d+\/?$/;
/** Extracts the pull request link Ploeg recorded for a Work Item, preferring a checkpoint. */
export function pullRequestUrl(data: PloegDetail): string {
  const checkpoint = data.checkpoints.find(entry => entry.prUrl);
  if (checkpoint) return checkpoint.prUrl;
  const ordered = data.runs.slice().sort((a, b) => a.round - b.round || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  for (const run of ordered.reverse()) for (const link of run.links.slice().reverse()) if (pullRequestPath.test(link)) return link;
  return '';
}
function demoReviewPlay(row: PloegNowItem): { url: string; ci: PloegNowCI | null; state: 'open' | 'merged' | 'closed' | null } {
  const plays = (ploegDemo.cards[row.id]?.plays ?? []).slice().sort((a, b) => b.number - a.number);
  const play = plays.find(entry => entry.state === 'open') ?? plays[0];
  const state = play?.state === 'open' || play?.state === 'merged' || play?.state === 'closed' ? play.state : null;
  return { url: play?.url ?? '', state, ci: play?.ci ? { state: play.ci.state, checks: play.ci.checks.map(check => ({ ...check })) } : null };
}
type RowLines = { change: string; notDone: string };
/** What Now reads of one row from Ploeg's delivery facts: its pull request, and what the writer says it changed where the facts carry that. */
type ReviewPlay = { url: string; ci: PloegNowCI | null; state?: 'open' | 'merged' | 'closed' | null; pull?: FactsPullRequest; lines?: RowLines };
/** What Now reads of one row from its Runs: what it asks a person, why it stopped, where its reviewers disagree and the link of its pull request. */
type RowAccount = Pick<PloegNowItem, 'question' | 'stopped' | 'disagreement'> & { url: string };
function rowAccount(found: PloegDetail): RowAccount {
  const reason = reasonsModule.detailReason(found);
  const question = blackboard.waitingQuestion(found, reason);
  const disagreement = found.reviewDisagreements ? blackboard.disagreementSummary(found.runs, found.reviewDisagreements) : null;
  return {
    url: pullRequestUrl(found),
    ...(!question && reason?.variant ? { stopped: reason.sentence } : {}),
    ...(question ? { question: { id: question.id, text: question.text.length > questionTextLimit ? `${question.text.slice(0, questionTextLimit - 1)}…` : question.text, typed: question.typed, role: question.role, round: question.round, runId: question.runId, ...(question.beforeStart ? { beforeStart: question.beforeStart } : {}) } } : {}),
    ...(disagreement ? { disagreement } : {}),
  };
}
/**
 * Which facts Now reads about a waiting Work Item's pull request: `ci` for one ready for review, `approved` (its state and
 * CI) for one Ploeg handed back because the agent reviewers approved it, and null for every other Work Item.
 */
export function reviewRead(row: Pick<PloegNowItem, 'state' | 'closeReason'>): 'ci' | 'approved' | null {
  if (row.state === 'awaiting_review') return 'ci';
  return row.state === 'needs_human' && row.closeReason === 'review_approved' ? 'approved' : null;
}
function applyReview(row: PloegNowItem, play: ReviewPlay): void {
  if (reviewRead(row) === 'ci') { row.ci = play.ci; return; }
  row.pullRequestState = play.state ?? null;
  if (play.ci) row.ci = play.ci;
}
/** A Work Item as a Now row: its latest Shift's close reason and spend, with no pull request link, CI or question read yet. */
export function nowItem(entry: PloegItem & Partial<Pick<PloegProposedItem, 'sourceTitle'>>): PloegNowItem {
  const shift = entry.latestShift;
  const provenance = { ...(entry.sourceWorkItemId ? { sourceWorkItemId: entry.sourceWorkItemId } : {}), ...(entry.sourceTitle ? { sourceTitle: entry.sourceTitle } : {}), ...(entry.createdKind ? { createdKind: entry.createdKind } : {}), ...(entry.ready !== undefined ? { ready: entry.ready } : {}), ...(entry.harness ? { harness: entry.harness } : {}), ...(entry.versionOf ? { versionOf: entry.versionOf } : {}), ...(entry.awaitsChoice ? { awaitsChoice: true } : {}), ...(entry.ownWork ? { ownWork: entry.ownWork } : {}) };
  return { id: entry.id, team: entry.team, state: entry.state, title: entry.title, url: entry.url, createdAt: entry.createdAt, updatedAt: entry.updatedAt, provider: entry.provider, externalId: entry.externalId, priority: entry.priority, attempts: entry.attempts, infraFailures: entry.infraFailures, target: entry.target ? { ...entry.target } : null, closeReason: shift?.closeReason || null, latestShift: shift ? { round: shift.round, branch: shift.branch, closeReason: shift.closeReason, budgetUsd: shift.budgetUsd, spentUsd: shift.spentUsd, reservedUsd: shift.reservedUsd, closedAt: shift.closedAt } : null, spentUsd: shift?.spentUsd ?? null, pullRequestUrl: '', ...(entry.pullRequest === undefined ? {} : { pullRequest: entry.pullRequest ? { ...entry.pullRequest } : null }), ...(entry.waitingForClient ? { waitingForClient: { ...entry.waitingForClient } } : {}), ...(entry.waitingFor?.length ? { waitingFor: entry.waitingFor } : {}), ...(entry.premiseCheck ? { premiseCheck: { ...entry.premiseCheck } } : {}), ...provenance };
}
const waitingChange = ({ id, title, pullRequest: reported }: Pick<PloegNowItem, 'id' | 'title' | 'pullRequest'>, pullRequest: FactsPullRequest): WaitingChange => ({ workItemId: id, title, number: pullRequest.number, pullRequest, fit: reported?.fit });
const placeOf = (row: { queuePlace?: QueuePlace }) => row.queuePlace?.place ?? Number.MAX_SAFE_INTEGER;
const lineOrder = (a: { queuePlace?: QueuePlace }, b: { queuePlace?: QueuePlace }) => placeOf(a) - placeOf(b);
function presented<T extends PloegItem>(entry: T): T & { descriptionMarkdown: string } { return { ...entry, descriptionMarkdown: descriptionMarkdown(entry.provider, entry.description, entry.url || undefined) }; }
function activityEvent(value: unknown): PloegActivityEvent { const data = record(value); return { ...event(data), workItemTitle: typeof data.workItemTitle === 'string' && data.workItemTitle.length <= 4096 ? data.workItemTitle : '' }; }
function cancellation(data: Record<string, unknown>): Omit<PloegCancellation, keyof PloegDecisionResult> {
  const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  const flag = (value: unknown) => typeof value === 'boolean' ? value : null;
  const shift = typeof data.shiftId === 'number' ? String(data.shiftId) : data.shiftId;
  return { withdrawn: flag(data.withdrawn), shiftId: typeof shift === 'string' && /^[1-9][0-9]{0,19}$/.test(shift) ? shift : null, cancelledRuns: count(data.cancelledRuns), stoppedRuns: count(data.stoppedRuns), keysBlocked: flag(data.keysBlocked), message: typeof data.message === 'string' && data.message.length <= 4096 && !data.message.includes('\0') ? data.message : '', ...cancelledPullRequest(data.pullRequest) };
}
function cancelledPullRequest(value: unknown): { pullRequest?: PloegCancelledPullRequest | null } {
  if (value === null) return { pullRequest: null };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const data = value as Record<string, unknown>;
  const url = typeof data.url === 'string' && data.url.length <= 2048 && /^https?:\/\//.test(data.url) ? data.url : '';
  return url && (data.state === 'open' || data.state === 'closed') ? { pullRequest: { url, state: data.state } } : {};
}
const requeueFailures: Record<string, string> = {
  pool_above_limit: 'This restart may cost more than Unfold may ask of Ploeg. An administrator raises maxBudgetUsd of Unfold\'s consumer in Ploeg; a person can also assign the task to the Team again in the tracker.',
  not_requeueable: 'Ploeg restarts only a Work Item that needs you, went stale or waits for review, and has no open Shift. Refresh to see where it stands.',
  state_changed: 'The Work Item changed since you looked. Refresh to see where it stands.',
  operator_owned: 'A workbench session drives this Work Item. Restart that session instead.',
  command_conflict: 'Ploeg already took a different restart under this command. Refresh to see where it stands.',
  question_unanswered: 'Another question of that Round still waits for an answer. Answer it too, then resume.',
  nothing_to_resume: 'Ploeg has no Round to resume for this Work Item any more. Refresh, then start it over instead.',
  taken_over_by_another: takeOverRefusal('taken_over_by_another'),
  own_work: 'Somebody does this Work Item themselves, so agents do not start on it. They can hand it over from its page.',
};
async function refusalCode(response: Response): Promise<string> {
  if (!response.body || Number(response.headers.get('content-length')) > 65_536) return '';
  try { const data = JSON.parse(await response.text()); return typeof data?.error?.code === 'string' ? data.error.code : ''; } catch { return ''; }
}
/** The refusal code and message of a Ploeg error answer, or empty strings when it has none Unfold can read. */
async function refusalOf(response: Response): Promise<{ code: string; message: string }> {
  if (!response.body || Number(response.headers.get('content-length')) > 65_536) return { code: '', message: '' };
  try { const data = JSON.parse(await response.text()); return { code: typeof data?.error?.code === 'string' ? data.error.code : '', message: typeof data?.error?.message === 'string' ? data.error.message.slice(0, 4096) : '' }; } catch { return { code: '', message: '' }; }
}
/**
 * Ploeg's answer to an operator call made for an onboarding step: the JSON body of a success, null for a `204`, and a
 * {@link PloegOperatorRefusal} carrying Ploeg's whole `error` object otherwise. Any echo of the consumer token is redacted.
 */
async function operatorAnswer(response: Response, token: string): Promise<Record<string, unknown> | null> {
  const limit = 1_048_576;
  const text = !response.body || Number(response.headers.get('content-length')) > limit ? '' : (await response.text()).slice(0, limit).split(token).join('[redacted]');
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (response.ok) {
    if (response.status === 204 || data === null) return null;
    if (typeof data !== 'object' || Array.isArray(data)) throw invalid();
    return data as Record<string, unknown>;
  }
  const error = data && typeof data === 'object' && !Array.isArray(data) && (data as { error?: unknown }).error && typeof (data as { error?: unknown }).error === 'object' ? (data as { error: Record<string, unknown> }).error : {};
  const { code, message, ...detail } = error;
  const fallback = response.status === 404 ? 'not_found' : response.status >= 500 ? 'ploeg_unavailable' : 'ploeg_refused';
  return Promise.reject(new PloegOperatorRefusal(response.status, typeof code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : fallback, typeof message === 'string' ? message.slice(0, 2000) : `Ploeg answered HTTP ${response.status}.`, detail));
}
/** Ploeg's refusal of a command on a person's own work (Ploeg ADR-0227) in plain words. */
async function ownWorkRefusalOf(response: Response): Promise<PloegError | null> {
  const refused = ownWorkRefused(response.status, await refusalCode(response));
  return refused && new PloegError(refused.status, refused.code, refused.message);
}
/** Ploeg's refusal of the choice of a version (Ploeg ADR-0233) in plain words. */
async function choiceRefusalOf(response: Response): Promise<PloegError | null> {
  const refused = choiceRefused(response.status, await refusalCode(response));
  return refused && new PloegError(refused.status, refused.code, refused.message);
}
/** Ploeg's refusal to finish a Work Item on its answer (Ploeg ADR-0236) in plain words. */
async function answerTakenRefusalOf(response: Response): Promise<PloegError | null> {
  const refused = answerTakenRefused(response.status, await refusalCode(response));
  return refused && new PloegError(refused.status, refused.code, refused.message);
}
/** Ploeg's refusal of a take-over (Ploeg ADR-0142) in plain words; an older Ploeg without the route answers 501. */
async function takeOverRefusalOf(response: Response): Promise<PloegError | null> {
  const { code, message } = await refusalOf(response);
  const sentence = takeOverRefusal(code, message);
  if (sentence) return new PloegError(response.status, code, sentence);
  return response.status === 404 && !code || response.status === 405 ? new PloegError(501, 'ploeg_take_over_unsupported', 'This Ploeg version cannot hand a running Run to a person. Update Ploeg to 0.2.0-rc.53 or later.') : null;
}
async function requeueRefusal(response: Response): Promise<PloegError | null> {
  const code = await refusalCode(response);
  const message = requeueFailures[code];
  return message ? new PloegError(response.status, code, message) : null;
}
/** Ploeg's plain answer when it refused to admit a Work Item (Ploeg ADR-0102), by refusal code. */
export const admissionFailures: Readonly<Record<string, string>> = {
  invalid_admission: 'Ploeg refused the Work Item: give it a title of at most 200 characters and a brief.',
  budget_above_limit: 'The budget is above what Unfold may give a Work Item.',
  team_forbidden: 'Unfold may not admit work for that Team.',
  unknown_target: 'Ploeg has no registered repository with that key.',
  target_not_ready: 'That repository is registered but not ready. See Connections for why.',
  team_not_dispatched: 'That Team has no plan, so Ploeg cannot run work for it.',
  harness_not_allowed: 'That Team does not offer this agent any more. Choose another one, or leave the choice to the Team.',
  harness_unqualified: 'That Team does not allow this agent yet: Ploeg has not qualified it. Choose another one, or leave the choice to the Team.',
  version_source_not_found: 'Ploeg does not know the task this agent should build too. Start the work again.',
  version_mismatch: 'Another agent can only build the same task, for the same Team and repository.',
  version_limit: 'This task already has the most versions Ploeg allows.',
  request_conflict: 'Ploeg already admitted a different Work Item under this request. Send the form again.',
  dispatch_unavailable: 'Ploeg cannot admit work right now: its dispatch is off.',
  prepare_in_progress: 'Ploeg already has an open readiness Work Item or pull request for this repository. Review, merge or close that pull request before preparing it again.',
  target_already_ready: 'The repository is ready already: its base branch has an AGENTS.md, so there is nothing to prepare.',
};
async function admissionRefusal(response: Response): Promise<PloegError | null> {
  const code = await refusalCode(response);
  return admissionFailures[code] ? new PloegError(response.status === 503 ? 503 : response.status, code, admissionFailures[code]) : response.status === 404 || response.status === 405 ? new PloegError(501, 'ploeg_admission_unsupported', 'This Ploeg version cannot admit Work Items from Unfold.') : null;
}
/** Ploeg's plain answer when a person's claim of a Run waiting for their Claude Code was refused (Ploeg ADR-0112), by refusal code. */
export const claimFailures: Readonly<Record<string, string>> = {
  not_your_run: 'This Run waits for another person. Only the person it acts for can start it.',
  person_unknown: 'Ploeg does not know which person this Run acts for, so nobody can start it. An administrator must map the tracker user to a person.',
  already_claimed: 'The Run was already started. Look at the Work Item to follow it.',
  no_client_run: 'No Run of this Work Item waits for your Claude Code.',
  no_target: 'The Work Item has no repository yet, so it cannot be started.',
  team_at_capacity: 'The Team already runs as many Runs as it may. Try again when one finishes.',
  budget_exhausted: 'The attempt has no budget left for another Run.',
};
async function claimRefusal(response: Response): Promise<PloegError | null> {
  const code = await refusalCode(response);
  if (claimFailures[code]) return new PloegError(response.status, code, claimFailures[code]);
  return response.status === 405 || (response.status === 404 && code !== 'not_found') ? new PloegError(501, 'ploeg_claim_unsupported', 'This Ploeg version cannot hand a Run to your own Claude Code.') : null;
}
/** Ploeg's plain answer when a person's note on a running Work Item was not stored. */
export const noteFailures = {
  shift_changed: (id: string) => `#${id} started a new attempt since you looked; your note was not saved. Look again and send it if you still want to.`,
  work_item_terminal: (id: string) => `#${id} is no longer running, so your note was not saved. Look again to see where it stands.`,
  operator_owned: (id: string) => `A workbench session drives #${id}. Give your instruction there instead.`,
  command_conflict: (id: string) => `Ploeg already holds a different note for #${id} under this command, so this one was not saved. Send it again.`,
  not_found: () => 'Ploeg has no Work Item with this id in the Teams you can see.',
  invalid: () => 'Ploeg refused the note. A note is 1 to 4096 characters.',
  unreachable: () => 'Ploeg could not be reached, so your note was not saved. Send it again to retry.',
} as const;
/** What the host says when a guarded cancel found a newer attempt than the one the person saw. */
export const cancelShiftChanged = (id: string) => `#${id} started a new attempt since you looked; nothing was withdrawn. Look again and stop it if you still want to.`;
const notesUnsupported = () => new PloegError(501, 'ploeg_notes_unsupported', 'This Ploeg version cannot take notes for running work.');
async function noteRefusal(response: Response, id: string): Promise<PloegError> {
  const code = await refusalCode(response);
  if (response.status === 405 || (response.status === 404 && code !== 'not_found')) return notesUnsupported();
  if (response.status === 404) return new PloegError(404, 'ploeg_not_found', noteFailures.not_found());
  if (response.status === 409 && code in noteFailures) return new PloegError(409, code, noteFailures[code as keyof typeof noteFailures](id));
  if (response.status === 400) return new PloegError(400, 'ploeg_note', noteFailures.invalid());
  if (response.status >= 500) return new PloegError(503, 'ploeg_unavailable', noteFailures.unreachable());
  return new PloegError(response.status, code || 'ploeg_note', noteFailures.invalid());
}
export const answerFailures = {
  already_answered: (id: string) => `Someone already answered this question on #${id}. Look again to read their answer.`,
  command_conflict: (id: string) => `Ploeg already holds a different answer for #${id} under this command, so this one was not saved. Send it again.`,
  not_found: () => 'Ploeg has no question for a person with that id on this Work Item.',
  unsupported: () => 'This Ploeg cannot store answers to questions yet.',
  invalid: () => 'Ploeg refused the answer. An answer is 1 to 4096 characters.',
  unreachable: () => 'Ploeg could not be reached, so your answer was not saved. Send it again to retry.',
} as const;
async function answerRefusal(response: Response, id: string): Promise<PloegError> {
  const code = await refusalCode(response);
  if (response.status === 405 || (response.status === 404 && !code)) return new PloegError(501, 'ploeg_answers_unsupported', answerFailures.unsupported());
  if (response.status === 404) return new PloegError(404, 'ploeg_question_not_found', answerFailures.not_found());
  if (response.status === 409 && (code === 'already_answered' || code === 'command_conflict')) return new PloegError(409, code, answerFailures[code](id));
  if (response.status === 400) return new PloegError(400, 'ploeg_answer', answerFailures.invalid());
  if (response.status >= 500) return new PloegError(503, 'ploeg_unavailable', answerFailures.unreachable());
  return new PloegError(response.status, code || 'ploeg_answer', answerFailures.invalid());
}
async function cancelRefusal(response: Response, id: string): Promise<PloegError | null> {
  const code = await refusalCode(response);
  if (response.status === 409 && code === 'shift_changed') return new PloegError(409, code, cancelShiftChanged(id));
  if (response.status === 409) return new PloegError(409, 'ploeg_decision_conflict', 'Ploeg did not cancel this Work Item: a workbench session drives it. Cancel that session instead.');
  if (response.status === 400 && code === 'invalid_request') return new PloegError(400, 'ploeg_cancel_body', 'This Ploeg version takes no cancel body.');
  return null;
}
const demoCancellation = 'Illustrative demo record. Nothing was cancelled: no Run was stopped, no model key or push token was blocked and the tracker was not told.';
const unsupported = () => new PloegError(501, 'ploeg_unsupported', 'This Ploeg version does not provide activity data yet.');
const olderTracker = 'This Ploeg version cannot look up work by tracker task. Update Ploeg to see its work here.';
const askFailures: Record<number, [string, string]> = {
  400: ['ask_question', 'Ploeg refused the question.'],
  403: ['ploeg_decision_forbidden', 'Unfold’s Ploeg credential cannot admit Asks. An administrator must grant it execute permission.'],
  409: ['ask_unconfigured', 'Asking is not set up for this Team yet: Ploeg has no ask model policy for it.'],
  503: ['ask_unavailable', 'Ploeg cannot admit Asks right now: its model gateway is not available.'],
};

async function askRefusal(response: Response): Promise<PloegError | null> {
  if (response.status !== 402 && !askFailures[response.status]) return null;
  let data: any;
  try { data = Number(response.headers.get('content-length') ?? 0) <= 65_536 ? await response.json() : null; } catch { data = null; }
  if (response.status === 402) { const resetAt = data?.allowance?.resetAt; return new AskAllowanceUsedUp(typeof resetAt === 'string' && !Number.isNaN(Date.parse(resetAt)) ? resetAt : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toISOString()); }
  const [code, message] = data?.error?.code === 'credential_unresolved' ? ['ask_unavailable', 'Ploeg could not issue a key for this Ask. Try again in a minute.'] : askFailures[response.status];
  return new PloegError(response.status, code, message);
}

const chatFailures: Record<number, Record<string, [string, string]>> = {
  400: { '': ['chat_message', 'Ploeg refused the message. Keep it under 4,000 characters.'] },
  403: { '': ['ploeg_decision_forbidden', 'Unfold’s Ploeg credential cannot admit chat messages. An administrator must grant it execute permission.'] },
  404: { '': ['ploeg_not_found', 'Ploeg does not know this Team, or it is outside the Teams you may use.'] },
  409: { inference_policy: ['chat_unconfigured', 'Chat is not set up for this Team yet: Ploeg has no model policy for its chat.'], chat_conflict: ['chat_conflict', 'Ploeg already holds a different message under this chat id.'], '': ['chat_conflict', 'Ploeg did not admit the message.'] },
  503: { block_unconfirmed: ['chat_block_unconfirmed', 'Ploeg could not confirm that the chat message\'s key is blocked.'], '': ['chat_unavailable', 'Ploeg cannot admit chat messages right now: its model gateway is not available.'] },
};

function chatAllowance(value: unknown): PloegChatAllowance {
  const data = record(value);
  return { scopeKind: field(data.scopeKind ?? 'team', 64), scopeId: field(data.scopeId ?? '', 128), periodStart: field(data.periodStart ?? '', 64), resetAt: timestamp(data.resetAt), limitUsd: numeric(data.limitUsd), settledUsd: numeric(data.settledUsd), heldUsd: numeric(data.heldUsd), remainingUsd: typeof data.remainingUsd === 'number' && Number.isFinite(data.remainingUsd) ? data.remainingUsd : 0, chatCount: typeof data.chatCount === 'number' ? numeric(data.chatCount, true) : 0, chatBudgetUsd: typeof data.chatBudgetUsd === 'number' ? numeric(data.chatBudgetUsd) : 0, chatsEnabled: data.chatsEnabled !== false };
}

/** A chat refusal that names the Team it is about, where the fix is that Team's configuration in Ploeg. */
function namedChatRefusal(error: unknown, team: string): unknown {
  if (error instanceof PloegError && error.code === 'chat_unconfigured') return new PloegError(error.status, error.code, `Chat is not set up for Team ${team} yet: Ploeg has no ask policy for it. An administrator adds a (${team}, ask) managed inference policy in Ploeg, or you pick another Team.`);
  return error;
}

async function chatRefusal(response: Response): Promise<PloegError | null> {
  if (response.status !== 402 && !chatFailures[response.status]) return null;
  let data: any;
  try { data = Number(response.headers.get('content-length') ?? 0) <= 65_536 ? await response.json() : null; } catch { data = null; }
  if (response.status === 402) {
    let allowance: PloegChatAllowance | null = null;
    try { allowance = data?.allowance ? chatAllowance(data.allowance) : null; } catch { allowance = null; }
    const resetAt = allowance?.resetAt ?? (typeof data?.allowance?.resetAt === 'string' && !Number.isNaN(Date.parse(data.allowance.resetAt)) ? data.allowance.resetAt : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toISOString());
    return new ChatAllowanceUsedUp(resetAt, allowance);
  }
  const byCode = chatFailures[response.status];
  const [code, message] = byCode[String(data?.error?.code ?? '')] ?? byCode[''];
  return new PloegError(response.status, code, message);
}

function askAllowance(value: unknown): PloegAskAllowance {
  const data = record(value);
  const time = field(data.resetAt, 64);
  if (Number.isNaN(Date.parse(time))) throw invalid();
  return { limitUsd: numeric(data.limitUsd), settledUsd: numeric(data.settledUsd), heldUsd: numeric(data.heldUsd), remainingUsd: typeof data.remainingUsd === 'number' && Number.isFinite(data.remainingUsd) ? data.remainingUsd : 0, resetAt: time, askCount: numeric(data.askCount, true), askBudgetUsd: numeric(data.askBudgetUsd), asksEnabled: data.asksEnabled === true };
}

function askSpend(value: unknown): PloegAskSpend {
  const ask = record(value);
  const spend = record(ask.spend);
  const state = (askStates as string[]).includes(String(ask.state)) ? ask.state as PloegAskSpend['state'] : 'finished';
  const costStatus = (askCostStatuses as string[]).includes(String(spend.costStatus)) ? spend.costStatus as PloegAskSpend['costStatus'] : 'unknown';
  return { state, costStatus, usd: spend.usd === null || spend.usd === undefined ? null : numeric(spend.usd) };
}

const decisionFailures: Record<number, [string, string]> = {
  400: ['ploeg_decision', 'Ploeg refused the request. A rejection needs a reason of at most 4096 characters.'],
  403: ['ploeg_decision_forbidden', 'Unfold’s Ploeg credential cannot record decisions. An administrator must grant it execute permission.'],
  404: ['ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.'],
  409: ['ploeg_decision_conflict', 'Ploeg did not apply this: the Work Item changed state or is bound to an execution. Refresh to see where it stands.'],
};

function page(value: unknown): PloegPage { const data = envelope(value); return { items: array(data.items, item, 100), nextCursor: nullable(data.nextCursor, identifier) }; }
/** Parses a Work Item detail from Ploeg's operator API. Every Shift, Run, checkpoint and event must belong to the Work Item and carry its team, except an earlier closed Shift and its finished Runs, which keep the team the item had then. */
export function detail(value: unknown): PloegDetail {
  const data = envelope(value);
  const truncated = record(data.truncated);
  const asked = blackboardDetail(data);
  const askingRuns = new Set((asked.questions ?? []).filter(entry => entry.to === 'person').map(entry => entry.runId));
  const result = { item: item(data.item), shifts: array(data.shifts, shift), runs: array(data.runs, run).filter(entry => entry.role !== askRole).map(entry => markAsking(entry, askingRuns)), checkpoints: array(data.checkpoints, checkpoint), events: array(data.events, event), truncated: { shifts: boolean(truncated.shifts), runs: boolean(truncated.runs), checkpoints: boolean(truncated.checkpoints), events: boolean(truncated.events) }, ...versionsOf(data.versions), ...asked };
  const latestShift = result.item.latestShift?.id ?? result.shifts[0]?.id;
  const earlierShifts = new Set(result.shifts.filter(entry => entry.id !== latestShift && entry.closedAt).map(entry => entry.id));
  const fromEarlierTeam = (entry: { team?: string; id?: string; shiftId?: string | null; state?: string }) => 'shiftId' in entry ? entry.state === 'finished' && (entry.shiftId === null || earlierShifts.has(entry.shiftId!)) : 'closedAt' in entry && earlierShifts.has(entry.id!);
  for (const entry of [...result.shifts, ...result.runs, ...result.checkpoints, ...result.events]) if (entry.workItemId !== result.item.id || ('team' in entry && entry.team !== result.item.team && !fromEarlierTeam(entry as any))) throw invalid();
  return result;
}

const defaultSkin = 'unfold-native';
/** Skin names that Ploeg and saved card themes still send from before the product was named Unfold, with the skin that replaced each. */
export const renamedSkins: Readonly<Record<string, string>> = Object.freeze({ 'vloer-native': 'unfold-native' });
/** The current name of a card skin: `name` itself, or its replacement when it was renamed. */
export function currentSkin(name: string): string { return renamedSkins[name] ?? name; }
const cardEventKeys: Record<string, 'text' | 'number' | 'flag'> = { number: 'number', state: 'text', role: 'text', round: 'number', outcome: 'text', verdict: 'text', shiftId: 'text', runId: 'text', reviewer: 'text', reason: 'text', source: 'text', writes: 'flag' };
const absent = (value: unknown) => value === undefined || value === null;
function optionalNumbers<K extends string>(data: Record<string, unknown>, keys: readonly K[], integers: readonly string[] = []): Partial<Record<K, number>> {
  return Object.fromEntries(keys.filter(key => !absent(data[key])).map(key => [key, numeric(data[key], integers.includes(key))])) as Partial<Record<K, number>>;
}
function looseId(value: unknown): string | null {
  if (absent(value) || value === '') return null;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  return identifier(value);
}
function cardToken(value: unknown, fallback = ''): string { if (absent(value) || value === '') return fallback; const text = field(value, 64); if (!/^[a-z][a-z0-9_]{0,63}$/.test(text)) throw invalid(); return text; }
function cardText(value: unknown, max = 256): string { return absent(value) ? '' : field(value, max); }
function cardTime(value: unknown): string | null { return absent(value) || value === '' ? null : timestamp(value); }
function cardList<T>(value: unknown, parse: (value: unknown) => T, max: number): T[] { return absent(value) ? [] : array(value, parse, max); }
function styleName(value: unknown): string | null { return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value) ? value : null; }
function cardPlay(value: unknown): RunCardPlay {
  const data = record(value);
  if (typeof data.number !== 'number' || !Number.isSafeInteger(data.number) || data.number < 1) throw invalid();
  const status = absent(data.ci) ? null : record(data.ci);
  const ci = status ? { state: cardToken(status.state, 'unknown'), checks: cardList(status.checks, entry => { const check = record(entry); return { context: field(check.context, 256), state: cardToken(check.state, 'unknown') }; }, 100), headSha: cardText(status.headSha, 64), capturedAt: cardTime(status.capturedAt) } : null;
  const reviews = cardList(data.reviews, entry => { const review = record(entry); return { reviewer: cardText(review.reviewer), state: cardToken(review.state, 'commented'), receivedAt: cardTime(review.receivedAt), headSha: cardText(review.headSha, 64) }; }, 200);
  const counts = ['additions', 'deletions', 'changedFiles'] as const;
  return { number: data.number, url: absent(data.url) ? '' : link(data.url), state: cardToken(data.state), shiftId: looseId(data.shiftId), branch: cardText(data.branch, 512), headSha: cardText(data.headSha, 64), mergeCommitSha: cardText(data.mergeCommitSha, 64), mergedAt: cardTime(data.mergedAt), mergedBy: cardText(data.mergedBy), closedAt: cardTime(data.closedAt), ...optionalNumbers(data, counts, counts), ci, reviews, ...cardDeployments(data.deployments), ...playKpis(data) };
}
function cardRole(value: unknown): RunCardRole {
  const data = record(value);
  return { role: field(data.role, 100), writes: absent(data.writes) ? null : boolean(data.writes), ...optionalNumbers(data, ['runs', 'costUsd', 'inputTokens', 'outputTokens'] as const, ['runs', 'inputTokens', 'outputTokens']) };
}
function cardTotals(value: unknown): RunCardTotals {
  const data = absent(value) ? {} : record(value);
  const status = absent(data.costStatus) ? 'not_reported' : data.costStatus;
  if (!['observed', 'reserved', 'not_reported'].includes(status as string)) throw invalid();
  const counts = ['inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens', 'turns', 'toolCalls', 'runs', 'failedRuns', 'rounds', 'shifts'] as const;
  return { costStatus: status as RunCardTotals['costStatus'], usageComplete: absent(data.usageComplete) ? null : boolean(data.usageComplete), firstRunAt: cardTime(data.firstRunAt), lastRunAt: cardTime(data.lastRunAt), ...optionalNumbers(data, ['costUsd', 'authorizedUsd', 'runSeconds', ...counts] as const, counts) };
}
function cardEvent(value: unknown): RunCardEvent {
  const data = record(value);
  const raw = absent(data.detail) ? {} : record(data.detail);
  const detail: Record<string, string | number | boolean> = {};
  for (const [key, kind] of Object.entries(cardEventKeys)) {
    const entry = raw[key];
    if (kind === 'text' && typeof entry === 'string' && entry.length <= 4096 && !entry.includes('\0')) detail[key] = entry;
    else if (kind === 'number' && typeof entry === 'number' && Number.isFinite(entry)) detail[key] = entry;
    else if (kind === 'flag' && typeof entry === 'boolean') detail[key] = entry;
  }
  return { at: timestamp(data.at), kind: cardToken(data.kind, 'unknown'), actor: cardText(data.actor), detail };
}
function cardDeployment(value: unknown): RunCardDeployment {
  const data = record(value);
  return { environment: field(data.environment, 64).toLowerCase(), firstDeployedAt: cardTime(data.firstDeployedAt), sha: cardText(data.sha, 64), url: absent(data.url) ? '' : link(data.url) };
}
function cardDeployments(value: unknown): { deployments?: RunCardDeployment[] } {
  return value === undefined ? {} : { deployments: cardList(value, cardDeployment, 50).filter(entry => entry.environment) };
}
function cardRelease(value: unknown): RunCardRelease | null {
  if (value === null) return null;
  const data = record(value);
  return { at: timestamp(data.at), source: cardToken(data.source, 'deploy'), environment: absent(data.environment) || data.environment === '' ? 'production' : field(data.environment, 64).toLowerCase() };
}
function cardLive(value: unknown): RunCardLive | null {
  if (value === null) return null;
  const data = record(value);
  const { runningRuns, runSeconds, ...usage } = optionalNumbers(data, ['runningRuns', 'runSeconds', 'costUsd', 'inputTokens', 'outputTokens'] as const, ['runningRuns', 'runSeconds', 'inputTokens', 'outputTokens']);
  if (runningRuns === undefined || runSeconds === undefined) throw invalid();
  return { runningRuns, runSeconds, observedAt: cardTime(data.observedAt), usageComplete: boolean(data.usageComplete), ...usage };
}
const gradeKeys = ['reliability', 'durability', 'delivery', 'review'] as const;
const gradeQualifierCodes = ['RV', 'HF', 'OB', 'RT', 'MN'];
function halfStep(value: unknown): number { if (typeof value !== 'number' || value < 1 || value > 10 || !Number.isInteger(value * 2)) throw invalid(); return value; }
function readable<T>(parse: () => T): T | null { try { return parse(); } catch { return null; } }
const gradeInputKeys = /^(?:reliability|durability|delivery|review)\.[A-Za-z]{1,64}$/;
function maybe<T>(value: unknown, parse: (value: unknown) => T): T | null { return absent(value) ? null : parse(value); }
function gradeInputs(value: unknown): RunCardGradeInputs | undefined {
  if (absent(value)) return undefined;
  return readable(() => {
    const data = record(value);
    const part = (key: string) => record(data[key]);
    const count = (entry: unknown) => maybe(entry, item => numeric(item, true));
    const reliability = part('reliability');
    const durability = part('durability');
    const delivery = part('delivery');
    const review = part('review');
    const survival = maybe(durability.survival, numeric);
    if (survival !== null && survival > 1) throw invalid();
    return {
      reliability: { crackWeight: maybe(reliability.crackWeight, numeric), reverted: maybe(reliability.reverted, boolean) },
      durability: { daysLive: count(durability.daysLive), liveSince: cardTime(durability.liveSince), reverts: count(durability.reverts), hotfixes: count(durability.hotfixes), survival },
      delivery: { budgetShare: maybe(delivery.budgetShare, numeric), defectBounces: count(delivery.defectBounces), extraPlays: count(delivery.extraPlays), failedRuns: count(delivery.failedRuns) },
      review: { ciFirstGreen: maybe(review.ciFirstGreen, boolean), findings: count(review.findings), changeRequests: count(review.changeRequests), reviewRounds: count(review.reviewRounds), reworkRounds: count(review.reworkRounds) },
      notCollected: cardList(data.notCollected, entry => field(entry, 80), 40).filter(entry => gradeInputKeys.test(entry)),
      ...(absent(data.missing) ? {} : { missing: cardList(data.missing, entry => field(entry, 80), 40).filter(entry => gradeInputKeys.test(entry)) }),
    };
  }) ?? undefined;
}
function cardGrade(value: unknown): RunCardGrade | null {
  if (absent(value)) return null;
  return readable(() => {
    const data = record(value);
    const parts = absent(data.subgrades) ? {} : record(data.subgrades);
    const formula = field(data.formula, 32);
    if (!/^[0-9A-Za-z][0-9A-Za-z.-]{0,31}$/.test(formula)) throw invalid();
    const label = absent(data.label) ? null : data.label;
    if (label !== null && label !== 'black' && label !== 'gold') throw invalid();
    const inputs = gradeInputs(data.inputs);
    return {
      formula, overall: halfStep(data.overall), provisional: boolean(data.provisional),
      subgrades: Object.fromEntries(gradeKeys.filter(key => !absent(parts[key])).map(key => [key, halfStep(parts[key])])),
      label, qualifiers: cardList(data.qualifiers, entry => field(entry, 8), 10).filter(code => gradeQualifierCodes.includes(code)),
      ...(inputs ? { inputs } : {}),
    };
  });
}
const warranties = ['full', 'half', 'history'] as const;
function cardCrack(value: unknown): RunCardCrack {
  const data = record(value);
  const bug = absent(data.bug) ? null : record(data.bug);
  const mended = absent(data.mended) ? null : record(data.mended);
  const severity = field(data.severity, 4);
  if (!/^S[1-4]$/.test(severity)) throw invalid();
  if (data.warranty !== undefined && !warranties.includes(data.warranty as typeof warranties[number])) throw invalid();
  return {
    id: field(data.id, 128), bug: bug ? { workItemId: looseId(bug.workItemId), ref: cardText(bug.ref, 512), title: cardText(bug.title, 4096) } : null,
    severity, share: cardToken(data.share, 'primary'), discovery: cardToken(data.discovery, 'discovered'),
    proposedAt: cardTime(data.proposedAt), confirmedAt: cardTime(data.confirmedAt), confirmedBy: cardList(data.confirmedBy, entry => field(entry, 256), 10),
    disputed: absent(data.disputed) ? false : boolean(data.disputed),
    ...(absent(data.weight) ? {} : { weight: numeric(data.weight) }),
    ...(data.warranty === undefined ? {} : { warranty: data.warranty as typeof warranties[number] }),
    mended: mended ? { at: cardTime(mended.at), by: cardText(mended.by), pr: absent(mended.pr) ? null : numeric(mended.pr, true), bySteward: absent(mended.bySteward) ? false : boolean(mended.bySteward), ...(mended.confirmedAt === undefined ? {} : { confirmedAt: cardTime(mended.confirmedAt) }) } : null,
  };
}
function cardCondition(value: unknown): RunCardCondition | null {
  if (absent(value)) return null;
  return readable(() => {
    const data = record(value);
    if (data.state !== 'cracked' && data.state !== 'mended') throw invalid();
    return { state: data.state, cracks: cardList(data.cracks, cardCrack, 20) };
  });
}
const gateNames: PloegGate[] = ['development', 'test', 'acceptance', 'done'];
const bounceReasons = ['defect', 'requirement', 'misunderstood', 'environment', 'unknown'];
function gate(value: unknown): PloegGate { if (!gateNames.includes(value as PloegGate)) throw invalid(); return value as PloegGate; }
function cardGates(value: unknown): RunCardGates | null {
  if (absent(value)) return null;
  return readable(() => {
    const data = record(value);
    const rft = absent(data.rightFirstTime) ? {} : record(data.rightFirstTime);
    return {
      current: gate(data.current),
      history: cardList(data.history, entry => { const visit = record(entry); return { gate: gate(visit.gate), enteredAt: timestamp(visit.enteredAt), leftAt: cardTime(visit.leftAt) }; }, 200),
      bounces: cardList(data.bounces, entry => { const bounce = record(entry); const reason = absent(bounce.reason) ? 'unknown' : field(bounce.reason, 32); if (!bounceReasons.includes(reason)) throw invalid(); return { from: gate(bounce.from), to: gate(bounce.to), at: timestamp(bounce.at), reason, actor: cardText(bounce.actor) }; }, 200),
      rightFirstTime: Object.fromEntries((['test', 'acceptance', 'done'] as const).filter(key => !absent(rft[key])).map(key => [key, numeric(rft[key], true)])),
    };
  });
}
const setStates = ['drafting', 'in_review', 'merged', 'closed', 'withdrawn'];
function cardSet(value: unknown): RunCardSet | null {
  if (absent(value)) return null;
  return readable(() => {
    const data = record(value);
    if (data.role !== 'epic' && data.role !== 'child') throw invalid();
    const epic = record(data.epic);
    const size = numeric(data.size, true);
    const position = absent(data.position) ? null : numeric(data.position, true);
    if (size < 1 || (position !== null && (position < 1 || position > size))) throw invalid();
    return {
      role: data.role, epic: { workItemId: looseId(epic.workItemId), ref: cardText(epic.ref, 512), title: field(epic.title, 4096) }, position, size,
      children: data.role === 'epic' ? cardList(data.children, entry => { const child = record(entry); const state = cardToken(child.state, 'drafting'); if (!setStates.includes(state)) throw invalid(); return { workItemId: identifier(typeof child.workItemId === 'number' ? String(child.workItemId) : child.workItemId), title: field(child.title, 4096), state, settled: boolean(child.settled), cracked: boolean(child.cracked) }; }, 100) : [],
      complete: boolean(data.complete),
    };
  });
}
/** Validates a Run card Unfold assembled from Ploeg's delivery facts: known fields only, safe links, bounded lists, absent values kept absent. It drops Ploeg's finish, and keeps a grade, condition, gates or set only in the shape the card contract defines; KPI figures pass through figure by figure (`card-kpis.ts`). */
export function parseCard(value: unknown): RunCard {
  const data = record(value);
  const style = absent(data.style) ? {} : record(data.style);
  const stewardData = absent(data.steward) ? null : record(data.steward);
  const steward = stewardData && cardText(stewardData.name) ? { name: cardText(stewardData.name), source: cardToken(stewardData.source) } : null;
  const targetData = absent(data.target) ? null : record(data.target);
  const workItemId = looseId(data.workItemId);
  const roles = cardList(data.roles ?? data.crew, cardRole, 50);
  if (!workItemId) throw invalid();
  return {
    workItemId,
    title: field(data.title, 4096),
    externalRef: cardText(data.externalRef, 512),
    url: absent(data.url) ? '' : link(data.url),
    team: field(data.team, 100),
    target: targetData ? { forge: field(targetData.forge, 100), owner: field(targetData.owner), repo: field(targetData.repo) } : null,
    style: { skin: currentSkin(styleName(style.skin) ?? defaultSkin), theme: styleName(style.theme) },
    state: cardToken(data.state, 'drafting'),
    finish: 'matte', grade: cardGrade(data.grade), condition: cardCondition(data.condition),
    steward,
    roster: cardList(data.roster, entry => { const person = record(entry); return { name: field(person.name, 256), roles: cardList(person.roles, role => cardToken(role), 10) }; }, 50),
    roles,
    crew: roles,
    plays: cardList(data.plays, cardPlay, 100),
    totals: cardTotals(data.totals),
    events: cardList(data.events, cardEvent, 500),
    ...cardDeployments(data.deployments),
    ...(data.release === undefined ? {} : { release: cardRelease(data.release) }),
    ...(data.live === undefined ? {} : { live: cardLive(data.live) }),
    ...(data.gates === undefined ? {} : { gates: cardGates(data.gates) }),
    ...(data.evolved === true ? { evolved: true as const } : {}),
    ...(data.set === undefined ? {} : { set: cardSet(data.set) }),
    ...cardKpis(data),
    demo: data.demo === true,
  };
}

const crackStates: PloegCrackState[] = ['proposed', 'confirmed', 'disputed', 'unlinked', 'evolved'];
function crackItem(value: unknown): PloegCrackItem { const data = record(value); return { workItemId: identifier(typeof data.workItemId === 'number' ? String(data.workItemId) : data.workItemId), title: field(data.title, 4096), externalRef: cardText(data.externalRef, 512) }; }
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null { if (absent(value)) return null; if (!allowed.includes(value as T)) throw invalid(); return value as T; }
function person(value: unknown): string | null { return absent(value) || value === '' ? null : field(value, 256); }
/** Validates one attribution from Ploeg's crack API: known fields only, bounded text, states and enums from the operator contract. */
export function parseCrack(value: unknown): PloegCrack {
  const data = record(value);
  const state = oneOf(data.state, crackStates);
  if (!state) throw invalid();
  const mended = absent(data.mended) ? null : record(data.mended);
  return {
    id: identifier(typeof data.id === 'number' ? String(data.id) : data.id), team: field(data.team, 100), state, card: crackItem(data.card), bug: crackItem(data.bug),
    play: absent(data.play) ? null : numeric(data.play, true),
    severity: oneOf(data.severity, ['S1', 'S2', 'S3', 'S4'] as const), share: oneOf(data.share, ['primary', 'contributing'] as const), discovery: oneOf(data.discovery, ['self', 'discovered', 'concealed'] as const),
    steward: person(data.steward), note: absent(data.note) ? null : field(data.note, 4096), proposedBy: field(data.proposedBy, 256), proposedAt: timestamp(data.proposedAt),
    confirmedBy: cardList(data.confirmedBy, entry => field(entry, 256), 2), confirmedAt: cardTime(data.confirmedAt), disputeUntil: cardTime(data.disputeUntil),
    disputed: absent(data.disputed) ? state === 'disputed' : boolean(data.disputed), disputedBy: person(data.disputedBy), disputedAt: cardTime(data.disputedAt), disputeReason: absent(data.disputeReason) ? null : field(data.disputeReason, 4096),
    resolvedBy: person(data.resolvedBy), resolvedAt: cardTime(data.resolvedAt), resolution: oneOf(data.resolution, ['upheld', 'unlinked'] as const),
    evolvedBy: person(data.evolvedBy), evolvedAt: cardTime(data.evolvedAt),
    mended: mended ? { at: timestamp(mended.at), by: cardText(mended.by), pr: numeric(mended.pr, true), bySteward: boolean(mended.bySteward), confirmedAt: cardTime(mended.confirmedAt), reopenedAt: cardTime(mended.reopenedAt) } : null,
  };
}
/** Validates Ploeg's candidates for a bug Work Item's cause: at most 20, each a merged play with the paths it shares with the fix. */
export function parseCrackCandidates(value: unknown): PloegCrackCandidates {
  const data = record(value);
  return {
    bug: crackItem(data.bug), fixFiles: numeric(data.fixFiles, true), fixFilesTruncated: boolean(data.fixFilesTruncated), since: timestamp(data.since), until: timestamp(data.until),
    candidates: array(data.candidates, entry => {
      const candidate = record(entry);
      const share = numeric(candidate.share);
      if (share > 1) throw invalid();
      return { card: crackItem(candidate.card), play: numeric(candidate.play, true), repo: field(candidate.repo, 512), mergedAt: timestamp(candidate.mergedAt), mergedBy: cardText(candidate.mergedBy), sharedFiles: numeric(candidate.sharedFiles, true), share, files: cardList(candidate.files, file => field(file, 1024), 20), reverted: boolean(candidate.reverted), attribution: oneOf(candidate.attribution, crackStates) };
    }, 20),
  };
}

const attributionRefusals: Record<string, [number, string]> = {
  invalid_request: [400, 'Ploeg refused the attribution as invalid.'],
  forbidden_actor: [403, 'Ploeg refused: this step is not yours to take on this crack.'],
  invalid_state: [409, 'The attribution changed state. Refresh to see where it stands.'],
  crack_limit: [409, 'A bug cracks at most three cards; more than that is a systemic bug, not a card’s.'],
  already_attributed: [409, 'This card is already attributed to this bug.'],
  not_merged: [409, 'The card has no merged play to attribute the bug to.'],
  merged_after_bug: [409, 'That play merged after the bug was raised, so it cannot have caused it.'],
  dispute_closed: [409, 'The five working days to dispute this crack have passed.'],
  concealment_unproven: [409, 'Concealed needs the card’s steward to have merged the bug’s fix.'],
};
async function commentRefusal(response: Response, token: string): Promise<PloegError | null> {
  if (!response.body || Number(response.headers.get('content-length')) > 65_536) return null;
  let code = '';
  let message = '';
  try { const data = JSON.parse(await response.text()); code = typeof data?.error?.code === 'string' ? data.error.code : ''; message = typeof data?.error?.message === 'string' ? data.error.message : ''; } catch { return null; }
  if (!/^[a-z_]{1,64}$/.test(code)) return null;
  const plain = message.length > 0 && message.length <= 500 && !/[\u0000-\u001f\u007f]/.test(message) && !message.includes(token);
  return new PloegError(response.status === 404 ? 404 : response.status >= 500 ? 502 : response.status, `comment_${code}`, plain ? message : 'Ploeg refused the pull request comment.');
}
const contextVersions = ['1.0', undefined];
const contextFailures: Record<number, [string, string]> = {
  400: ['ploeg_context_refused', 'Ploeg refused the file.'],
  403: ['ploeg_decision_forbidden', 'Unfold’s Ploeg credential cannot add context. An administrator must grant it execute permission.'],
  404: ['ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.'],
  409: ['ploeg_context_closed', 'This Work Item is done or withdrawn, so it takes no more context.'],
  413: ['ploeg_context_too_large', 'The file is larger than Ploeg accepts for one upload or for this Work Item.'],
};
async function contextRefusal(response: Response, token: string): Promise<PloegError | null> {
  const failure = contextFailures[response.status];
  if (!failure) return null;
  let message = '';
  if (response.body && Number(response.headers.get('content-length')) <= 65_536) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try { while (size <= 65_536) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; chunks.push(chunk.value); } } catch { chunks.length = 0; } finally { await reader.cancel().catch(() => undefined); }
    try { const data = JSON.parse(Buffer.concat(chunks).toString('utf8')); message = typeof data?.error === 'string' ? data.error : typeof data?.error?.message === 'string' ? data.error.message : ''; } catch { message = ''; }
  }
  const plain = message.length > 0 && message.length <= 500 && !/[\u0000-\u001f\u007f]/.test(message) && !message.includes(token);
  if (response.status === 404 && !plain) return new PloegError(501, 'ploeg_unsupported', 'This Ploeg version does not store context files yet.');
  return new PloegError(response.status, failure[0], plain && response.status !== 403 ? message : failure[1]);
}
/** Parses one context item from Ploeg strictly: an unexpected shape is an unsupported response, never a guess. */
export function parseContextItem(value: unknown): PloegContextItem {
  const data = record(value);
  const id = field(data.id, 80);
  const name = field(data.name, 200);
  const mediaType = field(data.mediaType, 255);
  const sha256 = field(data.sha256, 64);
  if (!/^ctx_[A-Za-z0-9]{1,64}$/.test(id) || !name || /[\u0000-\u001f\u007f/\\]/.test(name) || !/^[\w.+-]+\/[\w.+-]+(?:\s*;[^\u0000-\u001f\u007f]*)?$/.test(mediaType) || !/^[0-9a-f]{64}$/.test(sha256)) throw invalid();
  if (data.phase !== 'before_start' && data.phase !== 'while_steering') throw invalid();
  return { id, workItemId: identifier(typeof data.workItemId === 'number' ? String(data.workItemId) : data.workItemId), name, mediaType, sha256, bytes: numeric(data.bytes, true), files: numeric(data.files, true), note: data.note === null ? '' : optionalText(data.note, 500), addedBy: field(data.addedBy, 256), addedAt: timestamp(data.addedAt), phase: data.phase };
}
/**
 * Checks a context file's name and note before anything reaches Ploeg: the name is 1 to 200 characters, a base name
 * without folders or control characters; the note is optional and at most 500 characters. Returns both trimmed.
 */
export function contextInput(name: unknown, note: unknown): { name: string; note: string } {
  const base = typeof name === 'string' ? name.trim() : '';
  if (!base || base.length > 200 || base === '.' || base === '..' || /[\u0000-\u001f\u007f/\\]/.test(base)) throw new PloegError(400, 'context_name', 'Name the file with 1 to 200 characters: a file name without folders or control characters.');
  const text = note === undefined || note === null ? '' : typeof note === 'string' ? note.trim() : null;
  if (text === null || text.length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new PloegError(400, 'context_note', 'Keep the note to at most 500 characters of text.');
  return { name: base, note: text };
}
const cardsFactsUnavailable = "Unfold builds Run cards from Ploeg's delivery facts, and the connected Ploeg did not supply them, so there are no cards or cracks to show. Ploeg may be down or older than v0.2.0-rc.10; an administrator should check the Ploeg connection on the Status page.";
const demoAttribution = 'Demo: Ploeg recorded nothing. In a live workbench Ploeg checks the same rules, records this step under your forge login and writes it to its audit log.';
const samePerson = (a: string | null | undefined, b: string | null | undefined) => Boolean(a) && Boolean(b) && a!.toLowerCase() === b!.toLowerCase();
const attributionText = (value: unknown, label: string, required = false): string => {
  if (value !== undefined && value !== null && typeof value !== 'string') throw new PloegError(400, 'crack_invalid_request', `${label} must be text.`);
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > 2000 || (required && !text)) throw new PloegError(400, 'crack_invalid_request', required ? `${label} is required, at most 2000 characters.` : `${label} is at most 2000 characters.`);
  return text;
};
const attributionChoice = <T extends string>(value: unknown, allowed: readonly T[], label: string, required = false): T | '' => {
  if ((value === undefined || value === null || value === '') && !required) return '';
  if (!allowed.includes(value as T)) throw new PloegError(400, 'crack_invalid_request', `${label} must be one of ${allowed.join(', ')}.`);
  return value as T;
};
const attributionId = (value: unknown, label: string): string => {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== 'string' || !/^[1-9][0-9]{0,19}$/.test(text)) throw new PloegError(400, 'crack_invalid_request', `${label} must be a Ploeg Work Item identifier.`);
  return text;
};

/** Why a demo-mode Unfold refuses a `ploeg` block that is not `ploeg.demo`: demo mode signs every visitor in as an administrator. */
export const demoRefusesRealPloeg = 'Demo mode gives every visitor admin; it cannot use a real Ploeg. Set mode: live, or use ploeg.demo';

function parseConnects(value: unknown): string[] {
  const known = connectKinds();
  if (!Array.isArray(value) || value.some(kind => !known.includes(kind))) throw new Error(`ploeg.connects must list forges and trackers from ${known.join(', ')}`);
  return known.filter(kind => value.includes(kind));
}

function gatewayOrigin(value: unknown): string {
  let url: URL;
  try { url = new URL(field(value, 2048)); } catch { throw new Error('ploeg.computerGateway must be the HTTP(S) origin of the credential gateway’s computer listener'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('ploeg.computerGateway must be an HTTP(S) origin without a path, credentials, query or fragment');
  return url.origin;
}

export function validatePloeg(raw: unknown, mode: AppConfig['mode']): AppConfig['ploeg'] {
  if (raw === undefined) return undefined;
  const data = record(raw);
  if (Object.keys(data).some(key => !['url', 'computerGateway', 'tokenEnv', 'teams', 'userTeams', 'sharedTeams', 'connects', 'forgeLogins', 'trackerUrl', 'demo', 'personTokens', 'models'].includes(key))) throw new Error('Unknown ploeg field; credentials must use tokenEnv');
  if (data.demo !== undefined && (data.demo !== true || mode !== 'demo')) throw new Error('ploeg.demo requires explicit application demo mode');
  if (mode === 'demo' && data.demo !== true) throw new Error(demoRefusesRealPloeg);
  if (mode === 'demo' && data.tokenEnv !== undefined) throw new Error('Demo mode gives every visitor admin; it cannot hold ploeg.tokenEnv, and the demo Ploeg needs no credential. Remove ploeg.tokenEnv, or set mode: live');
  let url: URL;
  try { url = new URL(field(data.url, 2048)); } catch { throw new Error('ploeg.url must be an HTTP(S) origin or base path'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || /[%\\]/.test(url.pathname)) throw new Error('ploeg.url must use HTTP(S) without credentials, query or fragment');
  if (data.tokenEnv !== undefined && (typeof data.tokenEnv !== 'string' || !/^[A-Z][A-Z0-9_]{0,127}$/.test(data.tokenEnv))) throw new Error('ploeg.tokenEnv must name an environment variable');
  if (!data.demo && !data.tokenEnv) throw new Error('ploeg.tokenEnv is required for the authenticated operator API');
  const computerGateway = data.computerGateway === undefined ? undefined : gatewayOrigin(data.computerGateway);
  if (computerGateway && data.demo) throw new Error('ploeg.computerGateway needs a real Ploeg; the demo runs no work');
  const parseTeams = (value: unknown) => { if (!Array.isArray(value) || value.length > 50 || value.some(team => typeof team !== 'string' || !team.trim() || team.length > 100 || /[\u0000-\u001f\u007f]/.test(team))) throw new Error('ploeg.teams, userTeams and sharedTeams must list at most 50 team names'); return [...new Set(value as string[])]; };
  const userTeams = data.userTeams === undefined ? undefined : record(data.userTeams);
  if (userTeams && (Object.keys(userTeams).length > 1000 || Object.keys(userTeams).some(id => !/^[A-Za-z0-9_-]{1,128}$/.test(id)))) throw new Error('ploeg.userTeams must map user IDs to team names');
  const teams = data.teams === undefined ? undefined : parseTeams(data.teams);
  const sharedTeams = data.sharedTeams === undefined ? undefined : parseTeams(data.sharedTeams);
  const outside = teams && sharedTeams?.find(team => !teams.includes(team));
  if (outside !== undefined) throw new Error(`ploeg.sharedTeams names ${outside}, which is outside ploeg.teams`);
  const connects = data.connects === undefined ? undefined : parseConnects(data.connects);
  if (data.forgeLogins !== undefined && (!data.forgeLogins || typeof data.forgeLogins !== 'object' || Array.isArray(data.forgeLogins))) throw new Error('ploeg.forgeLogins must map user IDs to forge logins');
  const forgeLogins = data.forgeLogins === undefined ? undefined : data.forgeLogins as Record<string, unknown>;
  if (forgeLogins && (Object.keys(forgeLogins).length > 1000 || Object.entries(forgeLogins).some(([id, login]) => !/^[A-Za-z0-9_-]{1,128}$/.test(id) || typeof login !== 'string' || !forgeLogin.test(login)))) throw new Error('ploeg.forgeLogins must map user IDs to forge logins');
  const trackerUrl = data.trackerUrl === undefined ? undefined : link(data.trackerUrl);
  if (data.trackerUrl !== undefined && !trackerUrl) throw new Error('ploeg.trackerUrl must be an HTTP(S) URL without credentials');
  if (data.personTokens !== undefined && data.demo) throw new Error('ploeg.personTokens needs a real Ploeg; the demo proves nobody');
  const personTokens = data.personTokens === undefined ? undefined : personTokenSettings(data.personTokens, 'ploeg.personTokens');
  const models = data.models === undefined ? undefined : knownModels(data.models);
  return { url: url.href.replace(/\/+$/, ''), ...(computerGateway ? { computerGateway } : {}), ...(models ? { models } : {}), ...(data.tokenEnv ? { tokenEnv: data.tokenEnv as string } : {}), ...(personTokens ? { personTokens } : {}), ...(teams ? { teams } : {}), ...(sharedTeams ? { sharedTeams } : {}), ...(connects ? { connects } : {}), ...(userTeams ? { userTeams: Object.fromEntries(Object.entries(userTeams).map(([id, value]) => [id, parseTeams(value)])) } : {}), ...(forgeLogins ? { forgeLogins: { ...forgeLogins } as Record<string, string> } : {}), ...(trackerUrl ? { trackerUrl } : {}), ...(data.demo ? { demo: true } : {}) };
}

type PloegRequestOptions = { added?: boolean; actor?: string; body?: unknown; raw?: Uint8Array; versions?: unknown[]; context?: boolean; comment?: boolean; ask?: boolean; chat?: boolean; requeue?: boolean; takeOver?: boolean; ownWork?: boolean; choice?: boolean; answerTaken?: boolean; actingUser?: string; admission?: boolean; claim?: boolean; note?: string; questionAnswer?: string; cancel?: string; method?: 'GET' | 'PUT' | 'DELETE'; answer?: { status: number; code?: string }; contractProbe?: boolean; operator?: boolean; slow?: boolean; proven?: boolean; ifMatch?: string };
type PloegRequest = (path: string, fresh: boolean, options?: PloegRequestOptions) => Promise<unknown>;
type PloegFileRequest = (path: string) => Promise<PloegProofFile>;

/** Ploeg's operator API as a Ploeg adapter (Unfold ADR 0063): each operation is one request, read against the contract. */
class HttpPloegPort implements PloegPort {
  readonly kind = 'live';
  private readonly request: PloegRequest;
  private readonly requestFile: PloegFileRequest;
  private readonly configured: boolean;
  private factsProbe: { until: number; supported: boolean } | null = null;
  constructor(request: PloegRequest, requestFile: PloegFileRequest, configured: boolean) { this.request = request; this.requestFile = requestFile; this.configured = configured; }
  changeProofFile(id: string, commit: string, name: string): Promise<PloegProofFile> { return this.requestFile(`work-items/${id}/change-proof/${commit}/${name}`); }
  async factsSupported(fresh = false): Promise<boolean> {
    if (!this.configured) return false;
    if (!fresh && this.factsProbe && this.factsProbe.until > Date.now()) return this.factsProbe.supported;
    try { await this.request('facts?limit=1', true, { added: true }); this.factsServed(); }
    catch (error) {
      if (!(error instanceof PloegError && error.code === 'ploeg_unsupported')) return this.factsProbe?.supported ?? false;
      this.factsProbe = { until: Date.now() + 60_000, supported: false };
    }
    return this.factsProbe?.supported ?? false;
  }
  private factsServed(): void { this.factsProbe = { until: Date.now() + 60_000, supported: true }; }
  async workItemFacts(id: string, fresh = false): Promise<WorkItemFacts> {
    const data = await this.request(`work-items/${id}/facts`, fresh);
    this.factsServed();
    try { return parseFactsResponse(data); } catch (error) { if (error instanceof FactsError) throw new PloegError(502, 'ploeg_facts_invalid', `Ploeg returned delivery facts Unfold cannot read (${error.path}).`); throw error; }
  }
  async factsPage(query: FactsQuery, fresh = false): Promise<FactsPage> {
    const params = new URLSearchParams();
    for (const member of query.members ?? []) params.append('member', member);
    if (query.team) params.set('team', query.team);
    if (query.since) params.set('since', query.since);
    if (query.before) params.set('before', query.before);
    params.set('limit', String(Math.min(25, Math.max(1, query.limit ?? 25))));
    const data = await this.request(`facts?${params}`, fresh);
    try { return parseFactsPage(data); } catch (error) { if (error instanceof FactsError) throw new PloegError(502, 'ploeg_facts_invalid', `Ploeg returned delivery facts Unfold cannot read (${error.path}).`); throw error; }
  }
  async putPullRequestComment(id: string, key: string, body: CommentRequest): Promise<CommentResult> {
    const data = envelope(await this.request(`work-items/${id}/pull-request-comments/${key}`, true, { actor: 'unfold-cards', body, method: 'PUT', comment: true }));
    const comment = record(data.comment);
    const pr = record(comment.pullRequest);
    return { pullRequest: { id: identifier(pr.id), forge: field(pr.forge, 64), owner: field(pr.owner, 256), repo: field(pr.repo, 256), number: numeric(pr.number, true) }, commentId: comment.commentId === null || comment.commentId === undefined ? null : numeric(comment.commentId, true), imageUrl: comment.imageUrl === null || comment.imageUrl === undefined ? null : field(comment.imageUrl, 4096), created: comment.created === true };
  }
  async listContext(id: string, fresh: boolean): Promise<PloegContextItem[]> {
    const context = array(envelope(await this.request(`work-items/${id}/context`, fresh, { versions: contextVersions, context: true }), contextVersions).context, parseContextItem, 500);
    if (context.some(entry => entry.workItemId !== id)) throw invalid();
    return context;
  }
  async addContext(id: string, upload: PloegContextUpload): Promise<{ context: PloegContextItem; created: boolean }> {
    const query = `name=${encodeURIComponent(upload.name)}${upload.note ? `&note=${encodeURIComponent(upload.note)}` : ''}`;
    const answer = { status: 0 };
    const data = envelope(await this.request(`work-items/${id}/context?${query}`, true, { actor: upload.actor, raw: upload.bytes, versions: contextVersions, context: true, answer }), contextVersions);
    const context = parseContextItem(data.context);
    if (context.workItemId !== id) throw invalid();
    return { context, created: answer.status === 201 };
  }
}

const cacheMs = 5000;
const workItemCacheMs = 2000;
/** How long Now keeps what it read of one row's pull request and of its Runs while the Work Item itself did not change. */
const nowRowKeepMs = 30_000;

function roleWait(role: string, item: { id: string; team: string }, running: PloegRunRow[]): PloegRoleWait | null {
  const busy = running.filter(run => run.team === item.team && run.role === role && run.workItemId !== item.id).sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  return busy.length ? { role, runs: busy.map(run => ({ workItemId: run.workItemId, title: run.workItemTitle, startedAt: run.startedAt })) } : null;
}

export class PloegClient {
  private readonly config?: AppConfig['ploeg'];
  private readonly taskSources: TaskSourceConfig[];
  private readonly demo: boolean;
  private readonly observability: AppConfig['observability'];
  private cachedToken: string | undefined;
  private readonly cache = new Map<string, { until: number; value: unknown }>();
  private readonly underway = new Map<string, Promise<unknown>>();
  private readonly rowPlays = new KeptReads<ReviewPlay>({ keepMs: nowRowKeepMs });
  private readonly rowAccounts = new KeptReads<RowAccount>({ keepMs: nowRowKeepMs });
  private readonly titles = new Map<string, string>();
  private readonly changes = new Map<string, { updatedAt: string; lines: RowLines }>();
  private readonly tenancy: TenantScope;
  private readonly targets = new Map<string, PloegItem['target']>();
  private readonly pathSettings: Parameters<typeof pathRulesOf>[1];
  private readonly demoDecisions = new Map<string, PloegDecision>();
  private cardService: CardService | undefined;
  private proof: PersonProof | undefined;
  private attribution: PloegAttribution | undefined;
  private nameOf: (id: string) => string | undefined = () => undefined;
  private readonly port: PloegPort;
  private notesRoute: boolean | undefined;
  private cancelGuard: boolean | undefined;
  private readonly notes = new PersonNotesReader(runId => this.briefing(runId));
  private readonly contract: PloegContractGate | undefined;
  /** Throws `PloegContractIncompatible` while the connected Ploeg does not serve what this Unfold requires; for callers that reach Ploeg without this client. */
  refuseWhenIncompatible(): void { const refusal = contractRefusal(this.contract); if (refusal) throw refusal; }
  /** Lets Unfold's own card domain (root ADR-0030) serve every card and crack route outside the demo. */
  useCards(service: CardService): void { this.cardService = service; }
  private async cards(fresh = false): Promise<CardService> {
    if (!this.config) throw new PloegError(503, 'ploeg_unconfigured', 'Connect the authenticated Ploeg operator API in the server configuration.');
    if (!this.cardService || !(await this.cardService.available(fresh).catch(() => false))) throw new PloegError(503, 'cards_facts_unavailable', cardsFactsUnavailable);
    return this.cardService;
  }
  private crackFailure(error: unknown): never {
    if (error instanceof CrackError) throw new PloegError(error.status, error.code === 'not_found' ? 'ploeg_not_found' : `crack_${error.code}`, error.message);
    throw error;
  }
  /** Reads which contract majors the connected Ploeg serves (Ploeg ADR-0147); a Ploeg that predates the version route serves major 1 of each. */
  async served(): Promise<PloegServed> {
    let data: Record<string, unknown>;
    try { data = envelope(await this.request('version', true, { added: true, contractProbe: true })); }
    catch (error) { if (error instanceof PloegError && error.code === 'ploeg_unsupported') return legacyServed(); throw error; }
    return { ploeg: field(data.ploeg, 128), legacy: false, contracts: array(data.contracts, value => { const contract = record(value); return { name: field(contract.name, 128), versions: array(contract.versions, version => numeric(version, true), 20) }; }, 100) };
  }
  /** Whether the connected Ploeg serves delivery facts (Ploeg ADR-0079), probed at most once a minute. */
  factsSupported(fresh = false): Promise<boolean> { return this.port.factsSupported(fresh); }
  /** Reads one Work Item's delivery facts within the consumer's scope. */
  workItemFacts(id: string, fresh = false): Promise<WorkItemFacts> {
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    return this.port.workItemFacts(id, fresh);
  }
  /** Reads one film or picture of a change, by the name the delivery facts give it (Ploeg ADR-0217). */
  changeProofFile(id: string, commit: string, name: string): Promise<PloegProofFile> {
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    return this.port.changeProofFile(id, commit, name);
  }
  /** Reads one page of Ploeg's facts list, newest activity first. */
  factsPage(query: FactsQuery, fresh = false): Promise<FactsPage> { return this.port.factsPage(query, fresh); }
  /** Writes Unfold's keyed comment on one of the Work Item's pull requests through Ploeg (Ploeg ADR-0079), as the `unfold-cards` actor. */
  async putPullRequestComment(id: string, key: string, body: CommentRequest): Promise<CommentResult> {
    if (!/^[1-9][0-9]{0,18}$/.test(id) || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(key)) throw new PloegError(400, 'comment_invalid', 'Name a Work Item and a comment key.');
    return this.port.putPullRequestComment(id, key, body);
  }
  constructor(config: AppConfig, contract?: PloegContractGate) { this.contract = contract; this.config = config.ploeg; this.pathSettings = config.cards?.rules?.repositories; this.taskSources = config.taskSources ?? []; this.tenancy = new TenantScope(config); this.observability = config.observability; this.demo = config.mode === 'demo' && (!config.ploeg || config.ploeg.demo === true); this.port = this.demo ? new DemoPloegPort() : new HttpPloegPort((path, fresh, options) => this.request(path, fresh, options), path => this.requestFile(path), Boolean(this.config)); }
  private allowed(user: User, team: string): boolean { return (!this.config?.teams || this.config.teams.includes(team)) && (user.role === 'admin' || teamsGiven(this.config, user).includes(team)); }
  /**
   * Sends each operator change made for a person with that person's token when one can be had (RFC-0011, Unfold ADR
   * 0055), and notes in `attribution` each change Ploeg refuses for want of that proof (Ploeg ADR-0171).
   */
  usePersonProof(proof: PersonProof | undefined, attribution?: PloegAttribution): void { this.proof = proof; this.attribution = attribution; }
  /** Lets own work say who does it by the name `nameOf` gives an account; without one it says the id Ploeg recorded. */
  usePeople(nameOf: (id: string) => string | undefined): void { this.nameOf = nameOf; }
  private seen<T extends PloegItem>(user: User, entry: T): T { return entry.ownWork ? { ...entry, ownWork: seenBy(entry.ownWork, user.id, this.nameOf) } : entry; }
  /** Whether this client answers from the deterministic demo instead of a Ploeg. */
  get isDemo(): boolean { return this.demo; }
  private connected(user: User): void { if (!this.config && !this.demo) throw new PloegError(503, 'ploeg_unconfigured', 'Connect the authenticated Ploeg operator API in the server configuration.'); this.authorize(user); }
  private authorize(user: User): void { if (this.readsNoTeam(user)) throw new PloegError(403, 'ploeg_scope', 'Your account has access to no Team in Ploeg. Ask an administrator to give you access to one.'); }
  private operatorToken(): string {
    const token = this.config?.tokenEnv ? process.env[this.config.tokenEnv] : undefined;
    if (!token || token.length > 4096 || /[^\x21-\x7e]/.test(token)) throw new PloegError(503, 'ploeg_credential', 'The Ploeg operator credential is unavailable. An administrator must check the connection.');
    return token;
  }
  private async requestFile(path: string): Promise<PloegProofFile> {
    this.refuseWhenIncompatible();
    return readPloegFile(`${this.config!.url}/api/v1/operator/${path}`, this.operatorToken());
  }
  private forgetReads(): void { this.cache.clear(); this.underway.clear(); this.readRowsAgain(); }
  /** Has the next read of Now, or of one of its rows, ask Ploeg again for every row's pull request and questions. */
  readRowsAgain(): void { this.rowPlays.forget(); this.rowAccounts.forget(); }
  private async request(path: string, fresh = false, options: PloegRequestOptions = {}): Promise<unknown> {
    if (!options.contractProbe) this.refuseWhenIncompatible();
    const token = this.operatorToken();
    if (token !== this.cachedToken) { this.forgetReads(); this.cachedToken = token; }
    if (options.actor !== undefined || options.operator) return this.send(path, token, options);
    const cached = this.cache.get(path);
    if (!fresh && cached && cached.until > Date.now()) return structuredClone(cached.value);
    const key = `${path} ${Object.keys(options).sort()}`;
    const joined = fresh || options.answer ? undefined : this.underway.get(key);
    if (joined) return structuredClone(await joined);
    const read = this.send(path, token, options);
    this.underway.set(key, read);
    try {
      const value = await read;
      if (this.underway.get(key) === read) this.keep(path, value);
      return structuredClone(value);
    } finally { if (this.underway.get(key) === read) this.underway.delete(key); }
  }
  private keep(path: string, value: unknown): void {
    if (this.cache.size >= 200) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(path, { until: Date.now() + (/^(?:work-items|runs)\//.test(path) ? workItemCacheMs : cacheMs), value });
  }
  private async send(path: string, token: string, options: PloegRequestOptions): Promise<unknown> {
    const post = options.actor !== undefined;
    const started = Date.now();
    try {
      const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${token}`, ...(post ? { 'X-Ploeg-Actor': options.actor!, 'X-Ploeg-Acting-User': options.actingUser ?? options.actor!, ...ploegAttribution() } : {}), ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(options.raw !== undefined ? { 'content-type': 'application/octet-stream' } : {}), ...(options.ifMatch !== undefined ? { 'if-match': options.ifMatch } : {}) };
      const send = (extra: Record<string, string>) => fetch(`${this.config!.url}/api/v1/operator/${path}`, { method: options.method ?? (post ? 'POST' : 'GET'), headers: { ...headers, ...extra }, ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}), ...(options.raw !== undefined ? { body: new Uint8Array(options.raw) } : {}), signal: AbortSignal.timeout(options.raw !== undefined ? 60_000 : options.comment || options.slow || options.ownWork || options.choice ? 45_000 : 5000), redirect: 'manual' });
      const response = options.proven ? await this.provenSend(options.actor!, send) : post && this.proof ? await this.proof.send(options.actor!, options.actingUser, send) : await send({});
      if (post) this.forgetReads();
      logPloegWarning(response, path.split('?')[0]);
      const unproven = post ? await unprovenAnswer(response, options.actingUser ?? options.actor!, this.attribution, this.proof?.rejection?.(response)) : undefined;
      if (unproven) { await response.body?.cancel().catch(() => undefined); throw new PloegError(403, personUnprovenCode, unprovenMessage(unproven)); }
      if (response.status === 401) {
        if (options.answer) options.answer.status = response.status;
        await response.body?.cancel().catch(() => undefined);
        logCredentialRefused(path, options.method ?? (post ? 'POST' : 'GET'));
        throw new PloegError(503, 'ploeg_credential_refused', 'Ploeg answered, but refuses Unfold’s operator credential. An administrator must give Unfold and Ploeg the same token.');
      }
      if (options.operator) return await operatorAnswer(response, token);
      if (!response.ok) {
        const refusal = options.context ? await contextRefusal(response, token) : options.comment ? await commentRefusal(response, token) : options.ask ? await askRefusal(response) : options.chat ? await chatRefusal(response) : options.requeue ? await requeueRefusal(response) : options.takeOver ? await takeOverRefusalOf(response) : options.ownWork ? await ownWorkRefusalOf(response) : options.choice ? await choiceRefusalOf(response) : options.answerTaken ? await answerTakenRefusalOf(response) : options.admission ? await admissionRefusal(response) : options.claim ? await claimRefusal(response) : options.note !== undefined ? await noteRefusal(response, options.note) : options.questionAnswer !== undefined ? await answerRefusal(response, options.questionAnswer) : options.cancel !== undefined ? await cancelRefusal(response, options.cancel) : null;
        if (options.answer) Object.assign(options.answer, { status: response.status, code: refusal?.code ?? await refusalCode(response) });
        await response.body?.cancel().catch(() => undefined);
        if (refusal) throw refusal;
        if (options.added && (response.status === 404 || (response.status === 400 && /^(?:events|work-items)\?/.test(path)))) throw unsupported();
        if (post && decisionFailures[response.status]) { const [code, message] = decisionFailures[response.status]; throw new PloegError(response.status, code, message); }
        throw new PloegError(response.status === 404 ? 404 : 503, 'ploeg_unavailable', response.status === 404 ? 'Ploeg has no Work Item with this id in the Teams you can see.' : 'Ploeg could not provide its operator data. Check the connection and consumer access.');
      }
      if (options.answer) options.answer.status = response.status;
      if (!(response.headers.get('content-type') ?? '').includes('application/json') || Number(response.headers.get('content-length')) > 16_777_216 || !response.body) { await response.body?.cancel(); throw new PloegError(502, 'ploeg_response_size', 'Ploeg returned an unsupported response type or a snapshot larger than 16 MiB.'); }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try { while (true) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 16_777_216) throw new PloegError(502, 'ploeg_response_size', 'Ploeg returned a snapshot larger than the 16 MiB operator limit.'); chunks.push(chunk.value); } } finally { await reader.cancel().catch(() => undefined); }
      const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8').split(token).join('[redacted]'));
      envelope(data, options.versions);
      if (process.env[this.config!.tokenEnv!] !== token) throw new PloegError(503, 'ploeg_credential_changed', 'The Ploeg operator credential changed while reading this snapshot. Refresh to use the current access.');
      return data;
    } catch (error) {
      if (error instanceof PloegError) throw error;
      logUnreachable(path, options.method ?? (post ? 'POST' : 'GET'), error, Date.now() - started);
      throw new PloegError(503, 'ploeg_unavailable', 'Ploeg could not be reached or returned incomplete data. Refresh to try again.');
    }
  }
  private async provenSend(person: string, send: (headers: Record<string, string>) => Promise<Response>): Promise<Response> {
    const response = this.proof ? await this.proof.sendProven(person, send) : null;
    if (!response) throw new PloegError(403, personUnprovenCode, unprovenMessage({ cause: 'missing' }));
    if (response.status === 401) { await response.body?.cancel().catch(() => undefined); throw new PloegError(403, personUnprovenCode, unprovenMessage({ cause: 'rejected' })); }
    return response;
  }
  async teams(user: User, fresh = false): Promise<PloegTeam[]> { return (await this.routing(user, fresh)).teams; }
  /** Lists the caller's teams and whether this Ploeg reports the tracker users that route work to each team. */
  /** Reads Ploeg's team routing: `teams` the caller may use, and `all` teams the consumer sees, for safety checks that must not depend on the caller's scope. */
  async routing(user: User, fresh = false): Promise<{ teams: PloegTeam[]; all: PloegTeam[]; reported: boolean }> {
    this.authorize(user);
    if (this.demo) return { teams: ploegDemo.teams.filter(team => this.allowed(user, team.id)), all: ploegDemo.teams, reported: false };
    const data = envelope(await this.request('teams', fresh));
    const all = array(data.teams, team, 500).filter(entry => !this.config?.teams || this.config.teams.includes(entry.id));
    return { teams: all.filter(team => this.allowed(user, team.id)), all, reported: (data.teams as unknown[]).some(entry => Array.isArray(record(entry).assignees)) };
  }
  allows(user: User, team: string): boolean { return this.allowed(user, team); }
  /** Whether a person reads no Team, so they see no Work Item. */
  readsNoTeam(user: User): boolean { return user.role !== 'admin' && !teamsGiven(this.config, user).length; }
  /** Lists Work Items for one tracker task across the caller's teams; a Ploeg without that filter yields none and says why. */
  async trackerItems(user: User, provider: string, externalId: string, fresh = false, scoped = true): Promise<PloegTrackerItems> {
    this.authorize(user);
    if (this.demo) return { items: [], supported: false, message: 'Illustrative Ploeg records are not linked to tracker tasks.' };
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(provider) || !/^[A-Za-z0-9_.:-]{1,256}$/.test(externalId)) throw new PloegError(400, 'ploeg_filter', 'Use a valid tracker provider and task identifier.');
    let result: PloegPage;
    try { result = page(await this.request(`work-items?${new URLSearchParams({ provider, externalId, limit: '25' })}`, fresh, { added: true })); }
    catch (error) { if (error instanceof PloegError && error.code === 'ploeg_unsupported') return { items: [], supported: false, message: olderTracker }; throw error; }
    if (result.items.some(entry => entry.provider !== provider || entry.externalId !== externalId)) return { items: [], supported: false, message: olderTracker };
    if (!scoped) return { items: result.items, supported: true };
    const items = result.items.filter(entry => this.allowed(user, entry.team) && this.reaches(user, entry)).map(entry => this.seen(user, entry));
    for (const entry of items) this.remember(entry.id, entry.title);
    return { items, supported: true };
  }
  /**
   * The Work Items Ploeg took in from a tracker task in the caller's Teams since `since`, oldest first: not an agent's
   * follow-up, a dependency reading or work admitted from Unfold, which Ploeg records under its own providers. The
   * other versions of such a task count too. Without `since` it reads only each Team's newest page. The demo holds none.
   */
  async trackerTasks(user: User, since: string | undefined, fresh = false): Promise<PloegItem[]> {
    if (this.demo) return [];
    const from = since === undefined ? undefined : Date.parse(since);
    const found = await Promise.all((await this.teams(user, fresh)).map(async ({ id: selected }) => {
      const items: PloegItem[] = [];
      let before: string | null = null;
      for (let read = 0; read < (from === undefined ? 1 : trackerTaskPages); read += 1) {
        const query = new URLSearchParams({ team: selected, limit: '100', order: 'desc', ...(before ? { before } : {}) });
        const result = page(await this.request(`work-items?${query}`, fresh));
        if (result.items.some(entry => entry.team !== selected)) throw invalid();
        const recent = result.items.filter(entry => from === undefined || Date.parse(entry.createdAt) >= from);
        items.push(...recent);
        before = result.nextCursor;
        if (!before || recent.length < result.items.length) break;
      }
      return items;
    }));
    const items = found.flat();
    const tasks = new Set(items.filter(entry => !untrackedProviders.has(entry.provider)).map(entry => entry.id));
    return items.filter(entry => tasks.has(taskOf(entry)) && this.reaches(user, entry)).sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
  }
  /**
   * One page of `selectedTeam`'s Work Items matching `requested`: a Ploeg state, `open`, `closed` or `all`. `open` and
   * `closed` list newest first, every other filter oldest first; `cursor` is the previous page's `nextCursor`, or `'0'`.
   */
  /** One page of a lane as the Work list shows it: `items`, with queued work in the order it starts and its place in the line. */
  async lane(user: User, selectedTeam: string, requested: string, cursor = '0', fresh = false): Promise<PloegPresentedPage> {
    const found = await this.items(user, selectedTeam, requested, cursor, fresh);
    return requested === 'queued' ? this.inLine(user, found) : found;
  }
  private async inLine(user: User, found: PloegPresentedPage): Promise<PloegPresentedPage> {
    await this.addQueuePlaces(user, found.items);
    return { ...found, items: found.items.toSorted(lineOrder) };
  }
  async items(user: User, selectedTeam: string, requested: string = 'all', cursor = '0', fresh = false): Promise<PloegPresentedPage> {
    this.authorize(user);
    if (!this.allowed(user, selectedTeam)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no such Team, or it is not one of your Teams.');
    const filter: PloegItemFilter | undefined = Object.hasOwn(spanningFilters, requested) ? requested as keyof typeof spanningFilters : ploegState(requested);
    if (!/^(0|[1-9][0-9]{0,19})$/.test(cursor) || !filter) throw new PloegError(400, 'ploeg_filter', 'Choose a valid Ploeg state and page cursor.');
    const wanted = Object.hasOwn(spanningFilters, filter) ? spanningFilters[filter as keyof typeof spanningFilters] : [filter as PloegState];
    const result = await this.itemPage(selectedTeam, filter, wanted, cursor, fresh);
    for (const entry of result.items) this.remember(entry.id, entry.title);
    return { items: result.items.filter(entry => this.reaches(user, entry)).map(entry => presented(this.seen(user, entry))), nextCursor: result.nextCursor };
  }
  private async itemPage(team: string, filter: PloegItemFilter, wanted: readonly PloegState[], cursor: string, fresh: boolean) {
    const newestFirst = newestFirstFilters.has(filter);
    const query = new URLSearchParams({ team, limit: '25' });
    if (newestFirst) { query.set('order', 'desc'); if (cursor !== '0') query.set('before', cursor); } else query.set('after', cursor);
    if (filter !== 'all') query.set('state', wanted.join(','));
    const result = this.demo ? { items: this.demoItems().filter(item => item.team === team && wanted.includes(item.state) && (cursor === '0' || (newestFirst ? BigInt(item.id) < BigInt(cursor) : BigInt(item.id) > BigInt(cursor)))).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1) * (newestFirst ? -1 : 1)), nextCursor: null } : page(await this.request(`work-items?${query}`, fresh));
    if (result.items.some(item => item.team !== team || !wanted.includes(item.state))) throw invalid();
    return result;
  }
  async overview(user: User, selectedTeam?: string, fresh = false): Promise<PloegOverview> {
    this.authorize(user);
    const base = { configured: Boolean(this.config) || this.demo, available: false, demo: this.demo, teams: [] as PloegTeam[], ...(this.config?.trackerUrl ? { trackerUrl: this.config.trackerUrl } : {}) };
    if (!base.configured) return { ...base, message: 'Connect the authenticated Ploeg operator API in the server configuration.' };
    try {
      const teams = await this.teams(user, fresh);
      const selected = selectedTeam ?? teams[0]?.id;
      if (selected && !teams.some(team => team.id === selected)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no such Team, or it is not one of your Teams.');
      const lanes = selected ? Object.fromEntries(await Promise.all((['awaiting_review', 'needs_human', 'stale', 'leased', 'queued', 'open', 'closed'] as const).map(async state => [state, await this.items(user, selected, state, '0', fresh)]))) as PloegOverview['lanes'] : undefined;
      if (lanes) lanes.queued = await this.inLine(user, lanes.queued);
      return { ...base, available: true, teams, selectedTeam: selected, lanes, fetchedAt: new Date().toISOString(), message: this.demo ? 'Illustrative Ploeg records. These runs were not executed; no model calls or charges.' : 'Read-only operator snapshot. Ploeg owns execution; open a linked workbench session to supervise interactive work.' };
    } catch (error) { if (error instanceof PloegError && [403, 404].includes(error.status)) throw error; return { ...base, message: error instanceof PloegError ? error.message : 'Ploeg operator data is unavailable.' }; }
  }
  async detail(user: User, id: string, fresh = false): Promise<PloegDetail & { item: PloegPresentedItem }> {
    this.authorize(user);
    if (!/^[1-9][0-9]{0,19}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    const demoDetail = this.demo ? ploegDemo.details[id] : undefined;
    const result = this.demo ? demoDetail && { ...demoDetail, item: this.demoItems().find(entry => entry.id === id)! } : detail(await this.request(`work-items/${id}`, fresh));
    if (!result || result.item.id !== id || !this.allowed(user, result.item.team) || !this.reaches(user, result.item)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.');
    this.remember(result.item.id, result.item.title);
    const copy = structuredClone(result);
    const waits = result.item.state === 'queued' || (result.item.state === 'leased' && !result.runs.some(entry => entry.state === 'running'));
    if (waits) await Promise.all([this.addBudgetWaits(user, [copy.item], fresh), this.addRoleWait(user, copy, fresh), this.addQueuePlaces(user, [copy.item])]);
    if (!this.demo && copy.events.some(entry => entry.action === 'pull_request.reverted')) await this.addRevert(copy, fresh);
    return { ...copy, item: presented(this.seen(user, copy.item)), demo: this.demo, fetchedAt: new Date().toISOString() };
  }
  /** Names the pull request that reverted this Work Item's change. Ploeg's event says that it happened and its delivery facts say by which one; without those facts the event stands alone. */
  private async addRevert(view: PloegDetail, fresh: boolean): Promise<void> {
    try {
      const { pullRequests } = await this.workItemFacts(view.item.id, fresh);
      const last = pullRequests.filter(entry => entry.number === view.item.pullRequest?.number).flatMap(entry => entry.reverts).sort((left, right) => left.number - right.number).at(-1);
      if (last) view.revertedBy = { number: last.number, mergedAt: last.mergedAt };
    } catch (error) { if (!(error instanceof PloegError)) throw error; }
  }
  /** Reads a Work Item's value stream: its tracker, pull request, CI and deploy timeline from Ploeg's delivery facts. The demo has no such facts and says so. */
  async valueStream(user: User, id: string, fresh = false): Promise<ValueStream> {
    this.authorize(user);
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (this.demo) {
      const item = this.demoItems().find(entry => entry.id === id);
      if (!item || !this.allowed(user, item.team) || !this.reaches(user, item)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.');
      return { workItemId: id, trackerCreatedAt: null, admittedAt: item.createdAt, closed: false, lanes: [], notes: ['The demo has no tracker, forge, CI or deploy facts; it shows only its Shifts and Runs.'], demo: true, fetchedAt: new Date().toISOString() };
    }
    const facts = await this.workItemFacts(id, fresh);
    if (facts.workItem.id !== id || !this.allowed(user, facts.workItem.team) || !(await this.reachesId(user, id, fresh))) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.');
    return valueStream(facts);
  }
  /** Reads the agent pod logs of one Run of a Work Item the caller may see; `after` is the `cursor` of an earlier read. See {@link readRunLogs}. */
  async runLogs(user: User, id: string, runId: string, after?: string, fresh = false): Promise<RunLogs> {
    if (!/^[1-9][0-9]{0,19}$/.test(runId)) throw new PloegError(400, 'ploeg_id', 'A Run id is a whole number, as the Work Item page shows it.');
    const view = await this.detail(user, id, fresh);
    const found = view.runs.find(entry => entry.id === runId);
    if (!found || found.workItemId !== id) throw new PloegError(404, 'ploeg_not_found', 'This Run is not part of the Work Item.');
    try { return await readRunLogs(this.observability, found, { demo: this.demo, after }); }
    catch (error) { if (error instanceof RunLogsError) throw new PloegError(error.status, error.code, error.message); throw error; }
  }
  /**
   * Reads one page of the agent transcript of one Run of a Work Item the caller may see (Ploeg ADR-0090), entries after
   * the seq `after`. A Ploeg without the transcript endpoint answers `available: false` with reason `unsupported`; the
   * demo runs no agents and answers reason `demo`.
   */
  async runTranscript(user: User, id: string, runId: string, after?: string, fresh = false): Promise<RunTranscript> {
    if (!/^[1-9][0-9]{0,18}$/.test(runId)) throw new PloegError(400, 'ploeg_id', 'A Run id is a whole number, as the Work Item page shows it.');
    const cursor = transcriptCursor(after);
    if (cursor === null) throw new PloegError(400, 'transcript_cursor', 'Use a cursor from an earlier read of this transcript.');
    await this.runOf(user, id, runId, fresh);
    if (this.demo) return unavailableTranscript(id, runId, 'demo', cursor, true);
    return this.readTranscript(id, runId, cursor);
  }
  private async runOf(user: User, id: string, runId: string, fresh: boolean): Promise<PloegRun> {
    const found = (await this.detail(user, id, fresh)).runs.find(entry => entry.id === runId);
    if (!found || found.workItemId !== id) throw new PloegError(404, 'ploeg_not_found', 'This Run is not part of the Work Item.');
    return found;
  }
  private async readTranscript(workItemId: string, runId: string, cursor: number): Promise<RunTranscript> {
    let data: unknown;
    try { data = await this.request(`runs/${runId}/transcript?${new URLSearchParams({ after: String(cursor), limit: String(transcriptLimits.page) })}`, true, { added: true }); }
    catch (error) { if (error instanceof PloegError && error.code === 'ploeg_unsupported') return unavailableTranscript(workItemId, runId, 'unsupported', cursor, false); throw error; }
    try { return { workItemId, runId, available: true, ...parseTranscriptPage(data, runId, cursor), demo: false, fetchedAt: new Date().toISOString() }; }
    catch (error) { if (error instanceof TranscriptError) throw new PloegError(502, 'ploeg_transcript_invalid', `Ploeg returned a Run transcript Unfold cannot read (${error.path}).`); throw error; }
  }
  /**
   * Reads what the agent of one Run did, step by step, on a Work Item the caller may see (Ploeg ADR-0235): `failed` keeps
   * the steps that failed or missed a program, with what was run and what came back; `skills` those that opened a skill.
   * A Ploeg that does not keep steps answers `available: false` with reason `unsupported`, and the demo reason `demo`.
   */
  async runSteps(user: User, id: string, runId: string, show = 'failed', limit = '50', fresh = false): Promise<RunSteps> {
    if (!(runStepFilters as readonly string[]).includes(show)) throw new PloegError(400, 'ploeg_filter', 'Show failed, skills or all.');
    if (!/^[1-9][0-9]{0,2}$/.test(limit) || Number(limit) > runStepLimits.page) throw new PloegError(400, 'ploeg_filter', `Ask for 1 to ${runStepLimits.page} steps.`);
    const filter = show as RunStepFilter;
    if (!/^[1-9][0-9]{0,18}$/.test(runId)) throw new PloegError(400, 'ploeg_id', 'A Run id is a whole number, as the Work Item page shows it.');
    await this.runOf(user, id, runId, fresh);
    if (this.demo) return unavailableSteps(id, runId, filter, 'demo');
    try {
      const page = parseRunSteps(await this.request(`runs/${runId}/tool-calls?${new URLSearchParams({ show, limit })}`, true, { added: true }), runId);
      const steps = filter === 'failed' ? await withStepText(page.steps, after => this.readTranscript(id, runId, after)).catch(error => { if (error instanceof PloegError) return page.steps; throw error; }) : page.steps;
      return { workItemId: id, runId, show: filter, available: true, ...page, steps, demo: false, fetchedAt: new Date().toISOString() };
    } catch (error) {
      if (error instanceof PloegError && error.code === 'ploeg_unsupported') return unavailableSteps(id, runId, filter, 'unsupported');
      if (error instanceof AgentWorkError) throw invalid();
      throw error;
    }
  }
  /**
   * Reads how each agent did in a window (Ploeg ADR-0235): its Runs, what went wrong in its tool calls, programs its image
   * lacks and the skills it opened. Without `team` it covers every Team, which only somebody who sees all of them may ask.
   */
  async agents(user: User, window: string, team: string | undefined, fresh = false): Promise<AgentsWork> {
    this.connected(user);
    if (!ploegWindows.includes(window as PloegWindow)) throw new PloegError(400, 'ploeg_filter', 'Choose a window of 24h, 7d or 30d.');
    if (team !== undefined && !this.allowed(user, team)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no such Team, or it is not one of your Teams.');
    if (this.demo) return unavailableAgents(window, team ?? null, 'demo');
    const { teams, all } = await this.routing(user, fresh);
    const only = team ?? (teams.length === 1 ? teams[0].id : undefined);
    if (only === undefined && teams.length !== all.length) throw new PloegError(400, 'ploeg_filter', `Name one of your Teams: ${teams.map(entry => entry.id).join(', ')}.`);
    try {
      const agents = parseAgentsWork(await this.request(`agents?${new URLSearchParams({ window, ...(only ? { team: only } : {}) })}`, fresh, { added: true }), window);
      return { window, team: only ?? null, available: true, agents, demo: false, fetchedAt: new Date().toISOString() };
    } catch (error) {
      if (error instanceof PloegError && error.code === 'ploeg_unsupported') return unavailableAgents(window, only ?? null, 'unsupported');
      if (error instanceof AgentWorkError) throw invalid();
      throw error;
    }
  }
  /** Reads a Work Item's Run card, assembled by Unfold from Ploeg's delivery facts. Without those facts it refuses with 503 `cards_facts_unavailable`. */
  async card(user: User, id: string, fresh = false): Promise<RunCardView> {
    this.authorize(user);
    if (!/^[1-9][0-9]{0,19}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (this.demo) {
      const card = ploegDemo.cards[id];
      if (!card || card.workItemId !== id || !this.allowed(user, card.team) || !this.reachesCard(user, card)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.');
      return { card: structuredClone(card), demo: true, fetchedAt: new Date().toISOString() };
    }
    const owned = parseCard(await (await this.cards(fresh)).card(id, fresh));
    if (owned.workItemId !== id || !this.allowed(user, owned.team) || !this.reachesCard(user, owned)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.');
    return { card: owned, demo: false, fetchedAt: new Date().toISOString() };
  }
  /** Lists the cards whose roster or steward names any of `logins`, newest activity first, across the caller's teams. The demo lists the demo cards. Without Ploeg's delivery facts it refuses with 503 `cards_facts_unavailable`. */
  async memberCards(user: User, logins: string[], fresh = false): Promise<RunCardList> {
    this.authorize(user);
    const wanted = new Set(logins.map(login => login.toLowerCase()));
    const holds = (card: RunCard) => card.roster.some(person => wanted.has(person.name.toLowerCase())) || Boolean(card.steward && wanted.has(card.steward.name.toLowerCase()));
    if (!wanted.size) return { cards: [], source: { kind: this.demo ? 'demo' : 'list', scanned: 0, truncated: false } };
    if (this.demo) return { cards: Object.values(ploegDemo.cards).filter(card => this.allowed(user, card.team) && this.reachesCard(user, card) && holds(card)).map(card => structuredClone(card)), source: { kind: 'demo', scanned: 0, truncated: false } };
    const owned = await (await this.cards(fresh)).memberCards([...wanted], fresh);
    return { cards: owned.cards.map(card => parseCard(card)).filter(card => this.allowed(user, card.team) && this.reachesCard(user, card) && holds(card)), source: { kind: 'list', scanned: owned.scanned, truncated: owned.truncated } };
  }
  /** Lists one Team's cards for its team page; the demo lists the demo cards. Without Ploeg's delivery facts it refuses with 503 `cards_facts_unavailable`. */
  async teamCards(user: User, team: string, since: string | undefined, fresh = false): Promise<RunCardList> {
    this.authorize(user);
    if (!this.allowed(user, team)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no such Team, or it is not one of your Teams.');
    if (this.demo) return { cards: Object.values(ploegDemo.cards).filter(card => card.team === team && this.reachesCard(user, card)).map(card => structuredClone(card)), source: { kind: 'demo', scanned: 0, truncated: false } };
    const owned = await (await this.cards(fresh)).teamCards(team, since, fresh);
    return { cards: owned.cards.map(card => parseCard(card)).filter(card => card.team === team && this.reachesCard(user, card)), source: { kind: 'list', scanned: owned.scanned, truncated: owned.truncated } };
  }
  /** Reads per-team counts and spend for a window, scoped to the caller's teams. */
  async summary(user: User, window: string, fresh = false): Promise<PloegSummary> {
    this.connected(user);
    if (!ploegWindows.includes(window as PloegWindow)) throw new PloegError(400, 'ploeg_filter', 'Choose a window of 24h, 7d or 30d.');
    let generatedAt: string; let teams: PloegTeamSummary[];
    if (this.demo) ({ generatedAt, teams } = ploegDemo.summary(window as PloegWindow, this.demoItems()));
    else {
      const data = envelope(await this.request(`summary?window=${window}`, fresh, { added: true }));
      if (data.window !== window) throw invalid();
      generatedAt = timestamp(data.generatedAt); teams = array(data.teams, teamSummary, 500);
      record(data.totals);
    }
    const visible = teams.filter(entry => this.allowed(user, entry.team));
    const { unsettled, unsettledError } = await this.unsettled(user, fresh);
    return { demo: this.demo, window: window as PloegWindow, generatedAt, teams: visible, totals: summaryTotals(visible), unsettled, unsettledError, fetchedAt: new Date().toISOString() };
  }
  private async unsettled(user: User, fresh: boolean): Promise<Pick<PloegSummary, 'unsettled' | 'unsettledError'>> {
    if (this.demo) return { unsettled: unsettledTotals([]), unsettledError: null };
    try {
      const data = envelope(await this.request('unsettled-accounts', fresh, { added: true }));
      const allowed = array(data.accounts, unsettledAccount, 200).filter(entry => this.allowed(user, entry.team));
      const reached = await this.reachedIds(user, allowed.flatMap(entry => entry.workItemId ? [entry.workItemId] : []), fresh);
      const accounts = allowed.filter(entry => entry.workItemId ? reached.has(entry.workItemId) : this.tenancy.reachesWorkItem(user, null));
      return { unsettled: unsettledTotals(accounts), unsettledError: null };
    } catch (error) {
      const older = error instanceof PloegError && error.code === 'ploeg_unsupported';
      return { unsettled: null, unsettledError: older ? { code: 'ploeg_unsupported', message: 'This Ploeg version does not report Runs whose budget it cannot release.' } : { code: 'ploeg_unavailable', message: 'Ploeg could not list the Runs whose budget it cannot release.' } };
    }
  }
  /** Lists Runs newest first; `before` pages to older Runs. */
  async runs(user: User, filter: PloegRunFilter, fresh = false): Promise<PloegRunsPage> {
    this.connected(user);
    if (filter.team && !this.allowed(user, filter.team)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no such Team, or it is not one of your Teams.');
    if ((filter.before && !/^[1-9][0-9]{0,19}$/.test(filter.before)) || (filter.state && !['pending', 'running', 'finished'].includes(filter.state)) || (filter.outcome && filter.state && filter.state !== 'finished') || (filter.outcome && !/^[a-z_]{1,32}$/.test(filter.outcome))) throw new PloegError(400, 'ploeg_filter', 'Choose a valid Team, state, outcome and page cursor.');
    const before = filter.until === undefined ? filter.before : await cursorAt(startOfList(filter), async cursor => (await this.runPage({ ...filter, state: filter.state || 'finished', before: cursor }, probeSize)).runs.map(run => ({ id: run.id, at: run.startedAt })));
    const { runs: listed, nextBefore } = await this.runPage({ ...filter, before }, before ? olderPageSize : pageSize, fresh);
    const runs = listed.filter(entry => entry.role !== askRole);
    for (const run of runs) if (run.workItemTitle) this.remember(run.workItemId, run.workItemTitle);
    const reached = await this.reachedIds(user, runs.filter(run => this.allowed(user, run.team)).map(run => run.workItemId), fresh);
    return { demo: this.demo, runs: runs.filter(run => this.allowed(user, run.team) && reached.has(run.workItemId)), nextBefore, fetchedAt: new Date().toISOString() };
  }
  /**
   * The Runs in the caller's Teams that finished from `since` up to `until`, newest first, a question a person asked an
   * agent included. Ploeg lists Runs by id, so this reads on until a Run started a day before `since`.
   */
  async runsBetween(user: User, since: number, until: number, { fresh = false, maxPages = 60 }: { fresh?: boolean; maxPages?: number } = {}): Promise<PloegRunsBetween> {
    this.connected(user);
    const startedLongBefore = since - 24 * 3_600_000;
    const runs: PloegRunRow[] = [];
    let before = await cursorAt(until, async cursor => (await this.runPage({ state: 'finished', before: cursor }, probeSize)).runs.map(run => ({ id: run.id, at: run.startedAt })));
    let truncated = true;
    for (let page = 0; page < maxPages; page += 1) {
      const { runs: listed, nextBefore } = await this.runPage({ state: 'finished', before }, runsPerRead, fresh);
      const kept = listed.filter(run => this.allowed(user, run.team) && run.finishedAt !== null && Date.parse(run.finishedAt) >= since && Date.parse(run.finishedAt) < until);
      const reached = await this.reachedIds(user, kept.map(run => run.workItemId), fresh);
      runs.push(...kept.filter(run => reached.has(run.workItemId)));
      const oldest = listed.findLast(run => run.startedAt !== null);
      if (!nextBefore || (oldest && Date.parse(oldest.startedAt!) < startedLongBefore)) { truncated = false; break; }
      before = nextBefore;
    }
    return { runs, truncated };
  }
  private async runPage(filter: PloegRunFilter, limit: number, fresh = false): Promise<{ runs: PloegRunRow[]; nextBefore: string | null }> {
    if (this.demo) {
      const matching = ploegDemo.runs.filter(run => (!filter.team || run.team === filter.team) && (!filter.state || run.state === filter.state) && (!filter.outcome || run.outcome === filter.outcome) && (!filter.before || BigInt(run.id) < BigInt(filter.before)));
      const runs = matching.slice(0, ploegDemo.pageSize);
      return { runs, nextBefore: matching.length > ploegDemo.pageSize ? runs.at(-1)!.id : null };
    }
    const query = new URLSearchParams({ limit: String(limit) });
    for (const key of ['team', 'state', 'outcome', 'before'] as const) if (filter[key]) query.set(key, filter[key]!);
    const data = envelope(await this.request(`runs?${query}`, fresh, { added: true }));
    const runs = array(data.runs, runRow, 200);
    if (runs.some(run => (filter.team && run.team !== filter.team) || (filter.state && run.state !== filter.state) || (filter.outcome && run.outcome !== filter.outcome))) throw invalid();
    return { runs, nextBefore: nullable(data.nextBefore ?? null, identifier) };
  }
  /**
   * Lists audit events across the caller's teams: newest first, where `before` pages to older events and `until` starts
   * at a time, or with `after` oldest first from that event on, where `nextCursor` is the next `after` while Ploeg holds more.
   */
  async events(user: User, filter: PloegEventFilter, fresh = false): Promise<PloegEventsPage> {
    this.connected(user);
    if (filter.team && !this.allowed(user, filter.team)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no such Team, or it is not one of your Teams.');
    if ((filter.before && !/^[1-9][0-9]{0,19}$/.test(filter.before)) || (filter.after && !/^(0|[1-9][0-9]{0,19})$/.test(filter.after)) || (filter.before && filter.after)) throw new PloegError(400, 'ploeg_filter', 'Choose a valid page cursor.');
    if (filter.after && filter.until !== undefined) throw new PloegError(400, 'ploeg_filter', 'Choose a valid page cursor.');
    const before = filter.until === undefined ? filter.before : await cursorAt(startOfList(filter), async cursor => (await this.eventRows({ team: filter.team, before: cursor }, probeSize)).events);
    const { events, nextCursor } = await this.eventRows({ team: filter.team, before, after: filter.after }, before ? olderPageSize : pageSize, fresh);
    const allowed = events.filter(entry => this.allowed(user, entry.team));
    const reached = await this.reachedIds(user, allowed.map(entry => entry.workItemId), fresh);
    const visible = structuredClone(allowed.filter(entry => reached.has(entry.workItemId)));
    const missing = [...new Set(visible.filter(entry => !entry.workItemTitle && !this.titles.has(entry.workItemId)).map(entry => entry.workItemId))].slice(0, 10);
    await Promise.all(missing.map(id => this.detail(user, id).catch(() => undefined)));
    for (const entry of visible) entry.workItemTitle ||= this.titles.get(entry.workItemId) ?? '';
    return { demo: this.demo, events: visible, nextCursor, fetchedAt: new Date().toISOString() };
  }
  private async eventRows(filter: Omit<PloegEventFilter, 'until'>, limit: number, fresh = false): Promise<{ events: PloegActivityEvent[]; nextCursor: string | null }> {
    if (!this.demo) return await this.eventPage({ ...filter, limit }, fresh);
    const ascending = filter.after !== undefined;
    const matching = ploegDemo.events.filter(entry => (!filter.team || entry.team === filter.team) && (!filter.before || BigInt(entry.id) < BigInt(filter.before)) && (!ascending || BigInt(entry.id) > BigInt(filter.after!)));
    if (ascending) matching.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    const events = matching.slice(0, ploegDemo.pageSize);
    return { events, nextCursor: matching.length > ploegDemo.pageSize ? events.at(-1)!.id : null };
  }
  private async eventPage(filter: { team?: string; before?: string; after?: string; limit: number }, fresh: boolean): Promise<{ events: PloegActivityEvent[]; nextCursor: string | null; lastCursor: string }> {
    const ascending = filter.after !== undefined;
    const query = new URLSearchParams({ order: ascending ? 'asc' : 'desc', limit: String(filter.limit) });
    if (filter.team) query.set('team', filter.team);
    if (filter.before) query.set('before', filter.before);
    if (ascending) query.set('after', filter.after!);
    const data = envelope(await this.request(`events?${query}`, fresh, { added: true }));
    const events = array(data.events, activityEvent, 200);
    if (events.some(entry => (filter.team && entry.team !== filter.team) || (ascending && BigInt(entry.id) <= BigInt(filter.after!)))) throw invalid();
    const last = data.lastCursor === undefined || data.lastCursor === null ? (ascending ? events.at(-1)?.id ?? filter.after! : events[0]?.id ?? '0') : String(data.lastCursor);
    if (!/^(0|[1-9][0-9]{0,19})$/.test(last)) throw invalid();
    return { events, nextCursor: nullable(data.nextCursor ?? null, identifier), lastCursor: last };
  }
  /**
   * Follows Ploeg's audit events oldest first after `after`, across every team of the consumer's scope that Unfold reads,
   * for the agent host's fleet poller. It answers to no viewer: whoever is shown an event's effect is authorized
   * separately. `lastCursor` is the `after` of the next call.
   */
  async followEvents(after: string): Promise<{ events: PloegEvent[]; lastCursor: string; more: boolean }> {
    if (this.demo || !this.config) throw new PloegError(503, 'ploeg_unconfigured', 'Connect the authenticated Ploeg operator API in the server configuration.');
    if (!/^(0|[1-9][0-9]{0,19})$/.test(after)) throw new PloegError(400, 'ploeg_filter', 'Choose a valid page cursor.');
    const page = await this.eventPage({ after, limit: 200 }, true);
    return { events: page.events.filter(entry => !this.config?.teams || this.config.teams.includes(entry.team)), lastCursor: page.lastCursor, more: page.nextCursor !== null };
  }
  /** Ploeg's audit events newest first, before `before` when given, in the same scope as {@link PloegClient.followEvents}; `lastCursor` is the newest event id Ploeg holds in that page, `0` when it holds none. */
  async latestEvents(before?: string): Promise<{ events: PloegEvent[]; lastCursor: string; nextCursor: string | null }> {
    if (this.demo || !this.config) throw new PloegError(503, 'ploeg_unconfigured', 'Connect the authenticated Ploeg operator API in the server configuration.');
    if (before !== undefined && !/^[1-9][0-9]{0,19}$/.test(before)) throw new PloegError(400, 'ploeg_filter', 'Choose a valid page cursor.');
    const page = await this.eventPage({ before, limit: 200 }, true);
    return { events: page.events.filter(entry => !this.config?.teams || this.config.teams.includes(entry.team)), lastCursor: page.lastCursor, nextCursor: page.nextCursor };
  }
  /**
   * Lists the running Runs across every team of the consumer's scope that Unfold reads, newest first, at most `pages`
   * pages of 100, for the tripwire reader. Like {@link PloegClient.followEvents} it answers to no viewer: whoever is
   * shown what the reader stored is authorized separately.
   */
  async followRunning(pages = 5): Promise<PloegRunRow[]> {
    if (this.demo || !this.config) throw new PloegError(503, 'ploeg_unconfigured', 'Connect the authenticated Ploeg operator API in the server configuration.');
    const found: PloegRunRow[] = [];
    let before: string | null = null;
    for (let page = 0; page < pages; page += 1) {
      const query = new URLSearchParams({ limit: '100', state: 'running', ...(before ? { before } : {}) });
      const data = envelope(await this.request(`runs?${query}`, true, { added: true }));
      const runs = array(data.runs, runRow, 200);
      if (runs.some(run => run.state !== 'running')) throw invalid();
      found.push(...runs.filter(run => run.role !== askRole));
      before = nullable(data.nextBefore ?? null, identifier);
      if (!before) break;
    }
    return found.filter(run => !this.config?.teams || this.config.teams.includes(run.team));
  }
  /**
   * Reads one page of a Run's agent transcript after the seq `after`, for the tripwire reader, in the same scope and
   * with the same parsing and redaction as {@link PloegClient.runTranscript}, but for no viewer. A Ploeg without the
   * transcript endpoint answers `available: false` with reason `unsupported`.
   */
  async followTranscript(workItemId: string, runId: string, after: number): Promise<RunTranscript> {
    if (this.demo || !this.config) throw new PloegError(503, 'ploeg_unconfigured', 'Connect the authenticated Ploeg operator API in the server configuration.');
    if (!/^[1-9][0-9]{0,18}$/.test(runId) || !/^[1-9][0-9]{0,19}$/.test(workItemId)) throw new PloegError(400, 'ploeg_id', 'A Run id is a whole number, as the Work Item page shows it.');
    const cursor = transcriptCursor(String(after));
    if (cursor === null) throw new PloegError(400, 'transcript_cursor', 'Use a cursor from an earlier read of this transcript.');
    return this.readTranscript(workItemId, runId, cursor);
  }
  /** Reads one Work Item with its Runs for the course watch, in the same scope as {@link PloegClient.followRunning} and for no viewer. */
  async followWorkItem(workItemId: string): Promise<PloegDetail> {
    if (this.demo || !this.config) throw new PloegError(503, 'ploeg_unconfigured', 'Connect the authenticated Ploeg operator API in the server configuration.');
    if (!/^[1-9][0-9]{0,19}$/.test(workItemId)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    return { ...structuredClone(detail(await this.request(`work-items/${workItemId}`))), demo: false, fetchedAt: new Date().toISOString() };
  }
  /** The title and description of one Work Item for the progress checks, with what people asked for since, read like {@link PloegClient.followWorkItem}. */
  async followTask(workItemId: string): Promise<{ title: string; description: string; since: string[] }> {
    const found = await this.followWorkItem(workItemId);
    return { title: found.item.title, description: found.item.description, since: askedSince(await this.personNotes(found), found.questions) };
  }
  /**
   * What people said about a Work Item the caller has read, newest first: notes, corrections and the words of a restart.
   * Ploeg keeps them as part of what each Run is told. Empty in the demo and with a Ploeg that does not show that.
   */
  async personNotes(detail: Pick<PloegDetail, 'item' | 'runs'>): Promise<PersonNote[]> { return this.demo ? [] : this.notes.of(detail); }
  private async briefing(runId: string): Promise<unknown> {
    const answer: { status: number } = { status: 200 };
    try { return await this.request(`runs/${runId}/briefing`, true, { added: true, answer }); }
    catch (error) { if ([403, 404].includes(answer.status)) return null; throw error; }
  }
  /** Lists Work Items waiting in state `proposed` across the caller's teams, with where each came from. */
  async proposed(user: User, fresh = false): Promise<PloegProposedPage> {
    this.connected(user);
    const teams = await this.teams(user, fresh);
    const pages = await Promise.all(teams.map(team => this.items(user, team.id, 'proposed', '0', fresh)));
    const items = pages.flatMap(entry => entry.items).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || (BigInt(b.id) > BigInt(a.id) ? 1 : -1)).slice(0, 50);
    const enriched = await Promise.all(items.map(async entry => {
      let source = entry.sourceWorkItemId;
      const origin = /^run-([1-9][0-9]{0,19})-[0-9]+$/.exec(entry.externalId);
      if (!source && !this.demo && entry.provider === 'ploeg' && origin) source = await this.request(`runs/${origin[1]}`, fresh).then(data => identifier(record(envelope(data).run).workItemId), () => undefined);
      if (source && !this.titles.has(source)) await this.detail(user, source).catch(() => undefined);
      return { ...entry, ...(source ? { sourceWorkItemId: source } : {}), sourceTitle: source ? this.titles.get(source) ?? '' : '' };
    }));
    return { demo: this.demo, items: enriched, truncated: pages.some(entry => entry.nextCursor !== null) || enriched.length === 50, fetchedAt: new Date().toISOString() };
  }
  /**
   * Everything the caller can read, for the Now page: what waits on them, what Ploeg holds queued or leased, what runs now and what finished recently.
   * `runningTruncated` and `recentTruncated` say whether Ploeg holds more Runs than the first page lists.
   * `truncatedStates` names the Work Item states for which Ploeg holds more than Now lists: each team and state is read up to `nowStateCap`, proposals up to the proposed list's limit.
   */
  async now(user: User, fresh = false): Promise<PloegNow> {
    this.connected(user);
    const teams = await this.teams(user, fresh);
    const errors: PloegNow['errors'] = {};
    const capture = async <T>(group: PloegNowGroup, work: () => Promise<T>, empty: T): Promise<T> => {
      try { return await work(); }
      catch (error) { errors[group] = error instanceof PloegError ? error.message : 'Ploeg could not be reached.'; return empty; }
    };
    const none = { rows: [] as PloegNowItem[], own: [] as PloegNowItem[], truncated: [] as PloegNowTruncatedState[] };
    const page = async (state: 'running' | 'finished') => { const found = await this.runs(user, { state }, fresh); return { runs: found.runs, more: found.nextBefore !== null }; };
    const [waiting, active, running, recent, refused] = await Promise.all([
      capture('waiting', () => this.waitingItems(user, teams, fresh), none),
      capture('active', () => this.activeItems(user, teams, fresh), none),
      capture('running', () => page('running'), { runs: [] as PloegRunRow[], more: false }),
      capture('recent', () => page('finished'), { runs: [] as PloegRunRow[], more: false }),
      capture('refused', () => this.refusals(user, fresh), [] as PloegRefusal[]),
    ]);
    const working = new Set(running.runs.map(entry => entry.workItemId));
    if (!errors.running) {
      const idle = active.rows.filter(row => !working.has(row.id));
      await Promise.all([this.addBudgetWaits(user, idle, fresh), this.addRoleWaits(user, idle, running.runs, fresh)]);
    }
    for (const row of waiting.rows) {
      const disagreement = blackboard.disagreementSummary([...running.runs, ...recent.runs].filter(entry => entry.workItemId === row.id));
      if (disagreement && !row.disagreement) row.disagreement = disagreement;
    }
    const askingRuns = new Set(waiting.rows.flatMap(row => row.question?.typed ? [row.question.runId] : []));
    return { demo: this.demo, teams: teams.map(entry => entry.id), waiting: waiting.rows, own: [...waiting.own, ...active.rows.filter(row => ownWorkOf(row)?.mine)], active: active.rows.filter(row => !ownWorkOf(row)?.mine), refused, running: running.runs, recent: recent.runs.map(entry => markAsking(entry, askingRuns)), runningTruncated: running.more, recentTruncated: recent.more, truncatedStates: [...waiting.truncated, ...active.truncated], errors, fetchedAt: new Date().toISOString() };
  }
  /**
   * Whether agents start on the Work Items of the caller's Teams, for the Status page: what Ploeg's newest Runs ended on
   * and which Work Items wait without a worker. Runs of Unfold's own sessions prove nothing here, because no worker of
   * the Team starts them. A paused Team is left out, because its work waits on purpose. Null without a live Ploeg.
   */
  async ticketStarts(user: User, now = new Date()): Promise<TicketStarts | null> {
    if (this.demo || !this.config) return null;
    const teams = (await this.teams(user)).filter(entry => entry.paused !== true);
    return ticketStarts(await Promise.all(teams.map(async ({ id }) => {
      const [running, finished] = await Promise.all((['running', 'finished'] as const).map(async state => (await this.runs(user, { team: id, state })).runs.filter(run => run.role !== sessionRole)));
      const [newest] = failuresInARow(running, finished, now.getTime());
      const summary = newest && (await this.detail(user, newest.workItemId)).runs.find(run => run.id === newest.id)?.summary;
      return teamStarts({ team: id, running, finished, ...await this.ticketsWithoutWorker(user, id, { running, finished, now }), summary, now });
    })));
  }
  /** The Work Items of a Team that may wait for a worker. One whose agent runs, or whose Role ran a moment ago, waits for no worker, so its Runs are not read. */
  private async ticketsWithoutWorker(user: User, team: string, { running, finished, now }: { running: PloegRunRow[]; finished: PloegRunRow[]; now: Date }): Promise<{ waiting: WaitingTicket[]; capped: CappedTickets | null }> {
    const [leased, queued] = (await Promise.all((['leased', 'queued'] as const).map(state => this.stateItems(user, team, state, false)))).map(read => read.items);
    const waiting = [...leased, ...queued];
    await this.addBudgetWaits(user, waiting, false);
    const capped = waiting.filter(item => budgetSentence(item));
    const told = capped.find(needsHigherCap) ?? capped[0];
    if (told) return { waiting: [], capped: { reason: budgetSentence(told), next: budgetAdvice(told), items: capped.map(({ id, title }) => ({ id, title })) } };
    const working = new Set(running.map(run => run.workItemId));
    const late = waiting.filter(item => !working.has(item.id) && now.getTime() - Date.parse(item.updatedAt) > slowStartSeconds * 1000).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    if (!late.length) return { waiting: [], capped: null };
    const roles = new Map((await this.runPage({ team, state: 'pending' }, waitingRunsRead)).runs.toReversed().map(run => [run.workItemId, run.role]));
    const quiet = late.filter(item => (item.state === 'leased' && !roles.has(item.id)) || quietSeconds(running, finished, now.getTime(), roles.get(item.id)) > slowStartSeconds);
    const oldest = (['leased', 'queued'] as const).flatMap(state => quiet.filter(item => item.state === state).slice(0, waitingRowsRead));
    return { waiting: await Promise.all(oldest.map(async ({ id, title }) => {
      const detail = await this.detail(user, id);
      return { id, title, seconds: workerWait(detail, now.getTime()) ?? 0, role: detail.runs.find(run => run.state === 'pending')?.role };
    })), capped: null };
  }
  /**
   * How every board and repository Ploeg routes to is wired, read from Ploeg's connections (Ploeg ADR-0129) and
   * matched against Unfold's own task sources. Boards pinned to a Team the person cannot read, and Teams they cannot
   * read, are left out. A Ploeg without the read answers `supported: false` with Unfold's sources only.
   */
  async connections(user: User, fresh = false): Promise<PloegConnections> {
    this.connected(user);
    const fetchedAt = new Date().toISOString();
    const handed = this.taskSources.filter(source => source.executionOwner === 'ploeg' && !source.held?.binding);
    const unrouted = (boards: PloegConnectionBoard[]) => handed.filter(source => !boards.some(board => board.tracker === source.provider && board.projectId === source.project)).map(source => ({ id: source.id, name: source.name, provider: source.provider, project: source.project }));
    if (this.demo) return { ...structuredClone(ploegDemo.connections), fetchedAt };
    let data: Record<string, unknown>;
    try { data = envelope(await this.request('connections', fresh, { added: true })); }
    catch (error) {
      if (error instanceof PloegError && error.code === 'ploeg_unsupported') return { demo: false, supported: false, checkedAt: null, eventWindowDays: 30, repositories: [], boards: [], unrouted: [], fetchedAt };
      throw error;
    }
    const repositories = array(data.repositories, connectionRepository, 500);
    const byKey = new Map(repositories.map(repository => [repository.key, repository]));
    const boards = array(data.boards, connectionBoard, 500).filter(board => board.team === null || this.allowed(user, board.team)).map(board => {
      const reachable = [board.repository, board.default, ...board.allow].filter((key): key is string => Boolean(key)).map(key => byKey.get(key)).filter(Boolean).map(repository => targetText(repository!));
      const sources = this.taskSources.filter(source => source.provider === board.tracker && source.project === board.projectId).map(source => {
        const target = source.ploeg?.target ? targetText(source.ploeg.target) : '';
        return { id: source.id, name: source.name, target, routed: !target || reachable.includes(target) };
      });
      return { ...board, teams: board.teams.filter(entry => this.allowed(user, entry.team)), sources };
    });
    const visible = new Set(boards.map(board => board.name));
    return { demo: false, supported: true, checkedAt: nullable(data.checkedAt, timestamp), eventWindowDays: numeric(data.eventWindowDays, true), repositories: repositories.map(repository => ({ ...repository, boards: repository.boards.filter(name => visible.has(name)) })), boards, unrouted: unrouted(boards), fetchedAt };
  }

  /** Every board Ploeg routes and the repositories each one routes to, read with the consumer's own scope; a Ploeg without the connections read routes nothing Unfold can see. */
  async routes(): Promise<PloegRoute[]> {
    let data: Record<string, unknown>;
    try { data = envelope(await this.request('connections', true, { added: true })); }
    catch (error) { if (error instanceof PloegError && error.code === 'ploeg_unsupported') return []; throw error; }
    const byKey = new Map(array(data.repositories, connectionRepository, 500).map(repository => [repository.key, repository]));
    return array(data.boards, connectionBoard, 500).flatMap(board => board.projectId === null ? [] : [{
      tracker: board.tracker, project: board.projectId,
      targets: [board.repository, board.default, ...board.allow].flatMap(key => { const repository = key ? byKey.get(key) : undefined; return repository ? [{ forge: repository.forge, owner: repository.owner, repo: repository.repo, baseBranch: repository.baseBranch }] : []; }),
    }]);
  }


  /**
   * Whether this Ploeg serves an onboarding step, learned from the step's operator read route (ADR-0044): true when
   * the GET answers, false on 404, `refused` with Ploeg's code when Ploeg serves the route and refuses it (403 or
   * 422), null when Ploeg could not be asked. It only ever sends a GET, so a step is never probed with a write. The
   * demo serves none of them.
   */
  async serves(user: User, route: string, fresh = false): Promise<StepRead> {
    this.connected(user);
    if (this.demo) return false;
    if (!/^[a-z][a-z-]{0,63}$/.test(route)) throw new Error(`${route} is not an operator read route`);
    const answer = { status: 0, code: '' };
    try { await this.request(route, fresh, { added: true, answer }); return true; }
    catch (error) {
      if (answer.status >= 200 && answer.status < 300) return true;
      if ((answer.status === 403 || answer.status === 422) && answer.code) return { refused: answer.code };
      if (error instanceof PloegError && error.code === 'ploeg_unsupported') return false;
      return null;
    }
  }

  /**
   * Sends one operator call of an onboarding step (Ploeg ADR-0186, ADR-0195) and returns Ploeg's answer as it came,
   * or throws a {@link PloegOperatorRefusal} with Ploeg's own code and detail. A change carries the person's proof, and
   * so does a `person` read of what belongs to that person alone; a `proven` change is sent only with that proof and
   * never repeated without it, so a secret in its body never reaches Ploeg unproven. A read is never served from the cache. The caller admits the step first, so nothing reaches a Ploeg that does not serve it.
   * A `slow` call, such as completing a connection flow while Ploeg exchanges a code and probes the vendor, waits 45
   * seconds instead of 5.
   */
  async operatorCall(user: User, path: string, options: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; slow?: boolean; person?: boolean; proven?: boolean; ifMatch?: string } = {}): Promise<Record<string, unknown> | null> {
    this.connected(user);
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo connects nothing: it holds no tracker connection and sends Ploeg nothing.');
    const change = options.method !== undefined && options.method !== 'GET';
    const proven = change || options.person === true;
    const method = proven && !change ? 'GET' : options.method === 'PUT' || options.method === 'DELETE' ? options.method : undefined;
    return await this.request(path, true, { operator: true, ...(options.slow ? { slow: true } : {}), ...(options.ifMatch !== undefined ? { ifMatch: options.ifMatch } : {}), ...(proven ? { actor: user.id } : {}), ...(proven && options.proven ? { proven: true } : {}), ...(method ? { method } : {}), ...(options.body !== undefined ? { body: options.body } : change ? { body: {} } : {}) }) as Record<string, unknown> | null;
  }

  /** The tracker tasks Ploeg refused to start in the caller's Teams; one Ploeg names no Team for shows to an administrator only. A Ploeg without the read yields none. */
  async refusals(user: User, fresh = false): Promise<PloegRefusal[]> {
    if (this.demo) return structuredClone(ploegDemo.refusals.filter(entry => this.allowed(user, entry.team)));
    let data: Record<string, unknown>;
    try { data = envelope(await this.request('route-refusals', fresh, { added: true })); }
    catch (error) { if (error instanceof PloegError && error.code === 'ploeg_unsupported') return []; throw error; }
    return array(data.refusals, routeRefusal, 200).filter(entry => entry.team ? this.allowed(user, entry.team) : user.role === 'admin').map(entry => {
      const source = this.taskSources.find(candidate => candidate.provider === entry.provider && candidate.project === entry.externalScope);
      const task = source ? sourceTaskUrl(source, entry.externalId) : '';
      const root = this.config?.trackerUrl ?? '';
      return { ...entry, board: source?.name ?? '', url: task || root, link: task ? 'task' : root ? 'tracker' : 'none' };
    });
  }
  /** Adds the Team spend cap that holds each of these waiting Work Items back. A failed read adds nothing: the work then reads as it did before Unfold knew of caps. */
  private async addBudgetWaits(user: User, waiting: { id: string; team: string; budgetWait?: BudgetWait }[], fresh: boolean): Promise<void> {
    if (this.demo || !waiting.length) return;
    try {
      const teams = (await this.teams(user, fresh)).filter(entry => hasSpend(entry.spendCap) && waiting.some(row => row.team === entry.id));
      await Promise.all(teams.map(async entry => {
        const { events } = await this.eventPage({ team: entry.id, limit: budgetEventsRead }, fresh);
        for (const row of waiting.filter(candidate => candidate.team === entry.id)) {
          const wait = budgetWait(entry.spendCap, events, row.id);
          if (wait) row.budgetWait = wait;
        }
      }));
    } catch (error) { if (!(error instanceof PloegError)) throw error; }
  }
  /** Adds its place in its Team's line to each queued Work Item, from what Unfold just read. Adds nothing where Ploeg lists more than Unfold reads, because a place would then be a guess. */
  private async addQueuePlaces(user: User, rows: { id: string; team: string; state: PloegState; queuePlace?: QueuePlace }[]): Promise<void> {
    const queued = rows.filter(row => row.state === 'queued');
    await Promise.all([...new Set(queued.map(row => row.team))].map(async team => {
      try {
        const [leased, waiting, pending] = await Promise.all([this.wholeState(team, 'leased'), this.wholeState(team, 'queued'), this.runPage({ team, state: 'pending' }, waitingRunsRead)]);
        if (!leased || !waiting || pending.nextBefore !== null) return;
        const line = [...leased, ...waiting];
        const seen = new Set(line.filter(entry => this.reaches(user, entry)).map(entry => entry.id));
        const places = queuePlaces(line, pending.runs.filter(run => run.role !== askRole), Date.now(), id => seen.has(id));
        for (const row of queued) { const place = places.get(row.id); if (place) row.queuePlace = place; }
      } catch (error) { if (!(error instanceof PloegError)) throw error; }
    }));
  }
  private async wholeState(team: string, state: PloegState): Promise<PloegItem[] | null> {
    const items: PloegItem[] = [];
    for (let cursor: string | null = '0'; cursor !== null && items.length < nowStateCap;) {
      const read: { items: PloegItem[]; nextCursor: string | null } = await this.itemPage(team, state, [state], cursor, false);
      items.push(...read.items);
      cursor = read.nextCursor;
      if (cursor === null) return items;
    }
    return null;
  }
  private async addRoleWait(user: User, view: PloegDetail, fresh: boolean): Promise<void> {
    const next = view.runs.find(entry => entry.state === 'pending');
    if (!next || !['leased', 'queued'].includes(view.item.state)) return;
    try {
      const { runs } = await this.runs(user, { team: view.item.team, state: 'running' }, fresh);
      const wait = roleWait(next.role, view.item, runs);
      if (wait) view.item.roleWait = wait;
    } catch (error) { if (!(error instanceof PloegError)) throw error; }
  }
  private async addRoleWaits(user: User, idle: PloegNowItem[], running: PloegRunRow[], fresh: boolean): Promise<void> {
    if (!idle.some(row => running.some(entry => entry.team === row.team))) return;
    try {
      const { runs } = await this.runs(user, { state: 'pending' }, fresh);
      for (const row of idle) {
        const next = runs.find(entry => entry.workItemId === row.id);
        const wait = next && roleWait(next.role, row, running);
        if (wait) row.roleWait = wait;
      }
    } catch (error) { if (!(error instanceof PloegError)) throw error; }
  }
  private async activeItems(user: User, teams: PloegTeam[], fresh: boolean): Promise<{ rows: PloegNowItem[]; truncated: PloegNowTruncatedState[] }> {
    const states = ['leased', 'queued'] as const;
    const reads = await Promise.all(teams.flatMap(entry => states.map(async state => ({ state, ...await this.stateItems(user, entry.id, state, fresh) }))));
    const order: Record<string, number> = { leased: 0, queued: 1 };
    const rows = reads.flatMap(read => read.items).map(nowItem);
    await this.addQueuePlaces(user, rows);
    rows.sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9) || lineOrder(a, b) || a.createdAt.localeCompare(b.createdAt) || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    return { rows, truncated: states.filter(state => reads.some(read => read.state === state && read.truncated)) };
  }

  private async waitingItems(user: User, teams: PloegTeam[], fresh: boolean): Promise<{ rows: PloegNowItem[]; own: PloegNowItem[]; truncated: PloegNowTruncatedState[] }> {
    const states = ['awaiting_review', 'needs_human'] as const;
    const [reads, proposed] = await Promise.all([
      Promise.all(teams.flatMap(entry => states.map(async state => ({ state, ...await this.stateItems(user, entry.id, state, fresh) })))),
      this.proposed(user, fresh),
      this.demo ? false : this.factsSupported(),
    ]);
    const order: Record<string, number> = { awaiting_review: 0, needs_human: 1, proposed: 2 };
    const found = [...reads.flatMap(read => read.items), ...proposed.items].map(nowItem);
    const rows = found.filter(waitsOnReader);
    const own = found.filter(row => ownWorkOf(row) && !rows.includes(row));
    const newestFirst = rows.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const readyForReview = newestFirst.filter(row => reviewRead(row) === 'ci');
    for (const row of readyForReview) row.pullRequestUrl = row.pullRequest?.url ?? '';
    const opened = new Map<string, FactsPullRequest>();
    const first = (wanted: (row: PloegNowItem) => boolean, most: number) => new Set(newestFirst.filter(wanted).slice(0, most));
    const ready = first(row => reviewRead(row) === 'ci', reviewRowsRead);
    const approved = first(row => reviewRead(row) === 'approved', reviewRowsRead);
    const stopped = first(row => row.state === 'needs_human', questionRowsRead);
    const described = first(row => reviewRead(row) !== null, reviewRowsRead);
    const unchanged = first(row => row.closeReason === 'nothing_changed', questionRowsRead);
    await Promise.all(newestFirst.map(async row => {
      const [play] = await Promise.all([ready.has(row) || approved.has(row) ? this.reviewPlay(row, fresh) : null, stopped.has(row) ? this.waitingQuestion(user, row, fresh) : null]);
      if (play) applyReview(row, play);
      if (play?.pull && ready.has(row)) opened.set(row.id, play.pull);
      if (described.has(row)) Object.assign(row, play?.lines ?? await this.changeOf(user, row));
      else if (unchanged.has(row)) row.change = (await this.changeOf(user, row)).change;
      if (play) row.pullRequestUrl = row.pullRequest?.url || play.url || (ready.has(row) ? await this.reviewUrl(user, row, fresh) : row.pullRequestUrl);
    }));
    this.nameSameFiles(readyForReview, opened);
    const truncated: PloegNowTruncatedState[] = [...states.filter(state => reads.some(read => read.state === state && read.truncated)), ...(proposed.truncated ? ['proposed' as const] : [])];
    return { rows: rows.sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9) || a.createdAt.localeCompare(b.createdAt) || (BigInt(a.id) < BigInt(b.id) ? -1 : 1)), own, truncated };
  }
  private nameSameFiles(rows: PloegNowItem[], opened: ReadonlyMap<string, FactsPullRequest>): void {
    const others = (row: PloegNowItem) => rows.filter(other => taskOf(other) !== taskOf(row)).flatMap(other => { const pullRequest = opened.get(other.id); return pullRequest ? [waitingChange(other, pullRequest)] : []; });
    for (const row of rows) {
      const pullRequest = opened.get(row.id);
      if (!pullRequest) continue;
      const beside = changesBeside(pullRequest, others(row), pathRulesOf(pullRequest, this.pathSettings), row.pullRequest?.fit);
      if (beside.length) row.sameFiles = beside.map(({ change: { workItemId, title, number, url }, order = 'unknown' }) => ({ workItemId, title, number, ...(url && { url }), order }));
    }
  }
  /** The Work Items of other tasks in the same Team and repository that wait for a review, with their open pull request and what their writer says it changed; the latest changed first, as many as Now reads. */
  async waitingBeside(user: User, { item }: Pick<PloegDetail, 'item'>): Promise<WaitingChange[]> {
    if (this.demo || !item.target || !(await this.factsSupported())) return [];
    const repository = (target: PloegItem['target']) => target ? `${target.forge}:${target.owner}/${target.repo}`.toLowerCase() : '';
    const { items } = await this.stateItems(user, item.team, 'awaiting_review', false);
    const rows = items.map(nowItem).filter(row => taskOf(row) !== taskOf(item) && repository(row.target) === repository(item.target)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, reviewRowsRead);
    const read = await Promise.all(rows.map(async row => {
      const [{ pull }, { change }] = await Promise.all([this.reviewPlay(row, false), this.changeOf(user, row)]);
      return pull ? [{ ...waitingChange(row, pull), ...(change && { says: change }) }] : [];
    }));
    return read.flat();
  }
  /** Every Work Item of the person's Teams that waits for a person: for a review, for an answer or a decision, or because agents kept failing. A pull request that agents repaired or rebased counts once, as on Now (`onePerPullRequest`). */
  async waitingOnPeople(user: User): Promise<PloegPresentedItem[]> {
    const reads = await Promise.all((await this.teams(user)).flatMap(team => (['awaiting_review', 'needs_human', 'stale'] as const).map(state => this.stateItems(user, team.id, state, false))));
    return onePerPullRequest(reads.flatMap(read => read.items).filter(waitsOnReader));
  }
  private async stateItems(user: User, team: string, state: PloegState, fresh: boolean): Promise<{ items: PloegPresentedItem[]; truncated: boolean }> {
    const items: PloegPresentedItem[] = [];
    let after = '0';
    while (items.length < nowStateCap) {
      const result = await this.items(user, team, state, after, fresh);
      items.push(...result.items);
      if (!result.nextCursor || !result.items.length) return { items: items.slice(0, nowStateCap), truncated: items.length > nowStateCap };
      after = result.nextCursor;
    }
    return { items: items.slice(0, nowStateCap), truncated: true };
  }
  /**
   * Adds to a Now row what Now reads of its pull request from Ploeg's delivery facts (`reviewRead`): its CI, and once the
   * agent reviewers approved it, its state. A row Now reads nothing for comes back as it was. Unreadable facts never
   * invent a blocker.
   */
  async reviewFacts(row: PloegNowItem, fresh = false): Promise<PloegNowItem> {
    if (!reviewRead(row)) return row;
    const play = await this.reviewPlay(row, fresh);
    applyReview(row, play);
    row.pullRequestUrl = row.pullRequest?.url || play.url || row.pullRequestUrl;
    return row;
  }
  private async reviewPlay(row: PloegNowItem, fresh: boolean): Promise<ReviewPlay> {
    if (this.demo) return demoReviewPlay(row);
    if (!(await this.factsSupported())) return { url: '', ci: null };
    try { return await this.rowPlays.read(row.id, () => this.readPlay(row, fresh), { version: [row.updatedAt, row.pullRequest?.number, row.pullRequest?.headSha].join(' '), fresh }); } catch { return { url: '', ci: null }; }
  }
  private async readPlay(row: PloegNowItem, fresh: boolean): Promise<ReviewPlay> {
    const facts = await this.workItemFacts(row.id, fresh);
    const lines = facts.runs.some(run => run.writes && run.solution === undefined) ? {} : { lines: changeLines(facts) };
    const pulls = facts.pullRequests.slice().sort((a, b) => b.number - a.number);
    const pull = pulls.find(entry => row.pullRequest?.number ? entry.number === row.pullRequest.number : entry.state === 'open') ?? pulls[0];
    if (!pull) return { url: '', ci: null, ...lines };
    const status = pull.commitStatus;
    const current = status && (!pull.headSha || !status.headSha || status.headSha === pull.headSha);
    return { url: pull.url, state: pull.state, pull, ...lines, ci: current ? { state: status.state, checks: status.checks.map(check => ({ context: check.context, state: check.state })) } : null };
  }
  private async changeOf(user: User, row: PloegNowItem): Promise<RowLines> {
    const read = this.changes.get(row.id);
    if (read?.updatedAt === row.updatedAt) return read.lines;
    try {
      const known = await this.detail(user, row.id);
      const lines = changeLines(known.item.updatedAt === row.updatedAt ? known : await this.detail(user, row.id, true));
      if (this.changes.size >= 500) this.changes.delete(this.changes.keys().next().value!);
      this.changes.set(row.id, { updatedAt: row.updatedAt, lines });
      return lines;
    } catch { return { change: '', notDone: '' }; }
  }
  private async waitingQuestion(user: User, row: PloegNowItem, fresh: boolean): Promise<void> {
    const account = await this.accountOf(user, row, fresh);
    if (!account) return;
    const { url: _, ...said } = account;
    Object.assign(row, said);
  }
  private async reviewUrl(user: User, row: PloegNowItem, fresh: boolean): Promise<string> { return (await this.accountOf(user, row, fresh))?.url ?? ''; }
  private accountOf(user: User, row: PloegNowItem, fresh: boolean): Promise<RowAccount | null> {
    return this.rowAccounts.read(row.id, async () => rowAccount(await this.detail(user, row.id, fresh)), { version: row.updatedAt, fresh }).catch(() => null);
  }
  /** Approves, rejects or cancels a Work Item for an operator or administrator, as that user. A cancellation also reports what Ploeg stopped; the demo reports that nothing was cancelled. */
  async decide(user: User, id: string, decision: PloegDecision, reason = '', guard?: PloegCancelGuard): Promise<PloegDecisionResult | PloegCancellation> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (!decisionKinds.includes(decision)) throw new PloegError(404, 'not_found', 'Ploeg operator view not found.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    const text = reason.trim();
    if (text.length > 4096 || (decision === 'reject' && !text)) throw new PloegError(400, 'ploeg_decision', 'A rejection needs a reason of at most 4096 characters.');
    const current = await this.detail(user, id, true);
    if (decision !== 'cancel' && current.item.state !== 'proposed') throw new PloegError(409, 'ploeg_decision_conflict', 'Only a proposed Work Item can be approved or rejected. Refresh to see where it stands.');
    if (this.demo) {
      if (decision === 'cancel') return { workItemId: id, team: current.item.team, state: current.item.state, demo: true, withdrawn: false, shiftId: null, cancelledRuns: 0, stoppedRuns: 0, keysBlocked: null, message: demoCancellation };
      this.demoDecisions.set(id, decision);
      return { workItemId: id, team: current.item.team, state: decision === 'approve' ? 'queued' : 'withdrawn', demo: true };
    }
    const response = decision === 'cancel' ? await this.cancel(user, id, guard) : await this.request(`work-items/${id}/${decision}`, true, { actor: user.id, body: text ? { reason: text } : {} });
    const data = envelope(response);
    const result = record(decision === 'cancel' ? data.cancellation : data.decision);
    const workItemId = identifier(typeof result.workItemId === 'number' ? String(result.workItemId) : result.workItemId);
    if (workItemId !== id) throw invalid();
    const decided = { workItemId, team: typeof result.team === 'string' ? result.team : current.item.team, state: token(result.state), demo: false };
    return decision === 'cancel' ? { ...decided, ...cancellation(result) } : decided;
  }
  private async cancel(user: User, id: string, guard: PloegCancelGuard | undefined): Promise<unknown> {
    const unguarded = () => this.request(`work-items/${id}/cancel`, true, { actor: user.id, cancel: id });
    if (!guard || this.cancelGuard === false) return unguarded();
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(guard.commandId) || (guard.expectedShiftId !== undefined && !/^[1-9][0-9]{0,18}$/.test(guard.expectedShiftId))) throw new PloegError(400, 'ploeg_command', 'A guarded cancel needs a command id and a Shift identifier.');
    const body = { commandId: guard.commandId, ...(guard.expectedShiftId !== undefined ? { expectedShiftId: guard.expectedShiftId } : {}) };
    try { const response = await this.request(`work-items/${id}/cancel`, true, { actor: user.id, body, cancel: id }); this.cancelGuard = true; return response; }
    catch (error) {
      if (!(error instanceof PloegError && error.code === 'ploeg_cancel_body')) throw error;
      this.cancelGuard = false;
      return unguarded();
    }
  }
  /**
   * Leaves a note on a running or queued Work Item for an operator or administrator, as that user (Ploeg ADR-0068). The
   * note reaches the Work Item's next Run, never the running one. The same `commandId` replays Ploeg's first answer, so a
   * retry never stores it twice. A Ploeg without the notes route throws `ploeg_notes_unsupported`, and this process stops
   * calling it.
   */
  async note(user: User, id: string, command: PloegNoteCommand): Promise<PloegNoted> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(command.commandId)) throw new PloegError(400, 'ploeg_command', 'A note needs a command id of 1 to 128 identifier characters.');
    if (command.expectedShiftId !== undefined && !/^[1-9][0-9]{0,18}$/.test(command.expectedShiftId)) throw new PloegError(400, 'ploeg_note', 'A Shift id is a whole number, as the Work Item page shows it.');
    const text = command.text.trim();
    if (!text || text.length > 4096) throw new PloegError(400, 'ploeg_note', noteFailures.invalid());
    if (this.demo || this.notesRoute === false) throw notesUnsupported();
    const body = { commandId: command.commandId, text, ...(command.expectedShiftId !== undefined ? { expectedShiftId: command.expectedShiftId } : {}) };
    let response: unknown;
    try { response = await this.request(`work-items/${id}/notes`, true, { actor: user.id, body, note: id }); }
    catch (error) {
      if (error instanceof PloegError && error.code === 'ploeg_notes_unsupported') this.notesRoute = false;
      if (error instanceof PloegError && error.code === 'ploeg_unavailable') throw new PloegError(503, 'ploeg_unavailable', noteFailures.unreachable());
      throw error;
    }
    this.notesRoute = true;
    const note = record(envelope(response).note);
    const workItemId = identifier(typeof note.workItemId === 'number' ? String(note.workItemId) : note.workItemId);
    if (workItemId !== id) throw invalid();
    this.notes.said(id, user.id, text);
    const shift = typeof note.shiftId === 'number' ? String(note.shiftId) : note.shiftId;
    return { workItemId, noteId: identifier(typeof note.id === 'number' ? String(note.id) : note.id), commandId: typeof note.commandId === 'string' ? note.commandId : command.commandId, shiftId: typeof shift === 'string' && /^[1-9][0-9]{0,19}$/.test(shift) ? shift : null, replayed: note.replayed === true };
  }
  /**
   * Stores a person's answer to a question a Run asked them (Ploeg ADR-0121), as that person. It queues nothing: restart
   * the Work Item afterwards so its Runs read the answer. The same `commandId` replays Ploeg's first answer. The demo
   * stores nothing and says so.
   */
  async answerQuestion(user: User, id: string, questionId: string, command: { commandId: string; answer: string }): Promise<PloegQuestionAnswered> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (!/^q[1-9][0-9]{0,18}-[1-9][0-9]{0,3}$/.test(questionId)) throw new PloegError(400, 'ploeg_question', 'Use a valid question identifier.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(command.commandId)) throw new PloegError(400, 'ploeg_command', 'An answer needs a command id of 1 to 128 identifier characters.');
    const answer = command.answer.trim();
    if (!answer || answer.length > 4096) throw new PloegError(400, 'ploeg_answer', answerFailures.invalid());
    if (this.demo) return { workItemId: id, questionId, commandId: command.commandId, replayed: false, demo: true };
    const response = await this.request(`work-items/${id}/questions/${questionId}/answer`, true, { actor: user.id, body: { commandId: command.commandId, answer }, questionAnswer: id });
    const data = record(envelope(response).answer);
    if (identifier(typeof data.workItemId === 'number' ? String(data.workItemId) : data.workItemId) !== id || data.questionId !== questionId) throw invalid();
    return { workItemId: id, questionId, commandId: typeof data.commandId === 'string' ? data.commandId : command.commandId, replayed: data.replayed === true, demo: false };
  }
  /** Restarts a stopped Work Item from Round 1 for an operator or administrator, as that user (Ploeg ADR-0044). The same `commandId` replays Ploeg's first answer, so a retry never restarts twice. */
  async requeue(user: User, id: string, command: PloegRequeueCommand): Promise<PloegRequeued> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(command.commandId)) throw new PloegError(400, 'ploeg_command', 'A requeue needs a command id of 1 to 128 identifier characters.');
    const note = command.note?.trim() ?? '';
    if (note.length > 4096) throw new PloegError(400, 'ploeg_requeue', 'A note is at most 4096 characters.');
    if (command.poolUsd !== undefined && (!Number.isFinite(command.poolUsd) || command.poolUsd < 0)) throw new PloegError(400, 'ploeg_requeue', 'A pool must be a non-negative amount.');
    if (this.demo) return { workItemId: id, team: '', state: command.expectedState, fromRound: 1, poolUsd: null, commandId: command.commandId, replayed: false, demo: true };
    if (command.resume && command.poolUsd !== undefined) throw new PloegError(400, 'ploeg_requeue', 'A resume keeps the parked attempt\'s pool; it takes no pool.');
    const body = { commandId: command.commandId, expectedState: command.expectedState, ...(note ? { note } : {}), ...(command.poolUsd !== undefined ? { poolUsd: command.poolUsd } : {}), ...(command.resume ? { resume: true } : {}) };
    const acting = this.actingFor(user, command.actFor);
    const result = record(envelope(await this.request(`work-items/${id}/requeue`, true, { ...acting, body, requeue: true })).requeue);
    const workItemId = identifier(typeof result.workItemId === 'number' ? String(result.workItemId) : result.workItemId);
    if (workItemId !== id) throw invalid();
    this.notes.said(id, acting.actor, note);
    return { workItemId, team: typeof result.team === 'string' ? result.team : '', state: token(result.state), fromRound: typeof result.fromRound === 'number' && Number.isSafeInteger(result.fromRound) ? result.fromRound : 1, poolUsd: typeof result.poolUsd === 'number' && Number.isFinite(result.poolUsd) ? result.poolUsd : null, commandId: typeof result.commandId === 'string' ? result.commandId : null, replayed: result.replayed === true, demo: false, ...(result.resume === true ? { resumed: true } : {}) };
  }
  /**
   * The ADR-0108 actor headers of a command: the caller themselves, or, for an administrator acting for `actFor`, that
   * person as the actor and the administrator as the acting user. Only an administrator may act for someone else.
   */
  private actingFor(user: User, actFor: string | undefined): { actor: string; actingUser?: string } {
    if (actFor === undefined || actFor === user.id) return { actor: user.id };
    if (user.role !== 'admin') throw new PloegError(403, 'forbidden', 'Only an administrator can act for another person.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,127}$/.test(actFor)) throw new PloegError(400, 'ploeg_actor', 'Name the person you act for by their Unfold account id.');
    return { actor: actFor, actingUser: user.id };
  }
  /**
   * Asks the running Runs of a Work Item to stop at their next safe point so a person can finish the work (Ploeg
   * ADR-0142), as that person, or as an administrator acting for `actFor`. Ploeg answers 202 once it asked; the Work
   * Item detail's `takeOver` follows the yield. The same `commandId` replays the first take-over. The demo runs no
   * agents and refuses.
   */
  async takeOver(user: User, id: string, command: PloegTakeOverCommand): Promise<PloegTakeOverStarted> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(command.commandId)) throw new PloegError(400, 'ploeg_command', 'A take-over needs a command id of 1 to 128 identifier characters.');
    if (command.expectedShiftId !== undefined && !/^[1-9][0-9]{0,18}$/.test(command.expectedShiftId)) throw new PloegError(400, 'ploeg_take_over', 'expectedShiftId must be a Shift id.');
    const acting = this.actingFor(user, command.actFor);
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo runs no agents, so there is nothing to take over.');
    const body = { commandId: command.commandId, ...(command.expectedShiftId ? { expectedShiftId: command.expectedShiftId } : {}) };
    const data = record(envelope(await this.request(`work-items/${id}/take-over`, true, { ...acting, body, takeOver: true })).takeOver);
    const workItemId = identifier(typeof data.workItemId === 'number' ? String(data.workItemId) : data.workItemId);
    const state = pick(data.state, takeOverStates);
    if (workItemId !== id || !state) throw invalid();
    const runs = Array.isArray(data.runs) ? entries(data.runs, 100).map(entry => ({ id: ref(entry.id), role: shortText(entry.role, 100) })).filter(entry => entry.id) : [];
    return { id: identifier(String(data.id ?? '')), workItemId, shiftId: identifier(String(data.shiftId ?? '')), round: wholeNumber(data.round) ?? 0, branch: shortText(data.branch, 512), state, runs, cancelledPendingRuns: wholeNumber(data.cancelledPendingRuns) ?? 0, commandId: typeof data.commandId === 'string' ? data.commandId : command.commandId, replayed: data.replayed === true };
  }
  /**
   * Makes one version of a task the one people go on with (Ploeg ADR-0233), as that person: its pull request becomes
   * ready for review, the task goes along and Ploeg stops the other versions. The same `commandId` replays the choice.
   */
  async chooseVersion(user: User, id: string, commandId: string): Promise<VersionChosen> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(commandId)) throw new PloegError(400, 'ploeg_command', 'Choosing a version needs a command id of 1 to 128 identifier characters.');
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo has no forge, so there is no pull request to go on with.');
    const data = record(envelope(await this.request(`work-items/${id}/choose`, true, { actor: user.id, body: { commandId }, choice: true })).choice);
    const state = ploegState(data.state);
    if (identifier(data.workItemId) !== id || !state) throw invalid();
    return { workItemId: id, state, insteadOf: ref(data.insteadOf) || null, pullRequest: chosenPullRequest(data.pullRequest), commandId, replayed: data.replayed === true };
  }
  /**
   * Finishes a Work Item whose agent changed nothing and answered instead (Ploeg ADR-0236), as the person who takes the
   * answer. The task in the tracker goes along. Taking it twice changes nothing and says so in `replayed`.
   */
  async takeAnswer(user: User, id: string): Promise<AnswerTaken> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'This is the demo: nothing is finished and nothing is recorded.');
    const taken = answerTaken(record(envelope(await this.request(`work-items/${id}/take-answer`, true, { actor: user.id, answerTaken: true })).answerTaken), id);
    if (!taken) throw invalid();
    return taken;
  }
  /**
   * Admits a manual-origin Work Item for the caller's Team (Ploeg ADR-0102), as that person. It only queues the Work
   * Item; Ploeg runs it later from the Team's budget. The same `requestId` replays Ploeg's first answer.
   */
  async admitWorkItem(user: User, admission: PloegAdmission): Promise<PloegAdmitted> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo admits no Work Items: nothing would run.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (!this.allowed(user, admission.team)) throw new PloegError(403, 'team_forbidden', 'Choose one of your Teams.');
    const data = envelope(await this.request('work-items', true, { actor: user.id, body: admission, admission: true }));
    const entry = record(data.workItem);
    return { id: identifier(entry.id), team: field(entry.team, 128), state: token(entry.state), shiftId: nullable(entry.shiftId, identifier), budgetUsd: numeric(entry.budgetUsd), poolUsd: nullable(entry.poolUsd, value => numeric(value)), created: data.created === true, replayed: data.replayed === true };
  }
  /**
   * Records that the caller does the work themselves (Ploeg ADR-0227): a Work Item that exists, or a new one from a
   * tracker task or a title. No agent starts and nothing is spent. The same `requestId` replays Ploeg's first answer.
   */
  async startOwnWork(user: User, start: OwnWorkStart): Promise<OwnWorkAnswer> {
    if ('team' in start && !this.allowed(user, start.team)) throw new PloegError(403, 'team_forbidden', 'Choose one of your Teams.');
    return this.ownWorkRequest(user, 'own-work', start);
  }
  /** Sends a command about the caller's own work: which pull request holds it, a review of it, its hand-over to agents or that it is done. */
  async ownWorkCommand(user: User, id: string, command: OwnWorkCommand, body: { number?: number; budgetUsd?: number } = {}): Promise<OwnWorkAnswer> {
    if (!/^[1-9][0-9]{0,17}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    return this.ownWorkRequest(user, `work-items/${id}/own-work/${command}`, body);
  }
  private async ownWorkRequest(user: User, path: string, body: object): Promise<OwnWorkAnswer> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo has no Ploeg, so nobody can take work on themselves here.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    const answer = ownWorkAnswer(envelope(await this.request(path, true, { actor: user.id, body, ownWork: true })));
    if (!answer || !this.allowed(user, answer.team)) throw invalid();
    return answer;
  }
  /**
   * Admits a `prepare_repository` Work Item (Ploeg ADR-0194) as that person: one Run whose only deliverable is a pull
   * request adding `AGENTS.md`, capped at `budgetUsd`. Ploeg owns its title and brief. The same `requestId` replays
   * Ploeg's first answer, so a retried confirmation never admits a second one. Who may prepare a repository is
   * decided before this, by the readiness service.
   */
  async admitPrepare(user: User, admission: PloegPrepareAdmission): Promise<PloegAdmitted> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot prepare a repository.');
    this.connected(user);
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo opens no readiness pull request: no Run starts and no money is spent.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (!this.allowed(user, admission.team)) throw new PloegError(403, 'team_forbidden', 'Choose one of your Teams.');
    const body = { requestId: admission.requestId, kind: 'prepare_repository', team: admission.team, target: admission.target, budgetUsd: admission.budgetUsd };
    const data = envelope(await this.request('work-items', true, { actor: user.id, body, admission: true }));
    const entry = record(data.workItem);
    return { id: identifier(entry.id), team: field(entry.team, 128), state: token(entry.state), shiftId: nullable(entry.shiftId, identifier), budgetUsd: numeric(entry.budgetUsd), poolUsd: nullable(entry.poolUsd, value => numeric(value)), created: data.created === true, replayed: data.replayed === true };
  }
  /**
   * Claims the client-carried Run of a Work Item that waits for the caller (Ploeg ADR-0112). Ploeg starts the Run as a
   * worker's claim does and answers what to dispatch and the Run credential; the caller's own Claude seat pays for it.
   */
  async claimClientRun(user: User, id: string): Promise<PloegClientClaim> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo has no Run to start.');
    if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new PloegError(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    await this.detail(user, id, true);
    const data = envelope(await this.request(`work-items/${id}/claim`, true, { actor: user.id, claim: true }));
    const run = record(data.run), dispatch = record(data.dispatch), repository = record(dispatch.repository), credential = record(data.credential);
    const claimed: PloegClientClaim = {
      run: { id: identifier(run.id), workItemId: identifier(run.workItemId), shiftId: identifier(run.shiftId), team: field(run.team, 128), role: field(run.role, 100), round: numeric(run.round, true), writes: boolean(run.writes), actsFor: field(run.actsFor, 256) },
      dispatch: { environmentId: field(dispatch.environmentId, 256), ref: field(dispatch.ref, 512), branch: field(dispatch.branch, 512), baseBranch: field(dispatch.baseBranch, 512), repository: { forge: field(repository.forge, 128), owner: field(repository.owner, 256), repo: field(repository.repo, 256) }, title: field(dispatch.title, 4096), reference: field(dispatch.reference, 512), prompt: field(dispatch.prompt, 400_000) },
      credential: { runToken: field(credential.runToken, 1024), controlToken: credential.controlToken === undefined ? null : field(credential.controlToken, 8192), workerId: credential.workerId === undefined ? null : field(credential.workerId, 512), deadline: timestamp(credential.deadline) },
    };
    if (claimed.run.workItemId !== id || !claimed.credential.runToken) throw invalid();
    return claimed;
  }
  /** The forge login Ploeg knows the caller by in the attribution flow: the administrator's `ploeg.forgeLogins` entry, in the demo the account id, otherwise null. Never a value the caller sets, because Ploeg compares it with the card's steward and the proposer. */
  forgeLogin(user: User): string | null {
    const login = this.demo ? user.id : this.config?.forgeLogins?.[user.id];
    return login && forgeLogin.test(login) ? login : null;
  }
  /** Who the caller is in the attribution flow and whether they may take a step at all. Unfold's card domain decides each step; this only says why the browser offers none. */
  attributionViewer(user: User): PloegAttributionViewer {
    const login = this.forgeLogin(user);
    if (user.role === 'viewer') return { login, canAct: false, reason: 'Viewers can read attributions but cannot propose, confirm, dispute or resolve one.' };
    if (!login) return { login: null, canAct: false, reason: 'Your account has no forge login yet. Ploeg compares it with the card’s steward and the proposer, so an administrator must add yours under ploeg.forgeLogins.' };
    return { login, canAct: true, reason: '' };
  }
  private actingLogin(user: User): string {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    const login = this.forgeLogin(user);
    if (!login) throw new PloegError(403, 'ploeg_forge_login', this.attributionViewer(user).reason);
    return login;
  }
  /** Lists the candidates for a bug Work Item's cause, for a caller who may read the Work Item. Unfold only proposes them. */
  async crackCandidates(user: User, id: string, fresh = false): Promise<PloegCrackCandidatesView> {
    const detail = await this.detail(user, id, fresh);
    const crackCandidates: PloegCrackCandidates = this.demo
      ? structuredClone(ploegDemo.crackCandidates[id] ?? { bug: { workItemId: id, title: detail.item.title, externalRef: detail.item.externalId }, fixFiles: 0, fixFilesTruncated: false, since: detail.item.createdAt, until: detail.item.createdAt, candidates: [] })
      : parseCrackCandidates(await (await this.cards(fresh)).crackCandidates(id, fresh));
    if (crackCandidates.bug.workItemId !== id) throw invalid();
    const reached = await this.reachedIds(user, crackCandidates.candidates.map(entry => entry.card.workItemId), fresh);
    crackCandidates.candidates = crackCandidates.candidates.filter(entry => reached.has(entry.card.workItemId));
    return { workItemId: id, crackCandidates, demo: this.demo, fetchedAt: new Date().toISOString() };
  }
  /** Lists every attribution in which the Work Item is the bug or the card, within the caller's Teams, and who the caller is in that flow. */
  async cracks(user: User, id: string, fresh = false): Promise<PloegCracksView> {
    await this.detail(user, id, fresh);
    const list = this.demo ? structuredClone(ploegDemo.cracks.filter(entry => entry.bug.workItemId === id || entry.card.workItemId === id)) : (await (await this.cards(fresh)).crackViews(id, fresh)).map(parseCrack);
    if (list.some(entry => entry.bug.workItemId !== id && entry.card.workItemId !== id)) throw invalid();
    const allowed = list.filter(entry => this.allowed(user, entry.team));
    const reached = await this.reachedIds(user, allowed.map(entry => entry.bug.workItemId === id ? entry.card.workItemId : entry.bug.workItemId), fresh);
    return { workItemId: id, cracks: allowed.filter(entry => reached.has(entry.bug.workItemId === id ? entry.card.workItemId : entry.bug.workItemId)), viewer: this.attributionViewer(user), demo: this.demo, fetchedAt: new Date().toISOString() };
  }
  /** Lists the context files attached to Work Item `id` for a caller in its Team, in the order Ploeg added them. The demo stores none, so it lists none. */
  async listContext(user: User, id: string, fresh = false): Promise<PloegContextList> {
    await this.detail(user, id, fresh);
    return { workItemId: id, context: await this.port.listContext(id, fresh), demo: this.demo };
  }
  /**
   * Forwards one context file (`bytes`, a zip, a tar.gz or a single file) to Ploeg for Work Item `id`, as the caller.
   * Ploeg stores it and gives it to every Run claimed after the upload; uploaded while a Shift is open, it reaches the
   * next Run, not the one running. Unfold keeps nothing and never executes with it. The demo refuses with
   * {@link demoContextRefusal}.
   */
  async addContext(user: User, id: string, name: unknown, note: unknown, bytes: Uint8Array): Promise<PloegContextAdded> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    this.connected(user);
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    const input = contextInput(name, note);
    if (!bytes.byteLength) throw new PloegError(400, 'context_empty', 'The file is empty.');
    if (bytes.byteLength > contextUploadLimit) throw new PloegError(413, 'context_too_large', 'The file is larger than the 20 MiB upload limit.');
    await this.detail(user, id, true);
    return { ...await this.port.addContext(id, { actor: user.id, ...input, bytes }), demo: false };
  }
  /**
   * Proposes a crack (`propose`: the bug Work Item `bug` caused by `input.card`'s play) or marks the bug as a changed requirement for that card
   * (`evolved`), as the caller's forge login. Both Work Items must be in the caller's Teams and the same Team. Unfold's card domain applies the rules; the demo
   * applies them and keeps nothing.
   */
  async attribute(user: User, bug: string, step: 'propose' | 'evolved', input: Record<string, unknown>): Promise<PloegAttributionResult> {
    const login = this.actingLogin(user);
    attributionId(bug, 'The bug');
    const card = attributionId(input.card, 'card');
    if (card === bug) throw new PloegError(400, 'crack_invalid_request', 'A bug cannot crack its own card.');
    const note = attributionText(input.note, 'The note');
    const body: Record<string, unknown> = { card };
    if (step === 'propose') {
      const play = input.play === undefined || input.play === null || input.play === 0 || input.play === '' ? 0 : Number(input.play);
      if (!Number.isSafeInteger(play) || play < 0) throw new PloegError(400, 'crack_invalid_request', 'play must be a pull request number.');
      if (play) body.play = play;
      body.severity = attributionChoice(input.severity, ['S1', 'S2', 'S3', 'S4'] as const, 'Severity', true);
      body.share = attributionChoice(input.share, ['primary', 'contributing'] as const, 'Share', true);
      const discovery = attributionChoice(input.discovery, ['discovered', 'concealed'] as const, 'Discovery');
      if (discovery) body.discovery = discovery;
    }
    if (note) body.note = note;
    const [bugDetail, cardDetail] = [await this.detail(user, bug, true), await this.detail(user, card, true)];
    if (bugDetail.item.team !== cardDetail.item.team) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.');
    if (this.demo) return { crack: this.demoAttribute(login, bugDetail.item, cardDetail.item, step, body), demo: true, message: demoAttribution };
    const cards = await this.cards();
    const by = { person: login, audit: `unfold:${user.id}` };
    const recorded = await (step === 'propose'
      ? cards.propose(bug, card, { play: typeof body.play === 'number' ? body.play : 0, severity: String(body.severity ?? ''), share: String(body.share ?? ''), discovery: String(body.discovery ?? ''), note: String(body.note ?? '') }, by)
      : cards.evolved(bug, card, String(body.note ?? ''), by)).catch(error => this.crackFailure(error));
    const crack = parseCrack(cards.view(recorded));
    if (crack.bug.workItemId !== bug || crack.card.workItemId !== card || !this.allowed(user, crack.team)) throw invalid();
    return { crack, demo: false, message: '' };
  }
  /**
   * Confirms, disputes or resolves one attribution of the Work Item `workItem`, as the caller's forge login. Unfold first reads that Work Item's
   * attributions within the caller's Teams, so a crack elsewhere is not found. Unfold's card domain decides who may take the step; the demo applies its rules and keeps nothing.
   */
  async decideCrack(user: User, workItem: string, crackId: string, step: 'confirm' | 'dispute' | 'resolve', input: Record<string, unknown>): Promise<PloegAttributionResult> {
    const login = this.actingLogin(user);
    attributionId(workItem, 'The Work Item');
    attributionId(crackId, 'The attribution');
    const body: Record<string, unknown> = {};
    if (step === 'confirm') {
      const severity = attributionChoice(input.severity, ['S1', 'S2', 'S3', 'S4'] as const, 'Severity');
      const share = attributionChoice(input.share, ['primary', 'contributing'] as const, 'Share');
      if (severity) body.severity = severity;
      if (share) body.share = share;
    }
    if (step === 'dispute') body.reason = attributionText(input.reason, 'A reason', true);
    if (step === 'resolve') body.resolution = attributionChoice(input.resolution, ['upheld', 'unlinked'] as const, 'The resolution', true);
    if (step !== 'dispute') { const note = attributionText(input.note, 'The note'); if (note) body.note = note; }
    const current = (await this.cracks(user, workItem, true)).cracks.find(entry => entry.id === crackId);
    if (!current) throw new PloegError(404, 'ploeg_not_found', 'That attribution is not on this Work Item in your Teams.');
    if (this.demo) return { crack: this.demoDecide(login, current, step, body), demo: true, message: demoAttribution };
    const cards = await this.cards();
    const recorded = await cards.decide(crackId, step, { severity: String(body.severity ?? ''), share: String(body.share ?? ''), reason: String(body.reason ?? ''), resolution: String(body.resolution ?? ''), note: String(body.note ?? '') }, { person: login, audit: `unfold:${user.id}` }, team => this.allowed(user, team)).catch(error => this.crackFailure(error));
    const crack = parseCrack(cards.view(recorded));
    if (crack.id !== crackId || !this.allowed(user, crack.team)) throw invalid();
    return { crack, demo: false, message: '' };
  }
  private demoAttribute(login: string, bug: PloegItem, cardItem: PloegItem, step: 'propose' | 'evolved', body: Record<string, unknown>): PloegCrack {
    const refuse = (status: number, code: string) => new PloegError(status, `crack_${code}`, attributionRefusals[code][1]);
    const card = ploegDemo.cards[cardItem.id];
    const steward = card?.steward?.name ?? null;
    const existing = ploegDemo.cracks.find(entry => entry.bug.workItemId === bug.id && entry.card.workItemId === cardItem.id);
    const item = (entry: PloegItem): PloegCrackItem => ({ workItemId: entry.id, title: entry.title, externalRef: entry.externalId });
    const now = new Date().toISOString();
    const base: PloegCrack = { id: String(9000 + Number(cardItem.id)), team: bug.team, state: 'proposed', card: item(cardItem), bug: item(bug), play: null, severity: null, share: null, discovery: null, steward, note: typeof body.note === 'string' ? body.note : null, proposedBy: login, proposedAt: now, confirmedBy: [], confirmedAt: null, disputeUntil: null, disputed: false, disputedBy: null, disputedAt: null, disputeReason: null, resolvedBy: null, resolvedAt: null, resolution: null, evolvedBy: null, evolvedAt: null, mended: null };
    if (step === 'evolved') {
      if (samePerson(login, existing?.steward ?? steward)) throw new PloegError(403, 'crack_forbidden_actor', 'The card’s steward does not decide that their own card evolved.');
      if (existing && existing.state !== 'proposed') throw refuse(409, 'invalid_state');
      return { ...(existing ?? base), state: 'evolved', evolvedBy: login, evolvedAt: now };
    }
    const merged = card?.plays.filter(play => play.state === 'merged' && play.mergedAt && Date.parse(play.mergedAt) <= Date.parse(bug.createdAt)).at(-1);
    if (!merged) throw refuse(409, 'not_merged');
    if (existing) throw refuse(409, 'already_attributed');
    if (ploegDemo.cracks.filter(entry => entry.bug.workItemId === bug.id && ['proposed', 'confirmed', 'disputed'].includes(entry.state)).length >= 3) throw refuse(409, 'crack_limit');
    let discovery = typeof body.discovery === 'string' ? body.discovery : 'discovered';
    if (samePerson(login, steward)) discovery = 'self';
    if (discovery === 'concealed' && !ploegDemo.cards[bug.id]?.plays.some(play => play.state === 'merged' && samePerson(play.mergedBy, steward))) throw refuse(409, 'concealment_unproven');
    return { ...base, play: merged.number, severity: body.severity as string, share: body.share as string, discovery };
  }
  private demoDecide(login: string, crack: PloegCrack, step: 'confirm' | 'dispute' | 'resolve', body: Record<string, unknown>): PloegCrack {
    const forbidden = (message: string) => new PloegError(403, 'crack_forbidden_actor', message);
    const state = (message: string) => new PloegError(409, 'crack_invalid_state', message);
    const now = new Date();
    if (step === 'confirm') {
      if (crack.state !== 'proposed') throw state('Only a proposed crack can be confirmed.');
      if (samePerson(login, crack.steward) || samePerson(login, crack.proposedBy)) throw forbidden('The second person is neither the card’s steward nor the proposer.');
      let until = now.getTime(); for (let days = 5; days > 0;) { until += 86_400_000; const weekday = new Date(until).getUTCDay(); if (weekday !== 0 && weekday !== 6) days--; }
      return { ...crack, state: 'confirmed', severity: (body.severity as string) || crack.severity, share: (body.share as string) || crack.share, confirmedBy: [crack.proposedBy, login], confirmedAt: now.toISOString(), disputeUntil: new Date(until).toISOString() };
    }
    if (step === 'dispute') {
      if (crack.state !== 'confirmed' || crack.resolution) throw state('Only a confirmed crack that no referee decided can be disputed.');
      if (!samePerson(login, crack.steward)) throw forbidden('Only the card’s steward disputes a crack.');
      if (crack.disputeUntil && now.getTime() > Date.parse(crack.disputeUntil)) throw new PloegError(409, 'crack_dispute_closed', attributionRefusals.dispute_closed[1]);
      return { ...crack, state: 'disputed', disputed: true, disputedBy: login, disputedAt: now.toISOString(), disputeReason: body.reason as string };
    }
    if (crack.state !== 'disputed') throw state('Only a disputed crack is resolved.');
    if ([crack.steward, crack.proposedBy, crack.confirmedBy[1], crack.disputedBy].some(involved => samePerson(login, involved))) throw forbidden('A referee took no part in the crack.');
    return { ...crack, state: body.resolution === 'unlinked' ? 'unlinked' : 'confirmed', disputed: false, resolvedBy: login, resolvedAt: now.toISOString(), resolution: body.resolution as 'upheld' | 'unlinked' };
  }
  /** Admits an Ask on a Work Item the caller can see, as the caller (system ADR-0031, Ploeg ADR-0082). Throws {@link AskAllowanceUsedUp} when the Team's allowance is used up. The demo admits nothing. */
  async admitAsk(user: User, id: string, askId: string, question: string): Promise<PloegAskGrant> {
    this.connected(user);
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo answers Asks without Ploeg.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    await this.detail(user, id, true);
    const data = envelope(await this.request(`work-items/${id}/asks`, true, { actor: user.id, body: { askId, question }, ask: true }));
    const ask = record(data.ask);
    if (ask.workItemId !== id || ask.askId !== askId) throw invalid();
    if (data.credential === null) throw new PloegError(409, 'ask_replayed', 'Ploeg already issued a key for this Ask. Ask again.');
    const credential = record(data.credential);
    const models = Array.isArray(credential.models) ? credential.models.map(model => field(model, 200)) : [];
    return { askId, key: field(credential.key, 4096), models, expiresAt: field(credential.expiresAt, 64), allowance: data.allowance ? askAllowance(data.allowance) : null };
  }
  /** Finishes an Ask so Ploeg blocks its key. Safe to call again. */
  async finishAsk(user: User, id: string, askId: string): Promise<void> {
    if (this.demo) return;
    envelope(await this.request(`work-items/${id}/asks/${encodeURIComponent(askId)}/finish`, true, { actor: user.id, ask: true }));
  }
  /** Reads an Ask's spend from Ploeg. */
  async askSpend(user: User, id: string, askId: string): Promise<PloegAskSpend> {
    this.authorize(user);
    return askSpend(envelope(await this.request(`work-items/${id}/asks/${encodeURIComponent(askId)}`, true)).ask);
  }
  /** A Team's Ask Allowance for this month, or null in the demo. */
  async askAllowance(user: User, team: string): Promise<PloegAskAllowance | null> {
    this.connected(user);
    if (this.demo) return null;
    if (!this.allowed(user, team)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg has no Work Item with this id in the Teams you can see.');
    return askAllowance(envelope(await this.request(`allowances?team=${encodeURIComponent(team)}`)).allowance);
  }
  /** Admits one chat message for a Team the caller may use, as the caller (Unfold ADR 0049, proposed). Throws {@link ChatAllowanceUsedUp} when the Team's chat allowance is used up. The demo admits nothing. */
  async admitChat(user: User, team: string, chatId: string, message: string): Promise<PloegChatGrant> {
    this.connected(user);
    if (this.demo) throw new PloegError(409, 'ploeg_demo', 'The demo answers chat without Ploeg.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(user.id)) throw new PloegError(403, 'ploeg_actor', 'Your account identity cannot be recorded by Ploeg. Ask an administrator.');
    if (!this.allowed(user, team)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg does not know this Team, or it is outside the Teams you may use.');
    const data = envelope(await this.request(`teams/${encodeURIComponent(team)}/chats`, true, { actor: user.id, body: { chatId, message }, chat: true }).catch(error => { throw namedChatRefusal(error, team); }));
    const chat = record(data.chat);
    if (chat.chatId !== chatId || chat.team !== team) throw invalid();
    if (data.credential === null) throw new PloegError(409, 'chat_replayed', 'Ploeg already issued a key for this chat message.');
    const credential = record(data.credential);
    const models = Array.isArray(credential.models) ? credential.models.map(model => field(model, 200)) : [];
    return { chatId, runId: field(chat.runId ?? '', 128), team, budgetUsd: numeric(credential.budgetUsd ?? chat.budgetUsd), key: field(credential.key, 4096), models, expiresAt: field(credential.expiresAt, 64), allowance: data.allowance ? chatAllowance(data.allowance) : null };
  }
  /** Finishes a chat message so Ploeg blocks its key. Safe to call again. */
  async finishChat(user: User, team: string, chatId: string): Promise<void> {
    if (this.demo) return;
    envelope(await this.request(`teams/${encodeURIComponent(team)}/chats/${encodeURIComponent(chatId)}/finish`, true, { actor: user.id, chat: true }));
  }
  /** Reads one chat message's state and spend from Ploeg. */
  async chatRecord(user: User, team: string, chatId: string): Promise<PloegChatRecord> {
    this.authorize(user);
    const chat = record(envelope(await this.request(`teams/${encodeURIComponent(team)}/chats/${encodeURIComponent(chatId)}`, true)).chat);
    const spend = record(chat.spend ?? {});
    const state = (askStates as string[]).includes(String(chat.state)) ? chat.state as PloegChatRecord['state'] : 'finished';
    const costStatus = (askCostStatuses as string[]).includes(String(spend.costStatus)) ? spend.costStatus as PloegCostStatus : 'unknown';
    return { chatId: field(chat.chatId, 128), state, costStatus, usd: spend.usd === null || spend.usd === undefined ? null : numeric(spend.usd) };
  }
  /** A Team's chat allowance for this period, or null in the demo. */
  async chatAllowance(user: User, team: string): Promise<PloegChatAllowance | null> {
    this.connected(user);
    if (this.demo) return null;
    if (!this.allowed(user, team)) throw new PloegError(404, 'ploeg_not_found', 'Ploeg does not know this Team, or it is outside the Teams you may use.');
    return chatAllowance(envelope(await this.request(`allowances?team=${encodeURIComponent(team)}&purpose=chat`)).allowance);
  }
  /** The ids among `ids` whose Work Item `user` reaches under the Tenant checks; every id while the checks are off. */
  async reachableWorkItems(user: User, ids: readonly string[]): Promise<Set<string>> { return this.reachedIds(user, [...ids], false); }
  private reaches(user: User, item: Pick<PloegItem, 'id' | 'target'>): boolean {
    if (this.targets.size >= 2000 && !this.targets.has(item.id)) this.targets.delete(this.targets.keys().next().value!);
    this.targets.set(item.id, item.target);
    return this.tenancy.reachesWorkItem(user, item.target);
  }
  private reachesCard(user: User, card: Pick<RunCard, 'target'>): boolean { return this.tenancy.reachesWorkItem(user, card.target); }
  private async reachesId(user: User, id: string, fresh: boolean): Promise<boolean> {
    if (!this.tenancy.enforced) return true;
    if (this.targets.has(id)) return this.tenancy.reachesWorkItem(user, this.targets.get(id)!);
    try {
      const item = this.demo ? this.demoItems().find(entry => entry.id === id) : detail(await this.request(`work-items/${id}`, fresh)).item;
      return item !== undefined && item.id === id && this.reaches(user, item);
    } catch { return false; }
  }
  private async reachedIds(user: User, ids: string[], fresh: boolean): Promise<Set<string>> {
    const unique = [...new Set(ids)];
    if (!this.tenancy.enforced) return new Set(unique);
    const answers = await Promise.all(unique.map(async id => [id, await this.reachesId(user, id, fresh)] as const));
    return new Set(answers.filter(([, reached]) => reached).map(([id]) => id));
  }
  private remember(id: string, title: string): void {
    if (!title) return;
    if (this.titles.size >= 2000) this.titles.delete(this.titles.keys().next().value!);
    this.titles.set(id, title);
  }
  private demoItems(): PloegItem[] {
    return ploegDemo.items.map(entry => { const decision = this.demoDecisions.get(entry.id); return decision ? { ...entry, state: decision === 'approve' ? 'queued' : 'withdrawn' } : entry; });
  }
}
