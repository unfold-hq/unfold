import assert from 'node:assert/strict';
import { get, type IncomingHttpHeaders } from 'node:http';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { application } from './api-support.ts';

function answer(url: string, encoding?: string, known?: string) {
  return new Promise<{ status?: number; headers: IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    get(url, { headers: { 'x-unfold-request': '1', ...(encoding ? { 'accept-encoding': encoding } : {}), ...(known ? { 'if-none-match': known } : {}) } }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })).on('error', reject);
    }).on('error', reject);
  });
}

test('a large JSON answer is compressed for a client that takes gzip, and says the same', async t => {
  const demo = await application('demo');
  t.after(() => demo.close());
  const plain = await answer(`${demo.url}/api/ploeg/work-items/109`);
  const small = await answer(`${demo.url}/api/ploeg/work-items/109`, 'gzip, br');
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(small.headers['content-encoding'], 'gzip');
  assert.deepEqual([plain.headers.vary, small.headers.vary], ['Accept-Encoding', 'Accept-Encoding']);
  assert(small.body.length * 2 < plain.body.length, `${small.body.length} of ${plain.body.length} bytes`);
  const without = (body: Buffer) => ({ ...JSON.parse(body.toString('utf8')), fetchedAt: '' });
  assert.deepEqual(without(gunzipSync(small.body)), without(plain.body));
});

test('a short JSON answer is sent as it is', async t => {
  const demo = await application('demo');
  t.after(() => demo.close());
  const { headers, body } = await answer(`${demo.url}/api/health`, 'gzip');
  assert.equal(headers['content-encoding'], undefined);
  assert.equal(JSON.parse(body.toString('utf8')).status, 'ok');
});

test('the changelog is sent once to a browser that keeps it, in the copy that browser takes', async t => {
  const demo = await application('demo');
  t.after(() => demo.close());
  const changelog = `${demo.url}/api/changelog`;
  const plain = await answer(changelog);
  const small = await answer(changelog, 'gzip');
  assert.deepEqual(JSON.parse(gunzipSync(small.body).toString('utf8')), JSON.parse(plain.body.toString('utf8')));
  assert.notEqual(small.headers.etag, plain.headers.etag);
  const again = await answer(changelog, 'gzip', small.headers.etag);
  assert.deepEqual([again.status, again.body.length], [304, 0]);
  assert.equal((await answer(changelog, 'gzip', plain.headers.etag)).status, 200);
});
