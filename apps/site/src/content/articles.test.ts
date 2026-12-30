import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, test } from 'node:test';

import { LOCALES, type Locale } from '../i18n/config.ts';
import { articleKey, routePath } from '../i18n/routes.ts';

const folder = (locale: Locale) => new URL(`./articles/${locale}/`, import.meta.url);
const filesIn = (locale: Locale) => readdirSync(folder(locale)).sort();
const read = (locale: Locale, file: string) => readFileSync(new URL(file, folder(locale)), 'utf8');
const field = (text: string, name: string) =>
  new RegExp(`^${name}: (.+)$`, 'm').exec(text)?.[1] ?? null;
const countedIn = (text: string) => {
  const [, hit, of, caption] =
    /^counted:\n {2}hit: (\d+)\n {2}of: (\d+)\n {2}caption: '(.+)'$/m.exec(text) ?? [];
  return hit && of && caption ? { hit, of, caption } : null;
};
const linksIn = (text: string) =>
  [...text.matchAll(/\]\(([^)]+)\)/g)].map((match) => String(match[1])).sort();
const articleLinksIn = (text: string) => linksIn(text).filter((link) => link.startsWith('/'));
const outsideLinksIn = (text: string) => linksIn(text).filter((link) => !link.startsWith('/'));
const codeIn = (text: string) =>
  [...text.matchAll(/^```sh\n([\s\S]*?)^```$/gm)].map((match) => match[1]);

const articles = filesIn('en');
const pathOf = (file: string, locale: Locale) =>
  routePath(articleKey(file.replace(/\.md$/, '')), locale);

describe('articles', () => {
  test('every article exists in every locale', () => {
    assert.ok(articles.length > 0);
    for (const locale of LOCALES) assert.deepEqual(filesIn(locale), articles);
  });

  test('the locales of an article share their dates, sources and commands', () => {
    for (const file of articles) {
      const [en, nl] = [read('en', file), read('nl', file)];
      assert.equal(field(nl, 'published'), field(en, 'published'), file);
      assert.equal(field(nl, 'updated'), field(en, 'updated'), file);
      assert.deepEqual(outsideLinksIn(nl), outsideLinksIn(en), file);
      assert.deepEqual(codeIn(nl), codeIn(en), file);
    }
  });

  test('what an article counted is the same in every locale, and its caption says both numbers', () => {
    for (const file of articles) {
      const [en, nl] = [read('en', file), read('nl', file)];
      assert.equal(field(nl, 'moment'), field(en, 'moment'), file);
      const counted = countedIn(en);
      assert.equal(en.includes('\ncounted:'), counted !== null, file);
      assert.equal(countedIn(nl)?.hit, counted?.hit, file);
      assert.equal(countedIn(nl)?.of, counted?.of, file);
      for (const text of [en, nl]) {
        const { hit, of, caption } = countedIn(text) ?? {};
        if (!hit || !of || !caption) continue;
        assert.ok(Number(hit) <= Number(of), file);
        assert.deepEqual(caption.match(/\d+/g)?.slice(0, 2), [hit, of], caption);
      }
    }
  });

  test('an article links only to articles that exist, in its own language, the same in every locale', () => {
    const linked = (file: string, locale: Locale) =>
      articleLinksIn(read(locale, file)).map((link) => {
        const target = articles.find((candidate) => pathOf(candidate, locale) === link);
        assert.ok(target, `${locale}/${file} links to ${link}`);
        return target;
      });
    for (const file of articles) assert.deepEqual(linked(file, 'nl'), linked(file, 'en'), file);
  });

  test('article copy carries no emoji', () => {
    for (const locale of LOCALES)
      for (const file of articles)
        assert.doesNotMatch(read(locale, file), /\p{Extended_Pictographic}/u, `${locale}/${file}`);
  });

  test('the accessibility scan covers every article', () => {
    const scanned = readFileSync(new URL('../../lighthouserc.json', import.meta.url), 'utf8');
    for (const locale of LOCALES)
      for (const file of articles) {
        const path = pathOf(file, locale);
        assert.ok(scanned.includes(`http://localhost:4173${path}"`), `${path} is not listed`);
      }
  });
});
