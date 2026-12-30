import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deliveryGated, deliveryStatus, gateProgress } from '../public/core/delivery-gate.js';
import { changesSource, checkSummary, summaryFacts } from '../public/core/session-evidence.js';
import { sessionGroup, sessionLine, listStatus } from '../public/core/session-list.js';
import { askedForChanges, askedForChangesFate, askedForChangesTitle } from '../public/core/session-outcome.js';
import { remediationSteps, retryHold, stoppedPath } from '../public/core/session-recovery.js';
import { parseDiff } from '../public/core/unified-diff.js';
import { deliveryPart, deliveryStanding } from '../public/screens/session/delivery.js';
import { standingPart } from '../public/screens/session/standing.js';
import { words } from './markup-support.mjs';

const demoDiff = `diff --git a/src/order.js b/src/order.js
index 1d029ed..1a31590 100644
--- a/src/order.js
+++ b/src/order.js
@@ -1,6 +1,6 @@
 export function moneyToCents(amount) {
   if (!Number.isFinite(amount) || amount < 0) throw new TypeError('Amount must be a finite non-negative number');
-  return Math.round(amount * 100);
+  return Math.round((amount + Number.EPSILON) * 100);
 }

 export function orderTotal(items) {
`;

const baseline = `Command: node --test test/order.test.js
Exit code: 1
Duration: 58 ms
Runtime: deterministic demo (no model calls)

✖ rounds a half cent upward for the reported 1.005 fixture (0.816178ms)
✖ rounds ordinary prices and sums item quantities in integer cents (0.139541ms)
✔ rejects invalid input rather than inventing totals (0.25104ms)
ℹ tests 3
ℹ suites 0
ℹ pass 1
ℹ fail 2

✖ failing tests:

test at test/order.test.js:5:1
✖ rounds a half cent upward for the reported 1.005 fixture (0.816178ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
`;

test('a unified diff becomes files with counts, numbered lines and no repeated headers', () => {
  const [file, ...rest] = parseDiff(demoDiff);
  assert.equal(rest.length, 0);
  assert.equal(file.path, 'src/order.js');
  assert.deepEqual([file.added, file.removed], [1, 1]);
  assert.deepEqual(file.lines.map(line => line.kind), ['hunk', 'context', 'context', 'del', 'add', 'context', 'context', 'context']);
  assert.deepEqual(file.lines.find(line => line.kind === 'del'), { kind: 'del', text: '-  return Math.round(amount * 100);', old: 3, new: null });
  assert.deepEqual(file.lines.find(line => line.kind === 'add'), { kind: 'add', text: '+  return Math.round((amount + Number.EPSILON) * 100);', old: null, new: 3 });
  assert.deepEqual(file.lines.at(-1), { kind: 'context', text: ' export function orderTotal(items) {', old: 6, new: 6 });
  assert(!file.lines.some(line => /^(diff --git|index |--- |\+\+\+ )/.test(line.text)));
});

test('a diff names new files, keeps hunk text that looks like a header, and splits several files', () => {
  const files = parseDiff('diff --git a/a.md b/a.md\nnew file mode 100644\n--- /dev/null\n+++ b/a.md\n@@ -0,0 +1,2 @@\n+++ not a header\n+second\ndiff --git a/b.js b/b.js\n--- a/b.js\n+++ b/b.js\n@@ -10,2 +10,1 @@\n-gone\n kept\n\\ No newline at end of file\n');
  assert.deepEqual(files.map(file => [file.path, file.added, file.removed]), [['a.md', 2, 0], ['b.js', 0, 1]]);
  assert.deepEqual(files[0].lines.map(line => line.kind), ['note', 'hunk', 'add', 'add']);
  assert.equal(files[0].lines[2].text, '+++ not a header');
  assert.deepEqual(files[1].lines.slice(1).map(line => [line.kind, line.old, line.new]), [['del', 10, null], ['context', 11, 10], ['note', null, null]]);
  assert.deepEqual(parseDiff(''), []);
});

