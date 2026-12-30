import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import {
  firstPublished,
  leadAndRest,
  newsPerDay,
  noteParts,
  recentReleases,
  type FragmentLike,
} from './releases.ts';

const fragment = (id: string, type = 'added', highlight = false): [string, FragmentLike] => [
  id,
  {
    id,
    type,
    highlight,
    summary: `${id} works`,
    details: `Open **${id}**\nto see it.\n\nMore about it.`,
  },
];

const fragments = new Map([
  fragment('teams', 'added', true),
  fragment('badge'),
  fragment('crash', 'fixed'),
  fragment('films'),
  fragment('old'),
]);

const released = [
  { version: '0.4.0-rc.5', date: '2026-12-30T08:00:00+00:00', changes: ['crash'] },
  { version: '0.4.0-rc.4', date: '2026-12-29T21:00:00+00:00', changes: ['crash'] },
  { version: '0.4.0-rc.3', date: '2026-12-29T18:00:00+00:00', changes: ['badge', 'teams', 'gone'] },
  { version: '0.4.0-rc.2', date: '2026-12-29T09:00:00+00:00', changes: ['films'] },
  { version: '0.4.0-rc.1', date: '2026-12-01T09:00:00+00:00', changes: ['old'] },
];

describe('the releases on the site', () => {
  const releases = recentReleases(released, fragments);

  test('the newest release leads, and later ones count only when they added something', () => {
    assert.deepEqual(
      releases.map(({ version, news }) => [version, news.map(({ id }) => id)]),
      [
        ['0.4.0-rc.5', []],
        ['0.4.0-rc.3', ['teams', 'badge']],
        ['0.4.0-rc.2', ['films']],
        ['0.4.0-rc.1', ['old']],
      ],
    );
  });

  test('older releases stop once there is enough news', () => {
    assert.deepEqual(
      recentReleases(released, fragments, 2).map(({ version }) => version),
      ['0.4.0-rc.5', '0.4.0-rc.3'],
    );
  });

  test('releases of one day read as one day', () => {
    assert.deepEqual(
      newsPerDay(releases).map(({ day, news }) => [day, news.map(({ id }) => id)]),
      [
        ['2026-12-29', ['teams', 'badge', 'films']],
        ['2026-12-01', ['old']],
      ],
    );
  });

  test('a highlight says in one paragraph what it is, the rest stays one sentence', () => {
    const [, { news = [] } = {}] = releases;
    assert.deepEqual(
      news.map(({ id, detail }) => [id, detail]),
      [
        ['teams', 'Open **teams** to see it.'],
        ['badge', undefined],
      ],
    );
  });

  test('a day opens with its highlights, or with its first few additions when it has none', () => {
    const ids = (news: readonly { id: string }[]) => news.map(({ id }) => id);
    const [today] = newsPerDay(releases);
    const split = leadAndRest(today?.news ?? []);
    assert.deepEqual([ids(split.lead), ids(split.rest)], [['teams'], ['badge', 'films']]);

    const plain = ['a', 'b', 'c', 'd'].map((id) => ({ id, summary: id, highlight: false }));
    const quiet = leadAndRest(plain);
    assert.deepEqual([ids(quiet.lead), ids(quiet.rest)], [['a', 'b', 'c'], ['d']]);
  });

  test('bold and code in a release note keep their meaning', () => {
    assert.deepEqual(noteParts('**Open in…** starts `orca` for you'), [
      { text: 'Open in…', style: 'strong' },
      { text: ' starts ', style: 'plain' },
      { text: 'orca', style: 'code' },
      { text: ' for you', style: 'plain' },
    ]);
  });

  test('a link in a release note keeps its words, and quotes become curly', () => {
    assert.deepEqual(noteParts("It's in [the guide](https://example.test/a)"), [
      { text: 'It’s in the guide', style: 'plain' },
    ]);
  });

  test('the command names the newest version that is published, and none when nothing is', async () => {
    const published = new Set(['0.4.0-rc.2', '0.4.0-rc.1']);
    const isPublished = (version: string) => Promise.resolve(published.has(version));
    assert.equal(
      await firstPublished(['0.4.0-rc.3', '0.4.0-rc.2', '0.4.0-rc.1'], isPublished),
      '0.4.0-rc.2',
    );
    assert.equal(await firstPublished(['0.4.0-rc.3'], isPublished), undefined);
  });
});
