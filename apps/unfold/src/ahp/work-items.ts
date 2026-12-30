import type { AppConfig, User } from '../types.ts';
import { PloegClient, PloegError, nowItem, reviewRead, reviewRowsRead, type PloegDetail, type PloegItem, type PloegNowItem, type PloegRun, type PloegShift, type PloegState } from '../ploeg.ts';
import { listReason, reviewHold, sessionDriven, withdrawnReason } from '../../public/core/reasons.js';
import { money } from '../../public/core/format.js';
import { waitsOnReader } from '../ploeg-own-work.ts';
import { resumeOffer, waitingQuestions } from '../../public/core/blackboard.js';
import { findTaskProvider, ploegTrackerReference } from '../task-providers/index.ts';
import { customizationRefusal } from './customizations.ts';
import { sessionChatCatalog } from './versions.ts';
import { runChatChannel, runDescription, subagentContent, subagentMeta, verdictText, type Spelling } from './runs.ts';
import { failureHeadline, failureMarkdown } from './tracebacks.ts';
import type { WorkItemQuestions } from './work-item-commands.ts';

type Json = Record<string, any>;
type ViewFlags = { session: number; chat: number };

/** The `_meta` key under which a Work Item session carries Ploeg's own record of the Work Item. */
export const workItemMetaKey = 'unfold.workItem';
/** The tool name of the call by which a Ploeg Run appears in a Work Item session's chat, as a subagent. */
export const ploegRunToolName = 'ploeg_run';

/** A Work Item's session id: `wi-` and Ploeg's Work Item id. */
export const workItemSessionId = (workItemId: string) => `wi-${workItemId}`;
/** Whether a session id is in the Work Item namespace, which no Unfold session may take. */
export const isWorkItemSession = (publicId: string) => publicId.startsWith('wi-');
/** The Ploeg Work Item id a `wi-` session id names. */
export function workItemIdOf(publicId: string): string | undefined { return /^wi-([1-9][0-9]{0,19})$/.exec(publicId)?.[1]; }

/** What the host answers each change a client asks of a Work Item session that it does not turn into a confirmed command. Ploeg owns the Work Item. */
export const workItemRefusals = {
  message: 'Ploeg can\'t take instructions for running work yet. Stop it, or wait until it needs you.',
  tryAgain: 'Ploeg restarts a Work Item once it stopped and needs you or went stale.',
  dispose: 'A Work Item stays in Ploeg. Archive it to hide it from your Agents window.',
  readOnly: 'A Work Item is Ploeg\'s record and is read-only in the Agents window. Act on it from its Work Item page.',
  history: 'A Work Item keeps every Round as Ploeg\'s record, so an earlier message cannot be edited. Send a new message instead.',
} as const;

/** What a typed message on a Work Item that takes neither notes nor a restart is told, by where the Work Item stands. */
export function workItemMessageRefusal(item: Pick<PloegItem, 'id' | 'state' | 'pullRequest'>): string {
  const number = item.pullRequest?.number;
  if (item.state === 'awaiting_review') return `Review ${number ? `pull request #${number}` : 'its pull request'} on the forge: merge it, or ask for changes there.`;
  if (item.state === 'proposed') return `#${item.id} waits for approval. Answer the question above to approve or reject it.`;
  if (item.state === 'done') return `#${item.id} is done, so nothing more runs. Hand off a new Work Item for further changes.`;
  return workItemRefusals.message;
}

/** Whether a message is the prompt VS Code 1.147 sends from the Fix Checks or Address Comments banner of a session with a pull request. */
export const isPullRequestBannerPrompt = (text: unknown) => typeof text === 'string' && /^\/(fix-ci|act-on-feedback)(\s|$)/.test(text.trimStart());

/**
 * What Fix Checks or Address Comments on a Work Item session is told: Ploeg runs the Work Item, so the banner's prompt
 * starts nothing, and the reply names what does instead (a steer for its next Round, or Try Again) and what that spends.
 */
export function workItemBannerReply(item: Pick<PloegItem, 'id' | 'state' | 'team' | 'pullRequest' | 'latestShift'>): string {
  const shift = item.latestShift;
  const head = `Ploeg runs #${item.id}, so Fix Checks and Address Comments start nothing here.`;
  const restart = `Try Again restarts it from Round 1 once you confirm, and spends from Team ${item.team}'s budget${shift ? `, up to ${money(shift.budgetUsd)} like its last attempt` : ''}.`;
  switch (item.state) {
    case 'leased': case 'queued': return `${head} Type what it should fix instead: your message is saved as a steer for its next Round, which spends from the attempt already open${shift ? ` (${money(shift.spentUsd)} of ${money(shift.budgetUsd)} spent)` : ''}, and nothing more.`;
    case 'needs_human': case 'stale': return `${head} ${restart} Type what it should fix to restart it with that note instead; that asks you first too.`;
    case 'awaiting_review': return `${head} Ask for changes on ${item.pullRequest?.number ? `pull request #${item.pullRequest.number}` : 'its pull request'} on the forge. Ploeg restarts it only once it stops and needs you; then ${restart}`;
    default: return workItemMessageRefusal(item);
  }
}

/** The refusal for an action dispatched on a Work Item session's session or chat channel. */
export function workItemRefusal(actionType: unknown): string {
  switch (actionType) {
    case 'chat/turnStarted': case 'chat/pendingMessageSet': return workItemRefusals.message;
    case 'chat/turnResume': return workItemRefusals.tryAgain;
    case 'chat/truncated': return workItemRefusals.history;
    default: return customizationRefusal(actionType) ?? workItemRefusals.readOnly;
  }
}

/** What a Work Item session says about the Runs' own words: Ploeg keeps each Run's report, not its conversation. */
export const noAgentMessages = 'Each Round is a turn and each Run a subagent. Open a Run for what Ploeg recorded of it: its tool calls, messages and pod logs while it works, and its report once it finishes.';
/** Said in a finished Ploeg Run's own chat for the same reason. */
export const noRunMessages = 'Ploeg records no messages or tool calls for its Runs. This is what the Run reported when it finished.';
/** Said in a Ploeg Run's own chat while the Run works or waits to start. */
export const runNotFinished = (role: string, pending: boolean) => `${role} ${pending ? 'waits to start' : 'is working'}. Ploeg keeps what a Run reports when it finishes, not its messages or tool calls, so its report appears here then.`;
/** The activity of a Work Item session while Ploeg cannot be read. */
export const staleActivity = 'Ploeg is unreachable; last known state';

