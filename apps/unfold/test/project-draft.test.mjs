import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backToProject, dropDraft, freshDraft, leaveProject, projectBackLink, projectToReturnTo, returnedToProject, saveDraft, savedDraft } from '../public/core/project-draft.js';

const kept = new Map();
globalThis.sessionStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) };
globalThis.location = { hash: '' };

test('a project being made survives the trip to a forge, until it is made', () => {
  assert.deepEqual(savedDraft(), freshDraft());
  saveDraft({ ...freshDraft(), name: 'Web shop' });
  assert.equal(savedDraft().name, 'Web shop');
  dropDraft();
  assert.deepEqual(savedDraft(), freshDraft());
});

test('connecting a tool brings a person back to the project they left, for an hour', () => {
  const now = Date.now();
  assert.equal(backToProject(), false);
  leaveProject('projects/new', now);
  assert.equal(projectToReturnTo(now + 59 * 60_000), 'projects/new');
  assert.equal(projectToReturnTo(now + 61 * 60_000), '');
  assert.deepEqual(projectBackLink('Connect GitLab').breadcrumbs.map(step => step.label), ['Projects', 'New project', 'Connect GitLab']);
  assert.equal(backToProject(), true);
  assert.equal(globalThis.location.hash, 'projects/new');
  returnedToProject();
  assert.deepEqual(projectBackLink('Connect GitLab'), {});
});

test('a person who links their account from a Work Item comes back to it', () => {
  leaveProject('work/42?lane=awaiting_review');
  assert.equal(projectToReturnTo(), 'work/42?lane=awaiting_review');
  assert.deepEqual(projectBackLink('Your GitLab account').breadcrumbs.map(step => step.label), ['Work', 'Your Work Item', 'Your GitLab account']);
  returnedToProject();
});

test('a person who links their tracker to make tickets comes back to their stories', () => {
  leaveProject('refine/rf-0123456789ab/tickets');
  assert.deepEqual(projectBackLink('Your ClickUp account').breadcrumbs.map(step => step.label), ['Refine', 'Your stories', 'Your ClickUp account']);
  assert.equal(backToProject(), true);
  assert.equal(globalThis.location.hash, 'refine/rf-0123456789ab/tickets');
  returnedToProject();
});

test('only a project, a Work Item or a Refinement is a place to go back to', () => {
  leaveProject('https://elsewhere.example/');
  assert.equal(projectToReturnTo(), '');
});
