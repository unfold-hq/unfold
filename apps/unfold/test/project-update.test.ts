import test from 'node:test';
import assert from 'node:assert/strict';
import { projectUpdate } from '../src/project-update.ts';
import type { PloegDetail } from '../src/ploeg.ts';
import { updateLanguage, updateText } from '../public/core/project-update.js';
import { updateSheet } from '../public/screens/projects/update.js';

const now = '2026-12-25T12:00:00.000Z';
type Told = { state: string; title?: string; mergedAt?: string; number?: number; revertedBy?: { number: number; mergedAt: string | null }; updatedAt?: string; runs?: object[]; questions?: object[]; premiseCheck?: object; versionOf?: string; ownWork?: object };
const work = (id: string, { state, title = `Task ${id}`, mergedAt, number, revertedBy, updatedAt = now, runs = [], questions = [], premiseCheck, versionOf, ownWork }: Told) => ({
  item: { id, title, state, updatedAt, team: 'bronze', target: { owner: 'acme', repo: 'shop' }, pullRequest: mergedAt ? { url: 'https://forge.example.org/1', mergedAt, number } : null, premiseCheck, versionOf, ownWork },
  runs: runs.map((run, at) => ({ id: String(at + 1), writes: true, solution: '', stuckReason: '', outcome: null, ...run })), questions, revertedBy,
}) as unknown as PloegDetail;
const update = (...details: PloegDetail[]) => projectUpdate('Bakery', details, { days: 7, now });

