import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actorName, auditActor, auditEvent, displayState, tileDetail, unreportedOutcome, checkpointPhase, checkpointPhases, failureNote, failureReason, failureReasons, runFailure, runFailureText, runOutcome, runOutcomes, runState, runStates, sessionNeedsYou, sessionStatus, sessionStatuses, stateMeta, tones, verdict, verdicts, workItemState, workItemStates } from '../public/core/states.js';
import { money } from '../public/core/format.js';
import { stateBadge } from '../public/core/ui.js';
import { labels, statusLabel } from '../public/core/lookup.js';
import { icons } from '../public/core/icons.js';

const plannedIcons = ['inbox', 'work', 'proposed', 'runs', 'activity', 'insights', 'tasks', 'sessions', 'settings', 'sun', 'moon', 'monitor', 'search', 'command', 'keyboard', 'bell', 'filter', 'copy', 'refresh', 'more', 'menu', 'chevron-down', 'chevron-up', 'chevron-left', 'alert', 'check-circle', 'x-circle', 'pause-circle', 'pull-request', 'branch', 'user', 'bot', 'coins', 'calendar', 'eye', 'lock', 'zap', 'external', 'arrow-up-right', 'spark', 'list', 'panel', 'hash', 'globe', 'tag'];
const knownIcons = new Set([...Object.keys(icons), ...plannedIcons]);
const tables = { workItemStates, runStates, runOutcomes, verdicts, failureReasons, sessionStatuses, checkpointPhases };

test('every state has a label, a design-system tone and a known glyph, so status is never colour alone', () => {
  for (const [name, table] of Object.entries(tables)) {
    for (const [key, meta] of Object.entries(table)) {
      assert.equal(meta.key, key, `${name}.${key}`);
      assert(meta.label.trim(), `${name}.${key} has no label`);
      assert(tones.includes(meta.tone), `${name}.${key} tone ${meta.tone}`);
      assert(knownIcons.has(meta.glyph), `${name}.${key} glyph ${meta.glyph}`);
    }
  }
  assert.deepEqual(tones, ['neutral', 'live', 'attention', 'review', 'success', 'danger', 'severe']);
});

test('Work Item states use the one vocabulary: Needs you, Ready for review, Done and never Merged', () => {
  assert.deepEqual(Object.keys(workItemStates).filter(key => !workItemStates[key].derived).sort(), ['active', 'awaiting_review', 'done', 'ingested', 'leased', 'needs_human', 'proposed', 'queued', 'stale', 'withdrawn']);
  assert.deepEqual([workItemStates.rejected.label, workItemStates.rejected.tone, workItemStates.rejected.glyph], ['Rejected', 'neutral', 'circle-slash']);
  const read = key => [workItemStates[key].label, workItemStates[key].tone];
  assert.deepEqual(read('proposed'), ['Proposed', 'neutral']);
  assert.deepEqual(read('active'), read('leased'), 'Ploeg\'s newer name for leased reads the same: Running');
  assert.deepEqual(read('ingested'), ['Received', 'neutral']);
  assert.deepEqual(read('queued'), ['Queued', 'neutral']);
  assert.deepEqual(read('leased'), ['Running', 'live']);
  assert.deepEqual(read('awaiting_review'), ['Ready for review', 'review']);
  assert.equal(workItemStates.awaiting_review.heading, 'Ready for your review');
  assert.deepEqual(read('needs_human'), ['Needs you', 'attention']);
  assert.deepEqual(read('stale'), ['Stopped retrying', 'severe']);
  assert.deepEqual(read('withdrawn'), ['Withdrawn', 'neutral']);
  assert.deepEqual(read('done'), ['Done', 'success']);
  assert.equal(workItemStates.leased.live, true);
  assert(!Object.values(tables).some(table => Object.values(table).some(meta => /merged/i.test(meta.label))), 'no state reads Merged');
});

