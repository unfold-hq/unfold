import { trackerName, trackerOf } from './tracker-registry.js';
import { ownWorkStage } from './own-work.js';
import { money, plural } from './format.js';

/**
 * The status tones. Accent blue is not a tone: it is reserved for interaction.
 * @typedef {'neutral' | 'live' | 'attention' | 'review' | 'success' | 'danger' | 'severe'} Tone
 */

/**
 * How one state reads everywhere: a label, a tone and an icon name. Status is never colour alone, so every
 * entry has a glyph and a label. `heading` is the group heading form, `live` marks running states (animated
 * dot where motion is allowed) and `description` says what the state means.
 * @typedef {object} StateMeta
 * @property {string} key
 * @property {string} label
 * @property {Tone} tone
 * @property {string} glyph
 * @property {string} [heading]
 * @property {string} [description]
 * @property {boolean} [live]
 */

/** Every tone, in the order the design system lists them. */
export const tones = Object.freeze(['neutral', 'live', 'attention', 'review', 'success', 'danger', 'severe']);

const table = (entries) => Object.freeze(Object.fromEntries(Object.entries(entries).map(([key, [label, tone, glyph, extra = {}]]) => [key, Object.freeze({ key, label, tone, glyph, ...extra })])));

/** Work Item states (`PloegState`). `done` is "Done", never "Merged": it also covers no-change outcomes and rejected proposals. `active` is the newer name of `leased` (system ADR-0036); both read "Running". */
export const workItemStates = table({
  proposed: ['Proposed', 'neutral', 'proposed', { heading: 'Proposed', description: 'An agent proposed this work; nothing runs until a person approves it.' }],
  ingested: ['Received', 'neutral', 'inbox', { description: 'Recorded from the tracker and not queued yet.' }],
  queued: ['Queued', 'neutral', 'circle-dashed', { description: 'Waiting for a worker of its Team.' }],
  leased: ['Running', 'live', 'circle-half', { live: true, description: 'An agent is working on it.' }],
  active: ['Running', 'live', 'circle-half', { live: true, description: 'An agent is working on it.' }],
  awaiting_review: ['Ready for review', 'review', 'pull-request', { heading: 'Ready for your review', description: 'A pull request is open and the agents are done.' }],
  needs_human: ['Needs you', 'attention', 'alert', { heading: 'Needs you', description: 'Ploeg stopped and will not retry by itself.' }],
  stale: ['Stopped retrying', 'severe', 'clock', { description: 'Ploeg gave up after repeated agent or infrastructure failures.' }],
  withdrawn: ['Withdrawn', 'neutral', 'circle-slash', { description: 'A person took the mandate back.' }],
  done: ['Done', 'success', 'check-circle', { description: 'Finished: merged, no change needed, follow-up created, or a rejected proposal.' }],
  rejected: ['Rejected', 'neutral', 'circle-slash', { description: 'A person rejected the proposal, so it never ran. Ploeg keeps it as Done.', derived: true }],
  own_work: ['With a person', 'live', 'user', { description: 'A person does this themselves; no agent works on it.', derived: true }],
  reverted: ['Reverted', 'neutral', 'undo', { description: 'The pull request was merged and later taken out again. Ploeg keeps it as Done.', derived: true }],
});

/**
 * The state key a Work Item is shown with: its Ploeg state, except that a Done proposal a person rejected reads
 * `rejected` (neutral), never a green Done, because it never ran. Rejection shows as the latest
 * `work_item.rejected` event when `events` are known, or, in a list without events, as a Done Ploeg proposal that
 * never opened a Shift or used an attempt. Merged work that a later pull request took out reads `reverted`, when
 * `events` are known. The data keeps the state `done`. Work a person does themselves reads `own_work` while Ploeg
 * keeps it `needs_human`, unless a review sent the reader's own work back: that needs them.
 * @param {{ state?: string, provider?: string, latestShift?: object|null, attempts?: number, ownWork?: import('./own-work.js').OwnWork | null }} item
 * @param {{ action: string, id?: string }[]} [events]
 * @returns {string}
 */
export function displayState(item, events) {
  if (item?.state === 'needs_human' && ownWorkStage(item) && !(ownWorkStage(item) === 'turn' && item.ownWork.mine)) return 'own_work';
  if (item?.state !== 'done') return item?.state ?? '';
  if (Array.isArray(events) && events.length) {
    const newest = [...events].sort((a, b) => { try { const x = BigInt(a.id), y = BigInt(b.id); return x < y ? 1 : x > y ? -1 : 0; } catch { return 0; } }).find(entry => /^(work_item\.(done|rejected|approved)|pull_request\.reverted)$/.test(entry.action));
    if (newest) return { 'work_item.rejected': 'rejected', 'pull_request.reverted': 'reverted' }[newest.action] ?? 'done';
  }
  return item.provider === 'ploeg' && !item.latestShift && !(item.attempts > 0) ? 'rejected' : 'done';
}

/** What a Run may do in the repository: one that writes changes it, one that reads only looks. */
export const accessWords = Object.freeze({ writes: 'writer', reads: 'reader' });

/**
 * How sure a money figure is (system ADR-0036). Ploeg owns the values; these are the words a screen shows next to
 * an amount: still moving, settled once but still correctable, final, or not known.
 */
export const costStatusWords = Object.freeze({ observed: 'so far', provisional: 'not final yet', settled: 'final', unknown: 'not known yet' });

/** The screen word for a cost status; a status Unfold does not know reads as not known yet. */
export function costStatusWord(status) { return Object.hasOwn(costStatusWords, status) ? costStatusWords[status] : costStatusWords.unknown; }

/** Run states. */
export const runStates = table({
  pending: ['Pending', 'neutral', 'clock', { description: 'The Round opened; waiting for a worker of this Role.' }],
  running: ['Running', 'live', 'activity', { live: true, description: 'A worker claimed the Run.' }],
  stopped: ['Stopped', 'severe', 'zap', { description: 'Ploeg still lists this Run as running, but its Work Item or the session that drives it has stopped.' }],
  finished: ['Finished', 'neutral', 'check', { description: 'The Run reported an outcome.' }],
});

/** Run outcomes (`work.Outcome`). `short` is the label inside a Round ladder cell or a Run row, where space is tight. */
export const runOutcomes = table({
  pr_opened: ['Opened a pull request', 'success', 'pull-request', { short: 'PR opened' }],
  pr_updated: ['Updated the pull request', 'success', 'pull-request', { short: 'PR updated' }],
  no_change_needed: ['No change needed', 'neutral', 'check', { short: 'No change' }],
  follow_up_created: ['Created follow-up work', 'neutral', 'plus', { short: 'Follow-up created' }],
  issue_updated: ['Updated the tracker item', 'neutral', 'tag', { short: 'Tracker updated' }],
  stuck: ['Stuck', 'attention', 'alert', { short: 'Stuck' }],
  yielded: ['Stopped by a person', 'attention', 'pause-circle', { short: 'Taken over' }],
  failed: ['Failed', 'danger', 'x-circle', { short: 'Failed' }],
});

/**
 * Agent review verdicts. An agent verdict is never a human review. `none` is a reading Run without an opinion.
 * `short` is the label inside a reviewer's own cell or row, where the Role already says it is an agent. The `task_`
 * verdicts are about the task itself, from a Run that read it before anything was built.
 */
