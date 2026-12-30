import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beginningMarkup } from '../public/screens/now/beginning.js';

const words = html => html.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const assignStep = { stage: 'task', id: 'cp-1', name: 'Bakery', title: 'Hand over the first task', text: 'Assign a task in Bakery shop to Ploeg.' };
const task = (id, extra = {}) => ({ id, title: `Task ${id}`, detail: 'Says when it is done', href: `#tasks?task=${id}`, assign: { label: 'Assign in ClickUp', href: `https://app.clickup.com/t/${id}` }, ...extra });
const primaries = html => [...html.matchAll(/<(?:a|button)[^>]*class="button primary[^"]*"[^>]*id="([^"]+)"/g)].map(([, id]) => id);

test('the first day asks for one step and offers the practice round beside it', () => {
  const page = beginningMarkup(assignStep);
  assert.match(words(page), /Start here Hand over the first task Assign a task in Bakery shop to Ploeg\. Open the project See how it goes first/);
  assert.deepEqual(primaries(page), ['now-begin'], 'one button stands out');
  assert.match(page, /href="#projects\/cp-1"/);
  assert.match(page, /href="#practice"/);
});

test('somebody who practised is not asked to practise again', () => {
  assert.doesNotMatch(beginningMarkup(assignStep, { practised: true }), /#practice/);
});

test('own tasks that suit a first hand-over come with the place to assign them', () => {
  const page = beginningMarkup(assignStep, { tasks: [task('a1'), task('b2', { assign: null })] });
  assert.match(page, /href="https:\/\/app\.clickup\.com\/t\/a1"[^>]*target="_blank"/);
  assert.match(page, /aria-label="Open: Task b2"/);
  assert.deepEqual(primaries(page), ['now-begin-task-0'], 'the first task stands out instead of the project');
});

test('an installation that reads its tasks from the configuration starts with an own task', () => {
  const page = beginningMarkup({ stage: 'choose' }, { tasks: [task('a1', { assign: null })] });
  assert.match(words(page), /Hand over the first task .* Good ones to start with: Task a1/);
  assert.match(page, /href="#tasks"/);
});

test('a step of a project names the project and leaves tasks for later', () => {
  const page = beginningMarkup({ ...assignStep, stage: 'project', title: 'Choose the Team', text: 'It does the work.' }, { tasks: [task('a1')] });
  assert.match(words(page), /Next step for Bakery Choose the Team It does the work\./);
  assert.doesNotMatch(page, /Task a1/);
});

test('without a connection the page leads whoever may connect to a project, and everybody else to a message', () => {
  assert.match(beginningMarkup({ stage: 'connect', offered: false, manage: true }), /href="#projects\/new"/);
  const member = beginningMarkup({ stage: 'connect', offered: false, manage: false });
  assert.match(member, /data-action="help-copy-request"/);
  assert.doesNotMatch(member, /#projects\/new/);
});

test('names people typed are shown as text', () => {
  const page = beginningMarkup({ ...assignStep, stage: 'project', name: '<img src=x>', title: '<b>t</b>', text: '<i>x</i>' });
  assert.doesNotMatch(page, /<img|<b>|<i>/);
  assert.doesNotMatch(beginningMarkup(assignStep, { tasks: [task('a1', { title: '<img src=x>' })] }), /<img/);
});
