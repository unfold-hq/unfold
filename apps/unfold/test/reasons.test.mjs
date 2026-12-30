import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approvedToMerge, cloneFailure, closeReasonLabel, detailReason, listReason, needsYouBlocks, parseBudgetReason, failedRunsFault, infraFault, parseStuckReason, retryable, retryCaution, routingWarning, sessionDriven, withdrawnReason } from '../public/core/reasons.js';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { waitingGroup } from '../public/core/reasons.js';
import { waitingQuestion } from '../public/core/blackboard.js';
import { runFailure, runFailureText } from '../public/core/states.js';

const space = ' ';
const shift = closeReason => ({ id: '9', round: 2, branch: 'agent/x', budgetUsd: 3, spentUsd: 2.97, reservedUsd: 0.1, openedAt: '2026-09-30T09:00:00Z', closedAt: '2026-09-30T10:00:00Z', closeReason });
const item = (closeReason, extra = {}) => ({ id: '28', provider: 'vikunja', externalId: '624', state: 'needs_human', title: 'Fix the README', url: 'https://tracker.test/tasks/624', attempts: 1, infraFailures: 0, target: { forge: 'forgejo', owner: 'acme', repo: 'unfold', baseBranch: 'main' }, latestShift: shift(closeReason), ...extra });
const chip = (closeReason, extra) => listReason(item(closeReason, extra))?.chip;

test('a Work Item that waits for a person’s Claude Code says so, offers no restart and quotes no reason code', () => {
  const waitingForClient = { reason: 'start_from_claude_code', message: 'Start this from your Claude Code, op.', actsFor: 'op', handedBy: null, runId: '9', role: 'builder', round: 1, writes: true };
  const open = { ...shift(''), closedAt: null };
  const waiting = item('', { latestShift: open, waitingForClient });
  assert.equal(listReason(waiting).code, 'start_from_claude_code');
  assert.equal(listReason(item('start_from_claude_code')).code, 'start_from_claude_code');
  assert.equal(retryable(listReason(waiting)), false);
  const reason = detailReason({ item: waiting, shifts: [open], runs: [], events: [{ action: 'work_item.needs_human', at: '2026-09-30T09:00:00Z', detail: { reason: 'start_from_claude_code' } }] });
  assert.deepEqual([reason.chip, reason.headline, reason.glyph], ['Waits for Claude Code', null, 'terminal']);
  assert.notEqual(listReason({ ...waiting, waitingForClient: null }).code, 'start_from_claude_code');
});

test('every needs-human close reason code gets a chip, a sentence and an action that ends with re-assigning in the tracker', () => {
  const expected = {
    plan_exhausted: 'Every Round ran, no result',
    nothing_changed: 'An answer, no change',
    fix_round_cap_reached: 'Reviewer still wants changes',
    budget_exhausted_before_fix_round: 'Budget ran out',
    writing_run_failed_repeatedly: 'Writer kept failing',
    writing_run_killed_repeatedly: 'Cluster kept stopping the writer',
    review_approved: 'Pull request closed',
    checks_not_passed: 'Checks did not pass',
    ci_not_finished: 'CI did not finish',
    ci_not_passed: 'CI did not pass',
    review_failed: 'Reviewer kept failing',
    credential_leak: 'Credential leaked',
    shared_budget_spent: 'Shared model budget spent',
    'budget exhausted: pool 3.00, spent 2.97, reserved 0.10': 'Budget ran out',
    'run stuck: reviewer round 2': 'Agent is stuck',
    'plan removed from configuration': 'Team plan removed',
  };
  for (const [code, label] of Object.entries(expected)) {
    const reason = listReason(item(code));
    assert.equal(reason.chip, label, code);
    assert(reason.sentence.endsWith('.') || reason.sentence.endsWith('”.'), code);
    assert.equal(reason.tone, 'attention', code);
    assert.equal(reason.requeue, 'Then assign the task to the Team again in Vikunja.', code);
    assert(reason.action.startsWith(reason.fix) && reason.action.endsWith(reason.requeue), code);
    assert.equal(reason.trackerUrl, 'https://tracker.test/tasks/624', code);
  }
});

test('a credential leak says to rotate the credential before anyone tries again, and points at the Run that leaked it', () => {
  const run = (id, failureReason) => ({ id, shiftId: '9', role: 'implementer', round: 1, writes: true, state: 'finished', outcome: 'failed', failureReason, stuckReason: '', summary: `Run ${id}` });
  const reason = detailReason({ item: item('credential_leak'), shifts: [shift('credential_leak')], runs: [run('3', 'agent_error'), run('2', 'credential_leak')], events: [] });
  assert.equal(reason.code, 'credential_leak');
  assert.match(reason.fix, /^Rotate the credential/);
  assert.match(reason.sentence, /stopped instead of retrying/);
  assert.equal(reason.run.id, '2');
  assert.equal(retryable(reason), true, 'the restart is warned about, never blocked');
  assert.match(reason.caution, /Rotate the credential/);
  assert.equal(closeReasonLabel('credential_leak'), 'A Run leaked a credential');
});

test('a spent shared budget points at the budget in LiteLLM, not at the Team’s budget or the ticket', () => {
  const run = { id: '2', shiftId: '9', role: 'reviewer', round: 1, writes: false, state: 'finished', outcome: 'failed', failureReason: 'shared_budget_spent', stuckReason: '', summary: 'the Team budget is spent' };
  const reason = detailReason({ item: item('shared_budget_spent'), shifts: [shift('shared_budget_spent')], runs: [run], events: [] });
  assert.equal(reason.code, 'shared_budget_spent');
  assert.match(reason.fix, /LiteLLM/);
  assert.equal(reason.run.text, 'the Team budget is spent');
  assert.match(reason.caution, /fails again until/);
  assert.equal(closeReasonLabel('shared_budget_spent'), 'A shared model budget is spent');
  const named = detailReason({ item: item('shared_budget_spent'), shifts: [shift('shared_budget_spent')], runs: [{ ...run, summary: 'openhands stopped before it was done, because its last model call failed: the LiteLLM end user budget for ada is spent' }], events: [] });
  assert.equal(named.sentence, 'The LiteLLM end user budget for ada is spent, so the model gateway refused the agent and Ploeg stopped instead of retrying.');
});

test('plan_exhausted in needs_human names both causes, never "out of attempts"', () => {
  const reason = listReason(item('plan_exhausted'));
  assert.equal(reason.code, 'plan_exhausted');
  assert.equal(reason.sentence, 'Every planned Round ran, but no writer reported a pull request, or the last reviewer asked for changes and this team has no fix rounds.');
  assert.doesNotMatch(`${reason.chip} ${reason.sentence}`, /attempt/i);
});

