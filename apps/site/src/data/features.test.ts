import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { FEATURES, LIMIT_GONE, RECOGNISED, proofOf } from './features.ts';
import { STILLS, stillFile, themesOf, type StillId } from './stills.ts';

const root = new URL('../../', import.meta.url);
const lighthouse = readFileSync(new URL('lighthouserc.json', root), 'utf8');
const ids = FEATURES.map(({ id }) => id);

test('every page has its words in both languages, and no words are left without a page', () => {
  for (const { features } of [en, nl])
    assert.deepEqual(Object.keys(features.pages).sort(), [...ids].sort());
});

test('every page points to two other pages', () => {
  for (const { id, also } of FEATURES) {
    assert.equal(new Set([id, ...also]).size, 3, id);
    for (const other of also) assert.ok(ids.includes(other), `${id} points to ${other}`);
  }
  for (const id of RECOGNISED) assert.ok(ids.includes(id));
});

test('every page is one step away from another one', () => {
  const pointedTo = new Set<string>(FEATURES.flatMap(({ also }) => also));
  assert.deepEqual(
    ids.filter((id) => !pointedTo.has(id)),
    [],
  );
});

test('the pages follow one day, and the limit is gone halfway', () => {
  const times = FEATURES.map(({ at }) => at);
  assert.deepEqual(times, times.toSorted());
  assert.equal(new Set(times).size, times.length);
  const goneAt = ids.indexOf(LIMIT_GONE);
  assert.ok(goneAt > 0 && goneAt < ids.length - 1);
});

test('every page is scanned by Lighthouse and axe in both languages', () => {
  for (const id of ids)
    for (const prefix of ['', '/nl'])
      assert.ok(lighthouse.includes(`localhost:4173${prefix}/features/${id}"`), `${prefix} ${id}`);
});

test('every guide that a page links to exists', () => {
  for (const feature of FEATURES) {
    const { href, kind } = proofOf(feature);
    if (kind === 'demo') continue;
    const [, path] = href.split('/blob/development/');
    assert.ok(path && existsSync(new URL(`../../${path}`, root)), href);
  }
});

test('every picture the pages show was taken, in every theme it has', () => {
  for (const id of Object.keys(STILLS) as StillId[])
    for (const theme of themesOf(id))
      for (const size of STILLS[id].narrow ? (['wide', 'narrow'] as const) : (['wide'] as const)) {
        const file = stillFile(id, theme, size);
        assert.ok(existsSync(new URL(`public/media/stills/${file}`, root)), file);
      }
});
