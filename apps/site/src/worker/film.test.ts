import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { route, type Env } from './app.ts';

const FILM = 'https://unfoldhq.dev/media/unfold-film.webm';

function env(asset: () => Response): Env {
  return { ASSETS: { fetch: () => Promise.resolve(asset()) } } as unknown as Env;
}

const whole = env(
  () => new Response('0123456789', { headers: { 'content-type': 'video/webm', etag: '"a"' } }),
);

const ask = (headers: Record<string, string> = {}, method = 'GET') =>
  route(new Request(FILM, { method, headers }), whole);

describe('the film', () => {
  test('says that it can be asked for in parts', async () => {
    const response = await ask();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('accept-ranges'), 'bytes');
    assert.equal(await response.text(), '0123456789');
  });

  test('answers a part with that part', async () => {
    const response = await ask({ range: 'bytes=4-' });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), 'bytes 4-9/10');
    assert.equal(response.headers.get('content-type'), 'video/webm');
    assert.equal(await response.text(), '456789');
  });

  test('refuses a part after the end', async () => {
    const response = await ask({ range: 'bytes=10-' });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get('content-range'), 'bytes */10');
  });

  test('sends the new film whole to a browser that holds a part of the old one', async () => {
    assert.equal((await ask({ range: 'bytes=4-', 'if-range': '"b"' })).status, 200);
    assert.equal((await ask({ range: 'bytes=4-', 'if-range': '"a"' })).status, 206);
  });

  test('passes on an answer without a film', async () => {
    const missing = env(() => new Response('no', { status: 404 }));
    const response = await route(new Request(FILM, { headers: { range: 'bytes=0-1' } }), missing);
    assert.equal(response.status, 404);
  });
});