test('prefixed close reasons are parsed for their numbers and Role', () => {
  assert.deepEqual(parseBudgetReason('budget exhausted: pool 3.00, spent 2.97, reserved 0.10'), { pool: 3, spent: 2.97, reserved: 0.1 });
  assert.deepEqual(parseBudgetReason('budget exhausted'), { pool: null, spent: null, reserved: null });
  assert.equal(listReason(item('budget exhausted: pool 3.00, spent 2.97, reserved 0.10')).sentence, `The attempt’s budget of US$${space}3,00 could not pay for the next Round (spent US$${space}2,97, held US$${space}0,10).`);
  assert.equal(listReason(item('budget exhausted: something else')).sentence, 'The attempt’s budget could not pay for the next Round.');
  assert.equal(listReason(item('Budget Exhausted: pool 1')).code, 'budget_exhausted');
  assert.deepEqual(parseStuckReason('run stuck: reviewer round 2'), { role: 'reviewer', round: 2 });
  assert.deepEqual(parseStuckReason('run stuck: implementer'), { role: 'implementer', round: null });
  assert.deepEqual(parseStuckReason('run stuck:  round 1'), { role: null, round: 1 }, 'a Team without a plan has no Roles');
  assert.equal(listReason(item('run stuck: reviewer round 2')).sentence, 'The reviewer reported that it cannot finish in Round 2 without a person.');
  assert.equal(listReason(item('run stuck: ')).sentence, 'An agent reported that it cannot finish without a person.');
});

test('work without a ticket never blames the ticket when its agent is stuck', () => {
  const guide = listReason(item('run stuck: round 1', { provider: 'manual', externalId: 'unfold:prepare-1', title: 'Add AGENTS.md to acme/unfold' }));
  assert.deepEqual([guide.chip, guide.fix, guide.action], ['Agent is stuck', 'Open it to read what stopped it and to try again.', 'Open it to read what stopped it and to try again.']);
  assert.match(listReason(item('run stuck: round 1')).fix, /the ticket needs clarifying/);
});

test('a writer killed by the cluster is explained as not the Work Item’s fault, with the count when known', () => {
  const counted = listReason(item('writing_run_killed_repeatedly', { infraFailures: 10 }));
  assert.equal(counted.sentence, 'Not the Work Item’s fault: the cluster stopped the writer 10 times before it could finish, so the work was never really tried.');
  assert.match(counted.fix, /cluster/);
  assert.match(listReason(item('writing_run_killed_repeatedly')).sentence, /^Not the Work Item’s fault/);
});

test('a free-text reason asks for a decision; a missing or still-open one says stopped and points at the details', () => {
  const recorded = listReason(item('Illustrative escalation to a human reviewer.'));
  assert.deepEqual([recorded.code, recorded.chip], ['unknown', 'Needs a decision'], 'the code stays unknown for callers that branch on it');
  assert.equal(recorded.sentence, 'Ploeg recorded: “Illustrative escalation to a human reviewer.”', 'a quote that ends a sentence is not followed by a second full stop');
  assert.equal(listReason(item('operator asked for help')).sentence, 'Ploeg recorded: “operator asked for help”.');
  assert.equal(recorded.glyph, 'help-circle', 'every reason carries its own glyph');
  assert.equal(listReason(item('budget exhausted: pool 3.00, spent 2.50, reserved 0.40')).glyph, 'coins');
  assert.match(recorded.fix, /decide in the tracker/);
  assert.equal(listReason(item('', { latestShift: null })).chip, 'Stopped; open for details');
  assert.equal(listReason(item('', { latestShift: null })).sentence, 'Ploeg stopped this Work Item without a reason Unfold recognises.');
  assert.equal(listReason(item('', { latestShift: { ...shift(''), closedAt: null } })).code, 'unknown');
  assert.equal(listReason(item('operator abort')).code, 'unknown', 'operator abort is not a real close reason');
});

test('a Now item carries its close reason at the top level, and missing counters are tolerated', () => {
  assert.equal(listReason({ id: '1', state: 'needs_human', closeReason: 'fix_round_cap_reached' }).chip, 'Reviewer still wants changes');
  assert.equal(listReason({ id: '1', state: 'needs_human' }).code, 'unknown');
  assert.equal(listReason({ id: '1', state: 'needs_human', closeReason: 'plan_exhausted' }).requeue, 'Then assign the task to the Team again in its tracker.');
  assert.equal(listReason({ id: '1', state: 'needs_human', closeReason: 'plan_exhausted' }).trackerUrl, '');
});

test('only needs_human and stale items have a reason; stale separates infrastructure from agent failures', () => {
  for (const state of ['awaiting_review', 'queued', 'leased', 'proposed', 'done', 'withdrawn', 'ingested']) assert.equal(listReason(item('plan_exhausted', { state })), null, state);
  assert.equal(listReason(null), null);
  const infra = listReason(item('', { state: 'stale', infraFailures: 10 }));
  assert.deepEqual([infra.code, infra.chip, infra.tone], ['stale_infrastructure', 'Infrastructure kept failing', 'severe']);
  const agents = listReason(item('', { state: 'stale', attempts: 3 }));
  assert.deepEqual([agents.code, agents.chip, agents.tone], ['stale_attempts', 'Agents kept failing', 'severe']);
});

test('an unresolved repository is a secondary Not routed warning, never the primary reason', () => {
  const unrouted = item('plan_exhausted', { target: null });
  assert.equal(listReason(unrouted).chip, 'Every Round ran, no result');
  assert.deepEqual([routingWarning(unrouted).chip, routingWarning(unrouted).tone], ['Not routed', 'attention']);
  assert.equal(routingWarning(unrouted).fix, 'Add a repository label or a routing rule to the task.');
  assert.equal(routingWarning(item('plan_exhausted')), null);
  assert.equal(routingWarning(item('plan_exhausted', { target: null, provider: 'manual' })), null);
  assert.equal(routingWarning({ id: '1', state: 'needs_human' }), null, 'a Now item without the target field has no warning');
  assert.equal(routingWarning({ id: '2', state: 'queued', target: null, provider: 'demo' }).chip, 'Not routed');
});

test('the detail reason uses Ploeg’s own needs-human sentence as the headline and names the stuck Run', () => {
  const detail = {
    item: item('run stuck: reviewer round 2'),
    shifts: [shift('run stuck: reviewer round 2')],
    runs: [
      { id: '41', role: 'reviewer', round: 2, writes: false, outcome: 'stuck', stuckReason: 'The acceptance criteria contradict each other.', summary: '', failureReason: null },
      { id: '40', role: 'reviewer', round: 1, writes: false, outcome: 'stuck', stuckReason: 'Older.', summary: '', failureReason: null },
      { id: '39', role: 'implementer', round: 2, writes: true, outcome: 'pr_opened', stuckReason: '', summary: '', failureReason: null },
    ],
    events: [
      { id: '3', action: 'work_item.needs_human', detail: { reason: 'shift stopped: reviewer is stuck in round 2 — a person should read its reason' } },
      { id: '2', action: 'work_item.needs_human', detail: { reason: 'older' } },
    ],
  };
  const reason = detailReason(detail);
  assert.equal(reason.headline, 'shift stopped: reviewer is stuck in round 2 — a person should read its reason');
  assert.equal(reason.chip, 'Agent is stuck');
  assert.deepEqual(reason.run, { id: '41', role: 'reviewer', round: 2, text: 'The acceptance criteria contradict each other.', failure: null });
  assert.match(reason.action, /assign the task to the Team again in Vikunja\.$/);
});

