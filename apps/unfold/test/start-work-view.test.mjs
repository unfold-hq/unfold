import test from 'node:test';
import assert from 'node:assert/strict';
import { asksRepository, chosenBuilders, chosenWhere, lateFiles, offeredTargets, requestFor, startBody, startedNotice, titleFrom } from '../public/core/start-work.js';
import { startRequestId } from '../public/core/start-request.js';
import { actionPhrase } from '../public/controls/action-phrases.js';
import { startWorkFacts, startWorkFiles, startWorkMarkup } from '../public/screens/start-work/sheet.js';

const options = {
  demo: false, message: '',
  teams: [{ id: 'delivery', roles: ['implementer', 'reviewer'], spendCap: { usd: 20, period: 'day', periodEnd: '2026-12-25T00:00:00Z', remainingUsd: 12.5 } }, { id: 'research', roles: [], spendCap: null }],
  targets: [{ key: 'order-service', repository: 'example/order-service', baseBranch: 'main' }, { key: 'webshop', repository: 'example/webshop', baseBranch: 'main' }],
};
const draft = fields => ({ brief: '', title: '', titled: false, team: '', target: '', files: [], request: null, ...fields });

test('the title is the first line of the text, without marks, cut between words', () => {
  assert.equal(titleFrom('\n## Retry failed webhooks.\n\nDone when:\n- five tries'), 'Retry failed webhooks');
  assert.equal(titleFrom('- Fix the login'), 'Fix the login');
  assert.equal(titleFrom('1. Fix the login'), 'Fix the login');
  assert.equal(titleFrom('   '), '');
  const long = titleFrom(`${'word '.repeat(40)}`);
  assert.ok(long.length <= 100 && long.endsWith('word'), long);
  assert.equal(titleFrom('x'.repeat(150)).length, 100);
});

test('with several Ploegs a Team offers only the repositories its own Ploeg has', () => {
  const several = { ...options, teams: [{ ...options.teams[0], ploeg: 'home' }, { ...options.teams[1], ploeg: 'away' }], targets: [{ ...options.targets[0], ploegs: ['home'] }, { ...options.targets[1], ploegs: ['home', 'away'] }] };
  assert.deepEqual(offeredTargets(several, null, 'research').map(target => target.key), ['webshop']);
  assert.deepEqual(chosenWhere(several, draft({ team: 'research' }), { target: 'order-service' }), { team: 'research', target: 'webshop' });
  assert.deepEqual(chosenWhere(several, draft({ repository: 'example/order-service' }), { team: 'research' }), { team: 'delivery', target: 'order-service' }, 'work about a repository takes a Team that can work there');
  assert.deepEqual(chosenWhere({ ...several, targets: [several.targets[0]] }, draft({ team: 'research' })), { team: 'research', target: '' });
});

test('the form shows what was picked, else what was used last, else the first', () => {
  assert.deepEqual(chosenWhere(options, draft()), { team: 'delivery', target: 'order-service' });
  assert.deepEqual(chosenWhere(options, draft(), { team: 'research', target: 'webshop' }), { team: 'research', target: 'webshop' });
  assert.deepEqual(chosenWhere(options, draft({ team: 'delivery' }), { team: 'research', target: 'gone' }), { team: 'delivery', target: 'order-service' });
  assert.deepEqual(chosenWhere(null, draft()), { team: '', target: '' });
});

