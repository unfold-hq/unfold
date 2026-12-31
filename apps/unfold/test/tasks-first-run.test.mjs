import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tasksFirstRun } from '../public/screens/tasks/first-run.js';

const words = html => html.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, '');

test('somebody who cannot read the List here learns where and to whom to assign a task', () => {
  const page = tasksFirstRun({ hidden: 1, accounts: [{ list: 'Bakery', member: 'Ploeg' }, { list: 'Till', member: 'Ploeg' }] });
  assert.match(words(page), /In Bakery and Till, assign a task to Ploeg and an agent starts on it\. You follow it on Now\./);
  assert.doesNotMatch(page, /#projects\/new/, 'the List is connected already');
  assert.match(words(tasksFirstRun({ hidden: 2, accounts: [] })), /Assign a task to the account of a Team in your tracker/);
});

test('without any list the page leads to a project, which connects one', () => {
  const page = tasksFirstRun({ hidden: 0, accounts: [] });
  assert.match(page, /href="#projects\/new"/);
  assert.match(page, /href="#settings\/task-setup"/);
});

test('names from a tracker are shown as text', () => {
  assert.doesNotMatch(tasksFirstRun({ hidden: 1, accounts: [{ list: '<img src=x>', member: '<b>x</b>' }] }), /<img|<b>x/);
});
