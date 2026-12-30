import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { CHAPTERS, FILM } from '../data/film.ts';
import { DICTIONARIES } from '../i18n/index.ts';
import { webVtt } from './captions.ts';

describe('the film', () => {
  test('its captions carry minutes, seconds and milliseconds', () => {
    assert.equal(
      webVtt([
        { start: 0, end: 9.3, text: 'One' },
        { start: 61.25, end: 75.7, text: 'Two' },
      ]),
      'WEBVTT\n\n00:00.000 --> 00:09.300\nOne\n\n01:01.250 --> 01:15.700\nTwo\n',
    );
  });

  test('its chapters follow each other from the first second to the last', () => {
    assert.equal(CHAPTERS[0]?.start, 0);
    assert.equal(CHAPTERS.at(-1)?.end, FILM.seconds);
    for (const [index, chapter] of CHAPTERS.entries()) {
      assert.ok(chapter.end - chapter.start >= 5, `${chapter.id} is too short to read`);
      if (index > 0) assert.equal(chapter.start, CHAPTERS[index - 1]?.end);
    }
  });

  test('every language tells every chapter, and no other', () => {
    for (const dictionary of Object.values(DICTIONARIES))
      assert.deepEqual(
        Object.keys(dictionary.film.chapters),
        CHAPTERS.map(({ id }) => id),
      );
  });
});