test('Run states, outcomes and agent verdicts read in plain words, and agent review never reads as human review', () => {
  assert.deepEqual(Object.values(runStates).map(meta => meta.label), ['Pending', 'Running', 'Stopped', 'Finished']);
  assert.deepEqual(Object.fromEntries(Object.entries(runOutcomes).map(([key, meta]) => [key, meta.label])), {
    pr_opened: 'Opened a pull request', pr_updated: 'Updated the pull request', no_change_needed: 'No change needed', follow_up_created: 'Created follow-up work', issue_updated: 'Updated the tracker item', stuck: 'Stuck', yielded: 'Stopped by a person', failed: 'Failed',
  });
  assert.equal(verdict('approve').label, 'Agent review: approve');
  assert.equal(verdict('request_changes').label, 'Agent review: changes requested');
  assert.equal(verdict('inconclusive').label, 'Agent review: inconclusive');
  assert.equal(verdict('').label, 'No agent verdict');
  assert.equal(verdict(null).label, 'No agent verdict');
  assert(Object.values(verdicts).every(meta => !/human/i.test(meta.label)));
  assert.equal(runOutcome(''), null);
  assert.equal(runOutcome('pr_opened').tone, 'success');
  assert.equal(runState('running').tone, 'live');
  assert.equal(failureReason(null), null);
  assert.equal(failureReason('infra_node').infra, true);
  assert.equal(failureReason('agent_error').infra, false);
});

test('session statuses keep their labels, with the review decision and failure fixed', () => {
  assert.equal(sessionStatus({ status: 'completed' }).label, 'Ready for your review');
  assert.equal(sessionStatus({ status: 'completed', review: { decision: 'accepted' } }).label, 'Accepted');
  assert.equal(sessionStatus({ status: 'completed', review: { decision: 'rejected' } }).label, 'Rejected');
  assert.equal(sessionStatus({ status: 'failed' }).label, 'Failed');
  assert.equal(sessionStatus({ status: 'failed' }).tone, 'danger');
  assert.equal(sessionStatus({ status: 'waiting_input' }).label, 'Needs your input');
  assert.equal(sessionStatus({ status: 'queued' }).label, 'Ready to start');
  assert.equal(labels.completed, 'Ready for your review');
  assert.equal(labels.failed, 'Failed');
  assert.equal(labels.running, 'Working');
  assert.equal(statusLabel({ status: 'completed', review: { decision: 'accepted' } }), 'Accepted');
  assert.equal(statusLabel({ status: 'failed' }), 'Failed');
  assert.deepEqual(['waiting_input', 'failed', 'interrupted', 'completed', 'running', 'queued', 'paused', 'cancelled'].filter(status => sessionNeedsYou({ status })), ['waiting_input', 'failed', 'interrupted', 'completed']);
  assert.equal(sessionNeedsYou({ status: 'completed', review: { decision: 'accepted' } }), false);
  assert.equal(sessionNeedsYou({ status: 'failed', workItemClosedAt: '2026-10-10T13:20:56Z' }), false, 'a failed session whose Work Item was closed waits on nobody');
});

test('a prefixed key picks its kind, an unprefixed key prefers Work Item states, and an unknown key is humanized', () => {
  assert.equal(stateMeta('queued').label, 'Queued');
  assert.equal(stateMeta('session:queued').label, 'Ready to start');
  assert.equal(stateMeta('running').label, 'Running');
  assert.equal(stateMeta('session:running').label, 'Working');
  assert.equal(stateMeta('failed').label, 'Failed');
  assert.equal(stateMeta('outcome:failed').tone, 'danger');
  assert.equal(stateMeta('verdict:approve').label, 'Agent review: approve');
  assert.equal(stateMeta('failure:timeout').label, 'The Run timed out');
  assert.deepEqual({ ...stateMeta('some_new_state') }, { key: 'some_new_state', label: 'Some new state', tone: 'neutral', glyph: 'circle' });
  assert.equal(stateMeta('session:mystery').label, 'Mystery');
  assert.equal(stateMeta('').label, 'Unknown');
  assert.equal(stateMeta('toString').label, 'ToString');
  assert.equal(stateMeta('workItem:toString').label, 'ToString');
  assert.equal(workItemState('needs_human').label, 'Needs you');
});

