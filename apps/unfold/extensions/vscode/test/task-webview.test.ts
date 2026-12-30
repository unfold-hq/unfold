import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModuleWebview, type StubElement } from './webview-dom.ts';

const view = await loadModuleWebview('task.js', { taskKey: 'unfold:1505' });
const { setTrackers } = await import(new URL('../media/core/tracker-registry.js', import.meta.url).href);
setTrackers([{ name: 'vikunja', label: 'Vikunja', handsOffByAssignment: true }]);
const now = new Date().toISOString();
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function current(status: Record<string, unknown> = {}, task: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return {
    kind: 'task',
    task: { key: 'task:k', sourceId: 'unfold', provider: 'vikunja', id: '1505', identifier: '#1505', revision: 'a'.repeat(64), title: 'Explain the flow', description: '<p>raw</p>', descriptionMarkdown: 'Body', url: 'https://vikunja.example/tasks/1505', status: 'open', repositoryId: 'ploeg', updatedAt: now, labels: [{ name: 'ploeg', color: '1973ff' }], assignees: [], ...task },
    source: { id: 'unfold', name: 'Unfold', provider: 'vikunja', handoff: true, executionOwner: 'ploeg' },
    repositoryName: 'Unfold', host: 'unfold.example', loadedAt: now, session: { allowed: false }, preferredTeam: 'silver',
    status: { available: true, demo: false, handoff: { allowed: true }, teams: [{ id: 'bronze', assignee: 'bronze', queueDepth: 2, paused: false, roles: ['engineer'] }, { id: 'silver', assignee: 'silver', queueDepth: 0, paused: false, roles: ['engineer', 'reviewer'] }], assignedTeams: [], workItems: [], fetchedAt: now, ...status },
    ...extra,
  };
}

const item = (state: string, extra: Record<string, unknown> = {}) => ({ id: '42', team: 'silver', state, attempts: 1, updatedAt: now, ...extra });
const shift = (extra: Record<string, unknown> = {}) => ({ id: '7', branch: 'unfold/42-explain', round: 2, budgetUsd: 5, spentUsd: 0.4, reservedUsd: 0, openedAt: ago(30), closedAt: null, closeReason: '', ...extra });
const run = (id: string, extra: Record<string, unknown> = {}) => ({ id, shiftId: '7', role: 'builder', round: 1, writes: true, state: 'finished', startedAt: ago(20), finishedAt: ago(15), outcome: 'pr_opened', summary: '', stuckReason: '', links: [], findings: '', verdict: '', problem: '', solution: '', failureReason: null, authorizedUsd: 1, usage: { inputTokens: 1200, outputTokens: 300, costUsd: 0.12 }, costStatus: 'observed', ...extra });
const detail = (state: string, extra: Record<string, unknown> = {}) => ({
  item: { id: '42', title: 'Explain the flow', provider: 'vikunja', externalId: '1505', team: 'silver', state, description: '', descriptionMarkdown: 'Brief from Ploeg', attempts: 1, target: { owner: 'acme', repo: 'unfold' }, url: 'https://vikunja.example/tasks/1505', priority: 3, infraFailures: 0, createdAt: ago(60), updatedAt: ago(1), latestShift: null },
  shifts: [shift()], runs: [run('100')], checkpoints: [], events: [], ...extra,
});
const card = (extra: Record<string, unknown> = {}) => ({ workItemId: '42', state: 'in_review', roles: [{ role: 'builder', writes: true, runs: 2, costUsd: 0.32, inputTokens: 12000, outputTokens: 3400 }, { role: '', writes: false, runs: 1 }, { role: 'reviewer', writes: false, runs: 1 }], plays: [], totals: { costStatus: 'observed', usageComplete: true, costUsd: 0.4231, authorizedUsd: 5, runs: 3, failedRuns: 1, rounds: 2, shifts: 1 }, live: null, demo: false, ...extra });
const spaced = (value: string) => value.replace(/\u00a0|\u202f/g, ' ');
const buttons = (node: StubElement) => node.find('button');
const button = (node: StubElement, label: string) => buttons(node).find(entry => entry.textContent === label);

test('the task view announces itself to the extension host on load', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(view.posted)), [{ type: 'ready' }]);
});