test('an update tells what was done in the period and what waits now, without developer detail', () => {
  const told = update(
    work('1', { state: 'done', mergedAt: '2026-12-24T10:00:00Z', runs: [{ solution: 'First try.' }, { solution: 'Schools get 15%\nfrom 50 products.\n\n### For developers\n- Changed src/school.js' }, { writes: false, solution: '' }] }),
    work('2', { state: 'done', mergedAt: '2026-12-10T10:00:00Z' }),
    work('3', { state: 'needs_human', questions: [{ waitingForPerson: true, answer: null, text: 'Two years or forever?' }, { waitingForPerson: false, answer: 'yes', text: 'Old question' }] }),
    work('4', { state: 'needs_human', runs: [{ outcome: 'stuck', stuckReason: 'Nobody chose a payment provider.' }] }),
    work('5', { state: 'awaiting_review', runs: [{ solution: 'The total shows the number of products.' }] }),
    work('6', { state: 'leased' }), work('7', { state: 'withdrawn' }), work('8', { state: 'proposed' }),
  );
  assert.deepEqual(told.done, [{ id: '1', title: 'Task 1', note: 'Schools get 15% from 50 products.' }]);
  assert.deepEqual(told.asked, [{ id: '3', title: 'Task 3', note: 'Two years or forever?' }]);
  assert.deepEqual(told.stopped, [{ id: '4', title: 'Task 4', note: 'Nobody chose a payment provider.' }]);
  assert.deepEqual(told.review, [{ id: '5', title: 'Task 5', note: 'The total shows the number of products.' }]);
  assert.deepEqual(told.working, [{ id: '6', title: 'Task 6', note: '' }]);
  assert.equal(told.since, '2026-12-18T12:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(told), /src\/school|forge\.example|acme|bronze/);
});

test('a change that was taken out again is told once, with what the work that took it out reported', () => {
  const discount = (mergedAt: string, undoneAt: string | null) => work('1', { state: 'done', title: 'A discount', mergedAt, number: 4, revertedBy: { number: 6, mergedAt: undoneAt }, runs: [{ solution: 'Regulars get 15%.' }] });
  const undo = work('2', { state: 'done', title: 'Undo: A discount', mergedAt: '2026-12-24T10:00:00Z', number: 6, runs: [{ solution: 'The discount is gone. Everything after it stays.' }] });
  const other = work('3', { state: 'done', title: 'New prices', mergedAt: '2026-12-23T10:00:00Z', number: 5 });
  const told = update(discount('2026-12-22T10:00:00Z', '2026-12-24T10:00:00Z'), undo, other);
  assert.deepEqual(told.undone, [{ id: '1', title: 'A discount', note: 'The discount is gone. Everything after it stays.' }]);
  assert.deepEqual(told.done.map(entry => entry.title), ['New prices'], 'neither the discount nor its undoing is something the client got');
  assert.match(updateText(told, 'nl'), /Klaar\n- New prices\n\nWeer teruggedraaid\n- A discount\n  The discount is gone/);
  assert.deepEqual(update(discount('2026-11-01T10:00:00Z', '2026-12-24T10:00:00Z'), undo).undone.length, 1, 'the client heard of it in an earlier period');
  assert.deepEqual(update(discount('2026-11-01T10:00:00Z', '2026-11-02T10:00:00Z')).undone, [], 'what came and went before the period is no news');
  assert.deepEqual(update(discount('2026-12-22T10:00:00Z', null)).undone, [{ id: '1', title: 'A discount', note: '' }], 'a person took it out on the forge');
});

test('work a person does themselves is in progress, asks the client nothing and tells no agent’s account of it', () => {
  const ownWork = { handedOverAt: null }, runs = [{ outcome: 'stuck', stuckReason: 'Nobody chose a payment provider.', solution: 'What an agent tried.' }];
  const told = update(work('1', { state: 'needs_human', ownWork, runs }), work('2', { state: 'awaiting_review', ownWork, runs }), work('3', { state: 'done', ownWork, runs, mergedAt: '2026-12-24T10:00:00Z' }), work('4', { state: 'needs_human', ownWork: { handedOverAt: now }, runs }));
  assert.deepEqual(told.working, [{ id: '1', title: 'Task 1', note: '' }]);
  assert.deepEqual([told.review, told.done], [[{ id: '2', title: 'Task 2', note: '' }], [{ id: '3', title: 'Task 3', note: '' }]]);
  assert.deepEqual(told.stopped.map(entry => entry.id), ['4'], 'agents took it over and stopped');
});

test('a task that several agents build is told once, as far as its furthest version is', () => {
  const versions = [work('1', { state: 'leased' }), work('2', { state: 'awaiting_review', versionOf: '1', runs: [{ solution: 'The total is right.' }] }), work('3', { state: 'needs_human', versionOf: '1' })];
  const told = update(...versions, work('4', { state: 'leased' }));
  assert.deepEqual([told.review.map(entry => entry.id), told.working.map(entry => entry.id), told.stopped, told.asked], [['2'], ['4'], [], []]);
});

test('work that a machine stopped says so without its technical reason, and a question before the start counts as a question', () => {
  const told = update(work('1', { state: 'stale', runs: [{ outcome: 'failed', stuckReason: 'exit status 137' }] }), work('2', { state: 'needs_human', premiseCheck: { verdict: 'ask', question: 'Which customers?', reason: '', checkedAt: now } }));
  assert.deepEqual(told.stopped, [{ id: '1', title: 'Task 1', note: '' }]);
  assert.deepEqual(told.asked, [{ id: '2', title: 'Task 2', note: 'Which customers?' }]);
});

test('the text has a heading per kind of news in the language the person chose, and leaves out empty ones', () => {
  const told = update(work('1', { state: 'done', title: 'Korting voor scholen', runs: [{ solution: 'Scholen krijgen 15%.' }] }), work('2', { state: 'queued', title: 'Zoeken' }));
  const [heading, ...rest] = updateText(told, 'nl').split('\n\n');
  assert.match(heading, /^Bakery, 18\s?[–-]\s?25 december 2026$/);
  assert.equal(rest.join('\n\n'), 'Klaar\n- Korting voor scholen\n  Scholen krijgen 15%.\n\nMee bezig\n- Zoeken');
  assert.match(updateText(update(), 'en'), /^Bakery, .*December 2026\n\nNothing was finished in this period\.$/);
  assert.deepEqual([updateLanguage('nl-NL'), updateLanguage('en-US'), updateLanguage('de'), updateLanguage('nld')], ['nl', 'en', 'en', 'en']);
});

test('the sheet shows the text to change and copy, says what is missing, and has nothing to copy while it reads or after a failure', () => {
  const hostile = update(work('1', { state: 'done', title: '</textarea><script>alert(1)</script>' }));
  const sheet = updateSheet({ name: 'Bakery', days: 14, language: 'en', update: { ...hostile, truncated: true, unread: 2 } });
  assert.doesNotMatch(sheet, /<script>/);
  assert.match(sheet, /<option value="14" selected>Last 14 days/);
  assert.match(sheet, /older work can be missing[\s\S]*Teams you are not in/);
  assert.match(sheet, /read it before you send it/);
  const copy = (markup: string) => /<button[^>]*data-action="project-update-copy"[^>]*>/.exec(markup)![0];
  assert.doesNotMatch(copy(sheet), /disabled/);
  assert.match(copy(updateSheet({ name: 'Bakery', days: 7, language: 'en' })), /disabled/);
  assert.match(updateSheet({ name: 'Bakery', days: 7, language: 'en', error: 'Ploeg is away' }), /Could not write the update[\s\S]*Ploeg is away/);
});