test('Work Item state glyphs match the state badge, so a list glyph and its badge never disagree', () => {
  for (const [key, meta] of Object.entries(workItemStates)) {
    const badge = stateBadge(key);
    if (meta.live) assert.match(badge, /live-dot/, key);
    else assert.equal(badge, stateBadge(meta), key);
  }
  assert.equal(workItemStates.queued.glyph, 'circle-dashed');
  assert.equal(workItemStates.leased.glyph, 'circle-half');
  assert.equal(workItemStates.withdrawn.glyph, 'circle-slash');
});

test('verdicts have a short form for a reviewer’s own cell that still never says human', () => {
  assert.deepEqual(Object.values(verdicts).map(meta => meta.short), ['Agent approved', 'Agent asked for changes', 'Inconclusive', 'No verdict', 'Task is clear', 'Points for the builder']);
  assert(Object.values(verdicts).every(meta => !/human/i.test(meta.short)));
});

test('outcomes have a short form that fits one line of a Round ladder cell', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(runOutcomes).map(([key, meta]) => [key, meta.short])), {
    pr_opened: 'PR opened', pr_updated: 'PR updated', no_change_needed: 'No change', follow_up_created: 'Follow-up created', issue_updated: 'Tracker updated', stuck: 'Stuck', yielded: 'Taken over', failed: 'Failed',
  });
  assert(Object.values(runOutcomes).every(meta => meta.short.length <= 17));
});

test('a failure reads as its cause, and only a live Work Item is said to retry', () => {
  assert.equal(failureNote('lease_lost'), 'Cause: infrastructure, not the agent. Ploeg retries it automatically. If it keeps happening, check the nodes and the network.');
  assert.equal(failureNote('lease_lost', { live: false }), 'Cause: infrastructure, not the agent. If it keeps happening, check the nodes and the network.');
  assert.equal(failureNote('agent_error', { live: false }), 'Cause: the agent exited with an error. Read the last lines it printed, then fix the brief or the agent setup, or pick another model.');
  assert.equal(failureNote('timeout'), 'Cause: the harness time limit. Split the ticket or raise the timeout.', 'agent-side failures never promise a retry');
  assert.equal(failureNote('idle'), 'Cause: the harness printed nothing and made no model call for its idle timeout. Read its log tail. A hung command or an unanswered prompt is the usual cause. Raising the idle timeout only delays the stop.', 'silence is not advised as a time limit');
  assert.equal(failureNote(null), '');
  assert.equal(failureReasons.infra_node.action, 'It retries automatically. If it keeps happening, read what the Run reported: it names the machine, the image or the forge.', 'owner and action stay for existing callers');
  assert(Object.values(failureReasons).every(meta => meta.cause && typeof meta.retries === 'boolean' && meta.next));
  assert(Object.values(failureReasons).every(meta => meta.retries === meta.infra), 'only infrastructure failures are retried by Ploeg');
});

test('a Run an ACP watchdog stopped reads as an agent that stopped responding, whichever summary it carries', () => {
  const tail = 'no protocol activity for 10m0s after 29 events | last agent message: still reading | stderr: npm WARN deprecated';
  for (const summary of ['acp idle watchdog stopped the agent: no protocol activity for 10m0s', 'acp prompt wall stopped the agent: the turn ran past 45m0s', 'acp agent stopped responding']) {
    const meta = runFailure({ failureReason: 'agent_error', summary, stuckReason: tail });
    assert.equal(meta.label, 'The agent stopped responding', summary);
    assert.equal(meta.infra, false);
    assert.equal(meta.key, 'agent_error', 'the failure reason stays agent_error');
    assert.equal(failureNote(meta, { live: false }), 'Cause: the agent stopped responding. Its reason names the watchdog that stopped it. A hung command or a long silent model call is the usual cause.');
    assert.doesNotMatch(failureNote(meta), /log tail|exited with an error/);
  }
  assert.deepEqual(runFailureText({ failureReason: 'agent_error', summary: 'acp idle watchdog stopped the agent: no protocol activity for 10m0s', stuckReason: tail }), { reason: 'no protocol activity for 10m0s after 29 events | last agent message: still reading', output: 'npm WARN deprecated', outputLabel: 'Last lines it printed' });
  assert.deepEqual(runFailureText({ failureReason: 'agent_error', summary: 'acp prompt wall stopped the agent: the turn ran past 45m0s', stuckReason: 'prompt ran past 45m0s' }), { reason: 'prompt ran past 45m0s', output: '', outputLabel: 'Last lines it printed' });
});

