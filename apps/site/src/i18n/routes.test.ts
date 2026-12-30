import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import {
  alternatesFor,
  articleKey,
  audienceKey,
  featureKey,
  routePath,
  sectionOf,
} from './routes.ts';

describe('routes', () => {
  test('English lives at the root and Dutch under /nl', () => {
    assert.equal(routePath('home', 'en'), '/');
    assert.equal(routePath('home', 'nl'), '/nl');
    assert.equal(routePath('notFound', 'nl'), '/nl/404');
  });

  test('every page names both locales and an English x-default', () => {
    assert.deepEqual(alternatesFor('home', 'https://example.test'), [
      { hreflang: 'en-GB', href: 'https://example.test/' },
      { hreflang: 'nl-NL', href: 'https://example.test/nl' },
      { hreflang: 'x-default', href: 'https://example.test/' },
    ]);
  });

  test('a page lives at the same path in both locales', () => {
    assert.equal(routePath('changes', 'en'), '/changes');
    assert.equal(routePath('changes', 'nl'), '/nl/changes');
  });

  test('a page belongs to the part of the site it is listed in', () => {
    assert.equal(sectionOf('try'), 'try');
    assert.equal(sectionOf(articleKey('some-article')), 'articles');
    assert.equal(sectionOf('desktopPrivacy'), 'desktop');
    assert.equal(sectionOf(featureKey('steer')), 'features');
    assert.equal(sectionOf(audienceKey('sales')), 'home');
  });

  test('a page for one audience lives under /for in both locales', () => {
    assert.equal(routePath(audienceKey('sales'), 'en'), '/for/sales');
    assert.equal(routePath(audienceKey('sales'), 'nl'), '/nl/for/sales');
  });

  test('an article lives under /articles at the same path in both locales', () => {
    assert.deepEqual(alternatesFor(articleKey('some-article'), 'https://example.test'), [
      { hreflang: 'en-GB', href: 'https://example.test/articles/some-article' },
      { hreflang: 'nl-NL', href: 'https://example.test/nl/articles/some-article' },
      { hreflang: 'x-default', href: 'https://example.test/articles/some-article' },
    ]);
  });
});