export const verdicts = table({
  approve: ['Agent review: approve', 'success', 'check-circle', { short: 'Agent approved' }],
  request_changes: ['Agent review: changes requested', 'attention', 'alert', { short: 'Agent asked for changes' }],
  inconclusive: ['Agent review: inconclusive', 'neutral', 'circle', { short: 'Inconclusive' }],
  none: ['No agent verdict', 'neutral', 'circle', { short: 'No verdict' }],
  task_approve: ['Read the task before anything was built: nothing in the way', 'neutral', 'check-circle', { short: 'Task is clear' }],
  task_request_changes: ['Read the task before anything was built: points for the builder', 'neutral', 'check-circle', { short: 'Points for the builder' }],
});

/**
 * Run failure reasons (`work.FailureReason`). `owner` and `action` say who to call and what to do; `cause` names what
 * failed in a few words, `retries` marks the failures Ploeg retries by itself while the Work Item is still live, and
 * `next` is the step for a person once it has stopped retrying. `infra` failures do not use up agent attempts.
 */
export const failureReasons = table({
  infra_node: ['Infrastructure stopped the Run', 'severe', 'zap', { infra: true, owner: 'the cluster', action: 'It retries automatically. If it keeps happening, read what the Run reported: it names the machine, the image or the forge.', cause: 'Infrastructure, not the agent', retries: true, next: 'If it keeps happening, read what the Run reported: it names the machine, the image or the forge.' }],
  infra_llm: ['The model gateway failed', 'severe', 'zap', { infra: true, owner: 'the model gateway', action: 'Check the gateway keys, quotas and provider status.', cause: 'The model gateway, not the agent', retries: true, next: 'Check the gateway keys, quotas and provider status.' }],
  agent_error: ['The agent exited with an error', 'danger', 'x-circle', { infra: false, owner: 'the agent configuration', action: 'Read the log tail in the Run’s stuck reason.', cause: 'The agent exited with an error', retries: false, next: 'Read the last lines it printed, then fix the brief or the agent setup, or pick another model.' }],
  budget: ['The agent reached its token ceiling', 'danger', 'coins', { infra: false, owner: 'the ticket size or the Role’s cap', action: 'Split the ticket or raise the Role’s cap.', cause: 'The ticket is too big for the Role’s token ceiling', retries: false, next: 'Split the ticket or raise the Role’s cap.' }],
  lease_lost: ['The worker stopped responding', 'severe', 'zap', { infra: true, owner: 'the cluster', action: 'It retries automatically.', cause: 'Infrastructure, not the agent', retries: true, next: 'If it keeps happening, check the nodes and the network.' }],
  timeout: ['The Run timed out', 'danger', 'clock', { infra: false, owner: 'the harness configuration', action: 'Split the ticket or raise the timeout.', cause: 'The harness time limit', retries: false, next: 'Split the ticket or raise the timeout.' }],
  credential_leak: ['The Run leaked a credential', 'danger', 'shield', { infra: false, owner: 'whoever holds the credential', action: 'Rotate the credential, then read the commits the Run pushed before you try again.', cause: 'One of the Run’s credentials appeared in a forge request or a pushed commit', retries: false, next: 'Rotate the credential. The pushed commits stay on the branch: read them before you try again.' }],
  shared_budget_spent: ['A shared model budget is spent', 'danger', 'coins', { infra: false, owner: 'whoever manages the LiteLLM budgets', action: 'Raise or reset the spent budget in LiteLLM, then restart the Work Item.', cause: 'A LiteLLM budget wider than the Run’s own key, such as the Team’s, is spent', retries: false, next: 'Raise or reset the spent budget in LiteLLM, then restart the Work Item.' }],
  idle: ['The agent went silent', 'danger', 'clock', { infra: false, owner: 'the agent harness', action: 'Read the log tail to see where it stopped.', cause: 'The harness printed nothing and made no model call for its idle timeout', retries: false, next: 'Read its log tail. A hung command or an unanswered prompt is the usual cause. Raising the idle timeout only delays the stop.' }],
});