test('a Run the forge kept from starting names the forge, not the machine', () => {
  const read = summary => runFailure({ failureReason: 'infra_node', summary });
  const silent = read("could not clone the repository, because the forge did not answer: fatal: unable to access 'http://forge.example/acme/shop.git/'");
  assert.equal(silent.label, 'The forge did not answer');
  for (const summary of ['could not mint a push credential', 'could not mint a read credential: HTTP 401', 'could not record a push credential', 'could not check target readiness: could not read acme/shop from forge "forgejo": HTTP 401']) {
    const closed = read(summary);
    assert.equal(closed.label, 'Ploeg could not get into the forge', summary);
    assert.match(failureNote(closed), /Ploeg retries it automatically\. If it keeps happening, check that the forge is up and still accepts the password, token or App/);
    assert.doesNotMatch(failureNote(closed), /node|image/);
  }
  const expired = read('could not check target readiness: could not read acme/shop from forge "forgejo": Get "https://forge.example/api/v1/repos/acme/shop": tls: failed to verify certificate: x509: certificate has expired or is not yet valid');
  assert.equal(expired.label, 'Ploeg does not trust the forge’s certificate');
  assert.match(failureNote(expired), /Ploeg retries it automatically\. If it keeps happening, check the forge’s certificate: it expired/);
  const disconnected = read('could not check target readiness: the connection gitlab-acme no longer gets into acme/shop; reconnect it and this work goes on by itself');
  assert.equal(disconnected.label, 'The account agents use on the forge no longer works');
  assert.match(failureNote(disconnected), /Connect it again under Settings, Connections\. This work then goes on by itself\./);
  assert.deepEqual([silent.key, silent.infra], ['infra_node', true], 'the failure reason stays infra_node');
  assert.equal(read('exec run was terminated mid-run (pod shutdown)'), failureReason('infra_node'));
  assert.equal(runFailure({ failureReason: 'agent_error', summary: 'could not mint a push credential' }), failureReason('agent_error'));
});

test('other agent_error Runs and other failures keep their table wording', () => {
  const crash = { failureReason: 'agent_error', summary: 'acp agent exited before answering the prompt', stuckReason: 'EOF | stderr: panic' };
  assert.equal(runFailure(crash), failureReason('agent_error'));
  assert.deepEqual(runFailureText(crash), { reason: 'EOF | stderr: panic', output: '', outputLabel: '' });
  assert.equal(runFailure({ failureReason: 'lease_lost', summary: 'acp agent stopped responding' }), failureReason('lease_lost'));
  assert.equal(runFailure({ failureReason: null, summary: 'acp idle watchdog stopped the agent: x' }), null);
  assert.equal(runFailure({ failureReason: 'agent_error', summary: 'it said acp idle watchdog stopped the agent' }), failureReason('agent_error'), 'only a summary that starts with the watchdog wording counts');
});

