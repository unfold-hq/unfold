import assert from 'node:assert/strict';
import { test } from 'node:test';
import { briefOf, foldGapSeconds, workView } from '../public/live/work-view.js';
import { workInputOf } from '../public/live/work-fixtures.js';
import { scenarios } from '../public/live/fixtures.js';
import { liveModel } from '../public/live/model.js';
import { liveSentence } from '../public/live/parts.js';
import { standingAnswers } from '../public/live/answers.js';
import { flightLegs } from '../public/live/flight-path.js';
import { intentBar, decisionDock, acceptanceLedger, roleRoster, timeline } from '../public/live/work-parts.js';
import { workPage } from '../public/live/pages.js';
import { taskCard } from '../public/live/task-card.js';

test('a brief lists the items under its acceptance heading as conditions and keeps every other line of its text', () => {
  const brief = briefOf('Make it fast.\n\n## Acceptance\n- under 60 min\n* no test skipped\n1. profile attached\n\n## Notes\n- not a condition');
  assert.equal(brief.text, 'Make it fast.\n\n## Notes\n- not a condition');
  assert.deepEqual(brief.conditions, ['under 60 min', 'no test skipped', 'profile attached']);
  assert.deepEqual(briefOf('Just a sentence.\n- a list without a heading').conditions, []);
  assert.deepEqual(briefOf('### Done when\n- [ ] it ships\n- [x] it is tested'), { text: '', conditions: ['it ships', 'it is tested'] });
  const explained = '## Acceptance\nCheck these on staging:\n- it ships';
  assert.deepEqual(briefOf(explained), { text: explained, conditions: ['it ships'] }, 'a section with more than its list stays in the text');
});

test('a brief in Dutch and a brief with bold headings list their acceptance conditions too', () => {
  const dutch = briefOf('## Probleem\n\nHet laden duurt lang.\n\n## Klaar als\n\n*   De lijst laadt in één aanroep.\n*   Er is een test.\n\n## Niet doen\n\n*   Nieuwe pakketten toevoegen.');
  assert.deepEqual(dutch.conditions, ['De lijst laadt in één aanroep.', 'Er is een test.']);
  assert.equal(dutch.text, '## Probleem\n\nHet laden duurt lang.\n\n## Niet doen\n\n*   Nieuwe pakketten toevoegen.');
  for (const name of ['Acceptatiecriteria', 'Klaar wanneer', 'Definitie van klaar', 'Verificatie']) assert.deepEqual(briefOf(`### ${name}\n- [ ] het werkt`).conditions, ['het werkt'], name);
  assert.deepEqual(briefOf('**Acceptatiecriteria:**\n- het werkt\n\n**Context**\n- geen voorwaarde').conditions, ['het werkt']);
  assert.deepEqual(briefOf('**Acceptatiecriteria**\n- het werkt\n\n**Context**\n- geen voorwaarde'), { text: '**Context**\n- geen voorwaarde', conditions: ['het werkt'] });
  assert.deepEqual(briefOf('## Acceptance\n**On staging**\n- it ships').conditions, ['it ships'], 'a bold line inside the section does not end it');
  assert.deepEqual(briefOf('We are done when it ships.\n- a list').conditions, [], 'a sentence is no heading');
});

test('a brief someone typed without a heading still lists what makes it done', () => {
  const sentence = 'Customers need the VAT as a line of its own.\n\nDone when the invoice has a line "VAT 9%" with the right amount.';
  assert.deepEqual(briefOf(sentence), { text: 'Customers need the VAT as a line of its own.', conditions: ['The invoice has a line "VAT 9%" with the right amount.'] });
  assert.equal(briefOf('First.\n\n\n\nSecond.').text, 'First.\n\n\n\nSecond.', 'a brief without such a line is kept as it was written');
  assert.deepEqual(briefOf('Klaar als: de klant het bedrag ziet.').conditions, ['De klant het bedrag ziet.']);
  assert.deepEqual(briefOf('The export is slow.\n\nDone when:\n- it takes a second\n- the file is the same\n\nAsk Sam for the file.'), { text: 'The export is slow.\n\nAsk Sam for the file.', conditions: ['it takes a second', 'the file is the same'] }, 'the list ends where the text goes on');
  assert.deepEqual(briefOf('Acceptance criteria:\n\n1. it ships\n2. it is tested\n   on staging').conditions, ['it ships', 'it is tested']);
  assert.deepEqual(briefOf('Verification needs a colleague: ask Sam.').conditions, [], 'a line that goes on after its colon is no heading');
});

