import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { buffer, json } from 'node:stream/consumers';
import type { TestContext } from 'node:test';
import type { AppConfig } from '../src/types.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';

type Json = Record<string, any>;
export type OwnWorkCall = { path: string; actor: unknown; confirmation: unknown; body: Json };

const target = { forge: 'forgejo', owner: 'example', repo: 'order-service', baseBranch: 'main' };
const standing = (by: string, fields: Json = {}) => ({ by, branch: 'own/reject-negative-quantities', startedAt: '2026-12-30T08:00:00Z', pullRequest: null, reviewWhenOpened: false, reviewRequestedAt: null, handedOverAt: null, canReview: true, ...fields });

/** A pull request somebody opened on their own work. */
export const ownPullRequest = { number: 57, url: 'https://forge.example.org/example/order-service/pulls/57' };

export async function listening(t: TestContext, server: Server): Promise<string> {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address(); assert(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

/** The address of a Vikunja whose every task is open, in project 42 and called "Round half up". It keeps the tasks somebody makes in `made`, and the names of the files they add. */
export async function openTasks(t: TestContext, made: Json[] = []): Promise<string> {
  const tracker = createServer(async (req, res) => {
    const attachedTo = req.method === 'PUT' && /\/tasks\/(\d+)\/attachments$/.exec(req.url!)?.[1];
    if (attachedTo) {
      const sent = (await buffer(req)).toString('latin1'), [name, type] = [/filename="([^"]+)"/, /Content-Type: (\S+)/].map(what => what.exec(sent)?.[1]);
      made.push({ path: req.url, name, type });
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
      return;
    }
    if (req.method === 'PUT') {
      made.push({ path: req.url, ...await json(req) as Json });
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 30 + made.length }));
      return;
    }
    const id = Number(new URL(req.url!, 'http://fixture.invalid').pathname.split('/').at(-1));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id, title: 'Round half up', description: '', done: false, updated: '2026-12-30T08:00:00Z', project_id: 42, identifier: `SHOP-${id}`, priority: 0, labels: [], assignees: [] }));
  });
  return `${await listening(t, tracker)}/api/v1`;
}