test('a Run the gateway stopped at its own key budget reads as a spent allowance, with the raw output kept', () => {
  const stuckReason = 'last agent message: Error: Conversation run failed: litellm.BadRequestError: Litellm_proxyException - Budget has been exceeded! Key=ploeg-102a5e92369d (sk-...60nw) Current cost: 2.041772616, Max budget: 2.0\nConversation logs are stored at: /mnt/x | stderr: agent.py:579 in prompt';
  for (const failureReason of ['agent_error', 'budget']) {
    const run = { failureReason, summary: 'acp agent exited before answering the prompt', stuckReason };
    const meta = runFailure(run);
    assert.equal(meta.label, 'The Run spent its model allowance');
    assert.equal(meta.key, 'budget');
    assert.equal(meta.foldOutput, true);
    assert.equal(failureNote(meta), 'Cause: the Run used up the model allowance Ploeg authorized for it. Split the ticket or raise the Role’s per-Run allowance, then retry the Work Item.');
    assert.deepEqual(runFailureText(run), { reason: `It spent ${money(2.041772616)} of the ${money(2)} Ploeg authorized for it, so the model gateway refused its next call and the agent stopped.`, output: stuckReason, outputLabel: 'What the agent printed' });
  }
  assert.equal(runFailureText({ failureReason: 'agent_error', stuckReason: 'ExceededBudget: Key over 1d budget' }).reason, 'It spent the model allowance Ploeg authorized for it, so the model gateway refused its next call and the agent stopped.');
});

test('a Run the gateway stopped at a shared budget reads as a spent shared budget', () => {
  const run = { failureReason: 'agent_error', stuckReason: 'litellm.BadRequestError: Budget has been exceeded! Team=delivery Current cost: 50.1, Max budget: 50.0' };
  assert.equal(runFailure(run).key, 'shared_budget_spent');
  assert.equal(runFailure(run).label, failureReason('shared_budget_spent').label);
  assert.equal(runFailureText(run).output, run.stuckReason);
  assert.match(runFailureText(run).reason, /shared LiteLLM budget is spent/);
});

test('a Run that lost its model names what the provider did and who can repair it', () => {
  const lost = cause => runFailure({ failureReason: 'infra_llm', summary: `openhands stopped before it was done, because its last model call failed: ${cause}` });
  const refused = lost("the model provider refused the gateway's credential");
  assert.deepEqual([refused.label, refused.key, refused.infra, refused.waitsForPerson], ['The model provider refused the model gateway’s key', 'infra_llm', true, true]);
  assert.equal(failureNote(refused), 'Cause: the model provider refused the model gateway’s key. Ploeg retries it automatically. Put a working key of the provider in the model gateway. The old one was revoked, expired or lost its access.');
  assert.equal(lost("the model provider's quota or credit is used up").next, 'Add credit or raise the limit at the model provider.');
  assert.equal(lost('the model gateway or provider is rate limiting').waitsForPerson, undefined, 'a limit passes by itself');
  assert.equal(lost('something Ploeg learned to say later'), failureReason('infra_llm'));
  assert.equal(runFailure({ failureReason: 'infra_llm', summary: '' }), failureReason('infra_llm'));
});

test('a Run whose last model call ran into its budget or a removed model says so', () => {
  const failed = cause => runFailure({ failureReason: 'agent_error', summary: `openhands stopped before it was done, because its last model call failed: ${cause}` });
  assert.equal(failed("the Run's own model budget is spent").label, 'The Run spent its model allowance');
  const gone = failed("the model is not available to the Run's key");
  assert.deepEqual([gone.label, gone.infra], ['The model is not available any more', false]);
  assert.match(gone.retryCaution, /ends the same way/);
});

test('checkpoint phases read as what the Run did', () => {
  assert.equal(checkpointPhase('pr_opened').label, 'Opened a pull request');
  assert.equal(checkpointPhase('branch_created').label, 'Created the branch');
  assert.equal(checkpointPhase('review').label, checkpointPhase('reviewed').label, 'the demo phase reads like the real one');
  assert.equal(checkpointPhase('mystery_phase').label, 'Mystery phase');
});

