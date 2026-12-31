import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerText, clearestPlace, findGuide, guideGroups, guideQuestion, guidesFor, handOverFor, onPage, opensDirectly, pageName, richText, stepNote, stepText } from '../public/core/guides.js';
import { createRegistry, findRoute } from '../public/core/registry.js';
import { searchPalette } from '../public/core/search.js';
import { paletteEntries } from '../public/core/search-entries.js';
import { views } from '../public/views/index.js';
import { state } from '../public/core/state.js';

const context = (extra = {}) => ({ demo: false, acts: true, starts: true, hasTasks: true, readsReports: true, tracker: 'Linear', handOver: 'button', ...extra });
const all = guideGroups.flatMap(group => group.guides);
const steps = all.flatMap(guide => guide.steps.map(step => ({ guide: guide.id, ...step })));
const idsFor = extra => guidesFor(context(extra)).flatMap(group => group.guides.map(guide => guide.id));

test('every guide has its own address, and every step names a page that exists', () => {
  const registry = createRegistry(views);
  state.bootstrap = { user: { role: 'admin' } };
  assert.equal(new Set(all.map(guide => guide.id)).size, all.length);
  for (const { id } of all) {
    const found = findRoute(registry, `guides/${id}`);
    assert.equal(found?.view.id, 'guides', id);
    assert.deepEqual(found.params, { id });
  }
  for (const { guide, page, target } of steps) {
    assert(findRoute(registry, page.replace('*', '1')), `${guide} points at the page ${page}, which no view serves`);
    assert(target.length, `${guide} has a step on ${page} that points at nothing`);
    if (opensDirectly(page)) assert.notEqual(pageName(page), 'Unfold', `${page} has no name to send the person back to`);
  }
});

test('a guide starts on a page that Unfold can open by itself', () => {
  for (const guide of all) assert(opensDirectly(guide.steps[0].page), guide.id);
});