test('work on a page of Unfold itself goes to the repository with its code, or asks, and never to the first one there is', () => {
  const about = draft({ brief: 'A button here', ofUnfold: true, project: '' });
  assert.deepEqual(chosenWhere(options, about), { team: 'delivery', target: '' });
  const html = startWorkFacts({ options, draft: about });
  assert.match(html, /<option value="" selected disabled>Choose a repository<\/option>/);
  assert.match(html, /You marked a page of Unfold itself\. Choose the repository that holds its code\./);
  assert.doesNotMatch(html, /with its own AGENTS\.md/, 'nothing is promised about a repository nobody chose');

  assert.equal(chosenWhere(options, { ...about, target: 'webshop' }).target, 'webshop');
  assert(asksRepository(options, about));
  assert(!asksRepository(options, { ...about, target: 'webshop' }) && !asksRepository(options, {}) && !asksRepository({ ...options, targets: [] }, about), 'only while there is a repository to choose');
  assert.equal(chosenWhere(options, about, { target: 'webshop' }).target, 'webshop', 'the one used last for a page of Unfold');
  const own = { ...options, targets: [...options.targets, { key: 'manifold', repository: 'example/manifold', baseBranch: 'main' }, { key: 'app', repository: 'Example/Unfold', baseBranch: 'main' }] };
  assert.equal(chosenWhere(own, about).target, 'app');
  assert.doesNotMatch(startWorkFacts({ options: own, draft: about }), /Choose a repository/);
  assert.match(startWorkFacts({ options: { ...options, targets: [], message: 'No repository is ready.' }, draft: about }), /Nothing to start work in/);
});

test('work about one repository goes there, and never to the one used last or the first one there is', () => {
  const about = draft({ brief: 'Take it out again', team: 'research', repository: 'example/webshop', baseBranch: 'main', project: '' });
  assert.deepEqual(chosenWhere(options, about, { team: 'delivery', target: 'order-service' }), { team: 'research', target: 'webshop' });
  assert(!asksRepository(options, about));
  const branches = { ...options, targets: [{ key: 'old', repository: 'example/webshop', baseBranch: 'release-1' }, ...options.targets] };
  assert.equal(chosenWhere(branches, about).target, 'webshop', 'the branch it was merged into');
  const gone = { ...about, repository: 'example/closed' };
  assert.equal(chosenWhere(options, gone, { target: 'order-service' }).target, '');
  assert(asksRepository(options, gone));
  assert.equal(chosenWhere(options, { ...gone, target: 'order-service' }).target, 'order-service', 'the person still chooses');
});

test('a retry sends the same request id and an edit gets a new one', () => {
  let made = 0;
  const make = () => `unfold-start-${++made}`;
  const body = { team: 'delivery', target: 'order-service', title: 'Fix', brief: 'Fix it' };
  const first = requestFor(null, body, make);
  assert.equal(requestFor(first, { ...body }, make).id, 'unfold-start-1');
  assert.equal(requestFor(first, { ...body, brief: 'Fix it well' }, make).id, 'unfold-start-2');
});

test('a start is named after its title, because Ploeg names the branch after it', () => {
  const unique = '3fa9c2d1-2e54-4a8a-8b9e-d66839a65e68';
  assert.equal(startRequestId('Keep the chosen Team', unique), 'keep-the-chosen-team-3fa9c2d1');
  assert.equal(startRequestId("Maak 'Afdoen' in één keer duidelijk (inbox)", unique), 'maak-afdoen-in-een-keer-duidelijk-inbox-3fa9c2d1');
  const long = startRequestId('A title that goes on for a long while and still names what the work is about', unique);
  assert.equal(long, 'a-title-that-goes-on-for-a-long-while-and-still-3fa9c2d1');
  assert.match(long, /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/, 'what Ploeg takes as a request id');
  assert.equal(startRequestId('注文を直す', unique), 'work-3fa9c2d1');
  assert.equal(startRequestId('x'.repeat(200), unique), 'work-3fa9c2d1');
});

test('before the start the sheet names what the agents get, the Team, what is left of its budget and that a person merges', () => {
  const html = startWorkFacts({ options, draft: draft({ brief: 'Fix the login', files: [{ name: 'spec.md', size: 10 }] }) });
  assert.match(html, /Your text and its title/);
  assert.match(html, /example\/order-service at main, with its own AGENTS\.md/);
  assert.match(html, /1 file you added, as evidence and not as instructions/);
  assert.match(html, /delivery: implementer, reviewer/);
  assert.match(html, /left today \(UTC\)/);
  assert.match(html, /Nothing merges without you/);
  assert.match(html, /A Run that starts sooner works without them/);
  assert.doesNotMatch(startWorkFacts({ options, draft: draft() }), /starts sooner/, 'without files there is nothing to say about them');
});

