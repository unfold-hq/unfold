import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as ask, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { application } from './api-support.ts';

const ticket = 'a'.repeat(64);
type Asked = { method: string; url: string; headers: IncomingHttpHeaders; body: string };
type Answer = { status: number; headers: IncomingHttpHeaders; body: string };

async function relayed(t: TestContext, answer: (req: IncomingMessage, res: ServerResponse, body: string) => void = (_req, res) => { res.end('{}'); }) {
  const asked: Asked[] = [];
  const gateway = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    asked.push({ method: req.method!, url: req.url!, headers: req.headers, body });
    answer(req, res, body);
  });
  await new Promise<void>(resolve => gateway.listen(0, '127.0.0.1', resolve));
  const address = gateway.address(); assert(address && typeof address !== 'string');
  const server = await application('live', config => { config.ploeg = { url: 'http://127.0.0.1:9', tokenEnv: 'UNFOLD_NO_PLOEG', computerGateway: `http://127.0.0.1:${address.port}` }; });
  t.after(async () => { await server.close(); gateway.closeAllConnections(); await new Promise<void>(resolve => gateway.close(() => resolve())); });
  const { hostname, port } = new URL(server.url);
  const send = (path: string, { method = 'GET', headers = {}, body = '' }: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<Answer>((resolve, reject) => {
    const sent = ask({ hostname, port, path, method, headers: { 'x-ploeg-computer-ticket': ticket, ...headers } }, async res => {
      const chunks: Buffer[] = [];
      try { for await (const chunk of res) chunks.push(chunk as Buffer); } catch { /* cut off by the relay */ }
      resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') });
    });
    sent.once('error', reject);
    sent.end(body);
  });
  return { asked, send, hostname, port };
}

test('a request of a sandbox reaches the gateway as it was sent, with its ticket and without anything of Unfold', async t => {
  const { asked, send } = await relayed(t, (_req, res, body) => { res.writeHead(201, { 'content-type': 'text/plain', 'set-cookie': 'gateway=1', 'x-of-model': 'yes' }).end(`got ${body}`); });
  const answer = await send('/api/ploeg/computer/forge/example/order%20service.git/info/refs?service=git-upload-pack', { method: 'POST', body: 'want 1', headers: { authorization: 'Basic cnVu', cookie: 'unfold_session=mine', 'x-forwarded-for': '10.0.0.9', 'x-unfold-request': '1', connection: 'x-hop', 'x-hop': 'drop' } });
  assert.deepEqual([answer.status, answer.body, answer.headers['x-of-model'], answer.headers['set-cookie']], [201, 'got want 1', 'yes', undefined]);
  const [{ method, url, headers, body }] = asked;
  assert.deepEqual([method, url, body], ['POST', '/forge/example/order%20service.git/info/refs?service=git-upload-pack', 'want 1']);
  assert.deepEqual([headers['x-ploeg-computer-ticket'], headers.authorization], [ticket, 'Basic cnVu']);
  for (const name of ['cookie', 'x-forwarded-for', 'x-unfold-request', 'x-hop']) assert.equal(headers[name], undefined, `${name} goes along`);
});

test('the words of a model come through one by one, and the gateway notices when the computer goes away', async t => {
  let gone: () => void = () => {};
  const left = new Promise<void>(resolve => { gone = resolve; });
  const { hostname, port } = await relayed(t, (_req, res) => { res.once('close', gone); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: first\n\n'); });
  await new Promise<void>((resolve, reject) => {
    const sent = ask({ hostname, port, path: '/api/ploeg/computer/model/v1/chat/completions', method: 'POST', headers: { 'x-ploeg-computer-ticket': ticket } }, res => {
      res.once('error', () => {});
      res.once('data', chunk => { assert.equal(String(chunk), 'data: first\n\n'); assert.equal(res.headers['x-accel-buffering'], 'no'); sent.destroy(); resolve(); });
    });
    sent.once('error', reject);
    sent.end('{}');
  });
  await left;
});

test('only the four doors of the gateway are served, and never without a ticket', async t => {
  const { asked, send } = await relayed(t);
  for (const path of ['/api/ploeg/computer/', '/api/ploeg/computer/forge', '/api/ploeg/computer/admin/keys', '/api/ploeg/computer/forge/../admin', '/api/ploeg/computer/forge/%2e%2e/admin', '/api/ploeg/computer/model/a/.%2E/b', '/api/ploeg/computer//evil.example/forge/x']) assert.equal((await send(path)).status, 404, path);
  for (const given of ['', 'short', 'A'.repeat(64), `${ticket}0`]) assert.equal((await send('/api/ploeg/computer/ploegd/healthz', { headers: { 'x-ploeg-computer-ticket': given } })).status, 401, given);
  assert.deepEqual(asked, []);
  assert.equal((await send('/api/ploeg/computer/ploegd/healthz')).status, 200);
});

test('a gateway that cannot be reached is a refusal, and an Unfold without one serves nothing', async t => {
  const start = async (computerGateway?: string) => {
    const server = await application('live', config => { config.ploeg = { url: 'http://127.0.0.1:9', tokenEnv: 'UNFOLD_NO_PLOEG', ...(computerGateway ? { computerGateway } : {}) }; });
    t.after(() => server.close());
    return fetch(`${server.url}/api/ploeg/computer/ploegd/healthz`, { headers: { 'x-ploeg-computer-ticket': ticket } });
  };
  assert.equal((await start('http://127.0.0.1:9')).status, 502);
  assert.equal((await start()).status, 404);
});