test('the detail reason shows the failing writer’s failure reason and recognises a pull request closed without merging', () => {
  const failing = {
    item: item('writing_run_failed_repeatedly'), shifts: [],
    runs: [{ id: '7', role: 'implementer', round: 1, writes: true, outcome: 'failed', stuckReason: 'exit status 1: harness crashed', summary: '', failureReason: 'agent_error' }],
    events: [],
  };
  const reason = detailReason(failing);
  assert.equal(reason.headline, null);
  assert.equal(reason.run.text, 'exit status 1: harness crashed');
  assert.equal(reason.run.failure.label, 'The agent exited with an error');
  assert.equal(reason.sentence, 'The implementer failed three times in Round 1 without writing the branch, so Ploeg stopped trying.');
  assert.match(reason.fix, /^Read the last lines it printed/);
  const closed = { item: item('review_approved'), shifts: [], runs: [], events: [{ id: '9', action: 'work_item.needs_human', detail: { reason: 'pull request closed without merging' } }] };
  assert.equal(detailReason(closed).chip, 'Pull request closed');
  assert.equal(detailReason({ item: item('plan_exhausted', { state: 'awaiting_review' }), shifts: [], runs: [], events: [] }), null);
  assert.equal(detailReason(null), null);
});

test('a writer that kept spending its model allowance points the fix at the allowance and drops Ploeg’s repeated sentence', () => {
  const detail = {
    item: item('writing_run_failed_repeatedly'), shifts: [],
    runs: [{ id: '8', role: 'builder', round: 1, writes: true, outcome: 'failed', stuckReason: 'last agent message: Error: litellm.BadRequestError: Litellm_proxyException - Budget has been exceeded! Key=ploeg-0c3699a2bb3b (sk-...0h6g) Current cost: 2.059854912, Max budget: 2.0', summary: '', failureReason: 'agent_error' }],
    events: [{ id: '4', action: 'work_item.needs_human', detail: { reason: 'shift stopped: builder failed 3 times in round 1 without writing the branch — a person should look at why the run keeps dying' } }],
  };
  const reason = detailReason(detail);
  assert.equal(reason.headline, null);
  assert.equal(reason.sentence, 'The builder failed three times in Round 1 without writing the branch, so Ploeg stopped trying.');
  assert.equal(reason.fix, 'Split the ticket or raise the Role’s per-Run allowance, then retry the Work Item.');
  assert.match(reason.action, /assign the task to the Team again in Vikunja\.$/);
});

test('checks that did not pass say the pull request stays open, how to find the failing check, and point at the writer that opened it', () => {
  const reason = listReason(item('checks_not_passed'));
  assert.deepEqual([reason.code, reason.glyph], ['checks_not_passed', 'x-circle']);
  assert.match(reason.sentence, /checks failed or did not finish on the commit it pushed/);
  assert.match(reason.sentence, /The pull request stays open\.$/);
  assert.match(reason.fix, /^Run the Team’s checks on the pull request’s branch/);
  const detail = detailReason({
    item: item('checks_not_passed'), shifts: [],
    runs: [
      { id: '8', role: 'reviewer', round: 2, writes: false, outcome: 'pr_updated', summary: 'approved' },
      { id: '7', role: 'implementer', round: 1, writes: true, outcome: 'pr_opened', summary: 'Opened #12', failureReason: null },
    ],
    events: [{ id: '9', action: 'work_item.needs_human', detail: { reason: 'the configured checks did not pass on the pushed commit and no fix round can run' } }],
  });
  assert.equal(detail.chip, 'Checks did not pass');
  assert.equal(detail.run.id, '7');
  assert.equal(detail.headline, 'the configured checks did not pass on the pushed commit and no fix round can run');
});

test('ci_not_passed never claims a re-run, and tells cancelled CI apart from a red base', () => {
  const listed = listReason(item('ci_not_passed'));
  assert.doesNotMatch(listed.sentence, /re-ran/);
  const check = (name, why) => `"[Workflow] On Pull Request / ${name} (pull_request)" failure (Has been cancelled) /acme/unfold/actions/runs/3297/jobs/0, not sent to the writer because ${why}`;
  const headline = checks => `the forge's CI on the pull request's head did not pass and no failing check is the writer's to fix, so no fix round runs; the forge cannot re-run CI. ${checks.join('; ')}. The pull request stays open and a person is asked to take over`;
  const detail = reason => detailReason({
    item: item('ci_not_passed'), shifts: [],
    runs: [{ id: '7', role: 'builder', round: 1, writes: true, outcome: 'pr_opened', summary: 'Opened #794' }],
    events: [{ id: '9', action: 'work_item.needs_human', detail: { reason } }],
  });
  const cancelled = detail(headline([check('checks', 'the forge reports it cancelled'), check('gate', 'the forge reports it cancelled')]));
  assert.deepEqual([cancelled.variant, cancelled.chip, cancelled.run.id], ['ci_cancelled', 'CI did not pass', '7']);
  assert.match(cancelled.sentence, /cancelled, not failed, and this forge cannot re-run CI for Ploeg/);
  assert.match(cancelled.action, /^Re-run the cancelled CI run on the forge\..* Then assign the task to the Team again in /);
  const red = detail(headline([check('checks', 'the forge reports it cancelled'), check('gate', 'it also fails on the base commit')]));
  assert.equal(red.variant, null, 'a check that also fails on the base needs the base fixed, not a re-run');
  assert.equal(red.sentence, listed.sentence);
});

test('a reviewer that kept failing names the failed reviewer Run, never the writer', () => {
  const detail = detailReason({
    item: item('review_failed'), shifts: [],
    runs: [
      { id: '8', role: 'reviewer', round: 2, writes: false, outcome: 'failed', failureReason: 'infra_llm', summary: '' },
      { id: '7', role: 'implementer', round: 1, writes: true, outcome: 'pr_opened', summary: 'Opened #12' },
    ],
    events: [],
  });
  assert.deepEqual([detail.code, detail.chip, detail.glyph], ['review_failed', 'Reviewer kept failing', 'eye-off']);
  assert.equal(detail.run.id, '8');
  assert.equal(detail.run.failure.label, 'The model gateway failed');
});

test('the demo’s free-text escalation keeps the list’s chip and shows the stuck reviewer as its evidence', () => {
  const reason = detailReason(ploegDemo.details['101']);
  assert.equal(reason.chip, 'Needs a decision');
  assert.equal(reason.sentence, 'Ploeg recorded: “Illustrative escalation to a human reviewer.”');
  assert.equal(reason.run.text, 'The acceptance criteria need a human decision.');
  assert.equal(reason.requeue, 'Then assign the task to the Team again in its tracker.');
  assert.equal(listReason(ploegDemo.details['101'].item).chip, 'Needs a decision');
});

