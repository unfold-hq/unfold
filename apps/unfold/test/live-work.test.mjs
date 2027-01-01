import assert from 'node:assert/strict';
import { test } from 'node:test';
import { briefOf, foldGapSeconds, workView } from '../public/live/work-view.js';
import { workInputOf } from '../public/live/work-fixtures.js';
import { scenarios } from '../public/live/fixtures.js';
import { liveModel } from '../public/live/model.js';
import { liveSentence } from '../public/live/parts.js';
import { talkPart } from '../public/screens/work/talk.js';
import { words } from './markup-support.mjs';

test('a brief lists the items under its acceptance heading as conditions and keeps every other line of its text', () => {
  const brief = briefOf('Make it fast.\n\n## Acceptance\n- under 60 min\n* no test skipped\n1. profile attached\n\n## Notes\n- not a condition');
  assert.equal(brief.text, 'Make it fast.\n\n## Notes\n- not a condition');
  assert.deepEqual(brief.conditions, ['under 60 min', 'no test skipped', 'profile attached']);
  assert.deepEqual(briefOf('Just a sentence.\n- a list without a heading').conditions, []);
  assert.deepEqual(briefOf('### Done when\n- [ ] it ships\n- [x] it is tested'), { text: '', conditions: ['it ships', 'it is tested'] });
  const explained = '## Acceptance\nCheck these on staging:\n- it ships';
  assert.deepEqual(briefOf(explained), { text: explained, conditions: ['it ships'] }, 'a section with more than its list stays in the text');
});

test('a tracker can split checkboxes across lines or escape a list under a plain acceptance heading', () => {
  const split = '#### Acceptance criteria\n*   \\[ \\]\n\nThe totals match.\n*   \\[ \\]\n\nThe item stays open.\n\n#### Verification\n- Read the report.';
  assert.deepEqual(briefOf(split), { conditions: ['The totals match.', 'The item stays open.'], text: '#### Verification\n- Read the report.' });
  assert.deepEqual(briefOf('Acceptance criteria\n\\- A file opens\n\\- A link works\n\nVerification\n- Check both.'), { conditions: ['A file opens', 'A link works'], text: 'Verification\n- Check both.' });
  assert.deepEqual(briefOf('Acceptatiecriteria\n• De lijst opent.\n• De tekst past.').conditions, ['De lijst opent.', 'De tekst past.']);
  assert.deepEqual(briefOf('No heading\n• Keep this note.').conditions, []);
  assert.deepEqual(briefOf('## Acceptance\n*   \\[ \\]\n\nIt works.\n\n* * *\n\nContext.'), { conditions: ['It works.'], text: '* * *\n\nContext.' });
  const empty = '## Acceptance\n*   \\[ \\]\n\n## Verification\nRun one test.';
  assert.deepEqual(briefOf(empty), { text: empty, conditions: [] });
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
  assert.equal(view.origin.label, 'Started in Unfold');
  assert.equal(view.entries.find(entry => entry.kind === 'brief').who, 'Someone');
});

const taskOf = change => {
  const input = workInputOf('running', { origin: 'tracker' });
  return workView({ ...input, detail: { ...input.detail, item: { ...input.detail.item, ...change } } });
};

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

test('running work takes a note for the next agent, wherever it came from, and closed work takes none', () => {
  const talk = (view, options) => talkPart(view, { asks: { items: [] }, ...options });
  const landed = workView(workInputOf('landed', { origin: 'unfold' }));
  for (const origin of ['unfold', 'tracker']) {
    const running = workView(workInputOf('running', { origin }));
    assert.equal(running.canNote, true, origin);
    assert.match(talk(running), /data-form="work-note" data-id="[^"]+"[^]*<textarea[^>]*maxlength="4096"[^]*Leave note/, 'the note is what a person sees first');
    assert.match(words(talk(running)), /Tell the agents Ask about it .* The next agent starts with this/);
    assert.match(talk(running, { mode: 'ask' }), /data-form="work-ask"/, 'a question stays open for any Work Item');
  }
  const reader = talk(workView({ ...workInputOf('running', { origin: 'tracker' }), canOperate: false }));
  assert.doesNotMatch(reader, /data-form="work-note"|Tell the agents/);
  assert.match(reader, /Your role reads this Work Item/);
  assert.match(talk(workView(workInputOf('review', { origin: 'tracker' }))), /No agent works on this now/);
  assert.equal(landed.canNote, false);
});

test('an open pull request with queued reviewers sits at the pull request, and attempts that never started a Run are not numbered', () => {
  const input = scenarios.agentReview.input();
  const live = liveModel(input);
  assert.deepEqual(live.stages.map(stage => [stage.id, stage.status]), [['ask', 'done'], ['wait', 'done'], ['build', 'done'], ['pr', 'current'], ['review', 'next'], ['merge', 'next'], ['production', 'next']]);
  assert.deepEqual(live.attempts.map(attempt => attempt.n), [1]);
  assert.equal(live.unstarted.length, 2);
  assert.equal(live.spend.budgetUsd, 9.2);
  assert.match(liveSentence(live).sub, /^Pull request #817 is open\. Reviewer and Shadow-reviewer are queued/);
  const entries = workView({ live, detail: input.detail }).entries;
  assert.deepEqual(entries.filter(entry => entry.kind === 'unstarted').map(entry => entry.reason), ['The task was unassigned from the Team', 'The task was unassigned from the Team']);
  assert.ok(entries.filter(entry => entry.kind === 'fold').every(fold => fold.reason !== 'Waiting for a worker'));
  assert.equal(entries.find(entry => entry.kind === 'run').said, 'The telemetry guide now says when Ploeg passes the telemetry setting to each harness.');
});

test('a Run a person stopped is not said to have landed', () => {
  const input = scenarios.running.input();
  const stopped = input.detail.runs.find(run => run.state === 'running');
  const runs = input.detail.runs.map(run => run === stopped ? { ...run, state: 'finished', outcome: 'yielded', finishedAt: new Date(input.now).toISOString(), summary: 'A person took over the Run before it changed anything' } : run);
  const detail = { ...input.detail, runs };
  const view = workView({ ...workInputOf('running'), detail, live: liveModel({ ...input, detail }) });
  assert.equal(view.entries.find(entry => entry.kind === 'run' && String(entry.id) === String(stopped.id)).ending, 'taken');
});