test('audit events read in plain words from their action and kept detail, and unknown actions are humanized', () => {
  const label = (action, detail = {}) => auditEvent({ action, detail }).label;
  assert.equal(label('work_item.needs_human', { reason: 'x' }), 'Needs you');
  assert.equal(auditEvent({ action: 'work_item.needs_human' }).tone, 'attention');
  assert.equal(label('work_item.awaiting_review'), 'Ready for your review');
  assert.deepEqual([label('work_item.done', { reason: 'pull request merged' }), auditEvent({ action: 'work_item.done', detail: { reason: 'pull request merged' } }).detail], ['Done', 'The pull request was merged']);
  assert.equal(label('work_item.stale'), 'Stopped retrying');
  assert.equal(label('work_item.queued'), 'Queued');
  assert.equal(label('work_item.queued', { reason: 'changes requested' }), 'Queued again');
  assert.equal(label('round.opened', { round: 2 }), 'Round 2 started');
  assert.equal(label('run.claimed', { role: 'reviewer', round: 2, writes: false }), 'Reviewer started Round 2 as reader');
  assert.equal(label('run.claimed', {}), 'An agent started');
  assert.equal(label('run.expired', { role: 'implementer' }), 'Implementer stopped responding');
  assert.equal(label('lease.expired'), 'Worker stopped responding · Ploeg retries');
  assert.equal(auditEvent({ action: 'run.claimed', detail: { role: 'implementer', round: 2, writes: true, authorizedUsd: 1.5 } }).detail, 'Up to US$\u00a01,50 authorized');
  assert.equal(label('work_item.proposed'), 'Proposed by an agent');
  assert.equal(label('operator.work_item.admitted'), 'Handed to the Team');
  assert.deepEqual(auditEvent({ action: 'work_item.rejected', detail: { reason: 'duplicate of DEMO-3' } }), { label: 'Rejected', tone: 'neutral', glyph: 'circle-slash', detail: 'Duplicate of DEMO-3' });
  assert.deepEqual([undefined, false].map(closed => label('work_item.version_superseded', { closed })), ['Its pull request was closed', 'Its pull request could not be closed']);
  assert.deepEqual([label('work_item.withdrawn', { reason: 'withdrawn_unassigned' }), auditEvent({ action: 'work_item.withdrawn', detail: { reason: 'withdrawn_unassigned' } }).detail], ['Withdrawn', 'The task was unassigned from the Team.']);
  assert.deepEqual([label('shift.closed', { reason: 'fix_round_cap_reached' }), auditEvent({ action: 'shift.closed', detail: { reason: 'fix_round_cap_reached' } }).detail], ['Attempt closed', 'The fix Rounds ran out']);
  assert.equal(label('checkpoint.written', { phase: 'smoke_tested' }), 'Checkpoint: smoke tested');
  assert.equal(label('delivery.publication_confirmed'), 'Publication confirmed');
  assert.equal(label('checkpoint.written', { phase: 'pr_opened' }), 'Opened a pull request');
  assert.equal(label('outcome.no_change_needed'), 'Reported no change needed');
  assert.equal(auditEvent({ action: 'outcome.failed' }).tone, 'danger');
  assert.equal(label('infra_cap'), 'Infrastructure kept failing; Ploeg stopped');
  assert.equal(label('delivery.publication_reserved'), 'Publication reserved');
  assert.equal(label('llm.unknown'), 'Spend could not be settled');
  assert.equal(label('something.new_here'), 'Something: new here');
  assert.equal(auditEvent(null).label, 'Event');
});