test('the detail tells plan_exhausted apart: no pull request when the writer changed nothing, unresolved when the reviewer asked for changes', () => {
  const run = (id, writes, extra) => ({ id, shiftId: '9', role: writes ? 'implementer' : 'reviewer', round: writes ? 1 : 2, writes, state: 'finished', outcome: 'no_change_needed', verdict: '', links: [], stuckReason: '', summary: '', failureReason: null, ...extra });
  const detail = runs => ({ item: item('plan_exhausted'), shifts: [shift('plan_exhausted')], runs, checkpoints: [], events: [{ id: '1', action: 'work_item.needs_human', detail: { reason: 'plan complete; a person is asked to review and merge' } }] });
  const none = detailReason(detail([run('2', false), run('1', true)]));
  assert.deepEqual([none.variant, none.chip, none.headline], ['no_pull_request', 'Every Round ran, no result', null], 'Ploeg’s plan-complete sentence would suggest a merge, so it is not the headline');
  assert.equal(none.sentence, 'Every planned Round ran, but the writer changed nothing, so there is no pull request to review.');
  assert.match(none.action, /^Check that the task says what must change and where\. If the change is already there, close the task\. Then assign/);
  assert.equal(detailReason(detail([run('2', false)])).sentence, 'Every planned Round ran, but no writer ran, so there is no pull request to review.');
  assert.equal(detailReason(detail([run('1', true, { outcome: 'failed' })])).sentence, 'Every planned Round ran, but no writer reported a pull request.');
  const unresolved = detailReason(detail([run('2', false, { verdict: 'request_changes' }), run('1', true, { outcome: 'pr_opened', links: ['https://forge.test/a/b/pulls/3'] })]));
  assert.deepEqual([unresolved.variant, unresolved.chip], ['changes_unresolved', 'Every Round ran, no result']);
  assert.match(unresolved.sentence, /last reviewer still asked for changes/);
  assert.match(unresolved.fix, /reviewer’s findings/);
  const opened = detailReason(detail([run('2', false), run('1', true, { outcome: 'pr_opened' })]));
  assert.deepEqual([opened.variant, opened.chip], [null, 'Every Round ran, no result'], 'with a pull request and no request for changes Unfold does not guess');
});

test('the demo’s budget sentence names the budget but never spend it did not have', () => {
  const text = 'budget exhausted: pool 0.04, spent 0.00, reserved 0.00';
  assert.equal(listReason(item(text), { demo: true }).sentence, `The attempt’s budget of US$${space}0,04 could not pay for the next Round.`);
  assert.match(listReason(item(text)).sentence, /spent US\$/, 'live data keeps the numbers');
  assert.equal(detailReason({ item: item(text), shifts: [shift(text)], runs: [], events: [], demo: true }).sentence, `The attempt’s budget of US$${space}0,04 could not pay for the next Round.`);
});

test('the detail counts the killed writer Runs when the Work Item does not', () => {
  const runs = Array.from({ length: 4 }, (_, index) => ({ id: String(index + 1), shiftId: '9', role: 'implementer', round: 1, writes: true, state: 'finished', outcome: 'failed', failureReason: index % 2 ? 'lease_lost' : 'infra_node', stuckReason: '', summary: '' }));
  const reason = detailReason({ item: item('writing_run_killed_repeatedly'), shifts: [shift('writing_run_killed_repeatedly')], runs, events: [] });
  assert.match(reason.sentence, /stopped the writer 4 times/);
});

test('a writer the forge kept out ten times points at the forge, not at the cluster', () => {
  const read = summary => detailReason({ item: item('writing_run_killed_repeatedly'), shifts: [shift('writing_run_killed_repeatedly')], runs: Array.from({ length: 10 }, (_, index) => ({ id: String(index + 1), shiftId: '9', role: 'implementer', round: 1, writes: true, state: 'finished', outcome: 'failed', failureReason: 'infra_node', stuckReason: '', summary })), events: [{ id: '1', action: 'work_item.needs_human', at: '2026-09-20T10:00:00Z', detail: { reason: 'look at the cluster (evictions, node pressure, image pulls), not the ticket' } }] });
  const refused = read('could not mint a push credential');
  assert.equal(refused.sentence, 'Not the Work Item’s fault: Ploeg could not get into the forge 10 times, so the work was never really tried.');
  assert.match(refused.action, /^Check that the forge is up and still accepts the password, token or App Ploeg uses there\./);
  assert.equal(refused.headline, null, 'Ploeg’s own sentence sends people to the cluster');
  assert.match(read('could not clone the repository, because the forge did not answer: fatal').sentence, /: the forge did not answer 10 times, /);
  assert.match(read('exec run was terminated mid-run (pod shutdown)').sentence, /the cluster stopped the writer 10 times/);
});

test('a Shift close reason reads in a few plain words, never as a raw code', () => {
  assert.equal(closeReasonLabel('plan_exhausted'), 'Every planned Round ran');
  assert.equal(closeReasonLabel('review_approved'), 'An agent reviewer approved');
  assert.equal(closeReasonLabel('review_failed'), 'No agent reviewed it: the reviewer kept failing');
  assert.equal(closeReasonLabel('checks_not_passed'), 'The checks did not pass');
  assert.equal(closeReasonLabel('fix_round_cap_reached'), 'The fix Rounds ran out');
  assert.equal(closeReasonLabel('writing_run_killed_repeatedly'), 'The cluster kept stopping the writer');
  assert.equal(closeReasonLabel('budget exhausted: pool 0.04, spent 0.00, reserved 0.00'), `The US$${space}0,04 budget ran out`);
  assert.equal(closeReasonLabel('budget exhausted'), 'The budget ran out');
  assert.equal(closeReasonLabel('budget exhausted: pool 8.00, spent 0.00, reserved 8.00'), `The US$${space}8,00 budget was held, not spent`);
  assert.equal(closeReasonLabel('run stuck: builder round 2'), 'The builder got stuck in Round 2');
  assert.equal(closeReasonLabel('plan removed from configuration'), 'The Team plan was removed');
  assert.equal(closeReasonLabel(''), 'Still open');
  assert.equal(closeReasonLabel(null), 'Still open');
  assert.equal(closeReasonLabel('Illustrative escalation.'), 'Ploeg recorded: “Illustrative escalation.”');
  assert.equal(withdrawnReason('withdrawn_unassigned'), 'The task was unassigned from the Team.');
  assert.equal(withdrawnReason('withdrawn_by_operator'), 'An operator cancelled it.');
  assert.equal(withdrawnReason('withdrawn_session_ended'), 'An operator closed it after its Unfold session ended.');
  assert.equal(withdrawnReason('another_version_merged'), 'Another version of this task was merged.');
  assert.equal(withdrawnReason('plan_exhausted'), null);
  assert.equal(withdrawnReason(undefined), null);
});

test('every demo Work Item reads with the same reason chip in the lists and on its own page', () => {
  for (const item of ploegDemo.items) {
    const detail = { ...ploegDemo.details[item.id], demo: true };
    const list = listReason(item, { demo: true });
    const page = detailReason(detail);
    assert.equal(page?.chip ?? null, list?.chip ?? null, `${item.id} ${item.externalId}`);
    const now = { ...item, closeReason: item.latestShift?.closeReason || null, latestShift: item.latestShift ? { ...item.latestShift } : null };
    assert.equal(listReason(now, { demo: true })?.chip ?? null, list?.chip ?? null, `${item.id} as a Now row`);
  }
});

test('Needs you groups only reasons that two or more Work Items share, after the flat rows', () => {
  const rows = [item('plan_exhausted', { id: '1' }), item('fix_round_cap_reached', { id: '2' }), item('budget exhausted: pool 1', { id: '3' }), item('run stuck: builder', { id: '4' }), item('budget_exhausted_before_fix_round', { id: '5' }), item('plan_exhausted', { id: '6' }), item('', { id: '7', state: 'stale', attempts: 3 })];
  const blocks = needsYouBlocks(rows);
  assert.deepEqual(blocks.map(block => [block.grouped, block.reason.chip, block.items.map(entry => entry.id)]), [
    [false, 'Reviewer still wants changes', ['2']],
    [false, 'Agent is stuck', ['4']],
    [false, 'Agents kept failing', ['7']],
    [true, 'Every Round ran, no result', ['1', '6']],
    [true, 'Budget ran out', ['3', '5']],
  ]);
  assert.deepEqual(needsYouBlocks(rows.slice(1, 4)).map(block => block.grouped), [false, false, false], 'different reasons stay one flat list');
  assert.deepEqual(needsYouBlocks([]), []);
});