test('an untouched open task makes the hand-off the primary action and preselects the team used last time', () => {
  const value = current();
  assert.equal(view.ploegSituation(value).headline, 'Not with Ploeg yet.');
  assert.equal(view.canHandOff(value), true);
  assert.equal(view.primaryAction(value), null, 'the hand-off form carries the one primary button');
  const head: StubElement = view.headCard(value);
  assert.deepEqual(head.find('input').map(radio => [radio.value, radio.checked]), [['bronze', false], ['silver', true]]);
  const submit = buttons(head).find(entry => entry.getAttribute('type') === 'submit');
  assert.equal(submit?.textContent, 'Hand to silver');
  assert.equal(submit?.className, 'primary');
  assert.match(head.textContent, /Assigns “silver” in Vikunja/);
  assert.equal(view.headFacts(value), null, 'no facts before Ploeg has a Work Item');
});

test('team cards drop empty roles, chain the rest and say how much is queued in words', () => {
  assert.equal(view.teamRoles({ roles: ['', 'builder', 'devops', ' ', 'reviewer'] }), 'builder → devops → reviewer');
  assert.equal(view.teamRoles({ roles: [''] }), 'no roles reported');
  assert.equal(view.teamRoles({ roles: [] }), 'no roles reported');
  assert.equal(view.queueText(0), 'Nothing queued');
  assert.equal(view.queueText(2), '2 queued');
  const head: StubElement = view.headCard(current({ teams: [{ id: 'copper', assignee: 'copper', queueDepth: 0, paused: true, roles: ['', 'builder', 'devops', 'operator', 'reviewer'] }] }));
  assert.match(head.textContent, /builder → devops → operator → reviewer/);
  assert.doesNotMatch(head.textContent, /→ builder|· 0 queued/);
  assert.match(head.textContent, /Nothing queued/);
  assert.match(head.textContent, /paused/);
});

test('each Ploeg state reads as what is happening, takes its label from the shared vocabulary and hides the hand-off while work is live', () => {
  const cases: [string, RegExp, string][] = [['queued', /Queued for team silver/, 'Queued'], ['leased', /Team silver is working on it/, 'Running'], ['awaiting_review', /pull request is waiting for your review/, 'Ready for review'], ['needs_human', /needs a human/, 'Needs you']];
  for (const [state, headline, label] of cases) {
    const value = current({ workItems: [item(state)], assignedTeams: ['silver'] });
    const situation = view.ploegSituation(value);
    assert.match(situation.headline, headline, state);
    assert.equal(situation.meta.label, label, state);
    assert.equal(view.canHandOff(value), false, state);
  }
  assert.match(view.ploegSituation(current({ assignedTeams: ['silver'] })).headline, /Waiting for Ploeg to queue it/);
  assert.match(view.ploegSituation(current({ workItems: [item('withdrawn')] })).headline, /Taken back from team silver/);
  assert.equal(view.canHandOff(current({ workItems: [item('withdrawn')] })), true, 'a withdrawn item can be handed over again');
});

test('the primary action follows the state: review the pull request, else open the Work Item in the browser', () => {
  const review = current({ workItems: [item('awaiting_review', { prUrl: 'https://forgejo.example/acme/unfold/pulls/9' })], assignedTeams: ['silver'] });
  const primary: StubElement = view.primaryAction(review);
  assert.equal(primary.textContent, 'Review pull request ↗ #9');
  assert.equal(primary.dataset.openUrl, 'https://forgejo.example/acme/unfold/pulls/9');
  assert.equal(primary.className, 'primary');
  const fromCard = current({ workItems: [item('awaiting_review')], assignedTeams: ['silver'] }, {}, { detail: detail('awaiting_review'), card: card({ plays: [{ number: 12, url: 'https://forgejo.example/acme/unfold/pulls/12', state: 'open', branch: 'b', mergedAt: null, ci: null, reviews: [] }] }) });
  assert.equal(view.primaryAction(fromCard).dataset.openUrl, 'https://forgejo.example/acme/unfold/pulls/12', 'the Run card supplies the pull request when the status has none');
  const running: StubElement = view.primaryAction(current({ workItems: [item('leased')], assignedTeams: ['silver'] }));
  assert.equal(running.textContent, 'Open in browser ↗');
  assert.equal(running.dataset.action, 'open-ploeg');
  assert.equal(running.dataset.id, '42');
  assert.equal(view.primaryAction(current({}, { status: 'closed' })), null);
});

