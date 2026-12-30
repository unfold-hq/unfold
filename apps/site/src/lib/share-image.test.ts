import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { articleKey, audienceKey, featureKey } from '../i18n/routes.ts';
import { shareImagePath } from './share-image.ts';

test('a page with words of its own shows them in its link preview, per language', () => {
  assert.equal(shareImagePath(featureKey('steer'), 'nl'), '/media/share/nl/features/steer.png');
  assert.equal(shareImagePath(articleKey('some'), 'en'), '/media/share/en/articles/some.png');
  assert.equal(shareImagePath(audienceKey('sales'), 'nl'), '/media/share/nl/for/sales.png');
  assert.equal(shareImagePath('try', 'en'), '/media/share/en/try.png');
});

test('the other pages show the picture of the home page', () => {
  assert.equal(shareImagePath('home', 'nl'), '/media/share/nl/home.png');
  assert.equal(shareImagePath('privacy', 'nl'), '/media/share/nl/home.png');
  assert.equal(shareImagePath('desktopPrivacy', 'en'), '/media/share/en/home.png');
  assert.equal(shareImagePath('notFound', 'en'), '/media/share/en/home.png');
});
