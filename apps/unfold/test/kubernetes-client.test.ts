import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { Agent, createServer, request as httpRequest, type IncomingMessage, type RequestListener, type RequestOptions } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { KubernetesClient } from '../src/kubernetes-client.ts';

async function clientFor(t: TestContext, answer: RequestListener): Promise<KubernetesClient> {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-kubernetes-http-'));
  const tokenFile = join(directory, 'token');
  const caFile = join(directory, 'ca.crt');
  await writeFile(tokenFile, 'fixture-token');
  await writeFile(caFile, 'unused-by-http-framing-fixture');
  const server = createServer(answer);
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const originalRequest = https.request;
  t.after(async () => {
    https.request = originalRequest;
    syncBuiltinESMExports();
    agent.destroy();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  t.mock.method(https, 'request', (url: URL, options: RequestOptions, callback: (response: IncomingMessage) => void) => {
    const target = new URL(url);
    target.protocol = 'http:';
    return httpRequest(target, { ...options, agent }, callback);
  });
  syncBuiltinESMExports();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address() as { port: number };
  return new KubernetesClient({ apiUrl: `https://127.0.0.1:${address.port}`, tokenFile, caFile });
}

test('a request carries the service account token and frames its complete JSON body, and a missing object is undefined only when allowed', async t => {
  const received: { method?: string; body: string; length?: string; authorization?: string }[] = [];
  const client = await clientFor(t, (request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      received.push({ method: request.method, body: Buffer.concat(chunks).toString('utf8'), length: request.headers['content-length'], authorization: request.headers.authorization });
      const missing = request.url!.endsWith('/gone');
      response.writeHead(missing ? 404 : 200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(missing ? { kind: 'Status', reason: 'NotFound' } : { kind: 'TokenReview' }));
    });
  });
  const review = { spec: { token: 'préparation' } };
  assert.deepEqual(await client.request('/apis/authentication.k8s.io/v1/tokenreviews', 'POST', review), { kind: 'TokenReview' });
  assert.deepEqual(received[0], { method: 'POST', body: JSON.stringify(review), length: String(Buffer.byteLength(JSON.stringify(review))), authorization: 'Bearer fixture-token' });
  assert.equal(await client.request('/api/v1/namespaces/unfold/configmaps/gone', 'GET', undefined, true), undefined);
  await assert.rejects(client.request('/api/v1/namespaces/unfold/configmaps/gone'), /returned HTTP 404$/);
});

test('a refused request names its status and never repeats what the API server said, which can quote a Secret', async t => {
  const client = await clientFor(t, (_request, response) => {
    response.writeHead(422, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ kind: 'Status', reason: 'Invalid', message: 'Invalid value: "sk-session"' }));
  });
  await assert.rejects(client.request('/api/v1/namespaces/unfold/secrets/one?dryRun=All', 'PUT', {}), (error: Error) => {
    assert.equal(error.message, 'Kubernetes PUT /api/v1/namespaces/unfold/secrets/one returned HTTP 422');
    return true;
  });
});