test('requeues, routing, epics, pull request, comment, deploy and Ask events read in plain words with their detail', () => {
  const read = (action, detail = {}) => { const { label, detail: line } = auditEvent({ action, detail }); return [label, line]; };
  assert.deepEqual(read('work_item.requeued', { from_round: 2, note: 'retry with the new brief' }), ['Queued for a new attempt', 'From Round 2 · Retry with the new brief']);
  assert.deepEqual(read('work_item.requeued', { from_round: 1 }), ['Queued for a new attempt', '']);
  assert.deepEqual(read('work_item.route_refused', { reason: 'the task has no repo/ label' }), ['The task could not be routed to a repository', 'The task has no repo/ label']);
  assert.deepEqual(read('work_item.epics_seen', { epics: ['12', '40'] }), ['The task’s epics changed', 'Now under 12, 40']);
  assert.deepEqual(read('work_item.epics_seen', { epics: [] }), ['The task’s epics changed', 'No longer under an epic']);
  assert.deepEqual(read('work_item.dependencies_seen', { waiting_for: ['VIK-12', 'VIK-40'] }), ['The task’s blockers changed', 'Waiting for VIK-12, VIK-40']);
  assert.deepEqual(read('work_item.dependencies_seen', { waiting_for: [] }), ['The task’s blockers changed', 'No longer waiting for another task']);
  assert.deepEqual(read('work_item.premise_checked', { verdict: 'proceed', reason: 'the task is clear' }), ['Checked before starting: ready to go', 'The task is clear']);
  assert.deepEqual(read('work_item.premise_checked', { verdict: 'ask', reason: 'unclear target', question: 'which repository?' }), ['Checked before starting: a question for you', 'Which repository?']);
  assert.deepEqual(read('work_item.premise_checked', { verdict: 'skipped', reason: 'the model did not answer' }), ['The check before starting was skipped', 'The model did not answer']);
  assert.equal(auditEvent({ action: 'work_item.premise_checked', detail: { verdict: 'too_big' } }).tone, 'attention');
  assert.deepEqual(read('pull_request.conflicted', { number: 7 }), ['The pull request has a merge conflict', 'Pull request #7']);
  assert.equal(auditEvent({ action: 'pull_request.conflicted' }).tone, 'attention');
  assert.deepEqual(read('pull_request.mergeable', { number: 7 }), ['The merge conflict is resolved', 'Pull request #7']);
  const tried = reason => { const { label, tone } = auditEvent({ action: 'pull_request.fit_tried', detail: { reason } }); return [label, tone]; };
  assert.deepEqual(tried('fits'), ['Fits with the other open pull requests', 'success']);
  assert.deepEqual(tried('fits_after_turn'), ['The agent made its work fit with the other open pull requests', 'success']);
  assert.deepEqual(tried('conflicts'), ['Conflicts with another open pull request', 'attention']);
  assert.deepEqual(tried('conflicts_after_turn'), ['Still conflicts with another open pull request', 'attention']);
  assert.deepEqual(tried('constructor'), ['Merged on trial with the other open pull requests', 'neutral'], 'a result this version does not know');
  assert.deepEqual(read('pull_request.reverted', { pr: 7 }), ['The merged pull request was reverted', 'Pull request #7']);
  assert.deepEqual(read('review.comment_taken_back', { pr: 7 }), ['A comment on the pull request was taken back', 'It was deleted or its thread was resolved, so no agent gets it.']);
  assert.deepEqual(read('run.reselected', { role: 'implementer' }), ['Waiting work moved to the agent and model its Team uses now', 'The ones it waited for are no longer set up for this Team.']);
  assert.deepEqual(read('pull_request_comment.upserted', { number: 7, created: true }), ['Comment posted on the pull request', 'Pull request #7']);
  assert.deepEqual(read('pull_request_comment.upserted', { number: 7, created: false }), ['Comment posted on the pull request', 'Replaced its earlier version']);
  assert.deepEqual(read('pull_request_comment.deleted', { number: 7 }), ['Comment removed from the pull request', 'Pull request #7']);
  assert.deepEqual(read('deploy.recorded', { environment: 'production', repo: 'acme/unfold' }), ['Deployed to production', 'acme/unfold']);
  assert.deepEqual(read('ask.admitted', { budgetUsd: 0.02 }), ['Asked a model about this work', 'Up to US$\u00a00,02 from the Ask Allowance']);
  assert.deepEqual(read('ask.finished'), ['Ask finished', '']);
});