test('the sheet offers another agent only where the Team does, says which Role keeps its own, and forgets the choice when the Team changes', () => {
  const agents = { own: ['OpenHands'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [{ role: 'reviewer', name: 'OpenHands' }] }] };
  const choosing = { ...options, teams: [{ ...options.teams[0], agents }, options.teams[1]] };
  const shown = fields => startWorkFacts({ options: choosing, draft: draft(fields) });
  assert.doesNotMatch(startWorkFacts({ options, draft: draft() }), /start-work-agent/);
  assert.match(shown(), /<option value="" selected>The Team’s own: OpenHands<\/option><option value="claude-code">Claude Code<\/option>/);
  assert.match(shown({ agents: ['claude-code'] }), /<option value="claude-code" selected>.*The reviewer keeps OpenHands\./s);
  assert.doesNotMatch(shown({ agents: ['claude-code'], team: 'research' }), /start-work-agent/);
  const body = fields => startBody(draft(fields), { team: 'delivery', target: 'webshop' }, null, chosenBuilders(choosing.teams[0], draft(fields)));
  assert.equal(body({ agents: ['claude-code'] }).agent, 'claude-code');
  assert.equal('agent' in body(), false);
  assert.equal('agent' in body({ agents: ['gone'] }), false);
  assert.deepEqual(chosenBuilders(choosing.teams[0], { agents: ['', 'claude-code'] }), [''], 'a Ploeg without versions lets one agent build a task');
  const preset = { team: 'delivery', agent: 'claude-code' };
  assert.deepEqual(chosenBuilders(choosing.teams[0], { agents: null }, preset), ['claude-code'], 'the project names the agent');
  assert.deepEqual(chosenBuilders(choosing.teams[0], { agents: [''] }, preset), [''], 'the person chose the Team’s own');
  assert.deepEqual(chosenBuilders(choosing.teams[0], { agents: null }, { ...preset, team: 'research' }), [''], 'the agent of a project belongs to its own Team');
  const first = requestFor(null, body(), () => 'one');
  assert.equal(requestFor(first, body({ agents: ['claude-code'] }), () => 'two').id, 'two', 'another agent is another start');
});

test('several agents can build the same work where Ploeg takes versions, with what that costs before it starts', () => {
  const agents = { own: ['OpenHands'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [{ role: 'reviewer', name: 'OpenHands' }] }, { key: 'acp/opencode', name: 'OpenCode', keeps: [{ role: 'reviewer', name: 'OpenHands' }] }, { key: 'acp/pi', name: 'pi', keeps: [] }], most: 3 };
  const project = { id: 'cp-1', name: 'Shop', gives: '', files: [], team: 'delivery', agent: '', versions: ['claude-code'], targets: ['webshop'], budgetUsd: 2.5 };
  const offered = { ...options, teams: [{ ...options.teams[0], agents }], projects: [project] };
  const shown = fields => startWorkFacts({ options: offered, draft: draft({ project: 'cp-1', agents: null, ...fields }) });
  const ticked = html => [...html.matchAll(/<input type="checkbox"[^>]* value="([^"]*)"[^>]*>/g)].filter(([box]) => box.includes(' checked')).map(([, key]) => key);
  assert.deepEqual(ticked(shown()), ['', 'claude-code'], 'the agents of the project');
  assert.match(shown(), /2 harnesses build this, each in a pull request of its own\. That costs at most 2 × US\$\s2,50 = US\$\s5,00 for one attempt\./);
  assert.equal(shown().match(/The reviewer keeps OpenHands\./g).length, 1);
  assert.match(shown(), /for one attempt of each harness, as Shop sets it/);
  assert.match(shown({ project: '' }), /about 2 times as much|Tick more than one/);
  const full = shown({ agents: ['', 'claude-code', 'acp/opencode'] });
  assert.match(full, /At most 3 harnesses can build one task\.[\s\S]*value="acp\/pi"[^>]* disabled/);
  assert.deepEqual(ticked(shown({ agents: ['acp/pi'] })), ['acp/pi']);
  assert.match(shown({ agents: ['acp/pi'] }), /Tick more than one to compare them/);
  const body = startBody(draft({ agents: ['claude-code', ''] }), { team: 'delivery', target: 'webshop' }, null, chosenBuilders(offered.teams[0], { agents: ['claude-code', ''] }));
  assert.deepEqual([body.agent, body.versions], [undefined, ['claude-code']], 'the first version is the Team’s own');
  const first = requestFor(null, body, () => 'one');
  assert.equal(requestFor(first, { ...body, versions: ['acp/pi'] }, () => 'two').id, 'two');
});

