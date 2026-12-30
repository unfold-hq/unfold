import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { budgetWait } from '../src/budget-wait.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { PloegClient, validatePloeg } from '../src/ploeg.ts';
import { budgetAdvice, budgetSentence } from '../public/core/budget-wait.js';
import { workerWait } from '../public/core/slow-start.js';
import { detailMarkup } from '../public/ploeg.js';
import { liveModel } from '../public/live/model.js';
import { liveSentence } from '../public/live/parts.js';
import { nowMarkup } from '../public/now.js';
import { configuration } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const now = Date.parse('2026-10-27T12:00:00Z');
const cap = { usd: 5, period: 'day' as const, periodEnd: '2026-10-28T00:00:00.000Z', remainingUsd: 0.13, settledUsd: 4.87, heldUsd: 0 };
const refusal = (at: string, needed = '0.20') => ({ id: '9', at, actor: 'team:delivery', action: 'team.spend_capped', workItemId: '103', team: 'delivery', detail: { reason: `team delivery reached its spend cap of 5.00 USD for the day starting 2026-10-27: 4.87 USD settled and 0.00 USD held, and the Run would hold ${needed} USD` } });
const today = refusal('2026-10-27T09:00:00Z');
const waits = { ...cap, neededUsd: 0.2 };

test('a refusal of this period stands while the Run needs more than the cap has left', () => {
  assert.deepEqual(budgetWait(cap, [today]), waits);
  assert.deepEqual(budgetWait(cap, [refusal('2026-10-27T10:00:00Z', '0.50'), today])?.neededUsd, 0.5, 'the newest refusal counts');
  assert.equal(budgetWait({ ...cap, usd: 10, remainingUsd: 5.13 }, [today]), null, 'a raised cap ends the wait without a new event');
  assert.equal(budgetWait({ ...cap, remainingUsd: 0.2 }, [today]), null, 'exactly enough is enough');
  assert.equal(budgetWait(cap, [refusal('2026-10-26T23:59:59Z')]), null, 'yesterday’s refusal says nothing about today');
  assert.equal(budgetWait(cap, []), null, 'a low budget nobody ran into holds nothing back');
  assert.deepEqual([budgetWait(null, [today]), budgetWait(undefined, [today]), budgetWait(cap, [refusal(today.at, 'much')])], [null, null, null]);
});

test('a Work Item goes by its own refusal before a newer one of another', () => {
  const others = refusal('2026-10-27T10:00:00Z', '0.50');
  const own = { ...today, workItemId: '104' };
  assert.equal(budgetWait(cap, [others, own], '104')?.neededUsd, 0.2);
  assert.equal(budgetWait(cap, [others, own], '105')?.neededUsd, 0.5, 'one Ploeg did not try yet goes by the newest');
});

test('a week and a month start on their own first day', () => {
  const week = { ...cap, period: 'week' as const, periodEnd: '2026-11-02T00:00:00.000Z' };
  const month = { ...cap, period: 'month' as const, periodEnd: '2026-03-01T00:00:00.000Z' };
  assert.ok(budgetWait(week, [refusal('2026-10-26T00:00:00Z')]));
  assert.equal(budgetWait(week, [refusal('2026-10-25T23:59:59Z')]), null);
  assert.ok(budgetWait(month, [refusal('2026-02-01T00:00:00Z')]));
  assert.equal(budgetWait(month, [refusal('2026-01-31T23:59:59Z')]), null);
});

function waiting(state: 'queued' | 'leased', wait: object | null = waits, runs: object[] = []): any {
  const detail = structuredClone(ploegDemo.details['103']);
  const asked = '2026-10-27T09:00:00Z';
  return { ...detail, item: { ...detail.item, state, nextEligibleAt: null, infraFailures: 0, latestShift: null, createdAt: asked, updatedAt: asked, ...(wait ? { budgetWait: wait } : {}) }, shifts: [], runs, checkpoints: [], events: [], demo: false, fetchedAt: asked };
}
const run = (state: string) => ({ ...structuredClone(ploegDemo.details['101'].runs[0]), state, outcome: '', finishedAt: null, startedAt: state === 'running' ? '2026-10-27T11:00:00Z' : null });
const page = (detail: any) => detailMarkup(detail, { lane: 'queued', team: '', detailId: detail.item.id, listHref: '#work', canCancel: true, sessions: [], userId: 'u1', now } as any);