test('work someone started in Unfold says so instead of showing the identifier of its request', () => {
  const view = taskOf({ id: 14, provider: 'manual', externalId: 'unfold:unfold-start-f3ab78f5-2e54-4a8a-8b9e-d66839a65e68', url: '' });
  const html = workPage(view);
  assert.match(html, /Started in Unfold/);
  assert.doesNotMatch(html, /unfold-start|From [Mm]anual/);
  assert.equal(view.entries.find(entry => entry.kind === 'brief').who, 'Someone');
});

const taskOf = change => {
  const input = workInputOf('running', { origin: 'tracker' });
  return workView({ ...input, detail: { ...input.detail, item: { ...input.detail.item, ...change } } });
};

test('the task card comes first on the page and names the tracker, the key, the link and when the task is done', () => {
  const view = taskOf({ provider: 'clickup', externalId: '86c4xyz', url: 'https://app.clickup.test/t/86c4xyz', descriptionMarkdown: 'Fix the rounding.\n\n## Acceptance\n- totals match' });
  const html = workPage(view);
  const card = html.slice(html.indexOf('lv-task"'), html.indexOf('</section>', html.indexOf('lv-task"')));
  assert.match(card, /The task<\/h2>/);
  assert.match(card, /From [^<]*86c4xyz/);
  assert.match(card, /href="https:\/\/app\.clickup\.test\/t\/86c4xyz"[^>]*data-link-out="tracker"/);
  assert.match(card, /Fix the rounding\./);
  assert.match(card, /Done when<\/h3>[\s\S]*totals match/);
  assert.ok(html.indexOf('lv-task"') > html.indexOf('</h1>') && html.indexOf('lv-task"') < html.indexOf('lv-folds'), 'under the title, above the stages');
  assert.equal((html.match(/data-link-out="tracker"/g) ?? []).length, 1);
});

test('the marked-up screenshot a task started from shows under its text, and any other file does not', () => {
  const input = workInputOf('running', { origin: 'tracker' });
  const shown = files => taskCard(workView({ ...input, context: { items: files } }));
  const html = shown([{ id: 'ctx_a1', name: 'marked-up-screenshot.png', picture: true }, { id: 'ctx_b2', name: 'requests.json' }]);
  assert.equal((html.match(/<img /g) ?? []).length, 1);
  assert.match(html, new RegExp(`src="/api/ploeg/work-items/${input.detail.item.id}/context/ctx_a1/picture" alt="The screenshot this task is about, with the marks drawn on it"`));
  assert.doesNotMatch(shown([{ id: 'ctx_b2', name: 'requests.json' }]), /<img /);
  assert.doesNotMatch(taskCard(workView({ ...input, context: null })), /<img /);
});

test('a long task folds to its first lines behind a button, a short one shows whole, and no description says so', () => {
  const long = taskOf({ descriptionMarkdown: 'A sentence about the work that keeps going. '.repeat(20) });
  assert.match(taskCard(long), /data-clamped[\s\S]*aria-expanded="false"[\s\S]*Show the whole task/);
  const open = taskCard(long, { open: true });
  assert.doesNotMatch(open, /data-clamped/);
  assert.match(open, /aria-expanded="true"[\s\S]*Show less/);
  assert.doesNotMatch(taskCard(taskOf({ descriptionMarkdown: 'Short.' })), /data-action="work-brief"/);
  assert.match(taskCard(taskOf({ descriptionMarkdown: '', description: '' })), /The task has no description/);
  const note = text => ({ at: '2026-12-20T09:12:00Z', by: 'ann', name: 'Ann', text });
  const input = workInputOf('running', { origin: 'tracker' });
  const later = taskCard(workView({ ...input, detail: { ...input.detail, personNotes: [note('Leave the line out')] } }), { viewer: { id: 'ann' } });
  assert.match(later, /Added later[\s\S]*Leave the line out[\s\S]*You · /, 'what a person asked for later stands with the task');
  assert.match(taskCard(workView({ ...input, detail: { ...input.detail, personNotes: ['c', 'b', 'a'].map(note) } })), /aria-controls="[^"]*-text [^"]*-asked"/);
  assert.doesNotMatch(taskCard(taskOf({ url: 'javascript:alert(1)' })), /javascript:/);
});

