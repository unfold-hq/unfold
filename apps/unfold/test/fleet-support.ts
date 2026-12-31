import type { TestContext } from 'node:test';
import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { listen } from './ploeg-actions-support.ts';
import { ploegRequirements } from '../src/ploeg-compatibility.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import type { AppConfig } from '../src/types.ts';

type Row = { id: number; team: string; at: string };
export type FakeWork = Row & { state?: string; title?: string };
export type FakePloeg = {
  settings: NonNullable<AppConfig['ploegs']>[number];
  /** Every request but the version probe, as `METHOD path`. */ asked: string[];
  posted: { path: string; body: any }[];
  release: string; teams: string[]; /** Its repositories, as owner/name; each is ready and has its name as key. */ repositories: string[]; work: FakeWork[]; runs: (Row & { workItemId: number })[]; events: (Row & { workItemId: number })[];
  /** What it does with a request: answer, answer that it is broken, refuse the token, or say nothing. */ mood: 'well' | 'broken' | 'refuses';
  contracts: { name: string; versions: number[] }[];
};

const sample = ploegDemo.details['109'] as unknown as { item: object; runs: object[]; events: object[] };
const workItem = ({ id, team, at, state = 'queued', title }: FakeWork) => ({ ...sample.item, latestShift: null, id: String(id), team, state, externalId: `task-${id}`, title: title ?? `Work ${id}`, createdAt: at, updatedAt: at });
const run = ({ id, workItemId, team, at }: Row & { workItemId: number }) => ({ ...(ploegDemo as unknown as { runs: object[] }).runs[0], id: String(id), workItemId: String(workItemId), workItemTitle: `Work ${workItemId}`, team, startedAt: at, finishedAt: at, shadow: false });
const event = ({ id, workItemId, team, at }: Row & { workItemId: number }) => ({ id: String(id), workItemId: String(workItemId), workItemTitle: `Work ${workItemId}`, team, actor: 'ploegd', action: 'work_item.admitted', detail: {}, at });

/** A small Ploeg over HTTP with its own release, Teams and work, which can be told to break, to refuse and to come back. */
export async function fleetPloeg(t: TestContext, id: string, fields: Partial<Pick<FakePloeg, 'release' | 'teams' | 'repositories' | 'work' | 'runs' | 'events'>> = {}): Promise<FakePloeg> {
  const env = `UNFOLD_FLEET_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[env]; });
  const fake: FakePloeg = { settings: { id, name: `Ploeg ${id}`, url: '', tokenEnv: env }, asked: [], posted: [], release: '0.2.0-rc.308', teams: [], repositories: [], work: [], runs: [], events: [], mood: 'well', contracts: ploegRequirements.map(({ contract, version }) => ({ name: contract, versions: [version] })), ...fields };
  const send = (res: ServerResponse, status: number, data: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
  const page = <T extends Row>(rows: T[], query: URLSearchParams, team: string | null): { rows: T[]; next: string | null } => {
    const limit = Number(query.get('limit') ?? 25), before = query.get('before');
    const found = rows.filter(row => (!team || row.team === team) && (before === null || BigInt(row.id) < BigInt(before))).sort((a, b) => b.id - a.id);
    return { rows: found.slice(0, limit), next: found.length > limit ? String(found[limit - 1]!.id) : null };
  };
  fake.settings.url = await listen(t, (req, res, body) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    const path = url.pathname.slice('/api/v1/operator/'.length), query = url.searchParams;
    if (path !== 'version') fake.asked.push(`${req.method} ${path}${url.search}`);
    if (fake.mood === 'refuses' || req.headers.authorization !== `Bearer ${process.env[env]}`) return send(res, 401, {});
    if (fake.mood === 'broken') return send(res, 500, {});
    if (path === 'version') return send(res, 200, { ploeg: fake.release, contracts: fake.contracts });
    if (path === 'teams') return send(res, 200, { teams: fake.teams.map(team => ({ id: team, paused: false, queueDepth: 0, roles: [{ id: 'implementer', queueDepth: 0 }] })) });
    if (path === 'work-items' && req.method === 'GET') {
      const states = query.get('state')?.split(',');
      const { rows, next } = page(fake.work.filter(row => !states || states.includes(row.state ?? 'queued')), query, query.get('team'));
      return send(res, 200, { items: rows.map(workItem), nextCursor: next });
    }
    if (path === 'runs') { if (query.get('state') === 'pending' || query.get('state') === 'running') return send(res, 200, { runs: [], nextBefore: null }); const { rows, next } = page(fake.runs, query, query.get('team')); return send(res, 200, { runs: rows.map(run), nextBefore: next }); }
    if (path === 'events') {
      const after = query.get('after');
      if (after !== null) {
        const found = fake.events.filter(row => row.id > Number(after)).sort((a, b) => a.id - b.id).slice(0, Number(query.get('limit') ?? 25));
        return send(res, 200, { events: found.map(event), nextCursor: null, lastCursor: String(found.at(-1)?.id ?? after) });
      }
      const { rows, next } = page(fake.events, query, query.get('team'));
      return send(res, 200, { events: rows.map(event), nextCursor: next, lastCursor: String(rows[0]?.id ?? 0) });
    }
    if (path === 'connections' && fake.repositories.length) return send(res, 200, { checkedAt: '2026-12-30T10:00:00Z', eventWindowDays: 30, boards: [], repositories: fake.repositories.map(name => { const [owner, repo] = name.split('/'); return { key: repo, label: null, forge: 'forgejo', owner, repo, baseBranch: 'main', readiness: 'ready', reason: '', lastForgeEventAt: null, boards: [] }; }) });
    if (path === 'work-items' && req.method === 'POST' && fake.repositories.length && !fake.repositories.some(name => name.endsWith(`/${body.target}`))) return send(res, 404, { error: { code: 'unknown_target', message: 'no such target' } });
    if (path === 'work-items' && req.method === 'POST') { fake.posted.push({ path, body }); return send(res, 201, { workItem: { id: '900', team: body.team, state: 'queued', shiftId: null, budgetUsd: 5, poolUsd: null, created: true, replayed: false } }); }
    const [, itemId, step] = /^work-items\/(\d+)(?:\/([a-z-]+))?$/.exec(path) ?? [];
    const held = fake.work.find(row => String(row.id) === itemId);
    if (!held) return send(res, 404, { error: { code: 'not_found', message: 'No such Work Item.' } });
    if (req.method === 'POST') { fake.posted.push({ path, body }); return send(res, 201, { note: { id: '5', workItemId: itemId, commandId: body.commandId, shiftId: '20', replayed: false } }); }
    if (step) return send(res, 404, {});
return send(res, 200, { ...sample, item: workItem(held), shifts: [], checkpoints: [], findings: [], questions: [], reviewDisagreements: [], runs: fake.runs.filter(row => row.workItemId === held.id).map(row => ({ ...sample.runs[0], id: String(row.id), workItemId: itemId, team: row.team, startedAt: row.at, finishedAt: row.at })), events: fake.events.filter(row => row.workItemId === held.id).map(event) });
  });
  return fake;
}