test('the Work Item page names the budget, its reset and who can raise it', () => {
  for (const detail of [waiting('queued'), waiting('leased', waits, [run('pending')])]) {
    const html = page(detail);
    assert.match(html, /id="work-status-headline">Waiting for budget</);
    assert.match(html, /US\$\s0,13 is left and the next Run sets aside US\$\s0,20\. It starts when the budget resets at 2026-10-28 00:00 UTC\./);
    assert.match(html, /an administrator raises the Team’s spend cap/);
    assert.doesNotMatch(html, /worker of the Team is free|waiting for a worker\.|No worker has picked this up/);
    assert.equal(workerWait(detail, now), null);
  }
  assert.match(budgetSentence(waiting('queued', { ...waits, heldUsd: 0.4 }).item), /or sooner when a Run that works now costs less than it set aside\.$/);
});

test('a cap below what one Run sets aside never resets its way out', () => {
  const { item } = waiting('queued', { ...waits, usd: 0.1 });
  assert.match(budgetSentence(item), /^The Team may spend US\$\s0,10 a day, but the next Run sets aside US\$\s0,20\. It cannot start until an administrator raises the spend cap\.$/);
  assert.match(budgetAdvice(item), /^Ask an administrator/);
});

test('open sessions that hold the cap are named, because a reset does not free them', () => {
  const { item } = waiting('queued', { ...waits, remainingUsd: 0, settledUsd: 1, heldUsd: 4.9 });
  assert.match(budgetSentence(item), /^The Team may spend US\$\s5,00 a day and the next Run sets aside US\$\s0,20, but Runs and sessions that are still open keep US\$\s4,90 of it set aside, also after the reset at 2026-10-28 00:00 UTC\. It starts when enough of those end\.$/);
  assert.match(budgetAdvice(item), /^End the sessions of this Team that nobody needs any more\./);
  assert.match(budgetSentence(waiting('queued', { ...waits, remainingUsd: 0, settledUsd: 1, heldUsd: 4.8 }).item), /It starts when the budget resets/, 'a reset that leaves exactly enough is enough');
});

test('work that runs, or waits for another task first, does not blame the budget', () => {
  assert.doesNotMatch(page(waiting('leased', waits, [run('running')])), /Waiting for budget/);
  const blocked = waiting('queued');
  blocked.item.waitingFor = [{ provider: 'vikunja', externalId: '41', title: 'First', workItemId: '41' }];
  assert.match(page(blocked), /Waiting for another task/);
  assert.match(page(waiting('queued', null)), /It starts when a worker of the Team is free/);
});