test('a budget stop whose shortfall was only held, not spent, says so and points away from the budget', () => {
  const text = 'budget exhausted: pool 8.00, spent 0.00, reserved 8.00';
  const reason = listReason(item(text));
  assert.equal(reason.code, 'budget_held');
  assert.equal(reason.chip, 'Budget held, not spent');
  assert.equal(reason.sentence, `Ploeg stopped because the attempt’s US$${space}8,00 budget could not pay for the next Round, but nothing was spent. US$${space}8,00 was held for Runs whose spend Ploeg had not settled yet.`);
  assert.match(reason.fix, /Raising the budget does not help/);
  assert.equal(chip('budget exhausted: pool 3.00, spent 2.97, reserved 0.10'), 'Budget ran out', 'real spend stays a budget stop');
  const failedRun = id => ({ id, shiftId: '9', role: 'builder', round: 1, writes: true, state: 'finished', startedAt: '2026-09-28T10:00:00Z', outcome: 'failed', failureReason: 'infra_llm', summary: '', stuckReason: '' });
  const runs = [{ id: '5', shiftId: '9', role: 'builder', round: 1, writes: true, state: 'finished', startedAt: null, summary: 'cancelled: shift closed' }, failedRun('4'), failedRun('3'), failedRun('2'), failedRun('1')];
  const released = { ...shift(text), budgetUsd: 8, spentUsd: 0, reservedUsd: 0 };
  const detailed = detailReason({ item: item(text, { latestShift: released }), shifts: [released], runs, events: [{ id: '1', action: 'work_item.needs_human', detail: { reason: 'the budget could not fund the next round; a person is asked to take over' } }] });
  assert.match(detailed.sentence, /4 Runs failed first: the model gateway failed, which is infrastructure, not the agent\./);
  assert.match(detailed.sentence, new RegExp(`Ploeg has since released that hold, so US\\$${space}8,00 of the budget is free again\\.`));
  assert.equal(detailed.fix, 'Check the gateway keys, quotas and provider status. The budget itself was not the problem.');
  assert.equal(detailed.headline, null, 'Ploeg’s budget sentence only repeats Unfold’s');
  assert.equal(detailed.run.id, '4', 'the evidence is the newest failed writer Run');
  const stillHeld = detailReason({ item: item(text, { latestShift: { ...released, reservedUsd: 8 } }), shifts: [{ ...released, reservedUsd: 8 }], runs, events: [] });
  assert.doesNotMatch(stillHeld.sentence, /released/, 'a hold that is still there is not reported as released');
});

test('Ploeg’s own held-budget close reason reads as held, never as a budget that ran out', () => {
  const text = 'budget held by unsettled runs: pool 8.00, spent 0.00, held 8.00';
  assert.deepEqual(parseBudgetReason(text), { pool: 8, spent: 0, reserved: 8 });
  const reason = listReason(item(text));
  assert.equal(reason.chip, 'Budget held, not spent');
  assert.equal(reason.sentence, `Ploeg stopped because the attempt’s US$${space}8,00 budget is held, not spent: US$${space}8,00 is still held for finished Runs whose spend Ploeg could not settle within a day.`);
  assert.equal(closeReasonLabel(text), `The US$${space}8,00 budget is still held, not spent`);
});

test('a reason code this Unfold does not know is named as unrecognised, never hidden', () => {
  const reason = listReason(item('operator_teleported'));
  assert.deepEqual([reason.code, reason.chip], ['unrecognised', 'Unrecognised: operator_teleported']);
  assert.equal(reason.sentence, 'Ploeg recorded the reason code “operator_teleported”, which this version of Unfold does not recognise.');
  assert.equal(reason.glyph, 'help-circle');
  assert.equal(listReason(item('operator abort')).code, 'unknown', 'free text stays a recorded sentence');
});

test('a Work Item an Unfold session drives never offers a restart in its tracker, whatever its Shift says', () => {
  const sessionShift = extra => ({ ...shift(''), branch: 'operator/2c9a3315', ...extra });
  const open = listReason(item('', { latestShift: sessionShift({ closedAt: null }) }));
  assert.deepEqual([open.code, open.chip, open.requeue, open.action], ['operator_stopped', 'Session stopped', '', open.fix]);
  assert.match(open.fix, /linked session/);
  assert.equal(open.glyph, 'sessions');
  assert.equal(listReason(item('', { latestShift: sessionShift({ closeReason: 'Illustrative free text.' }) })).code, 'operator_stopped');
  assert.equal(listReason(item('', { latestShift: sessionShift({ closeReason: 'operator_failed' }) })).code, 'operator_failed', 'a session code keeps its own words');
  assert.equal(listReason({ id: '245', state: 'needs_human', closeReason: null, latestShift: { round: 0, branch: 'operator/2c9a3315', closeReason: '', budgetUsd: 1, spentUsd: 0, reservedUsd: 0.25, closedAt: null } }).requeue, '', 'a Now row offers no Try again');
  assert.equal(listReason(item('', { latestShift: { ...shift(''), closedAt: null } })).code, 'unknown', 'an agent Shift still reads as stopped');
  assert.equal(sessionDriven(item('', { latestShift: sessionShift({}) })), true);
  assert.equal(sessionDriven(item('')), false);
  assert.equal(sessionDriven({ latestShift: null }), false);
});

test('an open session Shift reads as the session code Ploeg recorded in the detail', () => {
  const open = { ...shift(''), branch: 'operator/2c9a3315', closedAt: null };
  const detail = code => detailReason({ item: item('', { latestShift: open }), shifts: [open], runs: [], events: [{ id: '5', action: 'work_item.needs_human', detail: { reason: code } }] });
  assert.deepEqual([detail('operator_expired').code, detail('operator_expired').chip, detail('operator_expired').requeue], ['operator_expired', 'Session lost contact', '']);
  assert.equal(detail('plan_exhausted').code, 'operator_stopped', 'a non-session code cannot make a session item restartable');
});

test('an open Shift whose needs-human event carries an operator code reads as that code in the detail', () => {
  const open = { ...shift(''), closedAt: null };
  const detail = code => detailReason({ item: item('', { latestShift: open }), shifts: [open], runs: [], events: [{ id: '5', action: 'work_item.needs_human', detail: { reason: code } }] });
  const interrupted = detail('operator_interrupted');
  assert.deepEqual([interrupted.code, interrupted.chip, interrupted.headline], ['operator_interrupted', 'Session interrupted', null]);
  assert.match(interrupted.fix, /deliver work its reviewer approved, run it again, or cancel it/);
  assert.equal(detail('operator_expired').chip, 'Session lost contact');
  assert.equal(detail('operator_paused').chip, 'Session paused');
  assert.equal(detail('operator_waiting_input').chip, 'Session needs an answer');
  const failed = detail('operator_failed');
  assert.deepEqual([failed.chip, failed.requeue, failed.action], ['Session failed', '', failed.fix], 'the session page starts it again, so no tracker step follows');
  assert.match(failed.fix, /try it again, start it over as a new session, or close this Work Item/);
  assert.equal(detail('operator_interrupted').requeue, '');
  assert.deepEqual([detail('operator_vanished').code, detail('operator_vanished').chip], ['unrecognised', 'Unrecognised: operator_vanished']);
  assert.equal(detail('A person should look at this.').headline, 'A person should look at this.', 'free text stays a quoted headline');
});