test('a binary file in a patch reads as one note instead of its encoded payload', () => {
  const [image, text] = parseDiff('diff --git a/logo.png b/logo.png\nindex 1111111..2222222 100644\nGIT binary patch\nliteral 12\nTcmZ?l%Ft|ri}v<\n\nliteral 0\nHcmV?d00001\n\ndiff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n');
  assert.equal(image.path, 'logo.png');
  assert.deepEqual(image.lines, [{ kind: 'note', text: 'Binary file changed; its contents are not shown.', old: null, new: null }]);
  assert.deepEqual([text.path, text.added, text.removed], ['a.txt', 1, 1]);
});

test('Changes reads recorded diffs first and falls back to the repository snapshot only when it holds a patch', () => {
  const ready = { status: 'ready', formats: ['bundle', 'patch', 'manifest'] };
  assert.equal(changesSource({ artifacts: [{ kind: 'diff' }], candidate: ready }), 'artifacts');
  assert.equal(changesSource({ artifacts: [{ kind: 'summary' }, { kind: 'test' }], candidate: ready }), 'snapshot');
  assert.equal(changesSource({ artifacts: [], candidate: { status: 'ready', formats: ['bundle'] } }), 'none');
  assert.equal(changesSource({ artifacts: [], candidate: { status: 'unavailable', formats: ['patch'] } }), 'none');
  assert.equal(changesSource({ artifacts: [] }), 'none');
});

test('a recorded node --test run reads as its header, totals and each test once', () => {
  const summary = checkSummary(baseline);
  assert.equal(summary.command, 'node --test test/order.test.js');
  assert.equal(summary.exitCode, 1);
  assert.equal(summary.duration, '58 ms');
  assert.deepEqual([summary.tests, summary.pass, summary.fail], [3, 1, 2]);
  assert.deepEqual(summary.cases, [
    { passed: false, name: 'rounds a half cent upward for the reported 1.005 fixture' },
    { passed: false, name: 'rounds ordinary prices and sums item quantities in integer cents' },
    { passed: true, name: 'rejects invalid input rather than inventing totals' },
  ]);
});

test('TAP output and output without a header still summarise, and unknown values stay unknown', () => {
  const tap = checkSummary('TAP version 13\nok 1 - adds\nnot ok 2 - rounds\n  ---\n# tests 2\n# pass 1\n# fail 1\n');
  assert.deepEqual([tap.tests, tap.pass, tap.fail, tap.exitCode, tap.command], [2, 1, 1, null, null]);
  assert.deepEqual(tap.cases, [{ passed: true, name: 'adds' }, { passed: false, name: 'rounds' }]);
  assert.deepEqual(checkSummary('npm ERR! missing script: test\nExit code: nope'), { command: null, exitCode: null, duration: null, runtime: null, tests: null, pass: null, fail: null, cases: [] });
});

test('a handoff summary separates its leading facts from the prose after them', () => {
  assert.deepEqual(summaryFacts('Runtime: deterministic demo (no model)\nVerdict: approve\nDiff inspected: true\nScope: the supplied rounding fixture only.\nNo merge was performed.'), {
    facts: [['Runtime', 'deterministic demo (no model)'], ['Verdict', 'approve'], ['Diff inspected', 'true'], ['Scope', 'the supplied rounding fixture only.']],
    rest: 'No merge was performed.',
  });
  assert.deepEqual(summaryFacts('The reviewer found no issues.\nVerdict: approve'), { facts: [], rest: 'The reviewer found no issues.\nVerdict: approve' });
});

test('Try again is offered only when Unfold knows whether the first prompt reached the agent and its spend is reconciled', () => {
  const failed = (promptAcceptance, costStatus = 'settled') => ({ status: 'failed', costStatus, failure: { category: 'runtime_failure', stage: 'execution', promptAcceptance } });
  assert.equal(retryHold(failed('not_submitted')), null);
  assert.equal(retryHold(failed('rejected')), null);
  assert.equal(retryHold(failed('accepted')), null);
  assert.equal(retryHold(failed('unknown')), 'submission');
  assert.equal(retryHold(failed('unknown', 'unknown')), 'submission');
  assert.equal(retryHold({ status: 'failed', costStatus: 'settled' }), 'submission');
  assert.equal(retryHold(failed('not_submitted', 'unknown')), 'spend');
});