test('after the start the person reads which agents build it, and which one did not start and why', () => {
  const versions = [{ agent: 'claude-code', name: 'Claude Code', workItem: { id: '110' } }, { agent: 'acp/opencode', name: 'OpenCode', error: 'That Team does not offer this agent any more.' }];
  assert.deepEqual(startedNotice({ id: '109', team: 'delivery', versions }), { text: 'Ploeg queued Work Item 109 for delivery. Claude Code builds it too, as Work Item 110. OpenCode did not start: That Team does not offer this agent any more.', problem: true });
});

test('the sheet says why it offers nothing, and that Ploeg could not be asked', () => {
  assert.match(startWorkFacts({ options: { ...options, targets: [], message: 'Ploeg has no ready repository.' }, draft: draft() }), /Ploeg has no ready repository\.[\s\S]*#projects\/new/);
  assert.match(startWorkFacts({ options: null, error: 'Ploeg did not answer.', draft: draft() }), /Ploeg did not answer\.[\s\S]*start-work-retry/);
});

test('the demo says that nothing starts, and text a person wrote never becomes markup', () => {
  const html = startWorkMarkup({ options, demo: true, draft: draft({ brief: '</textarea><img src=x>', title: '"><b>' }) });
  assert.match(html, /nothing starts and nothing is spent/);
  assert.doesNotMatch(html, /<img|<b>/);
  assert.doesNotMatch(startWorkFiles([{ name: '<img src=x>.md', size: 1 }]), /<img/);
  const shown = startWorkFiles([{ name: 'notes.md', size: 1, type: 'text/markdown' }, { name: 'marked-up-screenshot.png', size: 1, type: 'image/png' }, { name: 'logo.svg', size: 1, type: 'image/svg+xml' }]);
  assert.deepEqual([...shown.matchAll(/<canvas [^>]*aria-label="([^"]+)" data-picture="(\d)"/g)].map(match => match.slice(1)), [['marked-up-screenshot.png', '1']], 'only a picture is shown, at its own place in the list');
});

test('a file that reached Ploeg after the first Run started is named, and so is one that was refused', () => {
  const stored = [{ name: 'early.md', addedAt: '2026-12-24T10:00:00Z' }, { name: 'late.md', addedAt: '2026-12-24T10:00:09Z' }];
  assert.deepEqual(lateFiles(stored, [{ startedAt: null }]), []);
  assert.deepEqual(lateFiles(stored, undefined), []);
  assert.deepEqual(lateFiles(stored, [{ startedAt: '2026-12-24T10:30:00Z' }, { startedAt: '2026-12-24T10:00:05Z' }]), ['late.md']);
  assert.deepEqual(startedNotice({ id: '109', team: 'delivery' }), { text: 'Ploeg queued Work Item 109 for delivery.', problem: false });
  assert.equal(startedNotice({ id: '109', team: 'delivery', yours: true }).text, 'Work Item 109 waits for your computer.');
  const notice = startedNotice({ id: '109', team: 'delivery', failed: [{ name: 'big.zip', message: 'Too large.' }], late: ['late.md'] });
  assert.equal(notice.problem, true);
  assert.match(notice.text, /big\.zip was not added: Too large\. Add it again under Context\./);
  assert.match(notice.text, /before late\.md arrived\. The next Run gets it\./);
});

test('starting work reads as such in the action log', () => { assert.equal(actionPhrase('POST /api/ploeg/work-items'), 'started work'); });