test('an approved Work Item whose pull request is still open waits for your merge, not for a closed pull request', () => {
  const open = item('review_approved', { pullRequestState: 'open', pullRequestUrl: 'https://forge.test/pulls/840' });
  const reason = listReason(open);
  assert.equal(reason.code, 'approved_to_merge');
  assert.equal(reason.chip, 'Approved: merge it');
  assert.equal(reason.requeue, '', 'merging is the next step, not a new assignment');
  assert.equal(approvedToMerge(open), true);
  assert.equal(waitingGroup(open), 'review', 'it sits with what you decide');
  assert.equal(listReason(item('review_approved', { pullRequestState: 'merged' })).chip, 'Merged');
  assert.equal(listReason(item('review_approved', { pullRequestState: 'closed' })).chip, 'Pull request closed');
  assert.equal(listReason(item('review_approved')).chip, 'Pull request closed', 'an unknown pull request keeps the old reading');
  assert.equal(waitingGroup(item('review_approved', { pullRequestState: 'closed' })), 'needs');
  const approved = { item: item('review_approved'), shifts: [], runs: [], events: [{ id: '9', action: 'work_item.needs_human', detail: { reason: 'the reviewer approved; a person is asked to merge' } }] };
  assert.equal(detailReason(approved).chip, 'Approved: merge it', 'the Work Item page reads Ploeg\'s own words');
  assert.equal(detailReason(approved).headline, null);
});

test('a pull request that merged after Ploeg stopped reads Merged whatever stopped the work, and asks for nothing that spends', () => {
  const merged = { pullRequest: { mergedAt: '2026-09-30T11:00:00Z' } };
  for (const closeReason of ['run stuck: builder round 2', 'question_for_person', 'fix_round_cap_reached', 'budget exhausted: pool $1.00, spent $0.90, reserved $0.05', 'ci_not_passed']) {
    const reason = listReason(item(closeReason, merged));
    assert.deepEqual([reason.code, reason.chip, reason.requeue, retryable(reason)], ['merged_untracked', 'Merged', '', false], closeReason);
  }
  assert.equal(chip('run stuck: builder round 2', { ...merged, question: { typed: true } }), 'Merged', 'an open question no longer matters');
  assert.equal(chip('credential_leak', merged), 'Credential leaked', 'a leaked credential still has to be rotated');
  assert.equal(chip('run stuck: builder round 2', { pullRequest: { mergedAt: '2026-09-30T08:00:00Z' } }), 'Agent is stuck', 'work started again after the merge stopped for its own reason');
  assert.equal(chip('run stuck: builder round 2', { pullRequest: {} }), 'Agent is stuck');

  const stuck = { item: item('run stuck: builder round 2', merged), shifts: [shift('run stuck: builder round 2')], runs: [{ id: '4', shiftId: '9', role: 'builder', round: 2, writes: true, state: 'finished', outcome: 'stuck', stuckReason: 'the rebase conflicts' }], events: [{ id: '9', action: 'work_item.needs_human', detail: { reason: 'shift stopped: builder reported stuck in round 2' } }] };
  const reason = detailReason(stuck);
  assert.deepEqual([reason.chip, reason.headline, reason.run], ['Merged', null, null]);
  assert.equal(waitingQuestion(stuck, reason), null, 'Now and the Work Item page offer no Answer');
});

const cloneOutput = 'Cloning into \'/mnt/ci-shared/work/28\'...\nfatal: unable to access \'https://forge.test/acme/unfold.git/\': Resolving timed out after 300003 milliseconds';
const cloneDetail = (stuckReason, { summary = 'git clone failed', headline = 'shift stopped: builder reported stuck in round 1 — git clone failed' } = {}) => ({
  item: item('run stuck: builder round 1'),
  shifts: [shift('run stuck: builder round 1')],
  runs: [{ id: '51', shiftId: '9', role: 'builder', round: 1, writes: true, state: 'finished', outcome: 'stuck', stuckReason, summary, failureReason: null }],
  events: headline ? [{ id: '3', action: 'work_item.needs_human', detail: { reason: headline } }] : [],
});

test('a clone failure is told from Ploeg’s own words only, and its cause from the git output', () => {
  assert.equal(cloneFailure({ stuckReason: cloneOutput, summary: 'git clone failed' }), 'unreachable');
  assert.equal(cloneFailure({ stuckReason: cloneOutput, summary: '' }), 'unreachable', 'git’s own Cloning into … fatal: output is enough');
  assert.equal(cloneFailure({ stuckReason: 'fatal: unable to access …: Could not resolve host: forge.test', summary: '' }, 'shift stopped: builder reported stuck in round 1 — git clone failed'), 'unreachable', 'Ploeg’s sentence is enough when the output tail lost its first line');
  for (const words of ['Failed to connect to forge.test port 443: Connection refused', 'Connection timed out after 300001 milliseconds']) assert.equal(cloneFailure({ stuckReason: `fatal: unable to access: ${words}`, summary: 'git clone failed' }), 'unreachable', words);
  for (const words of ['fatal: Authentication failed for \'https://forge.test/acme/unfold.git/\'', 'fatal: could not read Username for \'https://forge.test\': terminal prompts disabled', 'remote: Repository not found.', 'fatal: unable to access: The requested URL returned error: 403']) assert.equal(cloneFailure({ stuckReason: words, summary: 'git clone failed' }), 'access', words);
  assert.equal(cloneFailure({ stuckReason: 'fatal: destination path already exists and is not an empty directory.', summary: 'git clone failed' }), 'unknown');
  assert.equal(cloneFailure({ stuckReason: '', summary: 'git clone failed' }), 'unknown');
  assert.equal(cloneFailure({ stuckReason: 'I tried to vendor the submodule but git clone failed with Could not resolve host. Should I skip it?', summary: 'The submodule cannot be fetched.' }, 'shift stopped: builder reported stuck in round 1 — The submodule cannot be fetched.'), null, 'an agent’s own prose about a clone stays a question');
  assert.equal(cloneFailure({ stuckReason: 'The acceptance criteria contradict each other.', summary: '' }), null);
  assert.equal(cloneFailure(null), null);
});

const brokenAgent = (summary, stuckReason, { role = 'builder', failureReason = 'agent_error' } = {}) => ({
  item: item(`run stuck: ${role} round 1`),
  shifts: [shift(`run stuck: ${role} round 1`)],
  runs: [{ id: '52', shiftId: '9', role, round: 1, writes: true, state: 'finished', outcome: 'stuck', stuckReason, summary, failureReason }],
  events: [{ id: '3', action: 'work_item.needs_human', detail: { reason: `shift stopped: ${role} reported stuck in round 1 — ${summary}` } }],
});