test('a Run that leaked a credential says to rotate it and read the pushed commits', () => {
  const meta = failureReason('credential_leak');
  assert.deepEqual([meta.label, meta.tone, meta.infra, meta.retries], ['The Run leaked a credential', 'danger', false, false]);
  assert.match(failureNote('credential_leak', { live: false }), /^Cause: one of the Run’s credentials appeared in a forge request or a pushed commit\. Rotate the credential\./);
});

test('actors are named in plain words, and the signed-in operator reads as You', () => {
  assert.equal(actorName('team:delivery'), 'Agent · delivery');
  assert.equal(actorName('ploegd:shift-engine'), 'Ploeg');
  assert.equal(actorName('webhook:vikunja'), 'Vikunja');
  assert.equal(actorName('webhook:demo'), 'Demo tracker');
  assert.equal(actorName('operator:unfold:u1', { userId: 'u1' }), 'You');
  assert.equal(actorName('operator:unfold:u2', { userId: 'u1' }), 'An operator');
  assert.equal(actorName(''), 'Ploeg');
  assert.equal(actorName('something-else'), 'something-else');
  assert.deepEqual(auditActor('team:delivery'), { name: 'Agent · delivery', kind: 'agent', glyph: 'bot', title: 'An agent of the delivery Team', team: 'delivery' });
  assert.deepEqual(auditActor('operator:unfold:u-1', { userId: 'u-1' }), { name: 'You', kind: 'person', glyph: 'user', title: 'You, through unfold', team: '' });
  assert.deepEqual([auditActor('operator:unfold:u-2', { userId: 'u-1' }).name, auditActor('operator:unfold:u-2', { userId: 'u-1' }).title], ['An operator', 'Operator u-2, through unfold']);
  assert.equal(auditActor('ploegd:shift-engine').title, 'Ploeg (shift engine)');
});

test('a rejected proposal reads as neutral Rejected, never a green Done, while its state stays done', () => {
  const proposal = { state: 'done', provider: 'ploeg', latestShift: null, attempts: 0 };
  assert.equal(displayState(proposal), 'rejected');
  assert.equal(displayState(proposal, [{ id: '2', action: 'work_item.rejected' }, { id: '1', action: 'work_item.proposed' }]), 'rejected');
  assert.equal(displayState({ ...proposal, latestShift: { id: '9' } }), 'done', 'a proposal that ran is Done');
  assert.equal(displayState({ state: 'done', provider: 'vikunja', latestShift: { id: '1' }, attempts: 3 }, [{ id: '5', action: 'work_item.done' }]), 'done');
  assert.equal(displayState({ state: 'needs_human' }), 'needs_human');
  assert.equal(proposal.state, 'done');
});

test('merged work that was taken out again reads Reverted, until it is merged once more', () => {
  const item = { state: 'done', provider: 'vikunja', latestShift: { id: '1' }, attempts: 3 };
  const merged = { id: '5', action: 'work_item.done' };
  const reverted = { id: '12', action: 'pull_request.reverted' };
  assert.equal(displayState(item, [reverted, merged]), 'reverted');
  assert.equal(displayState(item, [{ id: '20', action: 'work_item.done' }, reverted, merged]), 'done');
  assert.equal(displayState({ ...item, state: 'leased' }, [reverted, merged]), 'leased');
  assert.equal(workItemState('reverted').label, 'Reverted');
});

test('a Run cancelled before it started says so, and tiles say the same thing on Now and Insights', () => {
  assert.equal(unreportedOutcome({ startedAt: null, summary: 'cancelled: shift closed (budget exhausted)' }).label, 'Cancelled before it started');
  assert.equal(unreportedOutcome({ startedAt: '2026-09-30T10:00:00Z', summary: 'cancelled: work item withdrawn' }).label, 'Cancelled while it worked');
  assert.equal(unreportedOutcome({}).label, 'No outcome reported');
  assert.equal(tileDetail.queued(2), 'Waiting to start');
  assert.equal(tileDetail.running({ running: 1, pending: 1 }), '1 Run working · 1 waiting to start');
  assert.equal(tileDetail.running({ running: 0, pending: 0 }), 'Nothing is working');
});
