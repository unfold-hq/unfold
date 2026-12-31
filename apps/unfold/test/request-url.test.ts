import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import { application } from './api-support.ts';
import { requestUrl } from '../src/request-url.ts';

async function answerTo(base: string, target: string, headers: string[] = []): Promise<string> {
  const { hostname, port } = new URL(base);
  const socket = connect(Number(port), hostname);
  socket.setEncoding('utf8');
  let answer = '';
  socket.on('data', chunk => { answer += chunk; });
  socket.on('error', () => undefined);
  await once(socket, 'connect');
  socket.write([`GET ${target} HTTP/1.1`, `Host: ${hostname}`, ...(headers.length ? headers : ['Connection: close']), '', ''].join('\r\n'));
  await once(socket, 'close');
  return answer.split('\r\n')[0];
}

const noAddress = ['//', '///', '//:80', '/\\\\', 'http://['];

test('a request whose target is no address gets an answer and Unfold keeps running', async t => {
  const server = await application();
  t.after(() => server.close());
  for (const target of noAddress) assert.equal(await answerTo(server.url, target), 'HTTP/1.1 404 Not Found', target);
  assert.equal(await answerTo(server.url, '/healthz'), 'HTTP/1.1 200 OK');
});

test('an upgrade whose target is no address is refused and Unfold keeps running', async t => {
  const server = await application();
  t.after(() => server.close());
  const upgrade = ['Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=='];
  for (const target of noAddress) assert.equal(await answerTo(server.url, target, upgrade), '', target);
  assert.equal(await answerTo(server.url, '/healthz'), 'HTTP/1.1 200 OK');
});

test('a path that starts with two slashes names no host, so it never reads as another path', () => {
  assert.equal(requestUrl({ url: '//example.test/api/users?all=1' }).pathname, '//example.test/api/users');
  assert.equal(requestUrl({ url: '/api/users?all=1' }).search, '?all=1');
  assert.equal(requestUrl({ url: 'http://example.test/api/users' }).pathname, '/api/users');
  assert.equal(requestUrl({ url: '*' }).pathname, '/*');
  assert.equal(requestUrl({}).pathname, '/');
});
