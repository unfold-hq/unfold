import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import { createApplication } from '../src/main.ts';
import { assertDocumentedResponse } from './openapi-responses.ts';
import type { FlagSettings } from '../src/flags.ts';
import type { AppConfig } from '../src/types.ts';

export const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));

/** The settings of an installation with one flag in Labs, `trial.new-screen`, for tests of what a flag does; Unfold itself may ship none. */
export const labsFlag = (defaultVariant?: 'on' | 'off'): FlagSettings => ({
  document: defaultVariant ? { flags: { 'trial.new-screen': { defaultVariant } } } : {},
  unknown: [],
  registry: {
    $evaluators: { 'labs-choice': { if: [{ in: [{ var: '$flagd.flagKey' }, { var: 'labsOff' }] }, 'off', { in: [{ var: '$flagd.flagKey' }, { var: 'labs' }] }, 'on', null] } },
    flags: { 'trial.new-screen': { state: 'ENABLED', variants: { on: true, off: false }, defaultVariant: 'off', targeting: { $ref: 'labs-choice' }, metadata: { kind: 'release', owner: 'Ada', created: '2026-12-01', expires: '2099-01-01', title: 'New screen', description: 'A screen people try first.', client: true, labs: true } } },
  },
});

export function configuration(dataDir: string, mode: 'demo' | 'live' = 'demo'): AppConfig {
  return {
    mode,
    host: '127.0.0.1',
    port: 0,
    dataDir,
    publicDir: join(repositoryRoot, 'public'),
    repositories: [{ id: 'order-service', name: 'Order service', description: 'Order rounding verification fixture', url: 'demo://order-service', baseBranch: 'main' }],
    auth: { secureCookies: false, sessionHours: 1, bootstrapName: 'admin', ...(mode === 'live' ? { bootstrapPassword: 'test-admin-password-314159' } : {}) },
    maxBudgetUsd: 25,
  };
}

async function start(config: AppConfig) {
  const app = await createApplication(config);
  app.store.db.exec('PRAGMA synchronous=OFF');
  return app;
}

export async function application(mode: 'demo' | 'live' = 'demo', configure?: (config: AppConfig) => void) {
  const dataDir = await mkdtemp(join(tmpdir(), 'unfold-api-'));
  const config = configuration(dataDir, mode);
  configure?.(config);
  let app = await start(config);
  let url = await listen(app.server);
  return {
    config,
    get app() { return app; },
    get url() { return url; },
    async restart() {
      await app.close();
      app = await start(config);
      url = await listen(app.server);
    },
    async close() {
      await app.close();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

export async function request(url: string, path: string, options: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string>; csrf?: boolean } = {}) {
  const body = options.body ?? (options.method === 'POST' ? {} : undefined);
  const headers: Record<string, string> = { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(options.cookie ? { cookie: options.cookie } : {}), ...(options.csrf === false ? {} : { 'x-unfold-request': '1' }), ...options.headers };
  const response = await fetch(`${url}${path}`, { method: options.method ?? 'GET', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  let parsedBody: any;
  try { parsedBody = JSON.parse(text); } catch { parsedBody = text; }
  assertDocumentedResponse(options.method ?? 'GET', path, response.status, response.headers.get('content-type'), parsedBody);
  return { response, status: response.status, body: parsedBody, text };
}

export async function login(url: string, name = 'admin', password = 'test-admin-password-314159') {
  const result = await request(url, '/api/login', { method: 'POST', body: { name, password } });
  assert.equal(result.status, 200, result.text);
  const setCookie = result.response.headers.get('set-cookie');
  assert(setCookie, 'successful login must set an authenticated session cookie');
  return { cookie: setCookie.split(';')[0], setCookie, user: result.body.user };
}