test('the live view and Now say the same, and Now explains it once per Team', () => {
  const sentence = liveSentence(liveModel({ detail: waiting('queued'), now }));
  assert.deepEqual([sentence.head, sentence.tone], ['Waiting for budget.', 'attention']);
  assert.equal(liveSentence(liveModel({ detail: waiting('leased', waits, [run('pending')]), now })).head, 'Waiting for budget.');
  const first = waiting('queued').item;
  const active = [first, { ...first, id: '104' }, { ...first, id: '105', team: 'research' }];
  const html = nowMarkup({ data: { demo: false, waiting: [], running: [], recent: [], active, errors: {}, fetchedAt: first.createdAt }, error: null, loading: false, summary: { data: null, error: null } } as any, { userName: 'op' } as any, now);
  assert.equal(html.match(/now-flight-state">Waiting for budget/g)?.length, 3);
  assert.equal(html.match(/It starts when the budget resets/g)?.length, 2);
});

async function ploeg(t: TestContext, answers: Record<string, unknown>) {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://fixture.invalid');
    const key = path.pathname.replace('/api/v1/operator/', '');
    asked.push(`${key}${path.searchParams.get('team') ? `?${path.searchParams.get('team')}` : ''}`);
    const answer = key === 'work-items' && path.searchParams.get('state') !== 'queued' ? { items: [], nextCursor: null } : answers[key];
    if (answer === undefined) { res.writeHead(500).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...answer as object }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.UNFOLD_BUDGET_WAIT_TOKEN = 'budget-wait-token';
  t.after(async () => { delete process.env.UNFOLD_BUDGET_WAIT_TOKEN; await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address(); assert(address && typeof address !== 'string');
  const config = validatePloeg({ url: `http://127.0.0.1:${address.port}`, tokenEnv: 'UNFOLD_BUDGET_WAIT_TOKEN' }, 'live')!;
  return { asked, client: new PloegClient({ ...configuration('/unused', 'live'), ploeg: config }) };
}

function answers(spendCap: object | null, events?: object[]) {
  const detail = structuredClone(ploegDemo.details['103']);
  const item = { ...detail.item, state: 'queued' };
  const team = { ...ploegDemo.teams.find(entry => entry.id === item.team)!, spendCap };
  return { teams: { teams: [team] }, 'work-items': { items: [item], nextCursor: null }, 'work-items/103': { ...detail, item }, runs: { runs: [], nextBefore: null }, ...(events ? { events: { events, nextCursor: null } } : {}) };
}

test('Unfold reads the refusal from the Team’s record for the Work Item and for Now', async t => {
  const team = ploegDemo.details['103'].item.team;
  const capNow = { ...cap, periodEnd: '2126-10-28T00:00:00.000Z' };
  const events = [{ ...refusal('2126-10-27T09:00:00Z'), team, workItemTitle: 'Another Work Item of the Team' }];
  const { client, asked } = await ploeg(t, answers(capNow, events));
  assert.equal((await client.detail(admin, '103', true)).item.budgetWait?.neededUsd, 0.2);
  assert.equal((await client.now(admin, true)).active[0].budgetWait?.neededUsd, 0.2);
  assert.ok(asked.includes(`events?${team}`));
});

test('Now explains each reason of a Team once, and Status leads with the one only a higher cap solves', async t => {
  const small = waiting('queued', { ...waits, usd: 0.1, neededUsd: 0.05, remainingUsd: 0 }).item;
  const large = { ...small, id: '104', budgetWait: { ...small.budgetWait, neededUsd: 0.2 } };
  const data = { demo: false, waiting: [], running: [], recent: [], active: [small, large, { ...large, id: '105' }], errors: {}, fetchedAt: small.createdAt };
  const html = nowMarkup({ data, error: null, loading: false, summary: { data: null, error: null } } as any, { userName: 'op' } as any, now);
  assert.equal(html.match(/It starts when the budget resets/g)?.length, 1);
  assert.equal(html.match(/It cannot start until an administrator raises the spend cap/g)?.length, 1);

  const team = ploegDemo.details['103'].item.team;
  const refused = (id: string, needed: string) => ({ ...refusal('2126-10-27T09:00:00Z', needed), team, workItemId: id, workItemTitle: 'A Work Item of the Team' });
  const given = answers({ ...cap, usd: 0.1, remainingUsd: 0, periodEnd: '2126-10-28T00:00:00.000Z' }, [refused('103', '0.05'), refused('104', '0.20')]);
  const [item] = given['work-items'].items;
  const { client } = await ploeg(t, { ...given, 'work-items': { items: [item, { ...item, id: '104' }], nextCursor: null } });
  const starts = await client.ticketStarts(admin);
  assert.match(JSON.stringify(starts), /It cannot start until an administrator raises the spend cap/);
  assert.doesNotMatch(JSON.stringify(starts), /It starts when the budget resets/);
});

test('Unfold asks for no refusals while nothing was spent, and a failed read leaves the work as it was', async t => {
  const untouched = await ploeg(t, answers({ ...cap, remainingUsd: 5, settledUsd: 0 }, []));
  assert.equal('budgetWait' in (await untouched.client.detail(admin, '103', true)).item, false);
  assert.equal(untouched.asked.some(path => path.startsWith('events')), false);
  const broken = await ploeg(t, answers(cap));
  const detail = await broken.client.detail(admin, '103', true);
  assert.deepEqual([detail.item.id, 'budgetWait' in detail.item], ['103', false]);
});