test('an agent that the system killed is no question to a person: it needs memory', () => {
  const ploeg = 'The system killed the agent before it finished. The usual cause is memory.';
  const detail = brokenAgent('openhands run was killed before it finished', `${ploeg}\n\nnpm test\nrunning 400 tests`);
  const reason = detailReason(detail);
  assert.deepEqual([reason.code, reason.chip, reason.variant, reason.headline], ['run_stuck', 'Agent is stuck', 'agent_failed', null]);
  assert.equal(reason.sentence, 'The builder’s Run stopped in Round 1: the system killed the agent. It asks you nothing, and an answer cannot fix it.');
  assert.match(reason.fix, /more memory: executor\.workerResources/);
  assert.match(reason.caution, /until the agent may use more memory/);
  assert.equal(waitingQuestion(detail, reason), null);
  assert.deepEqual(runFailureText(detail.runs[0]), { reason: ploeg, output: 'npm test\nrunning 400 tests', outputLabel: 'Last lines it printed' });
  assert.equal(runFailure({ ...detail.runs[0], summary: 'acp agent was killed before answering the prompt' }).label, 'The system killed the agent');
});

test('an agent that broke is no question to a person, and a Team without Roles reads right', () => {
  const crashed = brokenAgent('exec run failed', 'Segmentation fault', { role: '' });
  const reason = detailReason(crashed);
  assert.equal(reason.sentence, 'The Run stopped in Round 1: the agent exited with an error. It asks you nothing, and an answer cannot fix it.');
  assert.equal(reason.caution, '');
  assert.equal(waitingQuestion(crashed, reason), null);
  const silent = detailReason(brokenAgent('openhands run was stopped', 'no output for 10m', { failureReason: 'idle' }));
  assert.match(silent.sentence, /the agent went silent/);
  const asked = brokenAgent('Needs a decision.', 'Should the export include archived rows?', { failureReason: null });
  assert.equal(waitingQuestion(asked, detailReason(asked)).text, 'Should the export include archived rows?');
});

test('a repository Ploeg refuses is no question to a person: the page says what is wrong with it', () => {
  const detail = brokenAgent('target not ready', 'target "app" is not ready: acme/app is archived', { role: 'reviewer', failureReason: null });
  const reason = detailReason(detail);
  assert.deepEqual([reason.code, reason.chip, reason.variant, reason.headline], ['run_stuck', 'Agent is stuck', 'repository_refused', null]);
  assert.equal(reason.sentence, 'Ploeg did not start the reviewer in Round 1: acme/app is archived. It asks you nothing, and an answer cannot fix it.');
  assert.match(reason.fix, /Repair the repository on the forge/);
  assert.match(reason.caution, /until the repository is repaired/);
  assert.equal(waitingQuestion(detail, reason), null);
  const quoted = brokenAgent('Needs a decision.', 'target "app" is not ready: should I wait?', { failureReason: null });
  assert.equal(detailReason(quoted).variant, null);
  assert.match(waitingQuestion(quoted, detailReason(quoted)).text, /should I wait/);
});

test('a Run after which Ploeg could not read the forge is no question to a person, with and without a failure reason', () => {
  for (const failureReason of [null, 'infra_node']) {
    const detail = brokenAgent('Ploeg could not confirm what the writer delivered', 'Ploeg could not read the forge, so whether this Run pushed or opened a pull request is unknown: no such host', { failureReason });
    const reason = detailReason(detail);
    assert.deepEqual([reason.code, reason.variant, reason.headline], ['run_stuck', 'agent_failed', null]);
    assert.equal(reason.sentence, 'The builder’s Run stopped in Round 1: Ploeg could not read the forge after the Run. It asks you nothing, and an answer cannot fix it.');
    assert.match(reason.fix, /at the address Ploeg uses\. Then look there for a pull request/);
    assert.match(reason.caution, /until Ploeg can read the forge/);
    assert.equal(waitingQuestion(detail, reason), null);
  }
});

test('a change that never reached a person is no question: the page says where it got lost and what to do', () => {
  const lost = (summary, stuckReason) => { const detail = brokenAgent(summary, stuckReason, { failureReason: null }); const reason = detailReason(detail); assert.deepEqual([reason.code, reason.variant, reason.headline, waitingQuestion(detail, reason), retryable(reason)], ['run_stuck', 'not_delivered', null, null, true], summary); return reason; };
  const left = lost('the writer changed the checkout but delivered none of it', 'the writer opened no pull request, but its checkout differs from 0efd3c10fd82 and branch agent/T-1 on the forge did not move. 1 commit(s) not on the forge: d6622b8 feat: free delivery');
  assert.equal(left.sentence, 'The builder changed the code in Round 1 but never handed the change in, so there is nothing new to review. A new attempt makes the change again.');
  assert.equal(left.action, 'Nothing on the task has to change. Then assign the task to the Team again in Vikunja.');
  assert.equal(left.caution, '');
  const refused = lost("the writer's push was refused", "the writer's last push did not arrive, the forge refused it: the subject must end with the ticket. For example (T-1) (pre-receive hook declined). The writer opened no pull request, but its checkout differs from 0efd3c10fd82 and branch agent/T-1 on the forge did not move. 1 commit(s) not on the forge: d6622b8 feat");
  assert.equal(refused.sentence, 'The builder made a change in Round 1, but the forge refused it: the subject must end with the ticket. For example (T-1) (pre-receive hook declined). There is nothing new to review.');
  assert.match(refused.caution, /refused again/);
  assert.match(lost('the writer pushed its branch but opened no pull request', 'the work is on branch agent/T-1 at commit d6622b8, but no pull request was opened for it, so there is nothing to review yet.').sentence, /on branch agent\/T-1 but opened no pull request/);
  assert.match(lost('the writer opened a pull request without a change', 'the pull request is empty: branch agent/T-1 is still at d6622b8, where the writer started.').fix, /close the pull request and the task/);
  const elsewhere = lost('the pull request targets another branch than this work', 'pull request 7 (https://forge.test/acme/app/-/merge_requests/7) merges agent/T-1 into release/1.2, but this work is for main. No agent started: it would work from main.');
  assert.deepEqual([elsewhere.sentence, elsewhere.fix], ['Pull request #7 merges into release/1.2, but this work is for main.', 'Point the pull request at main, or finish it yourself.']);
  const own = brokenAgent('the writer needs a price', 'the work is on branch agent/T-1 at commit d6622b8: which price?', { failureReason: null });
  assert.equal(detailReason(own).variant, null);
  assert.match(waitingQuestion(own, detailReason(own)).text, /which price/);
});

test('a stuck Run whose clone failed says the Work Item is not at fault, names the cause and keeps the list’s chip', () => {
  const unreachable = detailReason(cloneDetail(cloneOutput));
  assert.deepEqual([unreachable.code, unreachable.chip, unreachable.variant], ['run_stuck', 'Agent is stuck', 'clone_failed']);
  assert.equal(unreachable.sentence, 'Not the Work Item’s fault: the cluster could not reach the repository’s host, so the builder’s Run stopped in Round 1 before any agent work was tried. It asks you nothing, and an answer cannot fix it.');
  assert.equal(unreachable.fix, 'Check DNS and the network from the cluster to the repository’s host, not the ticket.');
  assert.equal(unreachable.action, `${unreachable.fix} Then assign the task to the Team again in Vikunja.`);
  assert.equal(unreachable.run.text, cloneOutput, 'the git output stays the Run’s own words');
  assert.equal(unreachable.headline, null, 'Ploeg’s sentence only repeats the cause');
  const access = detailReason(cloneDetail('remote: Repository not found.\nfatal: repository \'https://forge.test/acme/unfold.git/\' not found'));
  assert.equal(access.sentence, 'Not the Work Item’s fault: the forge refused the bot’s access to the repository, so the builder’s Run stopped in Round 1 before any agent work was tried. It asks you nothing, and an answer cannot fix it.');
  assert.equal(access.fix, 'Give the bot user read access to the repository and check the Secret reference for its token, not the ticket.');
  const other = detailReason(cloneDetail('fatal: early EOF'));
  assert.equal(other.sentence, 'Not the Work Item’s fault: the repository could not be cloned, so the builder’s Run stopped in Round 1 before any agent work was tried. It asks you nothing, and an answer cannot fix it.');
  assert.equal(other.fix, 'Read the git output on that Run and fix what stopped the clone, not the ticket.');
  const asked = detailReason(cloneDetail('Should the export include archived rows?', { summary: 'Needs a decision on archived rows.', headline: 'shift stopped: builder reported stuck in round 1 — Needs a decision on archived rows.' }));
  assert.deepEqual([asked.variant, asked.sentence], [null, 'The builder reported that it cannot finish in Round 1 without a person.']);
});

