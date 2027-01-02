import { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/auth.ts';
import type { Refinement } from '../src/refinement/types.ts';
import type { User } from '../src/types.ts';
import { packFiles } from '../public/core/refine-files.js';
import { application, login, request } from './api-support.ts';
import { modelStandIn } from './refiner-stand-in.ts';

export const text = (value: string) => new TextEncoder().encode(value);
export const zipOf = (files: Record<string, string>) => Buffer.concat(packFiles(Object.entries(files).map(([path, content]) => ({ path, content: text(content) }))));
export const planner = { 'planner/src/pages/Visits.tsx': 'export const Visits = () => <h1>All visits of today</h1>;', 'planner/package.json': '{"name":"planner"}' };
export const settings = (baseUrl: string) => ({ baseUrl, keyEnv: 'UNFOLD_REFINER_TEST_KEY', model: 'stand-in', readChars: 100_000, outputTokens: 4000, timeoutSeconds: 30, parallel: 2 });
process.env.UNFOLD_REFINER_TEST_KEY = randomBytes(12).toString('hex');

export async function agency(t: TestContext, more: object = {}) {
  const model = await modelStandIn();
  t.after(() => model.close());
  const app = await application('live', config => { config.refiner = { ...settings(model.url), ...more }; });
  t.after(() => app.close());
  const as = async (id: string, role: User['role']) => {
    const password = randomBytes(24).toString('hex');
    app.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
    const { cookie } = await login(app.url, id, password);
    const call = async (method: string, path: string, body?: object) => request(app.url, `/api/refinements${path}`, { method, cookie, ...(body ? { body } : {}) });
    const drop = async (id: string, name: string, content: Buffer | string) => {
      const response = await fetch(`${app.url}/api/refinements/${id}/files?${new URLSearchParams({ name })}`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/octet-stream' }, body: new Uint8Array(Buffer.from(content)) });
      return { status: response.status, body: await response.json() as { refinement: Refinement } };
    };
    const rested = async (id: string): Promise<Refinement> => {
      for (;;) {
        const { refinement } = (await call('GET', `/${id}`)).body as { refinement: Refinement };
        if (!refinement.work) return refinement;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    };
    return { call, drop, rested };
  };
  return { app, model, operator: await as('po', 'operator'), viewer: await as('guest', 'viewer') };
}

export async function written(t: TestContext) {
  const world = await agency(t);
  const { call, drop, rested } = world.operator;
  const { id } = (await call('POST', '', { name: 'Planner', language: 'nl' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  assert.equal((await call('POST', `/${id}/read`)).status, 202);
  await rested(id);
  assert.equal((await call('POST', `/${id}/write`, {})).status, 202);
  return { ...world, id, refinement: await rested(id) };
}

/** The questions that only put words right, which come after any other. */
export const mends = new Set(['mending', 'words']);