test('a pull request whose CI did not pass is not ready for review: the head says so, lists the checks and leads with them', () => {
  const pr = 'https://forgejo.example/acme/infra/pulls/784';
  const play = (ci: unknown) => ({ number: 784, url: pr, state: 'open', branch: 'agent/vik-2200', mergedAt: null, ci, reviews: [] });
  const work = (ci: unknown) => ({ kind: 'work', workItemId: '42', detail: detail('awaiting_review'), card: card({ plays: [play(ci)] }), host: 'unfold.example', loadedAt: now });
  const cancelled = { state: 'failure', checks: [{ context: 'e2e / flux-local', state: 'failure' }, { context: 'e2e / kubeconform', state: 'failure' }, { context: 'lint', state: 'success' }], headSha: 'abc', capturedAt: now };
  const red = work(cancelled);
  const situation = view.ploegSituation(red);
  assert.equal(situation.headline, 'CI did not pass on pull request #784, so it is not ready for review.');
  assert.equal(situation.meta.label, 'CI failed');
  assert.equal(situation.meta.tone, 'danger');
  assert.deepEqual(situation.failing, ['e2e / flux-local', 'e2e / kubeconform']);
  const head: StubElement = view.headCard(red);
  assert.match(head.className, /tone-danger/);
  assert.deepEqual(head.withClass('failing-checks')[0]?.find('li').map(entry => entry.textContent), ['e2e / flux-local', 'e2e / kubeconform']);
  assert.doesNotMatch(head.textContent, /waiting for your review/);
  const primary: StubElement = view.primaryAction(red);
  assert.equal(primary.textContent, 'See why CI did not pass ↗ #784');
  assert.equal(primary.dataset.openUrl, pr);
  assert.ok(!buttons(head).some(entry => entry.textContent.startsWith('Review pull request')), 'review is no longer offered as the next step');

  const running = view.ploegSituation(work({ state: 'pending', checks: [{ context: 'e2e / flux-local', state: 'pending' }], headSha: 'abc', capturedAt: now }));
  assert.equal(running.headline, 'CI is still running on pull request #784. Review waits until it passes.');
  assert.equal(running.meta.label, 'CI running');
  assert.equal(view.primaryAction(work({ state: 'pending', checks: [], headSha: 'abc', capturedAt: now })).textContent, 'Follow CI on the pull request ↗ #784');

  for (const ci of [{ state: 'success', checks: [], headSha: 'abc', capturedAt: now }, null]) {
    const ready = work(ci);
    assert.equal(view.ploegSituation(ready).headline, 'A pull request is waiting for your review.', 'passed or unreported CI keeps the review');
    assert.equal(view.primaryAction(ready).textContent, 'Review pull request ↗ #784');
  }
});

test('take back is offered only while the item is still queued', () => {
  assert.ok(button(view.headCard(current({ workItems: [item('queued')], assignedTeams: ['silver'] })), 'Take back from silver'));
  assert.ok(!buttons(view.headCard(current({ workItems: [item('leased')], assignedTeams: ['silver'] }))).some(entry => entry.textContent.startsWith('Take back')));
});