test('a failed session Ploeg ran is never offered Try again, because the server refuses to start it again', () => {
  const failed = extra => ({ status: 'failed', costStatus: 'settled', failure: { category: 'workspace_setup', stage: 'workspace', promptAcceptance: 'not_submitted' }, ...extra });
  assert.equal(retryHold(failed({ execution: { workItemId: '42' } })), 'ploeg');
  assert.equal(retryHold(failed(), { sharedExecution: true }), 'ploeg');
  assert.equal(retryHold(failed({ execution: { workItemId: '42' }, costStatus: 'unknown' })), 'ploeg', 'reconciling spend never makes it restartable');
  assert.equal(retryHold(failed(), { sharedExecution: false }), null);
});

test('a remediation becomes numbered steps, one per instruction, with statements kept as context', () => {
  assert.deepEqual(remediationSteps('Do not resubmit the prompt. Confirm the remote turn has stopped, inspect its evidence and reconcile gateway spend before deciding whether to start new work.'), {
    steps: ['Do not resubmit the prompt.', 'Confirm the remote turn has stopped.', 'Inspect its evidence.', 'Reconcile gateway spend before deciding whether to start new work.'],
    notes: [],
  });
  assert.deepEqual(remediationSteps('Check the registered repository, clone access, workspace storage and provisioning policy. Inspect restricted infrastructure logs using the session identifier.').steps, ['Check the registered repository, clone access, workspace storage and provisioning policy.', 'Inspect restricted infrastructure logs using the session identifier.']);
  assert.deepEqual(remediationSteps('The session was stopped and its gateway credential revoked. Check the gateway route for the model and the workbench policy before starting new work.'), {
    steps: ['Check the gateway route for the model and the workbench policy before starting new work.'],
    notes: ['The session was stopped and its gateway credential revoked.'],
  });
  assert.deepEqual(remediationSteps('Authorize more budget and resume. The gateway settles the spend it already recorded within a minute.'), { steps: ['Authorize more budget.', 'Resume.'], notes: ['The gateway settles the spend it already recorded within a minute.'] });
  assert.deepEqual(remediationSteps('<img src=x onerror=alert(1)>'), { steps: [], notes: ['<img src=x onerror=alert(1)>'] });
  assert.deepEqual(remediationSteps(undefined), { steps: [], notes: [] });
});

test('the list groups sessions by what they need and says where each one stands without repeating its state', () => {
  const runs = [{ roleName: 'Implementer', mode: 'write', status: 'completed' }, { roleName: 'Reviewer', mode: 'read', status: 'completed', verdict: 'approve' }];
  const review = { decision: 'accepted', byName: 'Ryan', at: '2026-09-30T10:00:00Z' };
  assert.equal(sessionGroup({ status: 'completed', runs }), 'needs');
  assert.equal(sessionLine({ status: 'completed', runs }), 'Agent approved');
  assert.equal(sessionGroup({ status: 'completed', review, runs }), 'done');
  assert.equal(sessionLine({ status: 'completed', review, runs }), 'Accepted by Ryan');
  assert.equal(sessionLine({ status: 'completed', review: { ...review, decision: 'rejected' }, runs }), 'Rejected by Ryan');
  assert.equal(sessionGroup({ status: 'waiting_input', runs: [] }), 'needs');
  assert.equal(sessionLine({ status: 'waiting_input', runs: [{ roleName: 'Reviewer', status: 'waiting_input' }] }), 'Reviewer is waiting for you');
  assert.equal(sessionLine({ status: 'running', runs: [{ roleName: 'Implementer', status: 'running' }] }), 'Implementer is working');
  assert.equal(sessionLine({ status: 'failed', failure: { stage: 'prompt' }, runs: [] }), 'Prompt submission failed');
  for (const status of ['queued', 'paused', 'running', 'exporting']) assert.equal(sessionGroup({ status, runs: [] }), 'active', status);
  for (const status of ['queued', 'paused', 'cancelled']) assert.equal(sessionLine({ status, runs: [] }), '', status);
  assert.equal(sessionGroup({ status: 'cancelled', runs: [] }), 'done');
});

const gated = (overrides = {}) => ({
  session: { id: 'abc', status: 'completed', repositoryId: 'order-service', execution: { workItemId: '105' }, candidate: { status: 'ready' } },
  bootstrap: { deliveryRepositories: ['order-service'], user: { role: 'operator' } },
  canOperate: true, delivery: null, deliveryError: '', deliveryBusy: false,
  ...overrides,
});
const policy = 'b'.repeat(64);
const candidate = { id: 'c'.repeat(32), canonicalSha: 'a'.repeat(40), policySha256: policy };