test('Try again is offered for a reason that names a restart, never for one its own action answers', () => {
  const stopped = code => listReason({ id: '1', state: 'needs_human', provider: 'vikunja', closeReason: code });
  for (const code of ['plan_exhausted', 'fix_round_cap_reached', 'budget_exhausted_before_fix_round', 'checks_not_passed', 'writing_run_failed_repeatedly', 'writing_run_killed_repeatedly', 'run stuck: builder in round 1']) assert.equal(retryable(stopped(code)), true, code);
  assert.equal(retryable(listReason({ id: '1', state: 'stale', attempts: 3 })), true, 'a Work Item Ploeg stopped retrying');
  for (const code of ['question_for_person', 'taken_over', 'operator_failed', 'operator_interrupted', 'operator_paused']) assert.equal(retryable(stopped(code)), false, code);
  assert.equal(retryable(listReason({ id: '1', state: 'needs_human', closeReason: 'review_approved', pullRequestState: 'open' })), false, 'approved: merging finishes it');
  assert.equal(retryable(listReason({ id: '1', state: 'needs_human', closeReason: 'review_approved', pullRequestState: 'merged' })), false, 'merged: closing the task finishes it');
  assert.equal(retryable(listReason({ id: '1', state: 'needs_human', closeReason: 'plan_exhausted', latestShift: { branch: 'operator/s1', closeReason: 'plan_exhausted', closedAt: '2026-10-01T10:00:00Z' } })), false, 'a session drives it');
  assert.equal(retryable(listReason({ id: '1', state: 'awaiting_review', ci: { state: 'failure' } })), false, 'a pull request in review is not restarted');
  assert.equal(retryable(null), false);
});

test('a Try again after a failed clone warns by cause, and no other reason does', () => {
  const unreachable = detailReason(cloneDetail(cloneOutput));
  assert.equal(unreachable.cause, 'unreachable');
  assert.equal(retryCaution(unreachable), 'The Run fails again if the cluster still cannot reach the repository’s host.');
  const access = detailReason(cloneDetail('remote: Repository not found.\nfatal: repository \'https://forge.test/acme/unfold.git/\' not found'));
  assert.equal(access.cause, 'access');
  assert.equal(retryCaution(access), 'Nothing changed since it failed, so the same result is likely unless the cause was fixed.');
  const other = detailReason(cloneDetail('fatal: early EOF'));
  assert.equal(other.cause, 'unknown');
  assert.equal(retryCaution(other), 'Nothing changed since it failed, so the same result is likely unless the cause was fixed.');
  assert.equal(retryable(unreachable), true, 'the restart is warned about, never blocked');
  const budget = detailReason({ item: { id: '1', state: 'needs_human', provider: 'vikunja', closeReason: 'budget_exhausted_before_fix_round' }, runs: [], events: [] });
  assert.deepEqual([budget.variant, budget.cause, retryCaution(budget), budget.caution], [null, null, '', '']);
  assert.deepEqual([unreachable.caution, access.caution], [retryCaution(unreachable), retryCaution(access)], 'the detail reason carries its caution');
  assert.equal(retryCaution(null), '');
});

test('an infrastructure cause warns with one sentence, shared by Now and the Work Item page', () => {
  const sentence = owner => `Not the Work Item’s fault. Trying again is likely to fail the same way until ${owner} is healthy, so check Status first.`;
  const killed = listReason({ id: '1', state: 'needs_human', closeReason: 'writing_run_killed_repeatedly' });
  const stale = listReason({ id: '1', state: 'stale', infraFailures: 10 });
  assert.deepEqual([stale.code, retryCaution(killed), retryCaution(stale)], ['stale_infrastructure', sentence('the cluster'), sentence('the cluster')]);
  const capped = listReason({ id: '1', state: 'needs_human', closeReason: 'fix_round_cap_reached' });
  assert.equal(retryCaution(capped), '');
  assert.equal(retryCaution(capped, { infra: true, owner: 'the model gateway' }), sentence('the model gateway'), 'failed Runs that all failed on infrastructure name the part');
  assert.equal(retryCaution(capped, { infra: true, owner: '' }), sentence('the cluster'));
  assert.equal(retryCaution(capped, { infra: false, owner: 'the agent configuration' }), '');
  assert.deepEqual([infraFault(killed), infraFault(capped), infraFault(capped, { infra: true, owner: 'the model gateway' })], [{ owner: 'the cluster' }, null, { owner: 'the model gateway' }]);

  const failed = (failureReason, extra = {}) => ({ outcome: 'failed', failureReason, ...extra });
  assert.deepEqual(failedRunsFault([failed('infra_llm'), failed('lease_lost')]), { infra: true, owner: 'the model gateway' }, 'the newest failed Run names the owner');
  assert.deepEqual(failedRunsFault([failed('infra_node'), failed('agent_error')]), { infra: false, owner: 'the cluster' }, 'one agent failure and it is no longer only infrastructure');
  assert.deepEqual(failedRunsFault([failed('infra_node'), failed('agent_error', { shadow: true }), { outcome: 'pr_opened' }]), { infra: true, owner: 'the cluster' }, 'shadow Runs and Runs that did not fail are left out');
  assert.equal(failedRunsFault([{ outcome: 'stuck' }]), null);
  assert.equal(failedRunsFault(null), null);

  const detail = (closeReason, runs) => ({ item: { id: '1', state: 'needs_human', provider: 'vikunja', latestShift: { id: '9', closeReason, closedAt: '2026-10-01T10:00:00Z' } }, shifts: [{ id: '9', closeReason, closedAt: '2026-10-01T10:00:00Z' }], runs, events: [] });
  const run = (id, shiftId, failureReason) => ({ id, shiftId, role: 'builder', round: 1, writes: true, state: 'finished', outcome: 'failed', failureReason });
  assert.equal(detailReason(detail('writing_run_killed_repeatedly', [])).caution, sentence('the cluster'), 'the reason code alone is enough');
  assert.equal(detailReason(detail('writing_run_failed_repeatedly', [run('3', '9', 'infra_llm'), run('2', '9', 'infra_llm')])).caution, sentence('the model gateway'), 'the failed Runs of the latest Shift');
  assert.equal(detailReason(detail('writing_run_failed_repeatedly', [run('3', '9', 'agent_error'), run('2', '8', 'infra_llm')])).caution, '', 'an earlier attempt’s infrastructure fault does not count');
  assert.equal(detailReason(detail('question_for_person', [run('3', '9', 'infra_llm')])).caution, '', 'no caution where Try again is not offered');
});
