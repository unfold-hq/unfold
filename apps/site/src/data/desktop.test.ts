import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { startSpend } from '../../../unfold/src/hand-off-spend.ts';
import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { SIDES, WINDOWS } from './windows-example.ts';

const site = new URL('../../', import.meta.url);
const plugin = new URL('../unfold/extensions/orca/src/', site);
const panel = readFileSync(new URL('panel.tsx', plugin), 'utf8');
const start = readFileSync(new URL('start.ts', plugin), 'utf8');

test('the panel in the app still says what a task may cost at most, and starts it on a press', () => {
  assert.match(startSpend('delivery', null, 5, false), /at most \$5\.00 for one attempt/);
  assert.match(start, /confirm: 'Start'/);
});

test('the panel in the app still opens the branch of an agent, for you or for your own agent', () => {
  for (const button of ['Open as workspace', 'Open with my agent'])
    assert.ok(panel.includes(button), `the panel has no "${button}"`);
});

test('three of the six windows wait, on both sides, as the page says', () => {
  const waiting = WINDOWS.filter(({ waits }) => waits);
  assert.deepEqual([WINDOWS.length, waiting.length], [6, 3]);
  assert.deepEqual([...new Set(waiting.map(({ side }) => side))], [...SIDES]);
  assert.match(en.scenes.windows.before, /^Three /);
  assert.match(nl.scenes.windows.before, /^Drie /);
});

test('every window has its words, and no words are left without a window', () => {
  for (const { scenes } of [en, nl])
    assert.deepEqual(
      Object.keys(scenes.windows.list).toSorted(),
      WINDOWS.map(({ id }) => id).toSorted(),
    );
});

test('the pictures of the app are there: both themes, wide and for a phone, and the phone app', () => {
  assert.ok(existsSync(new URL('public/media/desktop/phone.avif', site)));
  for (const theme of ['light', 'dark'])
    for (const cut of ['', '-narrow']) {
      const file = `public/media/desktop/cockpit-${theme}${cut}.avif`;
      assert.ok(existsSync(new URL(file, site)), file);
    }
});

test('Lighthouse and the accessibility scan visit the pages in both languages', () => {
  const lighthouse = readFileSync(new URL('lighthouserc.json', site), 'utf8');
  for (const path of ['/desktop', '/nl/desktop', '/desktop/privacy', '/nl/desktop/privacy'])
    assert.ok(lighthouse.includes(`${path}"`), path);
});