const receipt = { id: 'd'.repeat(32), passed: true };
const recorded = (delivery = {}, overrides = {}) => gated({ delivery: { configured: true, policySha256: policy, candidate, ...delivery }, ...overrides });
const publishing = (delivery = {}, overrides = {}) => recorded({ receipt, publicationEnabled: true, ...delivery }, overrides);
const offered = html => [...html.matchAll(/data-action="(delivery-[a-z]+)"/g)].map(([, action]) => action);
const approvedBy = actor => ({ approval: { actor } });

test('the delivery gate appears only for a finished session under a Ploeg execution on a delivery repository', () => {
  assert.equal(deliveryGated(gated()), true);
  assert.equal(deliveryGated(gated({ bootstrap: { deliveryRepositories: [], user: { role: 'operator' } } })), false);
  assert.equal(deliveryGated(gated({ session: { ...gated().session, execution: undefined } })), false);
  assert.equal(deliveryGated(gated({ session: { ...gated().session, status: 'running' } })), false);
  assert.equal(deliveryPart(gated({ session: { ...gated().session, candidate: { status: 'unavailable' } } })), '');
  assert.equal(deliveryStanding(gated({ session: { ...gated().session, status: 'running' } })), null);
  const waiting = deliveryPart(gated());
  assert.match(waiting, /id="session-delivery-title"[^>]*>Delivery gate<\/h2>/);
  assert.match(words(waiting), /Frozen candidate Now Preserve the exact change/);
  assert.match(waiting, /Approval does not push, merge or deploy\./);
  assert.deepEqual(offered(waiting), []);
});

test('the delivery gate offers verification, then approval of the verified commit, and never to a viewer', () => {
  const unverified = deliveryPart(recorded());
  assert.deepEqual(offered(unverified), ['delivery-verify']);
  assert.match(unverified, /Run independent checks/);
  const verified = recorded({ receipt, checks: [{ id: 'node --test', passed: true }, { id: 'npm run lint', passed: false }] });
  const approve = deliveryPart(verified);
  assert.deepEqual(offered(approve), ['delivery-approve']);
  assert.match(words(approve), /Independent verification Done Checks passed node --test passed npm run lint did not pass/);
  assert.match(deliveryStanding(verified).head, /Independent checks passed/);
  assert.deepEqual(offered(deliveryPart({ ...verified, canOperate: false })), []);
  assert.deepEqual(offered(deliveryStanding({ ...verified, canOperate: false }).actions), []);
  const approved = deliveryPart(recorded({ receipt, ...approvedBy('<img src=x onerror=alert(1)>') }));
  assert.match(approved, /Recorded by &lt;img src=x onerror=alert\(1\)&gt;\./);
  assert.doesNotMatch(approved, /<img/);
});

test('the delivery gate explains a changed policy, an interrupted verification and a failed read, with a way to retry', () => {
  const stale = recorded({ policySha256: 'e'.repeat(64), receipt, ...approvedBy('Ryan') });
  const changed = deliveryPart(stale);
  assert.match(changed, /The registered policy changed, review required/);
  assert.match(changed, /role="alert"/);
  assert.match(words(changed), /Independent verification Stopped here Made under the previous policy/);
  assert.doesNotMatch(changed, /Commit approved/);
  assert.deepEqual([gateProgress(stale).verified, gateProgress(stale).approval, gateProgress(stale).step], [false, null, null], 'evidence of an earlier policy counts for nothing');
  assert.match(deliveryPart(recorded({ localPhase: 'interrupted' })), /Verification interrupted/);
  assert.equal(deliveryStanding(recorded({ localPhase: 'interrupted' })).head, 'Verification interrupted');
  const failed = deliveryPart(gated({ deliveryError: 'Ploeg did not answer <in time>.' }));
  assert.match(failed, /Ploeg did not answer &lt;in time&gt;\./);
  assert.deepEqual(offered(failed), ['delivery-refresh']);
});

