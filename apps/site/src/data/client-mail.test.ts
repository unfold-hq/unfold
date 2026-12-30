import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { seedDemoRefinement } from '../../../unfold/src/demo-refinement.ts';
import type { Refinement } from '../../../unfold/src/refinement/types.ts';
import { en } from '../i18n/en.ts';
import { MAIL_PARTS } from './client-mail.ts';

function demoPrototype(): { prototype: Refinement; conversation: string } {
  const saved: Refinement[] = [];
  const files = new Map<string, string>();
  seedDemoRefinement(
    {
      list: () => saved,
      save: (refinement: Refinement) => saved.push(refinement),
      putFile: (_id: string, path: string, content: Buffer) =>
        files.set(path, content.toString('utf8')),
    } as unknown as Parameters<typeof seedDemoRefinement>[0],
    '2026-12-30T12:00:00.000Z',
  );
  const [prototype] = saved;
  assert.ok(prototype);
  return { prototype, conversation: files.get('conversation.txt') ?? '' };
}

const { prototype, conversation } = demoPrototype();
const { mail } = en.scenes;
const idOf = (name: (typeof MAIL_PARTS)[number]['part']) =>
  MAIL_PARTS.find(({ part }) => part === name)?.id;

test('the client writes what the client in the demo of Unfold says', () => {
  for (const words of [mail.before, mail.parts.story.quote, mail.parts.question.quote])
    assert.ok(conversation.includes(words), words);
});

test('a wish becomes the story that rests on it', () => {
  const story = prototype.stories.find(({ id }) => id === idOf('story'));
  assert.equal(mail.parts.story.title, story?.title);
  assert.ok(story?.acceptance.some((criterion) => `${criterion}.` === mail.parts.story.text));
  assert.ok(story?.evidence.some(({ quote }) => `${quote}.` === mail.parts.story.quote));
});

test('what is unclear becomes a question for the client', () => {
  const question = prototype.questions.find(({ id }) => id === idOf('question'));
  assert.equal(mail.parts.question.title, question?.ask);
  assert.equal(mail.parts.question.text, question?.why);
  assert.equal(question?.state, 'for_client');
  assert.ok(question?.evidence.some(({ quote }) => quote === mail.parts.question.quote));
});

test('what nobody asked for is set apart', () => {
  const aside = prototype.essence?.setAside.find(({ id }) => id === idOf('aside'));
  assert.equal(mail.parts.aside.title, aside?.what);
  assert.equal(mail.parts.aside.text, aside?.why);
});