test('a hostile pull request link never becomes the review action', () => {
  const hostile = current({ workItems: [item('awaiting_review', { prUrl: 'javascript:alert(1)' })], assignedTeams: ['silver'] });
  assert.equal(view.pullRequestUrl(hostile), '');
  assert.equal(view.primaryAction(hostile).textContent, 'Open in browser ↗');
  const plays: StubElement = view.pullRequestsSection(current({ workItems: [item('awaiting_review')] }, {}, { card: card({ plays: [{ number: 3, url: 'javascript:alert(1)', state: 'open', branch: '', mergedAt: null, ci: null, reviews: [] }] }) }));
  assert.equal(buttons(plays).length, 0);
  assert.match(plays.textContent, /Pull request #3/);
});

test('cost is the observed total marked unsettled, a live figure so far, or Not reported — never a made-up zero', () => {
  const base = { workItems: [item('leased', { spentUsd: 0 })], assignedTeams: ['silver'] };
  assert.deepEqual(view.costSummary(current(base)), { value: 'Not reported', note: '' }, 'a zero from the tracker status is not a reported cost');
  assert.deepEqual(view.costSummary(current(base, {}, { card: card({ totals: { costStatus: 'not_reported', usageComplete: null } }) })), { value: 'Not reported', note: 'Ploeg reported no cost' });
  const observed = view.costSummary(current(base, {}, { card: card() }));
  assert.equal(spaced(observed.value), 'US$ 0,42');
  assert.equal(observed.note, 'observed, not settled');
  assert.equal(view.costSummary(current(base, {}, { card: card({ totals: { costStatus: 'reserved', costUsd: 1, usageComplete: null } }) })).note, 'held, not final yet');
  const live = view.costSummary(current(base, {}, { card: card({ live: { runningRuns: 1, observedAt: now, runSeconds: 90, usageComplete: true, costUsd: 0.05 } }) }));
  assert.equal(spaced(live.value), 'US$ 0,05');
  assert.match(live.note, /so far/);
  assert.equal(view.costSummary(current(base, {}, { card: card({ live: { runningRuns: 1, observedAt: now, runSeconds: 90, usageComplete: false } }) })).value, 'Not reported yet');
  assert.deepEqual(view.costSummary(current({ ...base, demo: true })), { value: 'Demo', note: 'no model calls' });
  const facts: StubElement = view.headFacts(current(base));
  assert.doesNotMatch(spaced(facts.textContent), /\$0|US\$ 0,00/);
  assert.match(facts.textContent, /CostNot reported/);
});

test('the cost per role table lists named roles from the Run card with nl-NL money and tokens', () => {
  const table: StubElement = view.rolesTable(current({ workItems: [item('leased')] }, {}, { card: card() }));
  const rows = table.find('tbody')[0].find('tr');
  assert.equal(rows.length, 2, 'the role without a name is left out');
  assert.match(spaced(rows[0].textContent), /builderwriter2US\$ 0,3212K3,4K/);
  assert.match(rows[1].textContent, /reviewerreader1Not reportedNot reportedNot reported/);
  assert.equal(view.rolesTable(current({ workItems: [item('leased')] })), null);
});

test('a needs_human item leads with the reason chip, sentence and fix from the shared reasons', () => {
  const value = current({ workItems: [item('needs_human')], assignedTeams: ['silver'] }, {}, { detail: detail('needs_human', { shifts: [shift({ closedAt: ago(2), closeReason: 'fix_round_cap_reached' })], runs: [run('100'), run('101', { role: 'reviewer', writes: false, round: 2, outcome: 'no_change_needed', verdict: 'request_changes' })] }) });
  const situation = view.ploegSituation(value);
  assert.equal(situation.reason.chip, 'Reviewer still wants changes');
  assert.equal(situation.headline, 'The reviewer still asked for changes when the Team’s fix Rounds ran out.');
  const head: StubElement = view.headCard(value);
  assert.ok(head.withClass('reason-chip').some(chip => chip.textContent === 'Reviewer still wants changes'));
  assert.match(head.textContent, /Read the findings\. Finish the branch by hand, or tell the next attempt what must change, in the ticket or when you press Try again\./);
  assert.match(head.textContent, /assign the task to the Team again in Vikunja/);
  assert.match(head.className, /tone-attention/);
});

test('Runs are grouped by Round with outcome, agent verdict, failure cause, cost and duration from the shared vocabulary', () => {
  const runs = [
    run('100', { round: 1 }),
    run('101', { role: 'reviewer', writes: false, round: 1, outcome: 'no_change_needed', verdict: 'approve', usage: null, costStatus: 'unknown' }),
    run('102', { round: 2, outcome: 'failed', failureReason: 'infra_node' }),
    run('103', { round: 2, state: 'running', finishedAt: null, outcome: null }),
  ];
  const value = current({ workItems: [item('leased')] }, {}, { detail: detail('leased', { runs }) });
  const section: StubElement = view.runsSection(value);
  const labels = section.withClass('run-group-label').map(node => node.textContent);
  assert.deepEqual(labels, ['Round 2', 'Round 1']);
  const text = spaced(section.textContent);
  assert.match(text, /Failed/);
  assert.match(text, /Cause: Infrastructure, not the agent/);
  assert.match(text, /Running/);
  assert.match(text, /PR opened/);
  assert.match(text, /Agent approved/);
  assert.doesNotMatch(text, /Approved by/, 'an agent verdict never reads as a human review');
  assert.match(text, /US\$ 0,12/);
  assert.match(text, /Not reported/);
  assert.match(text, /5 min/);
  assert.equal(section.find('details').length, 0);
  const many = view.runsSection(current({ workItems: [item('leased')] }, {}, { detail: detail('leased', { runs: Array.from({ length: 9 }, (_, index) => run(String(200 + index), { round: 1 })) }) }));
  assert.equal(many.find('details')[0]?.find('summary')[0]?.textContent, 'Show 3 more Runs');
});

test('pull requests show their state, CI and human reviews apart from agent verdicts', () => {
  const plays = [{ number: 77, url: 'https://forgejo.example/acme/unfold/pulls/77', state: 'open', branch: 'unfold/42', mergedAt: null, additions: 120, deletions: 8, changedFiles: 4, ci: { state: 'failure', checks: [{ context: 'lint', state: 'failure' }, { context: 'test', state: 'success' }] }, reviews: [{ reviewer: 'ryan', state: 'approved' }] }];
  const section: StubElement = view.pullRequestsSection(current({ workItems: [item('awaiting_review')] }, {}, { card: card({ plays }) }));
  assert.match(section.textContent, /Pull request #77 ↗OpenCI failed\+120−84 files/);
  assert.match(section.textContent, /Failing checks: lint/);
  assert.match(section.textContent, /Human reviews: Approved by ryan/);
  assert.equal(button(section, 'Pull request #77 ↗')?.dataset.openUrl, 'https://forgejo.example/acme/unfold/pulls/77');
});

test('a Work Item without a tracker task shows Ploeg’s header, state, Runs and brief, without the hand-off', () => {
  const work = { kind: 'work', workItemId: '42', detail: detail('queued', { item: { ...detail('queued').item, provider: 'ploeg', externalId: 'proposal-3', url: '' }, shifts: [], runs: [] }), host: 'unfold.example', loadedAt: now };
  assert.equal(view.canHandOff(work), false);
  assert.match(view.ploegSituation(work).headline, /Queued for team silver/);
  const parts: StubElement[] = view.sections(work);
  const all = parts.map(part => part.textContent).join('\n');
  assert.match(all, /PLOEG · WORK ITEM 42 · TEAM SILVER → ACME\/UNFOLD/);
  assert.match(all, /Brief from Ploeg/);
  assert.match(all, /No Run has started yet/);
  assert.doesNotMatch(all, /Hand to|Take back|supervised session/);
  assert.ok(parts.every(part => part.find('input').length === 0));
  assert.equal(view.primaryAction(work).dataset.action, 'open-ploeg');
});

test('the account shows plain words first and folds the developer detail', () => {
  assert.deepEqual(view.accountParts('Shoppers could lower an order total.\n\n### For developers\n- The cart API accepted a negative quantity.'), { plain: 'Shoppers could lower an order total.', developers: '- The cart API accepted a negative quantity.' });
  assert.deepEqual(view.accountParts('No heading here.'), { plain: 'No heading here.', developers: '' });
  const parts: StubElement[] = view.sections(current({ workItems: [item('awaiting_review')] }, {}, { detail: detail('awaiting_review', { runs: [run('105', { problem: 'Shoppers could lower an order total.\n\n### For developers\n- The cart API accepted a negative quantity.', solution: 'Negative amounts are refused.' })] }) }));
  const all = parts.map(part => part.textContent).join('');
  assert.match(all, /Shoppers could lower an order total\.For developersThe cart API accepted a negative quantity\./);
  assert.doesNotMatch(all, /### For developers/);
});

test('the problem and solution come from the newest writer of the latest Shift, with the agent caveat', () => {
  const account = view.writerAccount(detail('awaiting_review', { runs: [run('100', { problem: 'Old', solution: 'Old fix', shiftId: '6' }), run('105', { problem: 'The total was missing', solution: 'Show one total' })] }));
  assert.equal(account.runId, '105');
  assert.equal(account.problem, 'The total was missing');
  const parts: StubElement[] = view.sections(current({ workItems: [item('awaiting_review', { prUrl: 'https://forgejo.example/acme/unfold/pulls/9' })] }, {}, { detail: detail('awaiting_review', { runs: [run('105', { problem: 'The total was missing', solution: 'Show one total' })] }) }));
  assert.match(parts.map(part => part.textContent).join(''), /The agent’s own account: verify it against pull request #9\./);
});

test('viewers, closed tasks and unavailable Ploeg explain themselves instead of offering the hand-off', () => {
  const viewer = current({ handoff: { allowed: false, reason: 'An operator account is required to hand tasks to Ploeg.' } });
  assert.equal(view.canHandOff(viewer), false);
  assert.match(view.headCard(viewer).textContent, /operator account is required/);
  assert.match(view.ploegSituation(current({}, { status: 'closed' })).headline, /closed in the tracker/);
  assert.equal(view.ploegSituation(current({ available: false, message: 'Update the workbench server to see Ploeg status.' })).headline, 'Update the workbench server to see Ploeg status.');
});

test('the header shows tracker facts and labels as text, and a hostile title or label stays inert', () => {
  const header: StubElement = view.header(current({}, { updatedAt: new Date().toISOString(), title: '<img src=x onerror=alert(1)>', labels: [{ name: '<script>x</script>', color: 'red;background:url(x)' }], priority: 3 }));
  assert.equal(header.find('img').length, 0);
  assert.equal(header.find('script').length, 0);
  assert.equal(header.find('h1')[0]?.textContent, '<img src=x onerror=alert(1)>');
  assert.match(header.textContent, /#1505/);
  assert.match(header.textContent, /priority High/);
  assert.match(header.textContent, /<script>x<\/script>/);
  assert.match(header.textContent, /updated just now/);
  assert.ok(header.withClass('pill-state').some(node => node.textContent === 'Open'), 'the tracker state shows until Ploeg has a Work Item');
  const handed: StubElement = view.header(current({ workItems: [item('leased')] }));
  assert.ok(handed.withClass('pill-state').some(node => node.textContent === 'Running'));
});

test('markdown links in a description open through the host only when they are HTTPS', () => {
  const root: StubElement = view.markdown('See [the PR](https://forgejo.example/pulls/1) and [bad](javascript:alert(1)).');
  const links = root.withClass('link-text');
  assert.equal(links[0]?.dataset.openUrl, 'https://forgejo.example/pulls/1');
  assert.equal(links[0]?.getAttribute('role'), 'link');
  assert.equal(links[1]?.dataset.openUrl, undefined);
  assert.equal(root.find('a').length, 0);
});

test('a hostile account or brief from Ploeg stays text', () => {
  const parts: StubElement[] = view.sections({ kind: 'work', workItemId: '42', detail: detail('awaiting_review', { item: { ...detail('x').item, descriptionMarkdown: '<script>alert(1)</script> [x](javascript:alert(1))' }, runs: [run('100', { problem: '<img src=x onerror=alert(1)>', solution: '[go](javascript:alert(1))' })] }), host: 'unfold.example', loadedAt: now });
  for (const part of parts) {
    assert.equal(part.find('script').length + part.find('img').length + part.find('a').length, 0);
    assert.ok(part.descendants().every(node => !node.dataset.openUrl || node.dataset.openUrl.startsWith('https://')));
  }
});

test('Markdown escapes from the tracker converter render as the plain characters they protect', () => {
  const root: StubElement = view.markdown('Rename snake\\_case\\_name \\& fix a\\[0\\] with (x\\*y)\n\n1\\. not a list\n\n\\# not a heading');
  assert.equal(root.textContent, 'Rename snake_case_name & fix a[0] with (x*y)1. not a list# not a heading');
  assert.equal(root.find('em').length, 0);
  assert.equal(root.find('ol').length + root.find('h3').length, 0);
});

test('a Work Item with a branch and a target repository offers to check it out; the demo and an unrouted Work Item do not', () => {
  const work = (extra: Record<string, unknown> = {}, demo = false) => ({ kind: 'work', workItemId: '42', detail: { ...detail('awaiting_review', extra), demo }, host: 'unfold.example', loadedAt: now });
  const offered = button(view.headCard(work()), 'Check out branch');
  assert.ok(offered, 'the branch of the latest Shift is offered');
  assert.equal(offered.dataset.action, 'checkout');
  assert.match(offered.getAttribute('title') ?? '', /unfold\/42-explain from acme\/unfold/);
  assert.ok(!button(view.headCard(work({}, true)), 'Check out branch'), 'demo branches exist only in the demo');
  assert.ok(!button(view.headCard(work({ shifts: [] })), 'Check out branch'), 'no Shift, no branch');
  const unrouted = work();
  unrouted.detail.item.target = null as unknown as { owner: string; repo: string };
  assert.ok(!button(view.headCard(unrouted), 'Check out branch'));
  assert.ok(button(view.headCard(current({ workItems: [item('awaiting_review')], assignedTeams: ['silver'] }, {}, { workItemId: '42', detail: detail('awaiting_review') })), 'Check out branch'), 'a linked task panel offers it too');
});

test('the Work Item header names the tracker ticket and keeps an internal id out of sight but on hover', () => {
  const work = (item: Record<string, unknown>) => ({ kind: 'work', workItemId: '42', detail: detail('queued', { item: { ...detail('queued').item, ...item } }), host: 'unfold.example', loadedAt: now });
  const ticket: StubElement = view.header(work({}));
  const reference = ticket.withClass('ticket-ref')[0];
  assert.equal(reference?.textContent, 'VIK-1505');
  assert.equal(reference?.dataset.openUrl, 'https://vikunja.example/tasks/1505');
  const internal: StubElement = view.header(work({ provider: 'manual', externalId: 'de-vloer:ce265d0f9a1b4c2e8d7f', url: '' }));
  assert.equal(internal.withClass('ticket-ref').length, 0);
  assert.doesNotMatch(internal.textContent, /de-vloer|#de-/);
  assert.match(internal.withClass('eyebrow')[0]?.getAttribute('title') ?? '', /^Ploeg Work Item 42 · Unfold id de-vloer:ce265d0f9a1b4c2e8d7f$/);
});

test('effort reads as agent runs and attempts, with Round and Shift explained on hover', () => {
  const value = { kind: 'work', workItemId: '42', detail: detail('leased', { runs: [run('100'), run('101', { role: 'reviewer', writes: false })] }), card: card(), host: 'unfold.example', loadedAt: now };
  const facts: StubElement = view.headFacts(value);
  const attempts = facts.find('div').find(node => node.find('dt')[0]?.textContent === 'Attempts');
  assert.ok(attempts, 'an Attempts fact replaces Rounds');
  assert.match(attempts.find('dt')[0].getAttribute('title') ?? '', /^Attempt: one Team’s whole try[^]*Round: a set of agent runs/);
  assert.match(attempts.textContent, /^Attempts12 rounds in the latest$/);
  assert.doesNotMatch(facts.textContent, /Shift|Rounds/);
  const runs: StubElement = view.runsSection(value);
  assert.match(runs.find('span')[0].textContent, /^2 agent runs in 1 attempt · opened /);
  assert.equal(runs.withClass('run-group-label')[0]?.getAttribute('title')?.startsWith('Round: '), true);
});

test('a review offers the change to download, says Accept only records the decision and previews reports as plain text', () => {
  const summary = `| File | Lines |\n|---|---|\n| README.md | 3 |\n\nUpdated **the README** so that ${'it explains the flow in more words than the panel shows on one line, '.repeat(2)}and nothing else.`;
  const session = { id: 'session-1', title: 'Explain the flow', status: 'completed', runs: [{ id: 'r1', roleName: 'Writer', mode: 'write', status: 'completed', startedAt: ago(10), finishedAt: ago(5), summary }], artifacts: [], candidate: { status: 'ready', fileCount: 1 } };
  const value = { kind: 'work', workItemId: '42', detail: detail('awaiting_review'), host: 'unfold.example', loadedAt: now, linked: { session, events: [], viewer: false } };
  const head: StubElement = view.headCard(value);
  assert.equal(head.find('h2')[0]?.textContent, 'Writer finished · 1 file', 'the headline leads with the outcome; the header pill says the state');
  assert.ok(head.find('button').some(node => node.textContent === 'Download change' && node.dataset.sessionAction === 'download'));
  assert.match(head.textContent, /Accept records your decision in the session\. It pushes, merges and publishes nothing\./);
  assert.match(head.textContent, /To use the change, download it as a Git bundle or patch/);
  const steps: StubElement = view.stepsSection(value);
  const preview = steps.withClass('step-preview')[0]?.textContent ?? '';
  assert.match(preview, /^Updated the README so that it explains the flow/);
  assert.doesNotMatch(preview, /\||\*\*/);
});

const reviewProgress = () => ({ phase: 'review', sessionId: 's1', change: { files: 1, pullRequest: null }, steps: [], checks: [], actions: [{ id: 'view-change', label: 'View change', primary: true }, { id: 'accept', label: 'Accept' }, { id: 'reject', label: 'Reject' }] });
const offer = (extra: Record<string, unknown> = {}) => ({ offered: true, binding: { candidateId: 'c'.repeat(32), receiptId: 'd'.repeat(32), policySha256: 'b'.repeat(64) }, state: 'ready', title: 'Opens after your decision', detail: 'Accepting pushes this exact commit to its own branch and opens one pull request. Merging it stays with you.', ...extra });

test('a verified gated candidate makes Accept and open pull request the primary review action, in place of the note-only Accept', () => {
  const progress = view.withPublication(reviewProgress(), offer());
  assert.deepEqual(progress.actions.map((entry: { id: string; label: string; primary: boolean }) => [entry.id, entry.label, entry.primary]), [['publish', 'Accept and open pull request', true], ['view-change', 'View change', false], ['reject', 'Reject', false]]);
  assert.match(progress.actions[0].hint, /opens one pull request\. Merging it stays with you\./);
  assert.equal(view.withPublication(reviewProgress(), offer({ state: 'publishing', title: 'Publishing…' })).actions[0].label, 'Continue opening the pull request');
});

test('a published pull request leads the review actions and the checklist; a stuck publication explains itself', () => {
  const published = view.withPublication(reviewProgress(), offer({ offered: false, binding: undefined, state: 'published', title: 'Pull request #7', pullRequest: { number: 7, url: 'https://forge.example/acme/orders/pulls/7' } }));
  assert.deepEqual(published.actions.map((entry: { id: string; primary: boolean }) => [entry.id, entry.primary]), [['open-pr', true], ['view-change', false], ['reject', false]]);
  assert.equal(published.change.pullRequest.url, 'https://forge.example/acme/orders/pulls/7');
  const steps = [{ mode: 'read', verdict: null }];
  assert.match(view.gateList({ linked: { session: {} } }, { ...published, steps }).textContent, /Pull request #7/);
  const stuck = view.withPublication(reviewProgress(), offer({ offered: false, binding: undefined, state: 'recovery', title: 'Needs recovery', detail: 'Publishing stopped before Unfold could confirm it was allowed to push. Nothing was pushed.' }));
  assert.match(view.gateList({ linked: { session: {} } }, { ...stuck, steps }).textContent, /Needs recovery.*Nothing was pushed\./);
  assert.ok(stuck.actions.some((entry: { id: string }) => entry.id === 'accept'), 'a candidate that cannot be published keeps the note-only Accept');
});

test('without a publication offer the note-only Accept stays and says it only records your decision', () => {
  const progress = view.withPublication(reviewProgress(), undefined);
  const accept = progress.actions.find((entry: { id: string }) => entry.id === 'accept');
  assert.equal(accept.label, 'Accept');
  assert.equal(accept.hint, 'Records your decision in the session. Nothing is pushed or merged.');
  assert.equal(progress.actions.some((entry: { id: string }) => entry.id === 'publish'), false);
  assert.equal(view.withPublication(reviewProgress(), offer({ offered: false, binding: undefined })).actions.some((entry: { id: string }) => entry.id === 'publish'), false, 'an offer the server does not bind never shows the publish button');
});