const stoppedResponding = Object.freeze({ ...failureReasons.agent_error, label: 'The agent stopped responding', glyph: 'clock', owner: 'the agent harness', action: 'Read the last lines it printed to see where it stopped.', cause: 'The agent stopped responding', next: 'Its reason names the watchdog that stopped it. A hung command or a long silent model call is the usual cause.', outputLabel: 'Last lines it printed' });
const killedAgent = Object.freeze({ ...failureReasons.agent_error, label: 'The system killed the agent', glyph: 'zap', owner: 'whoever runs Ploeg', action: 'Give the harness container more memory, then retry.', cause: 'The agent most likely needed more memory than its container may use', next: 'Give the harness container more memory: executor.workerResources in Ploeg’s chart, or workerResources of one Role.', outputLabel: 'Last lines it printed', outputAfter: '\n\n', retryCaution: 'Trying again is likely to end the same way until the agent may use more memory.' });
const killedSummary = /^(?:\S+ run|acp agent) was killed before\b/;
const watchdogSummary = /^acp (?:agent stopped responding|idle watchdog stopped the agent|prompt wall stopped the agent)\b/;
const stderrPart = /(?:^| \| )stderr: /;
const forgeFault = (label, owner, cause, check) => Object.freeze({ ...failureReasons.infra_node, label, owner, cause, action: `It retries automatically. If it keeps happening, ${check}`, next: `If it keeps happening, ${check}`, remedy: `${check[0].toUpperCase()}${check.slice(1)}` });
const forgeSilent = forgeFault('The forge did not answer', 'the forge', 'The forge did not answer', 'check that the forge is up and that the cluster can reach it.');
const forgeClosed = forgeFault('Ploeg could not get into the forge', 'whoever manages Ploeg’s forge account', 'No access to the forge', 'check that the forge is up and still accepts the password, token or App Ploeg uses there. Ploeg’s log holds the forge’s answer.');
const mendConnection = 'Connect it again under Settings, Connections. This work then goes on by itself.';
const forgeDisconnected = Object.freeze({ ...forgeClosed, label: 'The account agents use on the forge no longer works', owner: 'an administrator', cause: 'The account agents use on the forge no longer works', action: mendConnection, next: mendConnection, remedy: mendConnection });
const forgeUntrusted = forgeFault('Ploeg does not trust the forge’s certificate', 'the forge', 'The forge’s certificate', 'check the forge’s certificate: it expired, names another host, or comes from an authority Ploeg does not know. What the Run reported says which.');
const forgeUnread = Object.freeze({ ...failureReasons.infra_node, label: 'Ploeg could not read the forge after the Run', owner: 'the forge', action: 'Check that the forge is up and that the cluster can reach it at the address Ploeg uses.', cause: 'The forge did not answer, so nobody knows whether the Run delivered', retries: false, next: 'Check that the forge is up and that the cluster can reach it at the address Ploeg uses. Then look there for a pull request of this Run.', retryCaution: 'A new attempt ends the same way until Ploeg can read the forge.' });
const forgeUnreadSummary = /^Ploeg could not confirm what the writer delivered$/;
const forgeSilentSummary = /^could not clone the repository, because the forge did not answer\b/;
const forgeClosedSummary = /^could not (?:(?:mint|record) a (?:push|read) credential|check target readiness)\b/;
const forgeDisconnectedSummary = /^could not check target readiness: the connection \S+ no longer gets into\b/;
const certificateWords = /\bfailed to verify certificate\b|\bSSL certificate problem\b/;
const modelFault = (label, owner, next) => Object.freeze({ ...failureReasons.infra_llm, label, owner, cause: label, action: `It retries automatically. ${next}`, next, remedy: next });
const waitsForPerson = fault => Object.freeze({ ...fault, waitsForPerson: true });
const modelFaults = Object.entries({
  'the model provider refused the gateway’s credential': waitsForPerson(modelFault('The model provider refused the model gateway’s key', 'the model gateway', 'Put a working key of the provider in the model gateway. The old one was revoked, expired or lost its access.')),
  'the model provider’s quota or credit is used up': waitsForPerson(modelFault('The credit or quota at the model provider is used up', 'the model provider', 'Add credit or raise the limit at the model provider.')),
  'the model gateway or provider is rate limiting': modelFault('The model provider allows no more calls right now', 'the model provider', 'If it keeps happening, ask the provider for a higher limit or let fewer agents work at once.'),
  'the model provider is unavailable': modelFault('The model provider has an outage', 'the model provider', 'If it keeps happening, look at the provider’s status page.'),
  'the model gateway timed out': modelFault('The model gave no answer in time', 'the model provider', 'If it keeps happening, look at the provider’s status page and at the gateway’s time limit.'),
  'the model gateway could not be reached': modelFault('Agents cannot reach the model gateway', 'the model gateway', 'If it keeps happening, check that the gateway runs and that the cluster reaches it.'),
  'the model gateway broke off its answer': modelFault('The model gateway broke off its answer', 'the model gateway', 'If it keeps happening, check whether the gateway restarts or cuts long answers.'),
});
const plainQuotes = text => String(text ?? '').replaceAll('’', "'");
const modelFaultOf = summary => modelFaults.find(([words]) => plainQuotes(summary).endsWith(`: ${plainQuotes(words)}`))?.[1];
const modelGone = Object.freeze({ ...failureReasons.agent_error, label: 'The model is not available any more', owner: 'whoever manages the model gateway', action: 'Check that the gateway still offers the Team’s model.', cause: 'The model gateway does not offer the model of this Run', next: 'Check in the model gateway that it still offers the Team’s model, and in Ploeg’s settings that the Team uses one it offers.', retryCaution: 'A new attempt ends the same way until the gateway offers the model or the Team uses another one.' });
const modelGoneSummary = /: the model is not available to the Run's key$/;
const harnessOutput = 'What the agent printed';
const keyBudgetWords = /Budget has been exceeded!?\s*Key=|ExceededBudget:\s*Key\b|last model call failed: (?:a LiteLLM|the Run's own model) budget is spent$/;
const sharedBudgetWords = /Budget has been exceeded!?\s*(?:Team|TeamMember|User|End User|Organization|Project|Tag|Model access group)=|ExceededBudget:\s*(?:Team|User|End User|Organization|Project|Tag)=/i;
const spentBudgetSummary = /: (the LiteLLM [a-z ]+ budget(?: for \S+)? is spent)$/;
const spentAmounts = /(?:Current cost|Spend)[:=]\s*(\d+(?:\.\d+)?)[\s\S]*?(?:Max budget|Budget)[:=]\s*(\d+(?:\.\d+)?)/;

function allowanceReason(text) {
  const match = spentAmounts.exec(text);
  const spent = match ? `It spent ${money(Number(match[1]))} of the ${money(Number(match[2]))} Ploeg authorized for it` : 'It spent the model allowance Ploeg authorized for it';
  return `${spent}, so the model gateway refused its next call and the agent stopped.`;
}

const raiseSharedBudget = 'Raise or reset that budget in LiteLLM, then start the stopped Work Items again on Now.';
const sharedBudgetOf = summary => {
  const named = spentBudgetSummary.exec(summary || '')?.[1];
  return Object.freeze({ ...failureReasons.shared_budget_spent, ...(named ? { label: `${named[0].toUpperCase()}${named.slice(1)}`, cause: named } : {}), remedy: raiseSharedBudget });
};
const allowanceSpent = Object.freeze({ ...failureReasons.budget, label: 'The Run spent its model allowance', tone: 'attention', owner: 'the ticket size or the Role’s per-Run allowance', action: 'Split the ticket or raise the Role’s per-Run allowance, then retry.', cause: 'The Run used up the model allowance Ploeg authorized for it', next: 'Split the ticket or raise the Role’s per-Run allowance, then retry the Work Item.', outputLabel: harnessOutput, foldOutput: true, explain: allowanceReason });
const sharedSpent = Object.freeze({ ...failureReasons.shared_budget_spent, outputLabel: harnessOutput, foldOutput: true, explain: () => 'The model gateway refused the agent’s next call because a shared LiteLLM budget is spent, so the agent stopped.' });

/**
 * The failure meta of a Run, or null when it did not fail. A Run whose summary says an ACP watchdog stopped it reads
 * as an agent that stopped responding, and one whose summary says the system killed it as a killed agent. An `infra_node` Run whose summary names the forge reads as the forge's fault, not
 * the machine's, and an `infra_llm` Run reads as what its summary says of the model provider. A Run stopped by a spent shared budget names that budget when its summary does. So does a Run after which Ploeg could not read the forge, also from a Ploeg that gave it no failure reason. An `agent_error` or `budget` Run whose stuck reason carries LiteLLM's spent-budget
 * answer reads as a Run that spent its own allowance (its key's budget) or as a spent shared budget, with `foldOutput`
 * set so the raw harness output stays folded. Every other Run reads as its `failureReason`, whose key it keeps.
 * @param {{ failureReason?: string | null, summary?: string | null }} run
 * @returns {object | null}
 */
export function runFailure(run) {
  if (forgeUnreadSummary.test(run?.summary || '')) return forgeUnread;
  if (!run?.failureReason) return null;
  if (run.failureReason === 'agent_error' && watchdogSummary.test(run.summary || '')) return stoppedResponding;
  if (run.failureReason === 'agent_error' && killedSummary.test(run.summary || '')) return killedAgent;
  if (run.failureReason === 'infra_node' && (forgeSilentSummary.test(run.summary || '') || forgeClosedSummary.test(run.summary || '')) && certificateWords.test(run.summary || '')) return forgeUntrusted;
  if (run.failureReason === 'infra_node' && forgeSilentSummary.test(run.summary || '')) return forgeSilent;
  if (run.failureReason === 'infra_node' && forgeDisconnectedSummary.test(run.summary || '')) return forgeDisconnected;
  if (run.failureReason === 'infra_node' && forgeClosedSummary.test(run.summary || '')) return forgeClosed;
  if (run.failureReason === 'infra_llm') return modelFaultOf(run.summary) ?? failureReasons.infra_llm;
  if (run.failureReason === 'shared_budget_spent') return sharedBudgetOf(run.summary);
  if (run.failureReason === 'agent_error' && modelGoneSummary.test(run.summary || '')) return modelGone;
  if (run.failureReason === 'agent_error' || run.failureReason === 'budget') {
    const text = `${run.stuckReason || ''} ${run.summary || ''}`;
    if (keyBudgetWords.test(text)) return allowanceSpent;
    if (sharedBudgetWords.test(text)) return sharedSpent;
  }
  return failureReason(run.failureReason);
}

/**
 * A failed Run's stuck reason split for display. A spent-budget failure gives a plain `reason` sentence and the whole
 * stuck reason as `output`. When its failure meta labels the agent's output, `output` is the stderr tail and `reason`
 * the rest; otherwise `reason` is the whole stuck reason and `output` is empty.
 * @param {{ failureReason?: string | null, summary?: string | null, stuckReason?: string | null }} run
 * @returns {{ reason: string, output: string, outputLabel: string }}
 */
export function runFailureText(run) {
  const text = run?.stuckReason || '';
  const meta = runFailure(run);
  if (meta?.explain) return { reason: meta.explain(text), output: text, outputLabel: meta.outputLabel };
  const label = meta?.outputLabel || '';
  if (meta?.outputAfter) {
    const [reason, ...output] = text.split(meta.outputAfter);
    return { reason, output: output.join(meta.outputAfter), outputLabel: label };
  }
  const match = label ? stderrPart.exec(text) : null;
  if (!label) return { reason: text, output: '', outputLabel: '' };
  if (!match) return { reason: text, output: '', outputLabel: label };
  return { reason: text.slice(0, match.index), output: text.slice(match.index + match[0].length), outputLabel: label };
}

/**
 * One plain sentence about a failed Run: its cause, whether Ploeg still retries it (only while `live`, that is while
 * the Work Item is not stopped), and the next step. Takes a failure reason or a meta from `runFailure`. Returns ''
 * when the Run did not fail.
 * @param {string | object | null | undefined} key
 * @param {{ live?: boolean }} [options]
 * @returns {string}
 */
export function failureNote(key, { live = true } = {}) {
  const meta = key && typeof key === 'object' ? key : failureReason(key);
  if (!meta) return '';
  const cause = meta.cause || meta.label;
  return [`Cause: ${cause[0].toLowerCase()}${cause.slice(1)}.`, meta.retries && live ? 'Ploeg retries it automatically.' : '', meta.next || ''].filter(Boolean).join(' ');
}

/** Checkpoint phases a Run writes while it works (`checkpoints[].phase`). The demo writes `review`. */
export const checkpointPhases = table({
  branch_created: ['Created the branch', 'neutral', 'branch'],
  progress: ['Reported progress', 'live', 'activity'],
  pr_opened: ['Opened a pull request', 'success', 'pull-request'],
  pr_updated: ['Updated the pull request', 'success', 'pull-request'],
  reviewed: ['Reviewed the change', 'review', 'eye'],
  review: ['Reviewed the change', 'review', 'eye'],
});

const workspacePhases = Object.freeze({
  preparing: 'Preparing the workspace',
  scheduling: 'Finding a machine',
  capacity: 'Waiting for a free machine',
  creating: 'Downloading the workspace image',
  image_unavailable: 'Workspace image unavailable',
  container_error: 'Workspace container cannot start',
  cloning: 'Cloning the repository',
  starting: 'Starting OpenCode',
  connecting: 'Connecting to the workspace',
  reconnecting: 'Reconnecting to the workspace after a restart',
});
const workspaceProblems = new Set(['capacity', 'image_unavailable', 'container_error']);

/** Short label for a workspace start-up phase (`workspace.waiting` events, Status page waits). */
export function workspacePhaseLabel(phase) { return workspacePhases[phase] ?? workspacePhases.preparing; }

/** Whether a workspace start-up phase is a wait that does not resolve by itself. */
export function workspacePhaseProblem(phase) { return workspaceProblems.has(phase); }

const executionStates = Object.freeze({
  admitted: 'Ploeg admitted this execution',
  running: 'Ploeg marked this execution running',
  waiting_input: 'Ploeg is holding this execution for your answer',
  pause_requested: 'Ploeg is pausing this execution',
  paused: 'Ploeg paused this execution',
  cancel_requested: 'Ploeg is cancelling this execution',
  cancelled: 'Ploeg cancelled this execution',
  completed: 'Ploeg recorded this execution as completed',
  failed: 'Ploeg recorded this execution as failed',
  interrupted: 'Ploeg recorded this execution as interrupted',
});

/** One line for an `execution.authority` event: the Ploeg execution state, and who supervises it. */
export function executionStateText(binding) {
  const text = executionStates[binding?.state] ?? 'Ploeg updated this execution';
  return binding?.supervision === 'background' ? `${text} · runs in the background` : text;
}

/** Unfold session statuses, plus `accepted` and `rejected` for a completed session whose review was recorded. */
export const sessionStatuses = table({
  queued: ['Ready to start', 'neutral', 'circle'],
  running: ['Working', 'live', 'activity', { live: true }],
  exporting: ['Preparing review', 'live', 'activity', { live: true }],
  waiting_input: ['Needs your input', 'attention', 'alert'],
  paused: ['Paused', 'neutral', 'pause-circle'],
  interrupted: ['Interrupted', 'severe', 'zap'],
  completed: ['Ready for your review', 'review', 'eye'],
  accepted: ['Accepted', 'success', 'check-circle'],
  rejected: ['Rejected', 'neutral', 'x'],
  failed: ['Failed', 'danger', 'x-circle'],
  cancelled: ['Cancelled', 'neutral', 'stop'],
});

/** Run card states (Ploeg's card `state`). "Merged" here names a merged pull request, which a card state is about; a Work Item stays "Done". */
export const cardStates = table({
  drafting: ['Drafting', 'neutral', 'circle-dashed', { description: 'No pull request yet.' }],
  in_review: ['In review', 'review', 'pull-request', { description: 'A pull request is open.' }],
  merged: ['Merged', 'success', 'check-circle', { description: 'The latest pull request was merged.' }],
  closed: ['Closed unmerged', 'neutral', 'x-circle', { description: 'The latest pull request was closed without a merge, and the Work Item is not done.' }],
  withdrawn: ['Withdrawn', 'neutral', 'circle-slash', { description: 'A person took the mandate back.' }],
});

/** Pull request states on a Run card's plays. */
export const playStates = table({
  open: ['Open', 'review', 'pull-request'],
  merged: ['Merged', 'success', 'check-circle'],
  closed: ['Closed unmerged', 'neutral', 'x-circle'],
});

/** Combined commit status at a pull request's head, and the state of each check. */
export const ciStates = table({
  success: ['CI passed', 'success', 'check-circle', { short: 'Passed' }],
  failure: ['CI failed', 'danger', 'x-circle', { short: 'Failed' }],
  error: ['CI errored', 'danger', 'alert', { short: 'Error' }],
  pending: ['CI running', 'live', 'clock', { short: 'Pending' }],
});

/** A person's review on the forge. Never an agent verdict: those are `verdicts`. */
export const humanReviews = table({
  approved: ['Approved', 'success', 'check-circle'],
  changes_requested: ['Changes requested', 'attention', 'alert'],
  commented: ['Commented', 'neutral', 'circle'],
});

const kinds = { workItem: workItemStates, run: runStates, outcome: runOutcomes, verdict: verdicts, failure: failureReasons, session: sessionStatuses, checkpoint: checkpointPhases, card: cardStates, play: playStates, ci: ciStates, review: humanReviews };
const lookupOrder = ['workItem', 'run', 'outcome', 'verdict', 'session'];
const humanize = key => { const words = String(key ?? '').replaceAll('_', ' ').trim(); return words ? words[0].toUpperCase() + words.slice(1) : 'Unknown'; };

/**
 * Returns the meta for `key`. Prefix the key with its kind to disambiguate (`'session:queued'`, `'run:running'`,
 * `'outcome:failed'`, `'verdict:approve'`, `'failure:infra_node'`); without a prefix, Work Item states win, then
 * Run states, outcomes, verdicts and session statuses. An unknown key gets a humanized neutral label.
 * @param {string} key
 * @returns {StateMeta}
 */
export function stateMeta(key) {
  const text = String(key ?? '');
  const colon = text.indexOf(':');
  const kind = colon > 0 ? text.slice(0, colon) : '';
  const name = colon > 0 ? text.slice(colon + 1) : text;
  if (Object.hasOwn(kinds, kind)) return Object.hasOwn(kinds[kind], name) ? kinds[kind][name] : Object.freeze({ key: name, label: humanize(name), tone: 'neutral', glyph: 'circle' });
  for (const each of lookupOrder) if (Object.hasOwn(kinds[each], text)) return kinds[each][text];
  return Object.freeze({ key: text, label: humanize(text), tone: 'neutral', glyph: 'circle' });
}

/** The meta of a Work Item state. */
export function workItemState(key) { return stateMeta(`workItem:${key}`); }
/** The meta of a Run state. */
export function runState(key) { return stateMeta(`run:${key}`); }
/** The meta of a Run outcome, or null when the Run reported none. */
export function runOutcome(key) { return key ? stateMeta(`outcome:${key}`) : null; }
const readerOutcomes = table({
  findings: ['Reported findings', 'neutral', 'eye', { short: 'Findings' }],
  read: ['Finished reading', 'neutral', 'check', { short: 'Finished reading' }],
});
const askedOutcome = table({ asked: ['Asked a person a question', 'attention', 'help-circle', { short: 'Asked a question' }] }).asked;
/**
 * The outcome meta of one Run, or null when it reported none. Ploeg records `no_change_needed` for every reading Run
 * that ended well, because a reading Run never changes anything. "No change needed" would read as its opinion about the
 * task, so such a Run reads as what it did. Ploeg records it too for a Run that stopped to ask a person
 * (`askedPerson`), which is no opinion about the task either.
 */
export function outcomeOf(run) {
  if (run?.askedPerson && run.outcome === 'no_change_needed') return askedOutcome;
  if (run?.writes !== false || run.outcome !== 'no_change_needed') return runOutcome(run?.outcome);
  return run.findings ? readerOutcomes.findings : readerOutcomes.read;
}
/** The meta of an agent verdict; an empty verdict is "No agent verdict". */
export function verdict(key) { return stateMeta(`verdict:${key || 'none'}`); }
/** The meta of a Run failure reason, or null when the Run did not fail. */
export function failureReason(key) { return key ? stateMeta(`failure:${key}`) : null; }

/** The meta of a Run card state; an unknown state is humanized and neutral. */
export function cardState(key) { return stateMeta(`card:${key}`); }
/** The meta of a pull request state on a Run card. */
export function playState(key) { return stateMeta(`play:${key}`); }
/** The meta of a CI state, or null when no status was captured. */
export function ciState(key) { return key ? stateMeta(`ci:${key}`) : null; }
/** The meta of a person's forge review. */
export function humanReview(key) { return stateMeta(`review:${key}`); }

/** The meta of a checkpoint phase; an unknown phase is humanized. */
export function checkpointPhase(key) { return stateMeta(`checkpoint:${key}`); }

/** The meta of an Unfold session, reading a recorded review on a completed session as Accepted or Rejected. */
export function sessionStatus(session) {
  if (session?.status === 'completed' && session.review) return sessionStatuses[session.review.decision === 'accepted' ? 'accepted' : 'rejected'];
  return stateMeta(`session:${session?.status}`);
}

/**
 * The ids of the Work Items in a `GET /api/ploeg/now` response that Ploeg stopped (`needs_human`), so a Run still
 * marked running on one of them can be told apart from work that moves. Empty when the waiting group failed to load.
 * @returns {Set<string>}
 */
export function stoppedWorkIds(data) {
  if (data?.errors?.waiting || !Array.isArray(data?.waiting)) return new Set();
  return new Set(data.waiting.filter(entry => entry?.state === 'needs_human').map(entry => String(entry.id)));
}

/** Whether a session waits on a person: it needs input, failed without its Work Item being closed, was interrupted, or completed without a recorded review. */
export function sessionNeedsYou(session) {
  if (session?.status === 'failed' && session.workItemClosedAt) return false;
  return ['waiting_input', 'failed', 'interrupted'].includes(session?.status) || (session?.status === 'completed' && !session.review);
}

const event = (label, tone = 'neutral', glyph = 'circle', detail = '') => Object.freeze({ label, tone, glyph, detail });
const words = text => String(text ?? '').replaceAll('_', ' ').trim();
const role = detail => (typeof detail?.role === 'string' && detail.role.trim()) ? detail.role.trim() : 'An agent';
const capital = text => text ? text[0].toUpperCase() + text.slice(1) : text;
const sentence = text => { const value = String(text ?? '').trim(); return value ? value[0].toUpperCase() + value.slice(1) : ''; };
const isAmount = value => typeof value === 'number' && Number.isFinite(value);
const pullRequestNumber = number => Number.isInteger(number) && number > 0 ? `Pull request #${number}` : '';
const epicList = epics => Array.isArray(epics) ? epics.filter(each => typeof each === 'string' && each.trim()).map(each => each.trim()) : null;
const premiseChecks = {
  proceed: ['Checked before starting: ready to go', 'success', 'check'],
  ask: ['Checked before starting: a question for you', 'attention', 'alert'],
  too_big: ['Checked before starting: too big for one go', 'attention', 'alert'],
  skipped: ['The check before starting was skipped', 'neutral', 'circle-dashed'],
};
const fitResults = {
  fits: ['Fits with the other open pull requests', 'success', 'check', 'Ploeg merged them on trial before the review.'],
  fits_after_turn: ['The agent made its work fit with the other open pull requests', 'success', 'check', 'They conflicted when Ploeg merged them on trial, so it changed its own work.'],
  conflicts: ['Conflicts with another open pull request', 'attention', 'alert', 'The review says which one goes in first.'],
  conflicts_after_turn: ['Still conflicts with another open pull request', 'attention', 'alert', 'The agent tried to make its own work fit. The review says which one goes in first.'],
};
const outcomeEvents = { pr_opened: 'Opened a pull request', pr_updated: 'Updated the pull request', no_change_needed: 'Reported no change needed', follow_up_created: 'Created follow-up work', issue_updated: 'Updated the tracker item', stuck: 'Reported that it is stuck', yielded: 'Stopped at a safe point for a person', failed: 'Run failed' };

/**
 * Reads `budget exhausted: pool P, spent S, reserved R` or `budget held by unsettled runs: pool P, spent S, held H`
 * into numbers; `reserved` is R or H, and missing parts are null.
 */
export function parseBudgetReason(text) {
  const read = name => { const match = new RegExp(`${name}\\s+(-?\\d+(?:\\.\\d+)?)`, 'i').exec(String(text ?? '')); return match ? Number(match[1]) : null; };
  return { pool: read('pool'), spent: read('spent'), reserved: read('reserved') ?? read('held') };
}

/** Reads `run stuck: <role> round <n>` into the Role and Round; missing parts are null. */
export function parseStuckReason(text) {
  const match = /^run stuck:(.*?)(?:\s+round\s+(\d+))?\s*$/i.exec(String(text ?? '').trim());
  if (!match) return { role: null, round: null };
  return { role: match[1].trim() || null, round: match[2] ? Number(match[2]) : null };
}

const closeLabels = {
  review_approved: ['An agent reviewer approved', 'success'],
  pull_request_closed: ['The pull request was closed without merging', 'neutral'],
  pull_request_merged: ['A person merged the pull request', 'success'],
  plan_exhausted: ['Every planned Round ran', 'neutral'],
  nothing_changed: ['The writer changed nothing', 'attention'],
  nothing_left_to_repair: ['The pull request needed no more repair', 'success'],
  request_for_changes_withdrawn: ['The person who asked for changes approved after all', 'success'],
  question_for_person: ['An agent asked a person a question', 'attention'],
  taken_over: ['A person took it over', 'attention'],
  review_failed: ['No agent reviewed it: the reviewer kept failing', 'attention'],
  checks_not_passed: ['The checks did not pass', 'attention'],
  ci_not_finished: ['CI was still running when Ploeg stopped waiting', 'attention'],
  ci_not_passed: ['CI failed for a reason the writer cannot fix', 'attention'],
  credential_leak: ['A Run leaked a credential', 'danger'],
  shared_budget_spent: ['A shared model budget is spent', 'danger'],
  fix_round_cap_reached: ['The fix Rounds ran out', 'attention'],
  budget_exhausted_before_fix_round: ['The budget ran out before a fix Round', 'attention'],
  writing_run_failed_repeatedly: ['The writer kept failing', 'danger'],
  writing_run_killed_repeatedly: ['The cluster kept stopping the writer', 'severe'],
  withdrawn_unassigned: ['The task was unassigned from the Team', 'neutral'],
  withdrawn_closed: ['The task was closed in the tracker', 'neutral'],
  withdrawn_by_operator: ['An operator cancelled it', 'neutral'],
  withdrawn_session_ended: ['An operator closed it after its Unfold session ended', 'neutral'],
  already_prepared: ['The repository was already prepared before any Run started', 'neutral'],
  another_version_merged: ['Another version of this task was merged', 'neutral'],
  another_version_chosen: ['Another version of this task was chosen', 'neutral'],
  operator_adopted: ['An Unfold session took it over', 'neutral'],
  operator_completed: ['The Unfold session completed it', 'neutral'],
  operator_cancelled: ['The Unfold session was cancelled', 'neutral'],
  operator_failed: ['The Unfold session failed', 'danger'],
  operator_admission_expired: ['The Unfold session never started', 'neutral'],
};

/**
 * A Shift close reason in a few plain words, for Shift rows and audit lines: `plan_exhausted` reads "Every planned
 * Round ran", the `budget exhausted: …` and `run stuck: <role> round <n>` prefixes read as sentences (a budget stop
 * with more held than spent reads "held, not spent"), an empty
 * reason is an open Shift and anything else is quoted as Ploeg wrote it.
 * @param {string | null | undefined} closeReason
 * @returns {string}
 */
export function closeReasonLabel(closeReason) {
  return closeReasonMeta(closeReason).label;
}

/** The label and tone of a Shift close reason; see closeReasonLabel. */
export function closeReasonMeta(closeReason) {
  const text = String(closeReason ?? '').trim();
  if (!text) return { label: 'Still open', tone: 'neutral' };
  if (Object.hasOwn(closeLabels, text)) return { label: closeLabels[text][0], tone: closeLabels[text][1] };
  const lower = text.toLowerCase();
  if (lower.startsWith('budget held by unsettled runs')) { const { pool } = parseBudgetReason(text); return { label: pool !== null ? `The ${money(pool)} budget is still held, not spent` : 'The budget is still held, not spent', tone: 'attention' }; }
  if (lower.startsWith('budget exhausted')) {
    const { pool, spent, reserved } = parseBudgetReason(text);
    if (isAmount(spent) && isAmount(reserved) && reserved > 0 && reserved >= spent) return { label: pool !== null ? `The ${money(pool)} budget was held, not spent` : 'The budget was held, not spent', tone: 'attention' };
    return { label: pool !== null ? `The ${money(pool)} budget ran out` : 'The budget ran out', tone: 'attention' };
  }
  if (lower.startsWith('run stuck:')) { const { role: who, round } = parseStuckReason(text); return { label: who ? `The ${who} got stuck${round ? ` in Round ${round}` : ''}` : 'An agent got stuck', tone: 'attention' }; }
  if (lower === 'plan removed from configuration') return { label: 'The Team plan was removed', tone: 'attention' };
  return { label: `Ploeg recorded: “${text}”`, tone: 'neutral' };
}

/**
 * Why a withdrawn Work Item was withdrawn, from its Shift close reason or the `work_item.withdrawn` event reason.
 * Returns null for a reason Unfold does not recognise.
 * @param {string | null | undefined} code
 * @returns {string | null}
 */
export function withdrawnReason(code) {
  const text = String(code ?? '').trim();
  return (text.startsWith('withdrawn_') || ['already_prepared', 'another_version_merged', 'another_version_chosen'].includes(text)) && Object.hasOwn(closeLabels, text) ? `${closeLabels[text][0]}.` : null;
}

/**
 * Who acted on a Ploeg audit event, in the one form every page uses: `team:<t>` is an agent ("Agent · <t>"),
 * `ploegd:*` is "Ploeg", `webhook:<tracker>` the tracker, and `operator:<consumer>:<user>` is "You" for `userId`,
 * `personName` when the account is known and "An operator" otherwise. `kind` (agent, system, tracker or person) keeps agents from reading as people.
 * @param {string} actor
 * @param {{ userId?: string, personName?: string }} [options]
 * @returns {{ name: string, kind: 'agent' | 'system' | 'tracker' | 'person', glyph: string, title: string, team: string }}
 */
export function auditActor(actor, { userId, personName } = {}) {
  const text = String(actor ?? '').trim();
  const [kind, ...rest] = text.split(':');
  const tail = rest.join(':');
  if (!text) return { name: 'Ploeg', kind: 'system', glyph: 'layers', title: 'Ploeg', team: '' };
  if (kind === 'team' && tail) return { name: `Agent · ${tail}`, kind: 'agent', glyph: 'bot', title: `An agent of the ${tail} Team`, team: tail };
  if (kind === 'ploegd') return { name: 'Ploeg', kind: 'system', glyph: 'layers', title: `Ploeg${tail ? ` (${words(tail).replaceAll('-', ' ')})` : ''}`, team: '' };
  if (kind === 'webhook' && tail) { const name = trackerName(rest[0]) || (trackerOf(rest[0])?.fixture ? 'Demo tracker' : capital(rest[0])); return { name, kind: 'tracker', glyph: 'tag', title: `${name}, through its webhook`, team: '' }; }
  if (kind === 'operator' && rest.length) {
    const id = rest.length > 1 ? rest.slice(1).join(':') : rest[0];
    const through = rest.length > 1 ? rest[0] : 'Unfold';
    if (userId && id === String(userId)) return { name: 'You', kind: 'person', glyph: 'user', title: `You, through ${through}`, team: '' };
    if (personName) return { name: personName, kind: 'person', glyph: 'user', title: `${personName}, through ${through}`, team: '' };
    return { name: 'An operator', kind: 'person', glyph: 'user', title: `Operator ${id}, through ${through}`, team: '' };
  }
  if (text === 'demo-fixture') return { name: 'Demo', kind: 'system', glyph: 'circle', title: 'Illustrative demo record', team: '' };
  return { name: text, kind: 'system', glyph: 'circle', title: text, team: '' };
}

/** The name of an audit actor; see auditActor. */
export function actorName(actor, options = {}) {
  return auditActor(actor, options).name;
}

/**
 * How a Ploeg audit event reads on every page: a plain label, a tone, a glyph and a `detail` line built from the
 * `detail` fields the operator API keeps (`reason`, `round`, `role`, `writes`, `phase`, `authorizedUsd`,
 * `infraFailures`). Unknown actions are humanized, never dropped.
 * @param {{ action: string, detail?: Record<string, unknown> }} entry
 * @returns {{ label: string, tone: import('./states.js').Tone, glyph: string, detail: string }}
 */
export function auditEvent(entry) {
  const action = String(entry?.action ?? '');
  const detail = entry?.detail && typeof entry.detail === 'object' ? entry.detail : {};
  const reason = typeof detail.reason === 'string' ? detail.reason.trim() : '';
  const round = Number.isInteger(detail.round) && detail.round > 0 ? ` ${detail.round}` : '';
  const access = detail.writes === true ? accessWords.writes : detail.writes === false ? accessWords.reads : '';
  const authorized = isAmount(detail.authorizedUsd) && detail.authorizedUsd > 0 ? `Up to ${money(detail.authorizedUsd)} authorized` : '';
  const failures = isAmount(detail.infraFailures) ? `${plural(detail.infraFailures, 'infrastructure failure')} so far` : '';
  const said = sentence(reason);
  switch (action) {
    case 'work_item.queued': return event(reason ? 'Queued again' : 'Queued', 'neutral', 'circle-dashed', said);
    case 'work_item.refreshed': return event('The tracker task changed', 'neutral', 'refresh', said);
    case 'work_item.task_closed': return event('The tracker task was closed', 'neutral', 'circle-slash', said);
    case 'work_item.proposed': return event('Proposed by an agent', 'neutral', 'proposed', said);
    case 'work_item.approved': return event('Approved', 'success', 'check', said);
    case 'work_item.rejected': return event('Rejected', 'neutral', 'circle-slash', said);
    case 'work_item.withdrawn': return event('Withdrawn', 'neutral', 'circle-slash', withdrawnReason(reason) || said);
    case 'work_item.version_superseded': return event(detail.closed === false ? 'Its pull request could not be closed' : 'Its pull request was closed', detail.closed === false ? 'attention' : 'neutral', 'pull-request', detail.chosen_work_item ? 'Another version of this task was chosen' : 'Another version of this task was merged');
    case 'work_item.version_chosen': return event('Chosen to go on with', 'review', 'check-circle', detail.started_again === true ? 'Its pull request was opened again' : '');
    case 'work_item.leased':
    case 'work_item.active': return event('Running', 'live', 'runs', said);
    case 'work_item.needs_human': return event('Needs you', 'attention', 'alert', /^premise check: /i.test(reason) ? 'Waits for your answer before it starts' : said);
    case 'work_item.awaiting_review': return event('Ready for your review', 'review', 'pull-request', said);
    case 'work_item.done': return event('Done', 'success', 'check-circle', reason === 'pull request merged' ? 'The pull request was merged' : said);
    case 'work_item.stale': return event('Stopped retrying', 'severe', 'clock', said);
    case 'work_item.requeued': return event('Queued for a new attempt', 'neutral', 'refresh', [Number.isInteger(detail.from_round) && detail.from_round > 1 ? `From Round ${detail.from_round}` : '', sentence(detail.note)].filter(Boolean).join(' · '));
    case 'work_item.own_work_started': return event('A person does it themselves', 'live', 'user', said);
    case 'work_item.own_pull_request_bound': return event('Found the person’s own pull request', 'review', 'pull-request', said);
    case 'work_item.own_review_requested': return event('Asked Ploeg to read their own pull request', 'neutral', 'eye', said);
    case 'work_item.own_work_handed_over': return event('Handed their own work to the agents', 'neutral', 'bot', said);
    case 'work_item.route_refused': return event('The task could not be routed to a repository', 'attention', 'alert', said);
    case 'work_item.epics_seen': { const epics = epicList(detail.epics); return event('The task’s epics changed', 'neutral', 'tag', epics === null ? '' : epics.length ? `Now under ${epics.join(', ')}` : 'No longer under an epic'); }
    case 'work_item.dependencies_seen': { const blockers = epicList(detail.waiting_for); return event('The task’s blockers changed', 'neutral', 'clock', blockers === null ? '' : blockers.length ? `Waiting for ${blockers.join(', ')}` : 'No longer waiting for another task'); }
    case 'work_item.prepare_not_needed': return event('Preparing the repository was not needed: it was already ready', 'neutral', 'check', typeof detail.target === 'string' ? detail.target : '');
    case 'work_item.prepare_cancelled': return event(detail.closed === false && pullRequestNumber(detail.pull_request) ? 'Preparing the repository was cancelled; its pull request is still open' : 'Preparing the repository was cancelled', 'neutral', 'circle-slash', [pullRequestNumber(detail.pull_request), sentence(detail.error)].filter(Boolean).join(' · '));
    case 'work_item.premise_checked': { const checked = premiseChecks[detail.verdict] ?? ['Checked the task before starting', 'neutral', 'check']; return event(...checked, detail.verdict === 'ask' ? sentence(detail.question) || said : said); }
    case 'pull_request.conflicted': return event('The pull request has a merge conflict', 'attention', 'alert', pullRequestNumber(detail.number));
    case 'pull_request.mergeable': return event('The merge conflict is resolved', 'success', 'check', pullRequestNumber(detail.number));
    case 'pull_request.fit_tried': return event(...(Object.hasOwn(fitResults, reason) ? fitResults[reason] : ['Merged on trial with the other open pull requests', 'neutral', 'pull-request', said]));
    case 'pull_request.reverted': return event('The merged pull request was reverted', 'attention', 'undo', pullRequestNumber(detail.pr));
    case 'pull_request.closed_for_leak': return event('The pull request was closed after a credential leak', 'severe', 'circle-slash', pullRequestNumber(detail.pull_request));
    case 'pull_request.leak_close_failed': return event('The pull request could not be closed after a credential leak', 'attention', 'alert', [pullRequestNumber(detail.pull_request), sentence(detail.error)].filter(Boolean).join(' · '));
    case 'pull_request_comment.upserted': return event('Comment posted on the pull request', 'neutral', 'send', detail.created === false ? 'Replaced its earlier version' : pullRequestNumber(detail.number));
    case 'pull_request_comment.deleted': return event('Comment removed from the pull request', 'neutral', 'minus', pullRequestNumber(detail.number));
    case 'deploy.recorded': return event(typeof detail.environment === 'string' && detail.environment.trim() ? `Deployed to ${detail.environment.trim()}` : 'Deployed', 'success', 'send', typeof detail.repo === 'string' ? detail.repo : '');
    case 'ask.admitted': return event('Asked a model about this work', 'neutral', 'help-circle', isAmount(detail.budgetUsd) && detail.budgetUsd > 0 ? `Up to ${money(detail.budgetUsd)} from the Ask Allowance` : '');
    case 'ask.finished': return event('Ask finished', 'neutral', 'check', '');
    case 'created_work_item.accepted': return event('Created follow-up work', 'neutral', 'plus', said);
    case 'created_work_item.rejected': return event('Proposed work was refused by policy', 'neutral', 'x', said);
    case 'follow_up.created': return event('Follow-up created from the forge', 'neutral', 'plus', said);
    case 'follow_up.skipped': return event('Follow-up skipped', 'neutral', 'minus', said);
    case 'review.commented': return event('A person commented on the pull request', 'neutral', 'user', 'A comment alone starts no work. The next agent that writes reads it.');
    case 'review.comment_taken_back': return event('A comment on the pull request was taken back', 'neutral', 'minus', 'It was deleted or its thread was resolved, so no agent gets it.');
    case 'review.changes_requested': return event('Changes requested on the pull request', 'attention', 'alert', said);
    case 'review.rework_capped': return event('Request for changes kept for later: this Work Item reached its rework cap', 'attention', 'alert', said);
    case 'review.rework_refused': return event('Request for changes ignored: the reviewer may not send work back', 'neutral', 'x', said);
    case 'round.opened': return event(`Round${round} started`, 'neutral', 'play', said);
    case 'round.reopened': return event(`Round${round} retried after a failed writer`, 'severe', 'refresh', said);
    case 'run.claimed': return event(`${capital(role(detail))} started${round ? ` Round${round}` : ''}${access ? ` as ${access}` : ''}`, 'live', 'play', authorized);
    case 'run.started_on_own_computer': return event(`${capital(role(detail))} goes to ${detail.actsFor ? `the computer of ${detail.actsFor}` : 'a person’s own computer'}`, 'neutral', 'terminal', 'It works there in closed containers, with what it reaches on the cluster.');
    case 'run.moved_to_cluster': return event(`${capital(role(detail))} runs on the cluster instead of a person’s own computer`, 'neutral', 'undo', '');
    case 'run.expired': return event(`${capital(role(detail))} stopped responding`, 'severe', 'zap', said);
    case 'run.shared_forge_token': return event(`${capital(role(detail))} pushes with the token all agents share`, 'attention', 'lock', '');
    case 'run.reselected': return event('Waiting work moved to the agent and model its Team uses now', 'neutral', 'refresh', 'The ones it waited for are no longer set up for this Team.');
    case 'shift.closed': { const meta = closeReasonMeta(reason); return event('Attempt closed', reason ? meta.tone : 'neutral', 'stop', reason ? meta.label : ''); }
    case 'lease.acquired': return event('A worker took the Work Item', 'live', 'play', said);
    case 'lease.expired': return event('Worker stopped responding · Ploeg retries', 'severe', 'zap', failures);
    case 'infra_cap': return event('Infrastructure kept failing; Ploeg stopped', 'severe', 'zap', failures);
    case 'checkpoint.written': return event(detail.phase ? (Object.hasOwn(checkpointPhases, detail.phase) ? checkpointPhases[detail.phase].label : `Checkpoint: ${words(detail.phase)}`) : 'Wrote a checkpoint', 'neutral', Object.hasOwn(checkpointPhases, detail.phase ?? '') ? checkpointPhases[detail.phase].glyph : 'branch', said);
    case 'operator.admitted': return event('An Unfold session took over', 'neutral', 'sessions', said);
    case 'operator.work_item.admitted': return event('Handed to the Team', 'neutral', 'inbox', said);
    case 'operator.admission_expired': return event('The Unfold session never started', 'neutral', 'clock', said);
    case 'operator.attribution_refused': return event('Ploeg refused a change that did not prove who made it', 'attention', 'lock', '');
    case 'operator.note.added': return event('Left a note for the agents', 'neutral', 'send', '');
    case 'operator.note.consumed': return event('A Run was briefed with the note', 'neutral', 'check', '');
    case 'delivery.candidate_admitted': return event('Delivery candidate admitted', 'neutral', 'inbox', said);
    case 'delivery.verification_recorded': return event('Verification recorded', 'neutral', 'check', said);
    case 'delivery.approved': return event('Delivery approved', 'success', 'check-circle', said);
    case 'delivery.publication_published': return event('Published to the forge', 'success', 'pull-request', said);
    case 'delivery.publication_unknown': return event('Publication result unknown', 'attention', 'alert', said);
    case 'llm.reserved': return event('Budget held for a Run', 'neutral', 'coins', authorized);
    case 'llm.minting': return event('Model key requested', 'neutral', 'lock', said);
    case 'llm.issued': return event('Model key issued', 'neutral', 'lock', said);
    case 'llm.observed': return event('Model spend observed', 'neutral', 'coins', said);
    case 'llm.unknown': return event('Spend could not be settled', 'attention', 'alert', said);
    case 'llm.reconciled': return event('Spend settled', 'neutral', 'coins', said);
    case 'llm.blocked': return event('Model key blocked', 'neutral', 'lock', said);
    case 'llm.unissued_blocked': return event('Unused model key blocked', 'neutral', 'lock', said);
    default: break;
  }
  if (action.startsWith('outcome.')) { const key = action.slice(8); const meta = runOutcome(key); return event(outcomeEvents[key] || `Reported ${meta.label.toLowerCase()}`, meta.tone, meta.glyph, said); }
  if (action.startsWith('delivery.publication_')) return event(`Publication ${words(action.slice('delivery.publication_'.length))}`, 'neutral', 'pull-request', said);
  if (action.startsWith('llm.')) return event(`Model key ${words(action.slice(4))}`, 'neutral', 'lock', said);
  if (action.startsWith('delivery.')) return event(`Delivery: ${words(action.slice(9))}`, 'neutral', 'send', said);
  const [head, ...rest] = action.split('.');
  return event(head ? `${capital(words(head))}${rest.length ? `: ${words(rest.join('.'))}` : ''}` : 'Event', 'neutral', 'circle', said);
}

/** Whether Ploeg ended a Run because its work was cancelled: such a Run reports no outcome, only a summary that says so. */
export const cancelledRun = run => !run?.outcome && /^cancelled\b/i.test(String(run?.summary ?? '').trim());

/**
 * What a finished Run that reported no outcome reads as: "Cancelled before it started" when Ploeg closed it before a
 * worker picked it up, "Cancelled while it worked" when its summary starts with `cancelled:`, as it does once a person
 * withdraws the Work Item, otherwise "No outcome reported".
 * @param {{ startedAt?: string | null, summary?: string }} run
 * @returns {StateMeta}
 */
export function unreportedOutcome(run) {
  const withdrawn = cancelledRun(run);
  const cancelled = withdrawn || (!run?.startedAt && run?.state === 'finished');
  return cancelled ? Object.freeze({ key: 'cancelled', label: run.startedAt ? 'Cancelled while it worked' : 'Cancelled before it started', tone: 'neutral', glyph: 'circle-slash' }) : Object.freeze({ key: 'none', label: 'No outcome reported', tone: 'neutral', glyph: 'circle-slash' });
}

/**
 * The detail lines of the Work Item and Run stat tiles, shared by Now and Insights so a tile says the same thing on
 * both pages. `running` and `pending` are Run counts; `leased`, the running Work Items where the tile counts those,
 * tells Runs on stopped work apart: with no Work Item running, a running Run works on nothing.
 */
export const tileDetail = Object.freeze({
  review: () => 'Pull requests to read',
  needsYou: () => 'Stopped until a person acts',
  proposed: () => 'Waiting for approval',
  queued: queued => queued === 0 ? 'Nothing waits to start' : 'Waiting to start',
  running: ({ running, pending, leased }) => {
    const leftover = isAmount(leased) && leased === 0;
    const working = isAmount(running) && running > 0 ? `${plural(running, 'Run')} ${leftover ? 'still marked running on stopped work' : 'working'}` : '';
    const waiting = isAmount(pending) && pending > 0 ? `${pending} waiting to start` : '';
    return [working, waiting].filter(Boolean).join(' · ') || 'Nothing is working';
  },
});
