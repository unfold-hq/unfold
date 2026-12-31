import { strict as assert } from 'node:assert';
import { beforeEach, describe, test } from 'node:test';

import { SOURCES, STEPS } from '../config/counts.ts';
import { route, type Env } from './app.ts';
import {
  ADD_ONE,
  CREATE_COUNTS,
  DELETE_OLD_COUNTS,
  deleteOldCounts,
  handleCount,
} from './count.ts';
import { resetTableCache, type D1Like } from './database.ts';
import { fakeDb } from './fake-database.ts';

const ORIGIN = 'https://unfold-site.example.workers.dev';
const PAGES = new Set(['/', '/nl', '/nl/try', '/articles/a-post']);
const NOON = new Date('2026-12-31T12:00:00Z');

function env(db: D1Like): Env {
  return {
    SIGNUPS: db,
    ASSETS: {
      fetch: (request) => {
        const { pathname } = new URL(request.url);
        const type = pathname.endsWith('.woff2') ? 'font/woff2' : 'text/html; charset=utf-8';
        const known = PAGES.has(pathname) || type === 'font/woff2';
        return Promise.resolve(
          new Response(null, { status: known ? 200 : 404, headers: { 'content-type': type } }),
        );
      },
    },
  };
}

function post(fields: Record<string, string>, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}/api/count`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
      origin: ORIGIN,
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });
}

async function counted(
  fields: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<unknown[][]> {
  const db = fakeDb();
  const response = await handleCount(post(fields, headers), env(db), NOON);
  assert.equal(response.status, 204);
  return db.calls.filter(({ sql }) => sql === ADD_ONE).map(({ values }) => values);
}

beforeEach(() => resetTableCache());

describe('counting', () => {
  test('adds one to a page and to where the arrival came from', async () => {
    assert.deepEqual(await counted({ page: '/nl/try', from: 'linkedin' }), [
      ['2026-12-31', 'page', '/nl/try'],
      ['2026-12-31', 'from', 'linkedin'],
    ]);
  });

  test('a page opened from another page of the site is no arrival', async () => {
    assert.deepEqual(await counted({ page: '/' }), [['2026-12-31', 'page', '/']]);
  });

  test('adds one to each step it knows, under the page it was taken on', async () => {
    for (const step of STEPS)
      assert.deepEqual(await counted({ step, page: '/nl/try' }), [['2026-12-31', step, '/nl/try']]);
  });

  test('a step does not count its page as opened once more', async () => {
    const step = await counted({ step: 'demo', page: '/', from: 'linkedin' });
    assert.deepEqual(step, [['2026-12-31', 'demo', '/']]);
  });

  test('the Worker answers it at the address the pages use', async () => {
    const db = fakeDb();
    const response = await route(post({ page: '/' }), env(db));
    assert.equal(response.status, 204);
    assert.equal(db.calls[0]?.sql, CREATE_COUNTS);
    assert.equal(db.calls[1]?.sql, ADD_ONE);
  });
});

describe('what is never kept', () => {
  test('anything that is not one of our pages, sites or steps', async () => {
    const strangers: Record<string, string>[] = [
      { page: '/nl/jan@example.nl' },
      { page: '/nl/try?email=jan@example.nl' },
      { page: '//evil.example/' },
      { page: 'https://evil.example/' },
      { page: '/fonts/archivo.woff2' },
      { step: 'jan@example.nl' },
      { step: 'jan@example.nl', page: '/' },
      { step: 'demo' },
      { step: 'demo', page: '/nl/jan@example.nl' },
      { from: 'linkedin' },
    ];
    for (const fields of strangers)
      assert.deepEqual(await counted(fields), [], JSON.stringify(fields));
    assert.deepEqual(await counted({ page: '/', from: 'https://intranet.example.nl/jan' }), [
      ['2026-12-31', 'page', '/'],
    ]);
  });

  test('who asked: no address, browser, exact time or number of a visitor', async () => {
    const db = fakeDb();
    const headers = {
      'cf-connecting-ip': '192.0.2.1',
      'user-agent': 'Example/1.0',
      cookie: 'id=42',
      referer: `${ORIGIN}/nl`,
    };
    await handleCount(post({ page: '/', from: 'x' }, headers), env(db), NOON);
    const stored = JSON.stringify(db.calls.map(({ values }) => values));
    assert.doesNotMatch(stored, /192\.0\.2\.1|Example\/1\.0|42|12:00/);
    const columns = [...CREATE_COUNTS.matchAll(/^ {2}(\w+) (?:TEXT|INTEGER)/gm)].map(([, c]) => c);
    assert.deepEqual(columns, ['day', 'kind', 'name', 'total']);
  });

  test('a visit of somebody whose browser asks not to be followed', async () => {
    assert.deepEqual(await counted({ page: '/' }, { 'sec-gpc': '1' }), []);
    assert.deepEqual(await counted({ page: '/' }, { dnt: '1' }), []);
  });

  test('a count older than the retention period', async () => {
    const db = fakeDb();
    await deleteOldCounts(db, NOON);
    assert.equal(db.calls.at(-1)?.sql, DELETE_OLD_COUNTS);
    assert.deepEqual(db.calls.at(-1)?.values, ['2024-12-31']);
  });
});

describe('a request that is not from our pages', () => {
  test('is refused without touching the database', async () => {
    const db = fakeDb();
    const status = async (request: Request) => (await handleCount(request, env(db), NOON)).status;
    assert.equal(await status(new Request(`${ORIGIN}/api/count`)), 405);
    assert.equal(await status(post({ page: '/' }, { origin: 'https://evil.example' })), 403);
    assert.equal(await status(post({ page: `/${'x'.repeat(600)}` })), 413);
    assert.equal(db.calls.length, 0);
  });

  test('a failing database costs the visitor nothing but a 503 nobody sees', async () => {
    const response = await handleCount(post({ page: '/' }), env(fakeDb({ fail: true })), NOON);
    assert.equal(response.status, 503);
  });

  test('can fill the table with no more names than the site has', () => {
    assert.equal(new Set(SOURCES).size, SOURCES.length);
    assert.ok(SOURCES.length < 25);
    const kinds: string[] = ['page', 'from', ...STEPS];
    assert.equal(new Set(kinds).size, kinds.length);
  });
});