const statusBits = { idle: 1, error: 2, inProgress: 8, inputNeeded: 24 } as const;
/** The audit actions by which Ploeg records who admitted a manual-origin Work Item (Ploeg ADR-0102). */
const admittedActions = new Set(['operator.work_item.admitted', 'work_item.admitted']);
const openStates: PloegState[] = ['ingested', 'queued', 'leased', 'proposed', 'needs_human', 'awaiting_review', 'stale'];
const finishedStates: PloegState[] = ['done', 'withdrawn'];
const byId = (a: { id: string }, b: { id: string }) => (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
const roleName = (role: string) => role ? `${role[0].toUpperCase()}${role.slice(1)}`.replace(/[_-]+/g, ' ') : 'Role';

/** What its latest attempt spent, for the activity line of a Work Item that stopped or ended; empty while nothing was spent. */
const spentSoFar = (item: PloegItem) => {
  const spent = item.latestShift?.spentUsd;
  return typeof spent === 'number' && spent > 0 ? ` · ${money(spent)} spent` : '';
};

/**
 * The person an admission audit event names: Ploeg writes its actor as `operator:<consumer>:<person>` (Ploeg ADR-0102,
 * ADR-0108). Undefined for any other actor, such as a tracker's webhook.
 */
export function admittedBy(event: { action: string; actor: string }): string | undefined {
  if (!admittedActions.has(event.action)) return undefined;
  const [kind, , ...person] = event.actor.split(':');
  return kind === 'operator' && person.join(':') ? person.join(':') : undefined;
}

/** What Now reads about a waiting Work Item's pull request beside Ploeg's record: the CI on its head and whether it is open, merged or closed. */
export type WorkItemReviewFacts = Pick<PloegNowItem, 'ci' | 'pullRequestState'>;

/** How a Work Item shows in the Agents window: the session status, the activity line under its title and, when it waits on a person or went stale, the reason. */
export type WorkItemActivity = { status: keyof typeof statusBits; activity: string; reason?: { code: string; chip: string; sentence: string } };

/**
 * The state map of ADR 0023: queued or ingested work is idle, a leased Work Item is in progress with its working Role,
 * Round and spend, a proposal, a needs-human stop and a pull request ready for review need the person, a stale item is
 * an error, and done or withdrawn work is idle with how it ended. With the `facts` Now reads about its pull request, a
 * waiting Work Item reads Now's reason, and one a person does themselves asks nothing of anybody else: "CI did not pass" or "CI running" on a pull request ready for review, and
 * "Approved: merge it", "Merged" or "Pull request closed" once the agent reviewers approved.
 */
export function workItemActivity(item: PloegItem, runs: readonly PloegRun[] = [], facts: WorkItemReviewFacts = {}): WorkItemActivity {
  const withFacts = { ...item, ...facts };
  const shown = (reason: { code: unknown; chip: unknown; sentence: unknown } | null) => reason ? { code: String(reason.code), chip: String(reason.chip), sentence: String(reason.sentence) } : undefined;
  const reasonOf = () => shown(listReason(withFacts));
  switch (item.state) {
    case 'ingested': case 'queued': return { status: 'idle', activity: `Queued for ${item.team}` };
    case 'leased': {
      const shift = item.latestShift;
      const working = runs.filter(run => run.state === 'running' && (!shift || !run.shiftId || run.shiftId === shift.id)).sort(byId).at(-1);
      const round = working?.round ?? shift?.round;
      const line = [working ? roleName(working.role) : '', round ? `Round ${round}` : '', shift ? `${money(shift.spentUsd)}/${money(shift.budgetUsd)}` : ''].filter(Boolean).join(' · ');
      return { status: 'inProgress', activity: line || 'Running' };
    }
    case 'proposed': return { status: 'inputNeeded', activity: 'Waiting for approval' };
    case 'needs_human': { const reason = reasonOf(); return { status: waitsOnReader(item) ? 'inputNeeded' : 'idle', activity: `${reason?.chip ?? 'Needs you'}${spentSoFar(item)}`, ...(reason ? { reason } : {}) }; }
    case 'awaiting_review': {
      const number = item.pullRequest?.number;
      const hold = shown(reviewHold(withFacts));
      return { status: 'inputNeeded', activity: `${hold?.chip ?? 'Ready for review'}${number ? ` · PR #${number}` : ''}${spentSoFar(item)}`, ...(hold ? { reason: hold } : {}) };
    }
    case 'stale': { const reason = reasonOf(); return { status: 'error', activity: `${reason?.chip ?? 'Stale'}${spentSoFar(item)}`, ...(reason ? { reason } : {}) }; }
    case 'done': return { status: 'idle', activity: `${item.pullRequest ? 'Merged' : 'Done'}${spentSoFar(item)}` };
    case 'withdrawn': return { status: 'idle', activity: `${withdrawnReason(item.latestShift?.closeReason)?.replace(/\.$/, '') ?? 'Withdrawn'}${spentSoFar(item)}` };
    default: return { status: 'idle', activity: String(item.state) };
  }
}

/** Whether an Operator Execution owns the Work Item: an Unfold session bound to it, which the Agents window already lists as that session. Ploeg opens such a Shift on the branch `operator/<session>`. */

/** One Work Item as the host knows it for a viewer: Ploeg's record, the Runs behind its activity, and whether Ploeg could not be read since. */
export type WorkItemRecord = { workItemId: string; publicId: string; item: PloegItem; activity: WorkItemActivity; stale: boolean; modifiedAt?: string };

/** The modification time VS Code reads for a Work Item session: the one kept while nothing the person acts on changed, otherwise Ploeg's update time. */
const modifiedAtOf = (entry: WorkItemRecord) => entry.modifiedAt ?? entry.item.updatedAt;

function record(item: PloegItem, runs: readonly PloegRun[] = [], stale = false, facts: WorkItemReviewFacts = {}): WorkItemRecord {
  return { workItemId: item.id, publicId: workItemSessionId(item.id), item, activity: workItemActivity(item, runs, facts), stale };
}
const fingerprint = (entry: WorkItemRecord) => JSON.stringify([entry.item.state, entry.item.title, entry.item.updatedAt, entry.activity, entry.stale]);
const waiting = (entry: WorkItemRecord) => entry.item.state === 'queued' || entry.item.state === 'ingested';
const activityText = (entry: WorkItemRecord, by?: string) => {
  const activity = by && waiting(entry) ? `${entry.activity.activity} · handed off by ${by}` : entry.activity.activity;
  return entry.stale ? `${staleActivity}: ${activity}` : activity;
};

/** The status bits of a Work Item session before the viewer's own read and archive flags. */
export const workItemStatus = (entry: WorkItemRecord) => statusBits[entry.activity.status];

/** The `_meta` key under which VS Code 1.147 reads a session's pull requests and issues, for its pull-request pill, CI and Inbox. */
export const sessionArtifactsMetaKey = 'agentHost/sessionArtifacts';

const webLink = (url: string | null | undefined) => { try { return url && ['https:', 'http:'].includes(new URL(url).protocol) ? url : undefined; } catch { return undefined; } };
const onGitHub = (url: string) => ['github.com', 'www.github.com'].includes(new URL(url).hostname);
const trackerTask = (item: Pick<PloegItem, 'provider' | 'externalId'>) => {
  const tracker = findTaskProvider(item.provider)?.label ?? 'tracker';
  const reference = ploegTrackerReference(item.provider, item.externalId) ?? item.externalId;
  return reference ? `${tracker} task ${reference}` : `${tracker} task`;
};

/**
 * A Work Item's tracker issue and pull request as VS Code session artifacts, oldest first as VS Code stores them. The
 * pull request is an artifact the work produced, the issue a reference it came from; `isGitHub` holds only for github.com,
 * so a pull request on another forge shows as a plain link and VS Code reads no CI for it.
 */
export function workItemArtifacts(item: Pick<PloegItem, 'id' | 'provider' | 'externalId' | 'url' | 'pullRequest'>): Json[] {
  const issue = item.provider === 'manual' || item.provider === 'ploeg' ? undefined : webLink(item.url);
  const pullRequest = webLink(item.pullRequest?.url);
  const number = item.pullRequest?.number;
  return [
    ...(issue ? [{ id: `wi-${item.id}-issue`, type: 'issue', label: trackerTask(item), isArtifact: false, link: issue, isGitHub: onGitHub(issue) }] : []),
    ...(pullRequest ? [{ id: `wi-${item.id}-pull-request`, type: 'pullRequest', label: number ? `Pull request #${number}` : 'Pull request', isArtifact: true, link: pullRequest, isGitHub: onGitHub(pullRequest) }] : []),
  ];
}

function meta(entry: WorkItemRecord): Json {
  const { item } = entry;
  const artifacts = workItemArtifacts(item);
  return { ...(artifacts.length ? { [sessionArtifactsMetaKey]: artifacts } : {}), [workItemMetaKey]: { id: item.id, team: item.team, state: item.state, url: item.url, provider: item.provider, externalId: item.externalId, pullRequest: item.pullRequest ? { url: item.pullRequest.url, number: item.pullRequest.number } : null, round: item.latestShift?.round ?? null, budgetUsd: item.latestShift?.budgetUsd ?? null, spentUsd: item.latestShift?.spentUsd ?? null, ...(entry.activity.reason ? { reason: entry.activity.reason } : {}), stale: entry.stale, readOnly: true } };
}

/**
 * A Work Item session's default chat in the catalogue. Its input stays open so a message gets an answer that says why Ploeg
 * cannot take it. `by` names, for this viewer, the person who handed it off; a queued Work Item's activity says so.
 */
export function workItemChatSummary(entry: WorkItemRecord, spelling: Spelling, flags: ViewFlags, by?: string): Json {
  return { resource: spelling.chat, title: `#${entry.item.id} ${entry.item.title}`, status: workItemStatus(entry) | flags.chat, activity: activityText(entry, by), modifiedAt: modifiedAtOf(entry), origin: { kind: 'user' }, interactivity: 'full' };
}

/** A Work Item session in `listSessions` and the root channel: `#<id> <title>`, its state, the viewer's own flags and, while it is queued, who handed it off. */
export function workItemSummary(entry: WorkItemRecord, spelling: Spelling, flags: ViewFlags, protocolVersion: string, by?: string): Json {
  return {
    resource: spelling.session, provider: 'unfold', title: `#${entry.item.id} ${entry.item.title}`, status: workItemStatus(entry) | flags.session, activity: activityText(entry, by),
    createdAt: entry.item.createdAt, modifiedAt: modifiedAtOf(entry),
    ...sessionChatCatalog(protocolVersion, workItemChatSummary(entry, spelling, flags, by)),
    _meta: meta(entry),
  };
}

type Round = { key: string; turnId: string; shiftNumber: number; shifts: number; round: number; runs: PloegRun[]; open: boolean; startedAt: string; finishedAt: string };

function rounds(detail: PloegDetail): Round[] {
  const shifts = [...detail.shifts].sort(byId);
  const shiftNumber = (id: string | null) => id ? shifts.findIndex(shift => shift.id === id) + 1 : 0;
  const groups = new Map<string, PloegRun[]>();
  for (const run of [...detail.runs].sort(byId)) { const key = `${run.shiftId ?? ''}:${run.round}`; groups.set(key, [...(groups.get(key) ?? []), run]); }
  const leased = detail.item.state === 'leased';
  return [...groups].map(([key, runs]) => {
    const shift: PloegShift | undefined = shifts.find(entry => entry.id === runs[0].shiftId);
    const started = runs.map(run => run.startedAt).filter((at): at is string => Boolean(at)).sort();
    const finished = runs.map(run => run.finishedAt).filter((at): at is string => Boolean(at)).sort();
    const number = shiftNumber(runs[0].shiftId);
    return { key, turnId: `wi-${detail.item.id}-round-${number}-${runs[0].round}`, shiftNumber: number, shifts: shifts.length, round: runs[0].round, runs, open: leased && runs.some(run => run.state !== 'finished') && !shift?.closedAt, startedAt: started[0] ?? shift?.openedAt ?? detail.item.createdAt, finishedAt: finished.at(-1) ?? started.at(-1) ?? shift?.openedAt ?? detail.item.updatedAt };
  });
}

const runToolCallId = (run: PloegRun) => `ploeg-run-${run.id}`;
const failureText = (run: PloegRun, fallback: string) => {
  const code = /^[a-z][a-z0-9_]*$/.test(run.failureReason ?? '');
  return (code && run.stuckReason.trim() ? run.stuckReason : run.failureReason || run.stuckReason) || fallback;
};
const failed = (run: PloegRun) => ['failed', 'stuck'].includes(run.outcome ?? '') || Boolean(run.failureReason);

const runEnding = (run: PloegRun) => run.verdict ? verdictText(run.verdict) : !failed(run) ? `finished${run.outcome ? ` (${run.outcome.replaceAll('_', ' ')})` : ''}` : `stopped (${(run.outcome ?? 'failed').replaceAll('_', ' ')})`;

function runResult(run: PloegRun, spawned: Json): Json {
  const role = roleName(run.role);
  const success = !failed(run);
  const pastTenseMessage = `${role} ${runEnding(run)}`;
  const summary = run.summary.trim();
  return { success, pastTenseMessage, content: [spawned, ...(summary ? [{ type: 'text', text: summary }] : [])], ...(!success ? { error: { message: failureHeadline(failureText(run, pastTenseMessage)) } } : {}) };
}

function runPart(run: PloegRun, spelling: Spelling): Json {
  const role = roleName(run.role);
  const description = runDescription(run.writes ? 'write' : 'read');
  const toolCallId = runToolCallId(run);
  const spawned = subagentContent(spelling.session, toolCallId, role, description);
  const base = { toolCallId, toolName: ploegRunToolName, displayName: role, invocationMessage: `${role} · ${run.state === 'pending' ? 'waiting to start' : description}`, confirmed: 'not-needed', _meta: subagentMeta(role, description) };
  if (run.state !== 'finished') return { kind: 'toolCall', toolCall: { ...base, status: 'running', content: [spawned] } };
  return { kind: 'toolCall', toolCall: { ...base, status: 'completed', ...runResult(run, spawned) } };
}

const turnMessage = (round: Round) => ({ text: `Round ${round.round}${round.shifts > 1 && round.shiftNumber ? ` · Attempt ${round.shiftNumber}` : ''}`, origin: { kind: 'systemNotification' } });
const noticePart = (round: Round, index: number): Json[] => index === 0 ? [{ kind: 'systemNotification', content: noAgentMessages }] : [];
const duration = (from: string, to: string) => Math.max(0, Date.parse(to) - Date.parse(from)) || 0;

const firstSentence = (text: string) => {
  const line = text.trim().split('\n').find(entry => entry.trim())?.trim() ?? '';
  const end = line.search(/[.!?](\s|$)/);
  const sentence = end >= 0 ? line.slice(0, end + 1) : line;
  return sentence.length > 240 ? `${sentence.slice(0, 239)}…` : sentence;
};

/** One line under a finished Run in the Work Item's chat: what it came to, and the pull request a writing Run opened. */
export function verdictParts(run: PloegRun, item: PloegItem): Json[] {
  if (run.state !== 'finished') return [];
  const role = roleName(run.role);
  const pullRequest = run.writes && item.pullRequest?.url ? `[pull request${item.pullRequest.number ? ` #${item.pullRequest.number}` : ''}](${item.pullRequest.url})` : '';
  const verification = /verification passed/i.test(run.summary) ? 'Ploeg\'s checks passed.' : /verification failed/i.test(run.summary) ? 'Ploeg\'s checks failed.' : '';
  const headline = run.verdict ? `${role} ${verdictText(run.verdict)}` : failed(run) ? `${role} stopped` : pullRequest && run.outcome === 'pr_opened' ? `${role} opened the ${pullRequest}` : `${role} finished`;
  const gist = failed(run) ? firstSentence(failureHeadline(failureText(run, run.summary))) : verification || firstSentence(run.summary);
  return [{ kind: 'markdown', id: `${runToolCallId(run)}-verdict`, content: `**${headline}.**${gist ? ` ${gist}` : ''} Open ${role} above for the full report.` }];
}

/** The most Runs a Round's diagram draws before it ends in a node that counts the rest. */
export const roundDiagramRuns = 12;

/** Text from Ploeg as a quoted Mermaid label: every character but a letter, digit or space becomes an entity code, so it can neither close the label nor start a directive. */
export const mermaidLabel = (text: string) => `"${[...text].map(char => /^[\p{L}\p{N} ]$/u.test(char) ? char : `#${char.codePointAt(0)};`).join('')}"`;

/** A finished Round as a Mermaid flowchart that VS Code draws in the chat: its Runs in order, each with its Role and how it ended. */
export function roundDiagram(runs: readonly PloegRun[]): string {
  const shown = runs.slice(0, roundDiagramRuns);
  const nodes = shown.map((run, index) => `  r${index + 1}[${mermaidLabel(`${roleName(run.role)}: ${run.state === 'finished' ? runEnding(run) : 'not finished'}`)}]`);
  const rest = runs.length - shown.length;
  if (rest > 0) nodes.push(`  more[${mermaidLabel(`${rest} more Run${rest === 1 ? '' : 's'}`)}]`);
  const ids = [...shown.map((_, index) => `r${index + 1}`), ...(rest > 0 ? ['more'] : [])];
  return ['```mermaid', 'flowchart LR', ...nodes, ...(ids.length > 1 ? [`  ${ids.join(' --> ')}`] : []), '```'].join('\n');
}

const diagramParts = (round: Round): Json[] => round.open ? [] : [{ kind: 'markdown', id: `${round.turnId}-diagram`, content: roundDiagram(round.runs) }];

/** A turn's usage in VS Code's usage hover (AHP `UsageInfo`). */
export type RoundUsage = { inputTokens: number; outputTokens: number; cacheReadTokens?: number; model?: string };

/**
 * What a finished Round used, summed from what Ploeg recorded of its Runs: undefined while a Run is unfinished or lacks
 * its input or output tokens, cache-read tokens only when every Run reports them, and the model only when every Run
 * reports the same single one. Nothing is estimated.
 */
export function roundUsage(runs: readonly PloegRun[]): RoundUsage | undefined {
  if (!runs.length || runs.some(run => run.state !== 'finished' || run.usage?.inputTokens === undefined || run.usage.outputTokens === undefined)) return undefined;
  const sum = (count: (run: PloegRun) => number | undefined) => runs.reduce((total, run) => total + (count(run) ?? 0), 0);
  const cacheReads = runs.every(run => run.usage?.cacheReadInputTokens !== undefined) ? { cacheReadTokens: sum(run => run.usage?.cacheReadInputTokens) } : {};
  const models = new Set(runs.map(run => run.usage?.models?.length === 1 ? run.usage.models[0] : ''));
  const [model] = [...models];
  return { inputTokens: sum(run => run.usage?.inputTokens), outputTokens: sum(run => run.usage?.outputTokens), ...cacheReads, ...(models.size === 1 && model ? { model } : {}) };
}

function turnOf(round: Round, index: number, spelling: Spelling, item: PloegItem, demo: boolean): Json {
  const turn = { id: round.turnId, startedAt: round.startedAt, message: turnMessage(round), responseParts: [...noticePart(round, index), ...round.runs.flatMap(run => [runPart(run, spelling), ...verdictParts(run, item)]), ...diagramParts(round)] };
  if (round.open) return turn;
  const usage = demo ? undefined : roundUsage(round.runs);
  return { ...turn, duration: duration(round.startedAt, round.finishedAt), state: 'complete', ...(usage ? { usage } : {}) };
}

/**
 * Where a Work Item came from, in one sentence for its brief: the person who handed it off (`by`, as this viewer reads
 * them), the agent that proposed it, or the tracker task Ploeg ingested, and the Team that runs it.
 */
export function briefText(item: PloegItem, by?: string): string {
  const team = ` Team ${item.team} runs it.`;
  if (item.provider === 'manual') return `${by ? `Handed off by ${by}.` : 'Handed off to Ploeg.'}${team}`;
  if (item.provider === 'ploeg') return `Proposed by an agent${item.sourceWorkItemId ? ` while it worked on #${item.sourceWorkItemId}` : ''}.${team}`;
  const task = trackerTask(item);
  return `From ${item.url ? `[${task}](${item.url})` : task}${by ? `, handed off by ${by}` : ''}.${team}`;
}

/** The id of a Work Item chat's first turn, its brief. */
export const briefTurnId = (workItemId: string) => `wi-${workItemId}-brief`;

/** A Work Item chat's first turn: its title as the request, and where it came from. It exists from the moment the Work Item does, so a queued Work Item's chat is not empty. */
function briefTurn(item: PloegItem, by?: string): Json {
  const id = briefTurnId(item.id);
  return { id, startedAt: item.createdAt, message: { text: item.title, origin: { kind: 'systemNotification' } }, responseParts: [{ kind: 'markdown', id: `${id}-origin`, content: briefText(item, by) }], duration: 0, state: 'complete' };
}

/**
 * A Work Item session's chat: its brief, then one turn per Round in the order Ploeg ran them, each Run a `ploeg_run`
 * subagent call, and nothing a Run did not report. `by` names, for this viewer, the person who handed it off.
 */
export function workItemChatState(entry: WorkItemRecord, detail: PloegDetail, spelling: Spelling, flags: ViewFlags, by?: string): Json {
  const turns = rounds(detail).map((round, index) => ({ round, turn: turnOf(round, index, spelling, detail.item, Boolean(detail.demo)) }));
  const active = turns.find(({ round }) => round.open);
  return { ...workItemChatSummary(entry, spelling, flags, by), turns: [briefTurn(detail.item, by), ...turns.filter(({ round }) => !round.open).map(({ turn }) => turn)], ...(active ? { activeTurn: active.turn } : {}), changesets: [] };
}

/**
 * The questions a stopped Work Item waits on a person for, with ids Ploeg can store answers under (Ploeg ADR-0121), and
 * the resume Ploeg offers once they are all answered. Undefined when none waits.
 */
export function workItemQuestions(detail: PloegDetail): WorkItemQuestions | undefined {
  const questions = (waitingQuestions(detail) as Array<{ id: string; text: string; role: string; round: number | null }>).filter(question => question.id);
  if (!questions.length) return undefined;
  const offer = resumeOffer(detail) as { fromRound: number; roundCapUsd: number; poolUsd: number; readyAfter(ids: string[]): boolean } | null;
  const resume = offer?.readyAfter(questions.map(question => question.id)) ? { fromRound: offer.fromRound, roundCapUsd: offer.roundCapUsd, poolUsd: offer.poolUsd } : undefined;
  return { questions: questions.map(({ id, text, role, round }) => ({ id, text, role, round })), ...(resume ? { resume } : {}) };
}

const runActivity = (run: PloegRun) => run.state === 'running' ? `${roleName(run.role)} is working` : run.state === 'pending' ? 'Waiting to start' : null;

function runChatSummary(run: PloegRun, spelling: Spelling, since: string): Json {
  const activity = runActivity(run);
  return { resource: runChatChannel(spelling.session, runToolCallId(run)), title: roleName(run.role), status: run.state !== 'finished' ? statusBits.inProgress : failed(run) ? statusBits.error : statusBits.idle, modifiedAt: run.finishedAt ?? run.startedAt ?? since, ...(activity ? { activity } : {}), origin: { kind: 'tool', chat: spelling.chat, toolCallId: runToolCallId(run) }, interactivity: 'read-only' };
}

function reportParts(run: PloegRun, turnId: string): Json[] {
  if (run.state !== 'finished') return [];
  const sections = [['Summary', run.summary, false], ['Findings', run.findings, false], ['Why it got stuck', run.stuckReason, true], ['Why it failed', run.failureReason ?? '', true]] as const;
  const shown = sections.filter(([, value]) => value.trim());
  return shown.length ? [{ kind: 'markdown', id: `${turnId}-report`, content: shown.map(([title, value, failure]) => `**${title}**\n\n${failure ? failureMarkdown(value) : value.trim()}`).join('\n\n') }] : [];
}

/** A Ploeg Run's own chat names its Role, its Round and, only when Ploeg reported one, the harness that ran it. */
const runHeading = (run: PloegRun) => [roleName(run.role), `Round ${run.round}`, ...(run.harness ? [`harness ${run.harness}`] : [])].join(' · ');

function runTurn(run: PloegRun, since: string): Json {
  const turnId = `${runToolCallId(run)}-turn`;
  const startedAt = run.startedAt ?? run.finishedAt ?? since;
  const notice = run.state === 'finished' ? noRunMessages : runNotFinished(roleName(run.role), run.state === 'pending');
  const turn = { id: turnId, startedAt, message: { text: runHeading(run), origin: { kind: 'systemNotification' } }, responseParts: [{ kind: 'systemNotification', content: notice }, ...reportParts(run, turnId)] };
  return run.state === 'finished' ? { ...turn, duration: duration(startedAt, run.finishedAt ?? startedAt), state: failed(run) ? 'error' : 'complete' } : turn;
}

/** A Ploeg Run's own chat, read-only: what the Run reported, never a message Ploeg did not record. */
export function workItemRunChatState(detail: PloegDetail, toolCallId: string, spelling: Spelling): Json | undefined {
  const run = detail.runs.find(entry => runToolCallId(entry) === toolCallId);
  if (!run) return undefined;
  const turn = runTurn(run, detail.item.updatedAt);
  return { ...runChatSummary(run, spelling, detail.item.updatedAt), ...(run.state === 'finished' ? { turns: [turn] } : { turns: [], activeTurn: turn }), changesets: [] };
}

/**
 * A Work Item session as a client subscribes to it: read-only, without configuration or input requests of its own, and with an
 * empty changeset catalogue. Its change lives in its pull request, which Ploeg's detail names but does not list the files of.
 */
export function workItemSessionState(entry: WorkItemRecord, detail: PloegDetail, spelling: Spelling, flags: ViewFlags, protocolVersion: string, activeClients: Json[], by?: string): Json {
  return {
    ...workItemSummary(entry, spelling, flags, protocolVersion, by), lifecycle: 'ready', activeClients,
    chats: [workItemChatSummary(entry, spelling, flags, by), ...[...detail.runs].sort(byId).map(run => runChatSummary(run, spelling, detail.item.updatedAt))], defaultChat: spelling.chat,
    config: { schema: { type: 'object', properties: {} }, values: {} }, customizations: [], inputNeeded: [], changesets: [],
  };
}

/** Where a live transcript action goes: the session's default chat, the session channel, or one Run's chat. */
export type RoutedAction = { to: 'chat' | 'session' | { run: string }; action: Json };

function spawnActions(turnId: string, part: Json): RoutedAction[] {
  const { toolCall } = part;
  const actions: RoutedAction[] = [
    { to: 'chat', action: { type: 'chat/toolCallStart', turnId, toolCallId: toolCall.toolCallId, toolName: toolCall.toolName, displayName: toolCall.displayName, _meta: toolCall._meta } },
    { to: 'chat', action: { type: 'chat/toolCallReady', turnId, toolCallId: toolCall.toolCallId, invocationMessage: toolCall.invocationMessage, confirmed: 'not-needed' } },
    { to: 'chat', action: { type: 'chat/toolCallContentChanged', turnId, toolCallId: toolCall.toolCallId, content: [toolCall.content[0]] } },
  ];
  if (toolCall.status === 'completed') actions.push(completeAction(turnId, toolCall));
  return actions;
}
function completeAction(turnId: string, toolCall: Json): RoutedAction {
  const { success, pastTenseMessage, content, error } = toolCall;
  return { to: 'chat', action: { type: 'chat/toolCallComplete', turnId, toolCallId: toolCall.toolCallId, result: { success, pastTenseMessage, content, ...(error ? { error } : {}) } } };
}

function runChatActions(before: PloegRun | undefined, run: PloegRun, spelling: Spelling, since: string): RoutedAction[] {
  if (!before) return [{ to: 'session', action: { type: 'session/chatAdded', summary: runChatSummary(run, spelling, since) } }];
  if (before.state === run.state) return [];
  const summary = runChatSummary(run, spelling, since);
  const actions: RoutedAction[] = [{ to: 'session', action: { type: 'session/chatUpdated', chat: runChatChannel(spelling.session, runToolCallId(run)), changes: { status: summary.status, activity: runActivity(run), modifiedAt: summary.modifiedAt } } }];
  if (run.state === 'finished') {
    const turn = runTurn(run, since);
    const toolCallId = runToolCallId(run);
    for (const part of reportParts(run, turn.id)) actions.push({ to: { run: toolCallId }, action: { type: 'chat/responsePart', turnId: turn.id, part } });
    actions.push({ to: { run: toolCallId }, action: failed(run) ? { type: 'chat/error', turnId: turn.id, duration: turn.duration, part: { kind: 'error', error: { errorType: 'run_failed', message: failureHeadline(failureText(run, `${roleName(run.role)} stopped`)) } } } : { type: 'chat/turnComplete', turnId: turn.id, duration: turn.duration } });
  }
  return actions;
}

/**
 * What changed in a Work Item's transcript between two reads of its detail, as the AHP actions a subscribed client
 * applies: Rounds that started, Runs that joined or finished in the open Round, the Round that ended, and each Run's
 * own chat. A closed Round is history and never changes.
 */
export function workItemTranscriptActions(before: PloegDetail, after: PloegDetail, spelling: Spelling): RoutedAction[] {
  const previous = new Map(rounds(before).map(round => [round.key, round]));
  const previousRuns = new Map(before.runs.map(run => [run.id, run]));
  const actions: RoutedAction[] = [];
  rounds(after).forEach((round, index) => {
    const prior = previous.get(round.key);
    if (prior && !prior.open) return;
    const turn = turnOf(round, index, spelling, after.item, Boolean(after.demo));
    if (!prior) {
      actions.push({ to: 'chat', action: { type: 'chat/turnStarted', turnId: turn.id, startedAt: turn.startedAt, message: turn.message } });
      for (const part of turn.responseParts) actions.push(...(part.kind === 'toolCall' ? spawnActions(turn.id, part) : [{ to: 'chat' as const, action: { type: 'chat/responsePart', turnId: turn.id, part } }]));
    } else {
      const known = new Set(prior.runs.map(run => run.id));
      for (const part of turn.responseParts.filter((entry: Json) => entry.kind === 'toolCall')) {
        const run = round.runs.find(entry => runToolCallId(entry) === part.toolCall.toolCallId)!;
        const verdicts = verdictParts(run, after.item).map(verdict => ({ to: 'chat' as const, action: { type: 'chat/responsePart', turnId: turn.id, part: verdict } }));
        if (!known.has(run.id)) actions.push(...spawnActions(turn.id, part), ...verdicts);
        else if (part.toolCall.status === 'completed' && previousRuns.get(run.id)?.state !== 'finished') actions.push(completeAction(turn.id, part.toolCall), ...verdicts);
      }
      for (const part of diagramParts(round)) actions.push({ to: 'chat', action: { type: 'chat/responsePart', turnId: turn.id, part } });
    }
    if (turn.usage) actions.push({ to: 'chat', action: { type: 'chat/usage', turnId: turn.id, usage: turn.usage } });
    if (!round.open) actions.push({ to: 'chat', action: { type: 'chat/turnComplete', turnId: turn.id, duration: turn.duration } });
  });
  for (const run of [...after.runs].sort(byId)) actions.push(...runChatActions(previousRuns.get(run.id), run, spelling, after.item.updatedAt));
  return actions;
}

/** What the projection needs from the agent host: who is attached, and how to tell a viewer's clients about their list and a Work Item's transcript. */
export type WorkItemHost = {
  viewers(): User[];
  listed(user: User, change: { added: WorkItemRecord[]; changed: WorkItemRecord[]; removed: string[] }): void;
  transcript(entry: WorkItemRecord, actions: (spelling: Spelling) => RoutedAction[]): void;
};

type Seen = Map<string, { entry: WorkItemRecord; fingerprint: string }>;

/**
 * Projects the Ploeg Work Items a viewer may see as read-only Agents-window sessions (ADR 0023). A viewer's list holds
 * every open Work Item of their teams and the ones that finished in the last 14 days, open first and capped. One fleet
 * poller follows Ploeg's audit events with an ascending cursor while a client is attached, re-reads each Work Item an
 * event touched once, and tells only the viewers Ploeg's team authorization lets see it. A Ploeg outage marks the
 * Work Item sessions stale and leaves Unfold's own sessions alone.
 */
export class WorkItemSessions {
  /** How often the fleet poller asks Ploeg for new events while a client is attached. */
  pollMs = 3000;
  /** How often every attached viewer's list is read again, which also catches an event Ploeg committed behind the cursor. */
  reconcileMs = 60_000;
  /** How long a finished Work Item stays listed. */
  windowMs = 14 * 24 * 3_600_000;
  /** The most Work Item sessions one viewer's list holds. */
  cap = 100;
  private readonly config: AppConfig;
  private readonly host: WorkItemHost;
  private readonly ploeg: PloegClient;
  private readonly seen = new Map<string, Seen>();
  private readonly details = new Map<string, PloegDetail>();
  private readonly finished = new Map<string, PloegItem>();
  private readonly recent = new Map<string, { team: string; at: string }>();
  private readonly admitters = new Map<string, string>();
  private readonly shown = new Map<string, { at: string; facts: string; question?: string }>();
  private cursor: string | undefined;
  private seeding: Promise<void> | undefined;
  private timer?: ReturnType<typeof setInterval>;
  private ticking = false;
  private reconciledAt = 0;
  /** Whether Ploeg could not be read at the last attempt. */
  stale = false;

  constructor(config: AppConfig, host: WorkItemHost, ploeg = new PloegClient(config)) { this.config = config; this.host = host; this.ploeg = ploeg; }

  /** Whether the host projects Work Items: a live Ploeg operator connection. A demo projects none, because the demo's Ploeg records are illustrative. */
  get available(): boolean { const ploeg = this.config.ploeg; return Boolean(ploeg?.url && ploeg.tokenEnv && !ploeg.demo) && this.config.mode !== 'demo'; }

  /** The fleet poller's ascending event cursor, undefined until it first read Ploeg. */
  get eventCursor(): string | undefined { return this.cursor; }

  /** The Ploeg client the projection reads with, which commands on its Work Items share. */
  get client(): PloegClient { return this.ploeg; }

  /** Reads one Work Item again right after a command changed it, so its viewers see the change before the next poll. */
  async changed(workItemId: string, team: string): Promise<void> {
    if (!this.available) return;
    try { await this.refresh(workItemId, team, this.host.viewers()); } catch (error) { if (!(error instanceof PloegError)) throw error; }
  }

  /** Whether Ploeg's team authorization lets this viewer see a team's Work Items. */
  allows(user: User, team: string): boolean { return this.ploeg.allows(user, team); }

  /** Starts the fleet poller; it stops by itself once no client is attached. */
  watch(): void { if (this.available && !this.timer) { this.timer = setInterval(() => void this.tick().catch(() => {}), this.pollMs); this.timer.unref?.(); } }

  close(): void { if (this.timer) { clearInterval(this.timer); this.timer = undefined; } }

  /** The viewer's Work Item sessions. While Ploeg cannot be read, the ones last listed to them, marked stale. */
  async list(user: User): Promise<WorkItemRecord[]> {
    if (!this.available) return [];
    this.watch();
    let entries: WorkItemRecord[];
    try { entries = await this.collect(user); }
    catch (error) {
      if (error instanceof PloegError && error.status === 403) {
        console.error(JSON.stringify({ level: 'warn', event: 'agent_host.work_items_unlisted', user: user.id, reason: 'Ploeg refused to list this person\'s Teams or Work Items (403)' }));
        this.seen.delete(user.id);
        return [];
      }
      if (!(error instanceof PloegError)) throw error;
      this.markStale();
      return [...(this.seen.get(user.id)?.values() ?? [])].map(({ entry }) => ({ ...entry, stale: true }));
    }
    const shown = this.stale ? entries.map(entry => ({ ...entry, stale: true })) : entries;
    this.remember(user, shown);
    return shown;
  }

  /** The Work Item session as the viewer last saw it, for their read and archive flags. */
  remembered(user: User, publicId: string): WorkItemRecord | undefined { return this.seen.get(user.id)?.get(publicId)?.entry; }

  /** The id of the person who handed a Work Item off, as Ploeg's admission event names them, when the projection saw that event. */
  admitter(workItemId: string): string | undefined { return this.admitters.get(workItemId) ?? this.details.get(workItemId)?.item.waitingForClient?.handedBy ?? undefined; }

  /** The detail of a Work Item as Ploeg last answered it to anyone, without asking Ploeg again. */
  kept(workItemId: string): PloegDetail | undefined { return this.details.get(workItemId); }

  /** One Work Item session the viewer may open, with the detail its chat is built from. Undefined when Ploeg's team authorization hides it or an Operator Execution owns it. */
  async session(user: User, workItemId: string): Promise<{ entry: WorkItemRecord; detail: PloegDetail } | undefined> {
    if (!this.available) return undefined;
    this.watch();
    let detail: PloegDetail;
    try { detail = await this.ploeg.detail(user, workItemId); }
    catch (error) {
      if (!(error instanceof PloegError)) throw error;
      if ([400, 403, 404].includes(error.status)) return undefined;
      this.markStale();
      const known = this.remembered(user, workItemSessionId(workItemId));
      const kept = this.details.get(workItemId);
      if (known && kept) return { entry: { ...known, stale: true }, detail: kept };
      throw error;
    }
    if (sessionDriven(detail.item)) return undefined;
    this.keep(workItemId, detail);
    const entry = this.stamped(record(detail.item, detail.runs, this.stale, await this.reviewFacts(detail.item)), detail);
    const seen = this.seen.get(user.id) ?? new Map();
    seen.set(entry.publicId, { entry, fingerprint: fingerprint(entry) });
    this.seen.set(user.id, seen);
    return { entry, detail };
  }

  /** One round of the fleet poller: follow new events from the cursor, re-read each Work Item they touched, and publish what changed. Public so a test can drive it. */
  async tick(): Promise<void> {
    if (this.ticking || !this.available) return;
    this.ticking = true;
    try {
      const viewers = this.host.viewers();
      for (const id of [...this.seen.keys()]) if (!viewers.some(user => user.id === id)) this.seen.delete(id);
      if (!viewers.length) { this.close(); return; }
      let touched: Map<string, string>;
      try { touched = await this.follow(); }
      catch (error) { if (error instanceof PloegError) { this.markStale(); return; } throw error; }
      const recovered = this.stale;
      this.stale = false;
      for (const [workItemId, team] of touched) await this.refresh(workItemId, team, viewers);
      if (recovered || Date.now() - this.reconciledAt >= this.reconcileMs) await this.reconcile(viewers);
    } finally { this.ticking = false; }
  }

  private async seeded(): Promise<void> {
    if (this.cursor !== undefined) return;
    this.seeding ??= this.seed().finally(() => { this.seeding = undefined; });
    await this.seeding;
  }

  private async follow(): Promise<Map<string, string>> {
    await this.seeded();
    const touched = new Map<string, string>();
    for (let page = 0; page < 10; page++) {
      const read = await this.ploeg.followEvents(this.cursor!);
      for (const event of read.events) {
        this.admitted(event);
        touched.delete(event.workItemId);
        touched.set(event.workItemId, event.team);
        this.recent.set(event.workItemId, { team: event.team, at: event.at });
        this.finished.delete(event.workItemId);
      }
      this.cursor = read.lastCursor;
      if (!read.more) break;
    }
    return touched;
  }

  private async seed(): Promise<void> {
    const cutoff = Date.now() - this.windowMs;
    let before: string | undefined;
    for (let page = 0; page < 10; page++) {
      const read = await this.ploeg.latestEvents(before);
      if (page === 0) this.cursor = read.lastCursor;
      for (const event of read.events) {
        this.admitted(event);
        if (!this.recent.has(event.workItemId) && Date.parse(event.at) >= cutoff) this.recent.set(event.workItemId, { team: event.team, at: event.at });
      }
      const oldest = read.events.at(-1);
      if (!read.nextCursor || !oldest || Date.parse(oldest.at) < cutoff) break;
      before = read.nextCursor;
    }
  }

  private async refresh(workItemId: string, team: string, viewers: User[]): Promise<void> {
    const publicId = workItemSessionId(workItemId);
    const allowed = viewers.filter(user => this.allows(user, team));
    for (const user of viewers) if (!allowed.includes(user) && this.seen.get(user.id)?.has(publicId)) this.publishList(user, [], [], [publicId]);
    if (!allowed.length) return;
    let detail: PloegDetail | undefined;
    try { detail = await this.ploeg.detail(allowed[0], workItemId, true); }
    catch (error) { if (!(error instanceof PloegError) || ![403, 404].includes(error.status)) throw error; }
    if (!detail) { for (const user of allowed) if (this.seen.get(user.id)?.has(publicId)) this.publishList(user, [], [], [publicId]); return; }
    const entry = this.stamped(record(detail.item, detail.runs, false, await this.reviewFacts(detail.item)), detail);
    const listed = !sessionDriven(detail.item) && this.inWindow(detail.item);
    const before = this.details.get(workItemId);
    this.keep(workItemId, detail);
    for (const user of allowed) {
      if (!this.allows(user, detail.item.team)) { if (this.seen.get(user.id)?.has(publicId)) this.publishList(user, [], [], [publicId]); continue; }
      const prior = this.seen.get(user.id)?.get(publicId);
      if (!listed) { if (prior) this.publishList(user, [], [], [publicId]); continue; }
      if (!prior) this.publishList(user, [entry], [], []);
      else if (prior.fingerprint !== fingerprint(entry)) this.publishList(user, [], [entry], []);
    }
    if (before && listed) this.host.transcript(entry, spelling => workItemTranscriptActions(before, detail!, spelling));
  }

  private async reconcile(viewers: User[]): Promise<void> {
    this.reconciledAt = Date.now();
    this.ploeg.readRowsAgain();
    for (const user of viewers) {
      let entries: WorkItemRecord[];
      try { entries = await this.collect(user); }
      catch (error) {
        if (error instanceof PloegError && error.status === 403) entries = [];
        else if (error instanceof PloegError) { this.markStale(); return; }
        else throw error;
      }
      const prior = this.seen.get(user.id) ?? new Map();
      const next = new Map(entries.map(entry => [entry.publicId, entry]));
      const added = entries.filter(entry => !prior.has(entry.publicId));
      const changed = entries.filter(entry => prior.has(entry.publicId) && prior.get(entry.publicId)!.fingerprint !== fingerprint(entry));
      const removed = [...prior.keys()].filter(publicId => !next.has(publicId));
      if (added.length || changed.length || removed.length) this.publishList(user, added, changed, removed);
    }
  }

  private markStale(): void {
    if (this.stale) return;
    this.stale = true;
    for (const [userId, seen] of this.seen) {
      const user = this.host.viewers().find(viewer => viewer.id === userId);
      const changed = [...seen.values()].map(({ entry }) => ({ ...entry, stale: true }));
      if (user && changed.length) this.publishList(user, [], changed, []);
    }
  }

  private publishList(user: User, added: WorkItemRecord[], changed: WorkItemRecord[], removed: string[]): void {
    const seen = this.seen.get(user.id) ?? new Map();
    for (const entry of [...added, ...changed]) seen.set(entry.publicId, { entry, fingerprint: fingerprint(entry) });
    for (const publicId of removed) seen.delete(publicId);
    this.seen.set(user.id, seen);
    this.host.listed(user, { added, changed, removed });
  }

  private remember(user: User, entries: WorkItemRecord[]): void {
    this.seen.set(user.id, new Map(entries.map(entry => [entry.publicId, { entry, fingerprint: fingerprint(entry) }])));
  }

  private admitted(event: { action: string; actor: string; workItemId: string }): void {
    const person = admittedBy(event);
    if (!person) return;
    this.admitters.delete(event.workItemId);
    this.admitters.set(event.workItemId, person);
    if (this.admitters.size > 5000) this.admitters.delete(this.admitters.keys().next().value!);
  }

  private keep(workItemId: string, detail: PloegDetail): void {
    for (const event of detail.events) this.admitted(event);
    this.details.delete(workItemId);
    this.details.set(workItemId, detail);
    if (this.details.size > 500) this.details.delete(this.details.keys().next().value!);
  }

  private inWindow(item: PloegItem): boolean {
    return openStates.includes(item.state) || (finishedStates.includes(item.state) && Date.parse(item.updatedAt) >= Date.now() - this.windowMs);
  }

  private async collect(user: User): Promise<WorkItemRecord[]> {
    const teams = await this.ploeg.teams(user);
    await this.seeded();
    const pages = await Promise.all(teams.flatMap(team => openStates.map(state => this.stateItems(user, team.id, state))));
    const open = pages.flat().filter(item => !sessionDriven(item)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || byId(b, a)).slice(0, this.cap);
    const openIds = new Set(open.map(item => item.id));
    const cutoff = Date.now() - this.windowMs;
    const candidates = [...this.recent].filter(([id, seen]) => !openIds.has(id) && this.allows(user, seen.team) && Date.parse(seen.at) >= cutoff).sort(([, a], [, b]) => b.at.localeCompare(a.at)).slice(0, this.cap - open.length).map(([id]) => id);
    const finished = (await Promise.all(candidates.map(id => this.finishedItem(user, id)))).filter((item): item is PloegItem => Boolean(item && finishedStates.includes(item.state) && this.inWindow(item) && !sessionDriven(item))).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || byId(b, a));
    const runs = new Map(await Promise.all(open.filter(item => item.state === 'leased').map(async item => [item.id, (await this.ploeg.detail(user, item.id).catch(() => undefined))?.runs ?? []] as const)));
    const read = (kind: 'ci' | 'approved') => open.filter(item => reviewRead(nowItem(item)) === kind).slice(0, reviewRowsRead);
    const facts = new Map(await Promise.all([...read('ci'), ...read('approved')].map(async item => [item.id, await this.reviewFacts(item)] as const)));
    return [...open, ...finished].slice(0, this.cap).map(item => this.stamped(record(item, runs.get(item.id) ?? [], false, facts.get(item.id))));
  }

  /**
   * The record with the modification time VS Code 1.147's Inbox compares to bring an acknowledged session back: the time
   * last shown while the Work Item's state, reason, pull request and waiting questions stay the same, otherwise Ploeg's
   * update time. A read without the detail leaves the waiting questions as last seen.
   */
  private stamped(entry: WorkItemRecord, detail?: PloegDetail): WorkItemRecord {
    const { item } = entry;
    const facts = JSON.stringify([item.state, entry.activity.reason?.code ?? null, item.pullRequest?.number ?? null]);
    const question = detail ? (workItemQuestions(detail)?.questions.map(asked => asked.id).join(' ') ?? '') : undefined;
    const prior = this.shown.get(item.id);
    const same = prior !== undefined && prior.facts === facts && (question === undefined || prior.question === undefined || prior.question === question);
    const at = same ? prior.at : item.updatedAt;
    this.shown.delete(item.id);
    this.shown.set(item.id, { at, facts, question: question ?? (same ? prior.question : undefined) });
    if (this.shown.size > 5000) this.shown.delete(this.shown.keys().next().value!);
    return { ...entry, modifiedAt: at };
  }

  private async reviewFacts(item: PloegItem): Promise<WorkItemReviewFacts> {
    const row = nowItem(item);
    if (!reviewRead(row)) return {};
    const { ci, pullRequestState } = await this.ploeg.reviewFacts(row);
    return { ...(ci === undefined ? {} : { ci }), ...(pullRequestState === undefined ? {} : { pullRequestState }) };
  }

  private async stateItems(user: User, team: string, state: PloegState): Promise<PloegItem[]> {
    const items: PloegItem[] = [];
    let after = '0';
    while (items.length < this.cap) {
      const page = await this.ploeg.items(user, team, state, after);
      items.push(...page.items);
      if (!page.nextCursor || !page.items.length) break;
      after = page.nextCursor;
    }
    return items;
  }

  private async finishedItem(user: User, workItemId: string): Promise<PloegItem | undefined> {
    const cached = this.finished.get(workItemId);
    if (cached) return this.allows(user, cached.team) ? cached : undefined;
    try {
      const { item } = await this.ploeg.detail(user, workItemId);
      if (finishedStates.includes(item.state)) this.finished.set(workItemId, item);
      return item;
    } catch (error) { if (error instanceof PloegError && [403, 404].includes(error.status)) return undefined; throw error; }
  }
}
