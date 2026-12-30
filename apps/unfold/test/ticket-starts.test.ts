import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { PloegClient, validatePloeg, type PloegRunRow } from '../src/ploeg.ts';
import { StatusBoard } from '../src/status.ts';
import { Store } from '../src/store.ts';
import { teamStarts, ticketStarts, type WaitingTicket } from '../src/ticket-starts.ts';
import { workerWait } from '../public/core/slow-start.js';
import { configuration } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const now = new Date('2026-10-27T12:00:00.000Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
const forgeRefused = 'could not mint a push credential: the forge refused the account ploegd mints with (HTTP 401)';
const run = (workItemId: string, minutes: number, failureReason = '', state = 'finished'): PloegRunRow => ({ ...structuredClone(ploegDemo.runs[0]), id: String(9000 - minutes), workItemId, workItemTitle: `Ticket ${workItemId}`, team: 'delivery', state, outcome: failureReason ? 'failed' : 'pr_opened', failureReason, startedAt: ago(minutes + 1), finishedAt: state === 'running' ? null : ago(minutes) });
const starts = (input: { running?: PloegRunRow[]; finished?: PloegRunRow[]; waiting?: WaitingTicket[]; summary?: string }) => teamStarts({ team: 'delivery', running: [], finished: [], waiting: [], now, ...input });

test('failures in a row on more than one ticket stop the Team and name the forge', () => {
  const found = starts({ finished: [run('2', 5, 'infra_node'), run('1', 8, 'infra_node'), run('1', 30)], summary: forgeRefused });
  assert.equal(found.state, 'down');
  assert.equal(found.reason, 'Ploeg could not get into the forge. The last 2 Runs failed, and none has worked since.');
  assert.match(found.next, /^Check that the forge is up and still accepts the password/);
  assert.deepEqual(found.last, { event: 'failed', at: ago(5) });
  assert.deepEqual(found.items, [{ id: '2', title: 'Ticket 2' }, { id: '1', title: 'Ticket 1' }]);
});

test('failures on one ticket, or older than two hours, are a warning', () => {
  assert.equal(starts({ finished: [run('1', 5, 'infra_node'), run('1', 8, 'infra_node')] }).state, 'degraded');
  assert.equal(starts({ finished: [run('2', 121, 'infra_llm'), run('1', 130, 'infra_llm')] }).state, 'degraded');
});

test('a Run that worked or works after the failures proves the way is open again', () => {
  const failures = [run('2', 5, 'infra_node'), run('1', 8, 'lease_lost')];
  assert.equal(starts({ finished: [run('3', 1), ...failures] }).state, 'ok');
  assert.equal(starts({ finished: [run('3', 1, 'agent_error'), ...failures] }).state, 'ok', 'an agent that failed did start');
  assert.equal(starts({ running: [run('3', 2, '', 'running')], finished: failures }).state, 'ok');
  assert.equal(starts({ running: [run('3', 20, '', 'running')], finished: failures }).state, 'down', 'a Run from before the failures proves nothing');
});

test('a Run that is still going proves nothing until it has lasted longer than the Runs that failed', () => {
  const lasting = (workItemId: string, minutes: number, took: number): PloegRunRow => ({ ...run(workItemId, minutes, 'infra_llm'), startedAt: ago(minutes + took) });
  const failures = [lasting('2', 3, 4), lasting('1', 8, 4)];
  const after = (minutes: number, finished: PloegRunRow[] = failures) => starts({ running: [{ ...run('3', 0, '', 'running'), startedAt: ago(minutes) }], finished }).state;
  assert.deepEqual([after(2.5, failures), after(2, [lasting('2', 3, 1), lasting('1', 8, 1)])], ['down', 'ok']);
  const slow = [lasting('2', 20, 60), lasting('1', 90, 60)];
  assert.deepEqual([after(14, slow), after(16, slow)], ['down', 'ok'], 'a quarter of an hour of work is proof enough');
  assert.equal(after(1, [{ ...lasting('2', 3, 0), startedAt: null }, { ...lasting('1', 8, 0), startedAt: null }]), 'ok', 'a Run that never started says nothing about how long one needs');
});

test('a Team that lost its model names what the provider did', () => {
  const summary = "openhands stopped before it was done, because its last model call failed: the model provider refused the gateway's credential";
  const found = teamStarts({ team: 'delivery', running: [], finished: [run('2', 1, 'infra_llm'), run('1', 3, 'infra_llm')], waiting: [], summary, now });
  assert.deepEqual([found.state, found.reason, found.next], ['down', 'The model provider refused the model gateway’s key. The last 2 Runs failed, and none has worked since.', 'Put a working key of the provider in the model gateway. The old one was revoked, expired or lost its access.']);
});

test('a spent shared model budget stops the Team, names the budget and says how the work starts again', () => {
  const summary = 'openhands stopped before it was done, because its last model call failed: the LiteLLM team budget for delivery-2027 is spent';
  const delivered = { ...run('1', 4, 'shared_budget_spent'), outcome: 'pr_opened' };
  const found = starts({ finished: [run('3', 1, 'shared_budget_spent'), run('2', 2, 'shared_budget_spent'), delivered, run('0', 9)], summary });
  assert.deepEqual([found.state, found.reason, found.next], ['down', 'The LiteLLM team budget for delivery-2027 is spent. The last 3 Runs failed, and none has worked since.', 'Raise or reset that budget in LiteLLM, then start the stopped Work Items again on Now.']);
  const first = starts({ finished: [run('2', 1, 'shared_budget_spent'), run('1', 9)] });
  assert.deepEqual([first.state, first.reason], ['degraded', 'A shared model budget is spent. The last Run failed, and none has worked since.'], 'the next Run is refused too, so one is warning enough');
  assert.equal(starts({ finished: [run('4', 1), run('3', 2, 'shared_budget_spent'), run('2', 3, 'shared_budget_spent')] }).state, 'ok', 'a Run that worked proves the budget was raised');
});

test('work that waits while nothing ran for ten minutes means that no worker starts', () => {
  const waiting = [{ id: '7', title: 'Fix the total', seconds: 1500 }, { id: '8', title: 'New', seconds: 30 }];
  const found = starts({ waiting });
  assert.deepEqual([found.state, found.reason, found.last], ['down', 'A ticket waits, but no worker has started.', { event: 'waited', at: ago(25) }]);
  assert.deepEqual(found.items, [{ id: '7', title: 'Fix the total' }]);
  assert.match(found.next, /missing Secret.*on a node that is gone/);
  assert.equal(starts({ waiting, finished: [run('6', 5)] }).state, 'ok', 'a busy Team makes work wait too');
  assert.deepEqual(starts({ waiting, finished: [run('6', 15)] }).last, { event: 'waited', at: ago(15) });
  assert.equal(starts({ waiting, running: [run('6', 60, '', 'running')] }).state, 'ok');
});

test('a Role without workers shows while the Team’s other Roles work', () => {
  const as = (role: string, entry: PloegRunRow) => ({ ...entry, role });
  const waiting = [{ id: '7', title: 'Fix the total', seconds: 1500, role: 'reviewer' }];
  const building = [as('builder', run('6', 1, '', 'running'))];
  for (const work of [{ running: building }, { finished: [as('builder', run('6', 2))] }, { finished: [as('builder', run('6', 2)), as('reviewer', run('5', 40))] }]) {
    const found = starts({ waiting, ...work });
    assert.deepEqual([found.state, found.reason], ['degraded', 'A ticket waits for the reviewer, but no such worker has started. The Team’s other agents work.']);
    assert.deepEqual([found.last, found.items], [{ event: 'waited', at: ago(25) }, [{ id: '7', title: 'Fix the total' }]]);
  }
  assert.equal(starts({ waiting, finished: [as('builder', run('6', 15))] }).state, 'down', 'nobody works any more');
  assert.equal(starts({ waiting, running: [as('reviewer', run('5', 40, '', 'running'))] }).state, 'ok', 'the reviewer reads another ticket');
  assert.equal(starts({ waiting, running: building, finished: [as('reviewer', run('5', 3))] }).state, 'ok', 'a worker of the reviewer started a moment ago');
});

test('work that waits for the Team’s budget is not a fault, and a Run that works comes first', () => {
  const capped = { reason: 'The Team may spend 5 a day.', next: 'Raise it.', items: [{ id: '7', title: 'Fix the total' }] };
  const input = { team: 'delivery', running: [], finished: [run('1', 30)], waiting: [], capped, now };
  assert.deepEqual(teamStarts(input), { team: 'delivery', state: 'budget', ...capped, last: null });
  assert.equal(teamStarts({ ...input, running: [run('2', 1, '', 'running')] }).state, 'ok');
  assert.equal(ticketStarts([teamStarts(input), starts({ finished: [run('1', 5)] })]).state, 'budget');
});

test('a Team is proven only by a Run that worked in the last day', () => {
  assert.deepEqual([starts({}).state, starts({ finished: [run('1', 1500)] }).state], ['idle', 'idle']);
  const failedOnce = starts({ finished: [run('1', 5, 'infra_llm')] });
  assert.deepEqual([failedOnce.state, failedOnce.reason], ['idle', 'The model gateway failed. No Run has worked in the last 24 hours.']);
  assert.equal(starts({ finished: [run('2', 5, 'infra_llm'), run('1', 30)] }).state, 'ok', 'one failure after a Run that worked is no pattern');
});

test('the worst Team comes first, and one Team that works proves the rest is only quiet', () => {
  const teams = [starts({ finished: [run('1', 5)] }), { ...starts({}), team: 'docs' }];
  assert.deepEqual([ticketStarts(teams).state, ticketStarts(teams).teams.map(team => team.team)], ['ok', ['docs', 'delivery']]);
  assert.equal(ticketStarts([...teams, starts({ waiting: [{ id: '7', title: '', seconds: 1500 }] })]).state, 'down');
  assert.equal(ticketStarts([]).state, 'idle');
});

test('work that a person starts from their own agent waits for no worker', () => {
  const detail = structuredClone(ploegDemo.details['103']);
  const item = { ...detail.item, state: 'queued', nextEligibleAt: null, createdAt: ago(60), updatedAt: ago(60) };
  assert.equal(workerWait({ ...detail, item, runs: [], events: [] }, now.getTime()), 3600);
  assert.equal(workerWait({ ...detail, item: { ...item, waitingForClient: { reason: 'start_from_claude_code' } }, runs: [], events: [] }, now.getTime()), null);
});

type Fixture = { paused?: boolean; capped?: boolean; item?: object; runs?: PloegRunRow[]; finished?: PloegRunRow[]; summary?: string; pending?: PloegRunRow[]; seen?: string[] };

async function ploeg(t: TestContext, { paused = false, capped = false, item = {}, runs = [], finished = runs, summary = '', pending = [], seen = [] }: Fixture) {
  const demo = structuredClone(ploegDemo.details['103']);
  const detail = { ...demo, item: { ...demo.item, state: 'queued', nextEligibleAt: null, createdAt: ago(60), updatedAt: ago(60), ...item }, events: [], runs: runs.filter(entry => entry.workItemId === demo.item.id).map(entry => ({ ...structuredClone(ploegDemo.details['101'].runs[0]), ...entry, summary })) };
  const team = { ...ploegDemo.teams.find(entry => entry.id === detail.item.team)!, paused, ...(capped ? { spendCap: { usd: 5, period: 'day', periodEnd: '2126-10-28T00:00:00.000Z', remainingUsd: 0.13, settledUsd: 4.87, heldUsd: 0 } } : {}) };
  const refusal = { id: '9', at: '2126-10-27T09:00:00Z', actor: 'ploegd', action: 'team.spend_capped', workItemId: '103', workItemTitle: '', team: team.id, detail: { reason: 'team delivery reached its spend cap: the Run would hold 0.20 USD' } };
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    const state = url.searchParams.get('state');
    seen.push(url.pathname.replace('/api/v1/operator/', ''));
    const answers: Record<string, object> = {
      teams: { teams: [team] },
      'work-items': { items: state === detail.item.state ? [detail.item] : [], nextCursor: null },
      'work-items/103': detail,
      events: { events: capped ? [refusal] : [], nextCursor: null },
      runs: { runs: state === 'finished' ? finished : state === 'pending' ? pending : [], nextBefore: null },
    };
    const answer = answers[url.pathname.replace('/api/v1/operator/', '')];
    res.writeHead(answer ? 200 : 500, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...answer }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.UNFOLD_TICKET_STARTS_TOKEN = 'ticket-starts-token';
  t.after(async () => { delete process.env.UNFOLD_TICKET_STARTS_TOKEN; await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address(); assert(address && typeof address !== 'string');
  const config = validatePloeg({ url: `http://127.0.0.1:${address.port}`, tokenEnv: 'UNFOLD_TICKET_STARTS_TOKEN' }, 'live')!;
  return new PloegClient({ ...configuration('/unused', 'live'), ploeg: config });
}

test('Unfold reads from Ploeg that no worker starts, and leaves a paused Team out', async t => {
  const stuck = await (await ploeg(t, {})).ticketStarts(admin, now);
  assert.deepEqual([stuck?.state, stuck?.teams[0].items[0].id], ['down', '103']);
  assert.deepEqual(await (await ploeg(t, { paused: true })).ticketStarts(admin, now), { state: 'idle', teams: [] });
  const budget = await (await ploeg(t, { capped: true })).ticketStarts(admin, now);
  assert.deepEqual([budget?.state, budget?.teams[0].items[0].id], ['budget', '103']);
  assert.match(budget!.teams[0].reason, /It starts when the budget resets/);
  const later = await (await ploeg(t, { item: { nextEligibleAt: new Date(now.getTime() + 60_000).toISOString() } })).ticketStarts(admin, now);
  assert.equal(later?.state, 'idle', 'Ploeg retries it later on purpose');
});

test('Unfold reads from Ploeg which Role a waiting review needs', async t => {
  const team = ploegDemo.details['103'].item.team;
  const built = { ...run('90', 1), team, role: 'builder' };
  const review = { ...run('103', 0), team, role: 'reviewer', state: 'pending', outcome: null, startedAt: null, finishedAt: null } as unknown as PloegRunRow;
  const found = await (await ploeg(t, { item: { state: 'leased' }, runs: [built, review], finished: [built] })).ticketStarts(admin, now);
  assert.match(found!.teams[0].reason, /^A ticket waits for the reviewer, but no such worker has started\./);
});

test('Unfold does not read the Runs of a waiting Work Item whose Role worked a moment ago', async t => {
  const team = ploegDemo.details['103'].item.team;
  const built = { ...run('90', 1), team, role: 'builder' };
  const waits = (role: string) => ({ ...run('103', 0), team, role, state: 'pending', outcome: null, startedAt: null, finishedAt: null }) as unknown as PloegRunRow;
  const read = async (role: string) => {
    const seen: string[] = [];
    const found = await (await ploeg(t, { item: { state: 'leased' }, runs: [built, waits(role)], finished: [built], pending: [waits(role)], seen })).ticketStarts(admin, now);
    return [found!.state, seen.includes('work-items/103')];
  };
  assert.deepEqual(await read('builder'), ['ok', false]);
  assert.deepEqual(await read('reviewer'), ['degraded', true]);
});

test('a session that a person started in Unfold does not prove that a worker starts', async t => {
  const session = { ...run('90', 1), role: 'operator', team: ploegDemo.details['103'].item.team };
  assert.equal((await (await ploeg(t, { runs: [session] })).ticketStarts(admin, now))?.state, 'down');
  assert.equal((await (await ploeg(t, { runs: [{ ...session, role: 'builder' }] })).ticketStarts(admin, now))?.state, 'ok');
});

test('Unfold names the forge from what the newest failed Run reported', async t => {
  const team = ploegDemo.details['103'].item.team;
  const runs = [run('103', 2, 'infra_node'), run('103', 4, 'infra_node')].map(entry => ({ ...entry, team }));
  const found = await (await ploeg(t, { runs, summary: forgeRefused })).ticketStarts(admin, now);
  assert.equal(found?.state, 'degraded');
  assert.match(found!.teams[0].reason, /^Ploeg could not get into the forge\./);
});

test('the status report carries the tickets, counts them in the overall state and survives a failed read', async () => {
  const board = (tickets: () => Promise<ReturnType<typeof ticketStarts> | null>, ploeg: 'ok' | 'down' = 'ok') => new StatusBoard({ ...configuration('/unused', 'live'), litellm: { baseUrl: 'https://gateway.example/v1', adminUrl: 'https://gateway.example', masterKey: 'key', models: ['coding'], ttl: '4h' } }, new Store(':memory:'), () => [], { gateway: async () => true, ploeg: async () => ploeg, tickets });
  const stopped = ticketStarts([starts({ waiting: [{ id: '7', title: 'Fix the total', seconds: 1500 }] })]);
  const report = await board(async () => stopped).report(admin, now);
  assert.deepEqual([report.overall, report.tickets], ['down', stopped]);
  const unread = await board(async () => { throw new Error('gone'); }).report(admin, now);
  assert.deepEqual([unread.overall, 'tickets' in unread], ['operational', false]);
  assert.equal('tickets' in await board(async () => stopped, 'down').report(admin, now), false);
});