test('an answer stays short: two or three sentences, a walk of at most three steps and no page called by its address', () => {
  for (const guide of all) {
    const answer = answerText(guide, context());
    assert(answer.length <= 200, `${guide.id} answers in ${answer.length} characters`);
    assert.doesNotMatch(answer, /#|https?:/, guide.id);
    assert(guide.steps.length <= 3, `${guide.id} walks ${guide.steps.length} steps`);
  }
});

test('the words speak to the person: no unfilled value, no unpaired bold, nothing about "we" or the system behind Unfold', () => {
  for (const handOver of ['button', 'assign', 'either']) {
    const said = [...all.map(guide => [guide.id, answerText(guide, context({ handOver }))]), ...steps.map(step => [step.guide, [stepText(step, context({ handOver })), step.none ?? '', step.demo ?? ''].join(' ')])];
    for (const [guide, words] of said) {
      assert.doesNotMatch(words, /undefined|null|\[object/, guide);
      assert.doesNotMatch(richText(words), /\*\*/, `${guide} leaves a bold mark open`);
      assert.doesNotMatch(words, /\b(we|our|I|forge|Ploeg)\b/, guide);
    }
  }
});

test('people see the guides for what they may do', () => {
  assert(idsFor().includes('connect') && idsFor().includes('start-work'));
  assert(!idsFor({ readsReports: false }).includes('reports'), 'where a tracker takes the reports nobody reads them here');
  assert(!idsFor({ starts: false }).includes('start-work'), 'without the Start work button there is nothing to point at');
  assert.deepEqual(idsFor({ acts: false, starts: false, readsReports: false }), ['follow', 'not-started', 'report', 'live-code', 'costs', 'notify'], 'a viewer changes no work');
  assert.equal(findGuide('connect', context({ acts: false })), null);
  assert.equal(findGuide('nothing', context()), null);
  assert(guidesFor(context({ acts: false })).every(group => group.guides.length), 'no empty group');
});

test('somebody who cannot read the task list walks to the project that names the account', () => {
  const walk = extra => findGuide('give-task', context({ handOver: 'assign', ...extra })).steps.map(step => step.page);
  assert.deepEqual(walk(), ['tasks', 'tasks']);
  assert.deepEqual(walk({ hasTasks: false, hiddenTasks: true }), ['projects']);
});

test('handing a task over follows how the task lists of this installation work', () => {
  assert.equal(handOverFor([{ handoff: true }, { handoff: true }]), 'button');
  assert.equal(handOverFor([{ handoff: true }, { handoff: false }]), 'either');
  assert.equal(handOverFor([{ handoff: false }]), 'assign');
  assert.equal(handOverFor([]), 'button');
  const [, handOver] = findGuide('give-task', context()).steps;
  assert.match(stepText(handOver, context()), /^Open the task and choose \*\*Hand to\*\*/);
  assert.doesNotMatch(stepText(handOver, context()), /Linear/);
  assert.doesNotMatch(stepText(handOver, context({ handOver: 'assign' })), /Hand to/);
  assert.match(stepText(handOver, context({ handOver: 'assign' })), /in Linear /);
  assert.match(stepText(handOver, context({ handOver: 'either' })), /Hand to[\s\S]*in Linear/);
});

test('bold text is the only markup a step can carry', () => {
  assert.equal(richText('Choose **Hand to** & <b>go</b>'), 'Choose <strong>Hand to</strong> &amp; &lt;b&gt;go&lt;/b&gt;');
  assert.equal(richText('**<img src=x>**'), '<strong>&lt;img src=x&gt;</strong>');
});

test('the note says where the step is, what the demo leaves out, or what it means that nothing is there', () => {
  const direct = { page: 'tasks', none: 'Open a **task** first.' };
  assert.equal(stepNote(direct, {}, { here: false, found: null }), 'This is on <a href="#tasks">Tasks</a>.');
  assert.equal(stepNote({ page: 'work/*' }, {}, { here: false, found: null }), 'You see this when you open a Work Item.');
  assert.equal(stepNote(direct, {}, { here: true, found: null }), '', 'nothing is missing while the page still loads');
  assert.equal(stepNote(direct, {}, { here: true, found: true }), '');
  assert.equal(stepNote(direct, {}, { here: true, found: false }), 'Open a <strong>task</strong> first.');
  assert.equal(stepNote({ ...direct, demo: 'Not in the demo.' }, { demo: true }, { here: true, found: true }), 'Not in the demo.');
  assert.equal(stepNote({ ...direct, demo: 'Not in the demo.' }, { demo: false }, { here: true, found: true }), '');
});

test('a step belongs to one page, or to the page of any Work Item', () => {
  assert(onPage('tasks', 'tasks'));
  assert(!onPage('tasks', 'now'));
  assert(onPage('work/*', 'work/105'));
  for (const path of ['work', 'work/', 'work/0', 'work/abc', 'now']) assert(!onPage('work/*', path), path);
});

test('the panel takes the first place that leaves the target free', () => {
  const places = [{ name: 'bottom-end', left: 60, top: 60, right: 100, bottom: 100 }, { name: 'bottom-start', left: 0, top: 60, right: 40, bottom: 100 }];
  assert.equal(clearestPlace(places, null), 'bottom-end');
  assert.equal(clearestPlace(places, { left: 0, top: 0, right: 100, bottom: 50 }), 'bottom-end');
  assert.equal(clearestPlace(places, { left: 50, top: 50, right: 100, bottom: 100 }), 'bottom-start');
  assert.equal(clearestPlace(places, { left: 0, top: 50, right: 100, bottom: 100 }), 'bottom-end', 'a tie keeps the usual place');
});

test('the command palette answers "how do I" questions, but does not list them before you type', () => {
  const guides = guidesFor(context()).flatMap(group => group.guides);
  const entries = paletteEntries({ guides });
  assert(!searchPalette('', entries).some(group => group.id === 'guides'));
  const answers = searchPalette('how do i review', entries).find(group => group.id === 'guides');
  assert.equal(answers.label, 'How do I…');
  assert.equal(answers.results[0].entry.label, guideQuestion(findGuide('review', context())));
  assert.deepEqual([answers.results[0].entry.action, answers.results[0].entry.value], ['help-open', 'review'], 'the answer opens beside the page the person is on');
  assert.equal(searchPalette('stuck', entries).find(group => group.id === 'guides').results[0].entry.value, 'stopped');
});