test('the header leads to the person’s own Claude Code when there is a card for it', () => {
  const view = workView(workInputOf('running'));
  const claudeCode = { id: 'work-linked-handoff', label: 'Continue in Claude Code', card: '<section id="work-linked-handoff"></section>' };
  const html = workPage(view, { claudeCode });
  assert.match(html, /data-action="work-section"[^>]*data-id="work-linked-handoff"[\s\S]*Continue in Claude Code[\s\S]*id="work-linked-handoff"/);
  assert.doesNotMatch(workPage(view), /work-linked-handoff/);
});

test('the timeline folds quiet stretches, groups Runs a machine ended in a row and never folds while a Run works', () => {
  const view = workView(workInputOf('running'));
  const folds = view.entries.filter(entry => entry.kind === 'fold');
  for (const fold of folds) assert.ok(fold.seconds >= foldGapSeconds);
  const live = view.entries.find(entry => entry.kind === 'run' && entry.ending === 'live');
  assert.ok(live.move, 'the working Run names its move');
  assert.ok(!view.entries.some(entry => entry.kind === 'fold' && entry.at >= live.at), 'no fold while the Run works');
  const bursts = view.entries.filter(entry => entry.kind === 'run' && entry.count > 1);
  assert.ok(bursts.every(entry => entry.ending === 'machine'));
  assert.equal(view.entries.filter(entry => entry.kind === 'run').reduce((sum, entry) => sum + entry.count, 0), view.live.runs.length, 'every Run is counted once');
});

const runningView = (change, read = {}) => {
  const input = { ...scenarios.running.input(), ...read };
  const detail = { ...input.detail, runs: change(input.detail.runs) };
  return workView({ ...workInputOf('running'), detail: { ...workInputOf('running').detail, runs: detail.runs }, live: liveModel({ ...input, detail }) });
};

test('with two Runs at once only the followed Run’s card names its move', () => {
  const view = runningView(runs => [...runs, { ...runs.find(run => run.state === 'running'), id: '999', role: 'analyst' }]);
  const cards = view.entries.filter(entry => entry.kind === 'run' && entry.ending === 'live');
  assert.equal(cards.length, 2);
  for (const card of cards) assert.equal(Boolean(card.move), card.id === view.live.followed.id, card.role);
});

test('the card of a Run whose Harness reports no steps says so instead of counting calls', () => {
  const markup = timeline(runningView(runs => runs.map(run => run.state === 'running' ? { ...run, harness: 'openhands' } : run), {
    entries: [{ seq: 1, at: '2026-10-17T08:34:10Z', kind: 'stage', text: 'Harness openhands started for role builder' }],
    transcript: [{ type: 'stage', key: 's1', at: '2026-10-17T08:34:10Z', text: 'Harness openhands started for role builder' }],
  }));
  assert.match(markup, /This agent reports no steps while it works\./);
  assert.doesNotMatch(markup, /calls? so far/);
});

test('a steering message names the first Run that started after it, or none', () => {
  const view = workView(workInputOf('running'));
  const steer = view.entries.find(entry => entry.kind === 'steer');
  assert.ok((steer.readBy && steer.readBy.at >= steer.at) || steer.flying);
  const late = workView({ ...workInputOf('running'), messages: [{ at: new Date(view.live.now - 1000).toISOString(), text: 'later', by: 'Ryan' }] });
  const lateSteer = late.entries.find(entry => entry.kind === 'steer');
  assert.equal(lateSteer.readBy, null);
  assert.equal(lateSteer.flying.role, 'Builder', 'a message sent while a Run works goes to that Run');
});