test('with publishing enabled, a verified commit is accepted into a pull request in one action and the last step follows the publication', () => {
  const offer = deliveryPart(publishing());
  assert.deepEqual(offered(offer), ['delivery-publish']);
  assert.match(offer, /Accept and open pull request/);
  assert.doesNotMatch(offer, /Publication is disabled/);
  assert.match(words(offer), /Pull request Opens after your decision/);
  assert.match(deliveryStanding(publishing()).actions, /data-action="delivery-publish"/, 'the page head carries the same step');
  assert.deepEqual(offered(deliveryPart(publishing(), { withAction: false })), [], 'one button on the page, not two');
  assert.deepEqual(offered(deliveryPart(publishing({ receipt: { ...receipt, passed: false } }))), [], 'a receipt that did not pass never offers publishing');
  assert.deepEqual(offered(deliveryPart(publishing({}, { canOperate: false }))), []);
  assert.deepEqual(offered(deliveryPart(publishing(approvedBy('Ryan')))), ['delivery-publish'], 'an approved commit that is not published yet still opens its pull request');
  assert.match(words(deliveryPart(publishing({}, { deliveryBusy: true }))), /Pull request Now Publishing…/);

  const resuming = deliveryPart(publishing({ ...approvedBy('Ryan'), publication: { phase: 'pushed', operationId: 'pub-c', branch: 'unfold/wi-105/cccc' } }));
  assert.match(words(resuming), /Publishing… Pushing this commit to unfold\/wi-105\/cccc and opening one pull request\. Continue opening the pull request/);

  const opened = publishing({ ...approvedBy('Ryan'), publication: { phase: 'published', operationId: 'pub-c', branch: 'unfold/wi-105/cccc', pullRequest: { number: 7, url: 'https://forge.example/acme/orders/pulls/7' } } });
  const published = deliveryPart(opened);
  assert.match(words(published), /Pull request Done Pull request #7 Opened from unfold\/wi-105\/cccc/);
  assert.match(published, /href="https:\/\/forge\.example\/acme\/orders\/pulls\/7" target="_blank" rel="noopener noreferrer">.*Open pull request #7/);
  assert.equal(deliveryStanding(opened).head, 'Pull request #7 opened');
  assert.deepEqual(offered(`${published}${deliveryStanding(opened).actions}`), []);
  assert.equal(deliveryStatus(opened).label, 'Pull request #7 opened');
  assert.doesNotMatch(deliveryPart(publishing({ publication: { phase: 'published', operationId: 'pub-c', branch: 'b', pullRequest: { number: 7, url: 'javascript:alert(1)' } } })), /javascript:/);

  for (const phase of ['recovery_required', 'unknown']) {
    const stuck = publishing({ ...approvedBy('Ryan'), publication: { phase, operationId: 'pub-c', branch: 'b' } });
    assert.match(words(deliveryPart(stuck)), /Pull request Stopped here Needs recovery/, phase);
    assert.match(deliveryPart(stuck), phase === 'unknown' ? /A person decides what happens next/ : /Nothing was pushed/);
    assert.deepEqual([deliveryStanding(stuck).tone, deliveryStanding(stuck).head], ['danger', 'The pull request needs recovery'], phase);
    assert.deepEqual(offered(deliveryPart(stuck)), [], phase);
  }
  const refused = deliveryPart(publishing({ publicationEnabled: false, publication: { phase: 'refused', operationId: 'pub-c', branch: 'b' } }));
  assert.match(words(refused), /Pull request Stopped here Refused Ploeg refused to reserve publication/);
  assert.doesNotMatch(refused, /data-action="delivery-publish"/);
  assert.match(words(deliveryPart(publishing({}, { deliveryPublishError: 'Candidate delivery blocked: publication refused.' }))), /The pull request was not opened Candidate delivery blocked: publication refused\./);
});

test('with publishing disabled, the gate keeps Approve this commit and says plainly that nothing is published', () => {
  const disabled = deliveryPart(recorded({ receipt, publicationEnabled: false }));
  assert.deepEqual(offered(disabled), ['delivery-approve']);
  assert.match(disabled, /Approve this commit/);
  assert.match(disabled, /Publication is disabled in this workbench baseline\. Approval does not push, merge or deploy\./);
  assert.doesNotMatch(words(disabled), /Pull request/);
});

test('a finished session behind the delivery gate reads as awaiting your approval in the list and on its page, until the approval is recorded', () => {
  const session = gated().session;
  const bootstrap = gated().bootstrap;
  assert.deepEqual(listStatus(session, bootstrap), { key: 'awaiting_approval', label: 'Awaiting your approval', tone: 'review', glyph: 'shield' });
  assert.equal(sessionLine({ ...session, runs: [] }, bootstrap), 'Verify, then approve the frozen commit');
  assert.equal(listStatus(session, { deliveryRepositories: [] }).label, 'Ready for your review');
  assert.equal(listStatus({ ...session, review: { decision: 'accepted', byName: 'Ryan' } }, { deliveryRepositories: [] }).label, 'Accepted');
  assert.equal(deliveryStatus(gated({ delivery: { policySha256: policy, candidate, approval: { actor: 'Ryan' } } })).label, 'Commit approved');
  assert.equal(deliveryStatus(gated({ delivery: { policySha256: 'e'.repeat(64), candidate, approval: { actor: 'Ryan' } } })).label, 'Awaiting your approval');
  assert.equal(deliveryStatus(gated({ session: { ...session, status: 'running' } })), null);
  assert.deepEqual([deliveryStanding(gated()).tone, deliveryStanding(gated()).head], ['review', 'Awaiting your approval']);
});

test('a session its reviewer sent back says so, and no other failure does', () => {
  const runs = [{ mode: 'write', roleName: 'Implementer' }, { mode: 'read', roleName: 'Reviewer', verdict: 'request_changes', summary: 'Bcc has four sentences.' }];
  const sentBack = { status: 'failed', failure: { category: 'review_incomplete', stage: 'execution' }, runs };
  assert.equal(askedForChanges(sentBack).summary, 'Bcc has four sentences.');
  assert.equal(askedForChangesTitle(askedForChanges(sentBack)), 'Reviewer asked for changes');
  assert.equal(sessionLine(sentBack), 'Reviewer asked for changes');
  assert.equal(askedForChanges({ ...sentBack, runs: [{ mode: 'read', verdict: 'inconclusive' }] }), null, 'a review without a verdict stays a failure');
  assert.equal(sessionLine({ ...sentBack, runs: [{ mode: 'read', verdict: 'inconclusive' }] }), 'Agent execution failed');
  assert.equal(askedForChanges({ ...sentBack, failure: { category: 'runaway', stage: 'execution' } }), null);
  assert.equal(askedForChanges({ ...sentBack, status: 'completed' }), null);
  assert.equal(askedForChanges(null), null);
  assert.equal(askedForChangesFate({ candidate: { status: 'ready' } }), 'The change is kept. Nothing was pushed or merged.');
  assert.equal(askedForChangesFate({ candidate: { status: 'unavailable' } }), 'Nothing was pushed or merged.', 'an uncaptured change is not called kept');
});

test('a stopped session offers Resume only while the server says it can resume', () => {
  const answer = (available, stranded) => ({ settled: true, result: { stranded, actions: [{ id: 'resume', available }, { id: 'run_again', available: true }] } });
  for (const status of ['paused', 'interrupted']) {
    assert.equal(stoppedPath({ status }, answer(true, false)), 'resume');
    assert.equal(stoppedPath({ status }, answer(false, true)), 'new_session', `a ${status} session with a locked key goes on as a new session`);
    assert.equal(stoppedPath({ status }, { settled: false, result: null }), 'checking', 'no button before the server answered');
    assert.equal(stoppedPath({ status }, { settled: true, result: null }), 'resume', 'without an answer the server decides on the press');
  }
  for (const status of ['queued', 'running', 'waiting_input', 'failed', 'completed', 'cancelled']) assert.equal(stoppedPath({ status }, answer(false, true)), null);
});

test('the menu at the top of a session keeps its id while the session moves on, so a redraw leaves it open', () => {
  const bootstrap = { user: { id: 'ada', role: 'operator' }, runtimes: [] };
  const shown = status => standingPart({ session: { id: 's1', ownerId: 'ada', status, artifacts: [], runs: [], budgetUsd: 1, costStatus: 'demo' }, bootstrap, canOperate: true, events: [], now: 0, busy: null, path: null, permissions: [], drafts: {}, delivery: null });
  for (const status of ['queued', 'running', 'paused']) assert.match(shown(status), /<details class="menu" data-menu[^>]* id="session-more"/, status);
});
