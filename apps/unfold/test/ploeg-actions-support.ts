import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import type { TestContext } from 'node:test';
import { ploegDemo } from '../src/ploeg-demo.ts';
import type { application } from './api-support.ts';

export async function listen(t: TestContext, handler: (req: IncomingMessage, res: ServerResponse, body: any) => void): Promise<string> {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    handler(req, res, chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address(); assert(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

/** A Ploeg that serves the demo's Work Items, takes every change to them and keeps what was posted. */
export async function fakePloeg(t: TestContext) {
  const env = `UNFOLD_MCP_ACTION_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[env]; });
  const posted: { path: string; body: any; headers: IncomingHttpHeaders }[] = [];
  const details = structuredClone(ploegDemo.details) as Record<string, any>;
  details['109'].shifts[0].closeReason = 'question_for_person';
  details['109'].questions = [{ id: 'q43-1', shiftId: '15', runId: '43', role: 'implementer', round: 3, to: 'person', text: 'Must it be 422?', answer: null, answeredBy: null, waitingForPerson: true }];
  details['109'].resume = { shiftId: '15', askedRound: 3, fromRound: 3, roundCapUsd: 0.4, poolUsd: 2.25, ready: false, waitingQuestionIds: ['q43-1'] };
  const url = await listen(t, (req, res, body) => {
    const path = new URL(req.url!, 'http://fixture.invalid').pathname;
    const send = (status: number, data: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    if (path.endsWith('/teams')) return send(200, { teams: ploegDemo.teams });
    const answer = /\/work-items\/(\d+)\/questions\/(q[0-9-]+)\/answer$/.exec(path);
    if (req.method === 'POST' && answer) {
      posted.push({ path, body, headers: req.headers });
      return send(201, { answer: { workItemId: answer[1], questionId: answer[2], commandId: body.commandId, createdAt: '2026-10-18T10:00:00Z', replayed: false } });
    }
    const step = /\/work-items\/(\d+)\/(approve|reject|cancel|requeue|notes)$/.exec(path);
    if (req.method === 'POST' && step) {
      posted.push({ path, body, headers: req.headers });
      const [, id, kind] = step;
      const team = details[id].item.team;
      if (kind === 'cancel') return send(200, { cancellation: { workItemId: id, team, state: 'withdrawn', withdrawn: true, shiftId: '20', cancelledRuns: 1, stoppedRuns: 1, keysBlocked: true } });
      if (kind === 'requeue') return send(200, { requeue: { workItemId: id, team, state: 'queued', fromRound: body.resume ? 3 : 1, poolUsd: 3, commandId: body.commandId, replayed: false, ...(body.resume ? { resume: true } : {}) } });
      if (kind === 'notes') return send(201, { note: { id: '5', workItemId: id, commandId: body.commandId, shiftId: '20', replayed: false } });
      return send(200, { decision: { workItemId: id, team, state: kind === 'approve' ? 'queued' : 'withdrawn' } });
    }
    const id = path.split('/').at(-1)!;
    return details[id] ? send(200, details[id]) : send(404, { error: { code: 'not_found', message: 'No such Work Item.' } });
  });
  return { config: { url, tokenEnv: env, teams: ['delivery'] }, posted };
}

/** An editor credential of `userId`, as its approved sign-in would have left it. */
export function credential(server: Awaited<ReturnType<typeof application>>, userId: string): string {
  const token = `vle_${randomBytes(32).toString('base64url')}`;
  server.app.store.createEditorCredential({ id: randomBytes(12).toString('hex'), tokenHash: createHash('sha256').update(token).digest('hex'), userId, label: 'unfold-mcp on test-host', scope: 'editor', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
  return token;
}