/** A Ploeg that keeps own work on its Work Items as the real one does (Ploeg ADR-0227), without agents. Work Item 109 is one agents stopped on; `keep` puts own work of `by` on any of them. `works` puts an agent to work on one, whose transcript is what `transcripts` holds for its Run, and `parks` stops it for the person who took it over. */
export async function ploegWithOwnWork(t: TestContext, { older = false } = {}) {
  const env = `UNFOLD_OWN_WORK_${randomBytes(6).toString('hex').toUpperCase()}`, bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const details = structuredClone(ploegDemo.details) as Record<string, Json>;
  for (const { item } of Object.values(details)) item.ownWork = null;
  const calls: OwnWorkCall[] = [];
  const refusals: Record<string, { status: number; code: string }> = {};
  const keep = (id: string, by: string, fields: Json = {}) => { details[id].item.ownWork = standing(by, fields); };
  const answer = (id: string, created = false) => { const { item } = details[id]; return { ownWork: { ...item.ownWork, workItemId: id, team: item.team, state: item.state, target }, created, replayed: false }; };

  const transcripts: Record<string, Json[]> = {};
  let attempt = 500;
  const works = (id: string, fields: Json = {}): string => {
    const detail = details[id], number = String(attempt++), round = detail.shifts.length + 1, startedAt = new Date().toISOString();
    const shift = { ...structuredClone(ploegDemo.details['102'].shifts[0]), id: number, workItemId: id, round, branch: detail.item.latestShift?.branch || `agent/${id}`, openedAt: startedAt };
    for (const earlier of detail.shifts) earlier.closedAt ??= startedAt;
    detail.shifts.push(shift);
    detail.runs.push({ ...structuredClone(ploegDemo.details['102'].runs[0]), id: number, workItemId: id, shiftId: number, round, startedAt, harness: 'acp', ...fields });
    Object.assign(detail.item, { state: 'active', latestShift: shift });
    transcripts[number] = [];
    return number;
  };
  const parks = (id: string) => {
    const detail = details[id], at = new Date().toISOString();
    for (const run of detail.runs) if (run.state === 'running') Object.assign(run, { state: 'finished', outcome: 'cancelled', finishedAt: at });
    Object.assign(detail.shifts.at(-1), { closedAt: at });
    detail.item.state = 'needs_human';
    detail.takeOver.state = 'taken_over';
  };
  function takeOver(id: string, by: string, body: Json) {
    const { shifts, runs } = details[id], shift = shifts.at(-1);
    details[id].takeOver = { id: '1', state: 'yielding', by, shiftId: shift.id, round: shift.round, branch: shift.branch, requestedAt: new Date().toISOString() };
    return { takeOver: { ...details[id].takeOver, workItemId: id, runs: runs.filter((run: Json) => run.state === 'running'), cancelledPendingRuns: 0, commandId: body.commandId, replayed: false } };
  }
  function requeue(id: string, body: Json) {
    if (details[id].takeOver) details[id].takeOver.state = 'handed_back';
    works(id);
    return { requeue: { workItemId: id, team: details[id].item.team, state: 'active', fromRound: details[id].shifts.at(-1).round, poolUsd: 3, commandId: body.commandId, replayed: false } };
  }

  let started = 900;
  const nextId = () => String(started++);
  function start(by: string, body: Json) {
    const source = body.task ? { provider: 'vikunja', externalId: body.task.externalId } : {};
    const known = body.workItemId ?? Object.keys(details).find(key => body.task && details[key].item.provider === 'vikunja' && details[key].item.externalId === body.task.externalId), id = known ?? nextId();
    if (known && details[id].item.ownWork && !details[id].item.ownWork.handedOverAt && details[id].item.state !== 'withdrawn') return answer(id);
    if (!known) details[id] = { ...structuredClone(details['108']), shifts: [], runs: [], checkpoints: [], events: [], item: { ...structuredClone(details['108'].item), ...source, latestShift: null, target, id, title: body.title ?? 'Round half up', team: body.team, state: 'needs_human' } };
    details[id].item.state = 'needs_human';
    keep(id, by, { ...(body.branch ? { branch: body.branch } : {}), reviewWhenOpened: body.reviewWhenOpened === true });
    return answer(id, !known);
  }
  function command(id: string, step: string, body: Json) {
    const { item } = details[id];
    if (step === 'pull-request') { item.state = 'awaiting_review'; item.ownWork.pullRequest = { ...ownPullRequest, number: body.number }; }
    if (step === 'review') { item.state = 'queued'; item.ownWork.reviewRequestedAt = '2026-12-30T09:00:00Z'; }
    if (step === 'hand-over') { item.state = 'queued'; item.ownWork.handedOverAt = '2026-12-30T09:00:00Z'; }
    if (step === 'finish') item.state = 'done';
    return answer(id);
  }

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    if (req.headers.authorization !== `Bearer ${bearer}`) { res.writeHead(401).end(); return; }
    const url = new URL(req.url!, 'http://fixture.invalid'), path = url.pathname.replace('/api/v1/operator/', '');
    const send = (status: number, data: Json) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    if (path === 'teams') return send(200, { teams: ploegDemo.teams });
    if (path === 'targets') return send(200, { targets: [] });
    if (path === 'connections') return send(200, { ...structuredClone(ploegDemo.connections), generatedAt: '2026-12-30T08:00:00Z', boards: [{ ...structuredClone(ploegDemo.connections.boards[0]), tracker: 'vikunja', projectId: '42', team: 'delivery', repository: 'order-service', default: null, allow: [] }] });
    if (path === 'runs') return send(200, { runs: [], nextAfter: null });
    if (path === 'work-items' && req.method === 'GET') {
      const items = Object.values(details).map(detail => detail.item).filter(item => item.team === url.searchParams.get('team') && (!url.searchParams.get('state') || item.state === url.searchParams.get('state')));
      return send(200, { items, nextCursor: null });
    }
    const [, id, step] = /^work-items\/(\d+)\/own-work\/([a-z-]+)$/.exec(path) ?? [];
    if (!older && req.method === 'POST' && (path === 'own-work' || step)) {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), by = String(req.headers['x-ploeg-actor']);
      calls.push({ path, actor: by, confirmation: req.headers['x-ploeg-confirmation'], body });
      const refused = refusals[step ?? 'start'];
      if (refused) return send(refused.status, { error: { code: refused.code, message: `Ploeg says ${refused.code}` } });
      return send(200, step ? command(id, step, body) : start(by, body));
    }
    const noted = /^work-items\/(\d+)\/notes$/.exec(path)?.[1];
    if (noted && details[noted] && req.method === 'POST') {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      calls.push({ path, actor: String(req.headers['x-ploeg-actor']), confirmation: req.headers['x-ploeg-confirmation'], body });
      return send(200, { note: { id: '1', workItemId: noted, commandId: body.commandId, shiftId: null, replayed: false } });
    }
    const shownTo = /^work-items\/(\d+)\/context$/.exec(path)?.[1];
    if (shownTo && details[shownTo] && req.method === 'POST') {
      const content = Buffer.concat(chunks), name = url.searchParams.get('name'), note = url.searchParams.get('note') ?? '';
      calls.push({ path, actor: String(req.headers['x-ploeg-actor']), confirmation: req.headers['x-ploeg-confirmation'], body: { name, bytes: content.length } });
      return send(201, { context: { id: 'ctx_1', workItemId: shownTo, name, mediaType: 'image/png', sha256: createHash('sha256').update(content).digest('hex'), bytes: content.length, files: 1, note, addedBy: String(req.headers['x-ploeg-actor']), addedAt: '2026-12-30T09:00:00Z', phase: 'before_start' } });
    }
    const [, agentsOf, ask] = /^work-items\/(\d+)\/(take-over|requeue)$/.exec(path) ?? [];
    if (agentsOf && details[agentsOf] && req.method === 'POST') {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')), by = String(req.headers['x-ploeg-actor']);
      calls.push({ path, actor: by, confirmation: req.headers['x-ploeg-confirmation'], body });
      return send(ask === 'requeue' ? 200 : 202, ask === 'requeue' ? requeue(agentsOf, body) : takeOver(agentsOf, by, body));
    }
    const [, asked, questionId] = /^work-items\/(\d+)\/questions\/([a-z0-9-]+)\/answer$/.exec(path) ?? [];
    if (asked && details[asked] && req.method === 'POST') {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')), by = String(req.headers['x-ploeg-actor']);
      calls.push({ path, actor: by, confirmation: req.headers['x-ploeg-confirmation'], body });
      Object.assign(details[asked].questions.find((entry: Json) => entry.id === questionId), { answer: body.answer, answeredBy: by, waitingForPerson: false });
      return send(200, { answer: { workItemId: asked, questionId, commandId: body.commandId, replayed: false } });
    }
    const read = /^runs\/(\d+)\/transcript$/.exec(path)?.[1];
    if (read && transcripts[read]) {
      const after = Number(url.searchParams.get('after')), entries = transcripts[read].filter(({ seq }) => seq > after);
      return send(200, { runId: read, entries, nextAfter: entries.at(-1)?.seq ?? after, hasMore: false, truncated: false, complete: false });
    }
    const stopped = /^work-items\/(\d+)\/cancel$/.exec(path)?.[1];
    if (stopped && details[stopped] && req.method === 'POST') {
      calls.push({ path, actor: String(req.headers['x-ploeg-actor']), confirmation: req.headers['x-ploeg-confirmation'], body: {} });
      details[stopped].item.state = 'withdrawn';
      return send(200, { cancellation: { workItemId: stopped, state: 'withdrawn', withdrawn: true, shiftId: null, cancelledRuns: 0, stoppedRuns: 0, keysBlocked: true } });
    }
    const shown = /^work-items\/(\d+)$/.exec(path)?.[1];
    if (shown && details[shown]) return send(200, details[shown]);
    res.writeHead(404).end();
  });
  const config: NonNullable<AppConfig['ploeg']> = { url: await listening(t, server), tokenEnv: env };
  t.after(() => { delete process.env[env]; });
  return { config, details, calls, refusals, keep, transcripts, works, parks };
}