test('a Work Item started in Unfold takes a steering message, one from a tracker takes a note, and a closed one neither', () => {
  const unfold = workView(workInputOf('running', { origin: 'unfold' }));
  const tracker = workView(workInputOf('running', { origin: 'tracker' }));
  const landed = workView(workInputOf('landed', { origin: 'unfold' }));
  assert.equal(unfold.canSteer, true);
  assert.match(intentBar(unfold), /data-form="work-steer"[^>]*data-session="session-/);
  assert.equal(tracker.canSteer, false);
  assert.doesNotMatch(intentBar(tracker), /data-form="work-steer"/);
  assert.equal(tracker.canNote, true);
  assert.match(intentBar(tracker), /value="steer" checked[^]*data-form="work-note" data-id="[^"]+"[^]*The agents read this[^]*<textarea[^>]*name="text"[^>]*maxlength="4096"[^]*Leave note/, 'the note form is what a person sees first');
  assert.equal(unfold.canNote, false, 'one form per Work Item');
  const reader = workView({ ...workInputOf('running', { origin: 'tracker' }), canOperate: false });
  assert.doesNotMatch(intentBar(reader), /data-form="work-note"/);
  assert.match(intentBar(reader), /Your role reads this Work Item/);
  assert.match(intentBar(workView(workInputOf('review', { origin: 'tracker' }))), /No agent works on this now/);
  assert.equal(landed.canSteer, false);
  assert.match(intentBar(tracker), /data-form="work-ask"/, 'Asks stay open for any Work Item');
});

test('the dock lists what waits on a person, and says so when nothing does', () => {
  assert.equal(workView(workInputOf('needsYou')).decisions[0].kind, 'stop');
  assert.equal(workView(workInputOf('review')).decisions[0].kind, 'review');
  assert.ok(workView(workInputOf('needsYou', { origin: 'unfold' })).decisions.some(each => each.kind === 'session'));
  const calm = workView(workInputOf('firstTry', { origin: 'tracker' }));
  assert.equal(decisionDock(calm), '');
  assert.match(decisionDock(calm, { quiet: true }), /Nothing waits on you/);
  assert.match(decisionDock(workView(workInputOf('needsYou')), { primary: '<button type="button" class="button primary">Try again</button>' }), /Try again/);
});

test('the spend tape holds money for the running Run and the ledger never claims proof Ploeg did not report', () => {
  const running = workView(workInputOf('running'));
  assert.ok(running.tape.segments.some(segment => segment.kind === 'held'));
  assert.ok(workView(workInputOf('landed')).tape.segments.every(segment => segment.kind !== 'held'));
  const unproven = workView({ ...workInputOf('running'), proofs: [] });
  assert.ok(unproven.brief.conditions.every(condition => condition.state === 'open'));
  assert.match(acceptanceLedger(unproven), /proof not reported yet/);
});

test('the page renders every scenario with one level-one heading, the intent bar and no leaked values', () => {
  for (const name of ['running', 'needsYou', 'review', 'landed', 'queued', 'stress', 'hijacked']) {
    const html = workPage(workView(workInputOf(name)), { runDetail: id => `<p>Run ${id} body</p>` });
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, name);
    assert.match(html, /class="lv-intent"/, name);
    assert.doesNotMatch(html, /undefined|NaN|\[object /, name);
  }
  assert.match(timeline(workView(workInputOf('queued'))), /lv-tl/);
});

test('every Run in the log opens in place to its body, the working Run already open', () => {
  const view = workView(workInputOf('running'));
  const asked = [];
  const html = workPage(view, { runDetail: id => { asked.push(id); return `<p class="probe">Run ${id} body</p>`; } });
  assert.deepEqual(asked.sort(), view.live.runs.filter(run => run.startedAt !== null).map(run => String(run.id)).sort(), 'every started Run is asked for its body once');
  const running = view.live.runs.find(run => run.state === 'running');
  assert.match(html, new RegExp(`<details class="work-run lv-tl-run" id="work-run-${running.id}" open>`));
  assert.doesNotMatch(html, /data-action="work-run"[^>]*>Open the Run/, 'no link out when the Run opens in place');
  const burst = view.entries.find(entry => entry.kind === 'run' && entry.count > 1);
  if (burst) for (const member of burst.members) assert.match(html, new RegExp(`id="work-run-${member.id}"`), 'each Run of a burst opens on its own');
  assert.match(workPage(view), /Open the Run|Follow live/, 'without bodies a Run stays a ticket with its link');
});

test('a Work Item started in Unfold carries its session: what it waits on, its controls, its evidence and its cards', () => {
  const view = workView(workInputOf('running', { origin: 'unfold' }));
  const session = { decision: '<section id="probe-decision"></section>', actions: '<button data-action="pause">Pause</button>', evidence: '<section class="session-evidence">probe</section>', evidenceLabel: 'Evidence', side: '<section id="session-budget"></section>' };
  const html = workPage(view, { session, tab: 'evidence' });
  assert.match(html, /probe-decision/);
  assert.match(html, /data-action="pause"/);
  assert.match(html, /class="lv-desk-radio is-evidence" type="radio"[^>]* checked/);
  assert.match(html, /session-budget/);
  assert.doesNotMatch(html, /href="#session\//, 'nothing sends a person to a separate session page');
  assert.match(workPage(workView(workInputOf('running', { origin: 'tracker' })), { tab: 'evidence' }), /class="lv-desk-radio is-log" type="radio"[^>]* checked/, 'without a session the evidence tab falls back to the log');
});

test('a Run that went off track and came back shows the judge’s history on its flight, not a containment alarm', () => {
  const recovered = workView(workInputOf('driftRecovered'));
  assert.equal(recovered.live.health.health, 'on_track');
  const html = workPage(recovered);
  assert.doesNotMatch(html, /lv-containment/);
  assert.match(html, /Sent to the running Builder/);
  assert.match(workPage(workView(workInputOf('rogue'))), /lv-containment/, 'a Run that is off track now still raises the alarm');
});

test('an open pull request with queued reviewers sits at the pull request, and attempts that never started a Run are not numbered', () => {
  const input = scenarios.agentReview.input();
  const live = liveModel(input);
  assert.deepEqual(live.stages.map(stage => [stage.id, stage.status]), [['ask', 'done'], ['wait', 'done'], ['build', 'done'], ['pr', 'current'], ['review', 'next'], ['merge', 'next'], ['production', 'next']]);
  assert.deepEqual(live.attempts.map(attempt => attempt.n), [1]);
  assert.equal(live.unstarted.length, 2);
  assert.equal(live.spend.budgetUsd, 9.2);
  assert.match(liveSentence(live).sub, /^Pull request #817 is open\. Reviewer and Shadow-reviewer are queued/);
  assert.match(standingAnswers(live).find(answer => answer.id === 'review').answer, /^After the agents\./);
  assert.deepEqual(flightLegs(live).filter(leg => leg.kind === 'attempt').map(leg => leg.head), ['Attempt 1']);
  assert.equal(flightLegs(live).find(leg => leg.kind === 'approach').mode, 'landed');
  const entries = workView({ live, detail: input.detail }).entries;
  assert.deepEqual(entries.filter(entry => entry.kind === 'unstarted').map(entry => entry.reason), ['The task was unassigned from the Team', 'The task was unassigned from the Team']);
  assert.ok(entries.filter(entry => entry.kind === 'fold').every(fold => fold.reason !== 'Waiting for a worker'));
  assert.equal(entries.find(entry => entry.kind === 'run').said, 'The telemetry guide now says when Ploeg passes the telemetry setting to each harness.');
});

test('a Role whose last Run got stuck reads as asking for a person, never as not answering', () => {
  const seat = status => ({ role: 'builder', initials: 'B', runs: 1, lost: 0, seconds: 60, costUsd: null, writes: true, status, live: false });
  const stuck = roleRoster({ id: '190', roles: [seat('stuck')] });
  assert.match(stuck, /<li class="lv-role-seat is-stuck is-writer">[^]*<span class="lv-role-state">Asked for a person<\/span><\/li>/);
  assert.doesNotMatch(stuck, /answering/i, 'a stuck Run stopped and asked; it did not stop answering');
  assert.match(roleRoster({ id: '190', roles: [seat('machine')] }), /<span class="lv-role-state">Lost to a machine<\/span>/, 'an infrastructure fault keeps its own words');
});

test('a Run a person stopped is not said to have landed', () => {
  const input = scenarios.running.input();
  const stopped = input.detail.runs.find(run => run.state === 'running');
  const runs = input.detail.runs.map(run => run === stopped ? { ...run, state: 'finished', outcome: 'yielded', finishedAt: new Date(input.now).toISOString(), summary: 'A person took over the Run before it changed anything' } : run);
  const detail = { ...input.detail, runs };
  const view = workView({ ...workInputOf('running'), detail, live: liveModel({ ...input, detail }) });
  assert.equal(view.entries.find(entry => entry.kind === 'run' && String(entry.id) === String(stopped.id)).ending, 'taken');
  const html = timeline(view);
  assert.match(html, /Stopped by a person/);
  assert.match(html, /stopped this agent before it changed anything\./);
  assert.doesNotMatch(html, />Landed</);
  assert.ok(flightLegs(view.live).some(leg => leg.kind === 'attempt' && leg.hops.some(hop => hop.end === 'taken')), 'the flight shows the same ending');
});
