import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Ploegs } from '../src/ploegs.ts';
import { PloegClient, PloegError } from '../src/ploeg.ts';
import { PloegFleet, byAdmission, byRecord, byTeam, byWorkItem } from '../src/ploeg-fleet.ts';
import type { AppConfig, User } from '../src/types.ts';
import { configuration } from './api-support.ts';
import { fleetPloeg, type FakePloeg } from './fleet-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' } as User;
const second = 1_000_000_000_000n;
const inSecond = (id: number) => String(second + BigInt(id));
const at = (minute: number) => new Date(Date.parse('2026-12-30T10:00:00Z') + minute * 60_000).toISOString();
const refusal = (status: number, code: string, message?: RegExp) => (error: unknown) => { assert(error instanceof PloegError, String(error)); assert.deepEqual([error.status, error.code], [status, code]); if (message) assert.match(error.message, message); return true; };

const storeOf = (db: DatabaseSync) => {
  const secrets = new Map<string, unknown>();
  return { db, setSecret: (id: string, value: unknown) => { secrets.set(id, value); }, getSecret: <T>(id: string) => secrets.get(id) as T | undefined, deleteSecret: (id: string) => { secrets.delete(id); } };
};

function connect(t: TestContext, fakes: FakePloeg[], change: (config: AppConfig) => void = () => undefined) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const config = { ...configuration('/unused', 'live'), ploeg: undefined, ploegs: fakes.map(fake => fake.settings) } as AppConfig;
  change(config);
  const logged: Record<string, unknown>[] = [];
  const ploegs = new Ploegs(config, storeOf(db), '0.4.0', line => { logged.push(line); });
  return { ploegs, fleet: ploegs.fleet(), config, db, logged };
}

const two = async (t: TestContext) => {
  const home = await fleetPloeg(t, 'home', { teams: ['delivery'], work: [{ id: 7, team: 'delivery', at: at(1), state: 'needs_human' }, { id: 9, team: 'delivery', at: at(5) }], runs: [{ id: 3, workItemId: 7, team: 'delivery', at: at(2) }, { id: 4, workItemId: 9, team: 'delivery', at: at(6) }], events: [{ id: 21, workItemId: 7, team: 'delivery', at: at(1) }, { id: 22, workItemId: 9, team: 'delivery', at: at(5) }] });
  const away = await fleetPloeg(t, 'away', { release: '0.2.0-rc.134', teams: ['research'], work: [{ id: 7, team: 'research', at: at(3), state: 'needs_human' }], runs: [{ id: 3, workItemId: 7, team: 'research', at: at(4) }], events: [{ id: 21, workItemId: 7, team: 'research', at: at(3) }] });
  return { home, away, ...connect(t, [home, away]) };
};

test('every question a client answers is routed to one Ploeg or joined over all of them', () => {
  const sync = new Set(['refuseWhenIncompatible', 'usePersonProof', 'usePeople', 'readRowsAgain', 'allows', 'readsNoTeam', 'addressFor', 'computerRelayFor', 'runsOnComputers', 'follows']);
  const alone = new Set(['served']);
  const internal = /^(?:private|constructor$)/;
  const source = Object.getOwnPropertyDescriptors(PloegClient.prototype);
  const own = new Set(Object.getOwnPropertyNames(PloegFleet.prototype));
  const privates = new Set((PloegClient.toString().match(/^ {2}(?:async )?([A-Za-z]+)\(/gm) ?? []).map(line => line.trim().replace(/^async /, '').replace('(', '')));
  const publics = Object.keys(source).filter(name => typeof source[name]!.value === 'function' && !internal.test(name) && privates.has(name));
  assert(publics.length > 60, `${publics.length} methods`);
  const missing = publics.filter(name => !own.has(name) && !sync.has(name) && !alone.has(name));
  assert.deepEqual(missing, [], 'add the method to a table in src/ploeg-fleet.ts, or join what each Ploeg answers');
  for (const table of [byWorkItem, byRecord, byTeam, byAdmission]) for (const name of Object.keys(table)) assert(own.has(name), name);
});

test('the same number in two Ploegs is two Work Items, and each question goes to the Ploeg that has it', async t => {
  const { fleet, home, away } = await two(t);
  assert.equal((await fleet.detail(admin, '7')).item.team, 'delivery');
  const there = await fleet.detail(admin, inSecond(7));
  assert.deepEqual([there.item.id, there.item.team, there.runs[0]!.id], [inSecond(7), 'research', inSecond(3)]);
  await fleet.note(admin, inSecond(7), { commandId: 'unfold-note-1', text: 'Go on.' });
  assert.deepEqual([home.posted, away.posted.map(entry => entry.path)], [[], ['work-items/7/notes']]);
  await assert.rejects(fleet.detail(admin, String(5n * second + 7n)), refusal(404, 'ploeg_not_found', /no longer connected/));
});

test('lists join what each Ploeg answers, newest first, and page through all of it once', async t => {
  const { fleet } = await two(t);
  assert.deepEqual((await fleet.teams(admin)).map(team => [team.id, team.ploeg?.name]), [['delivery', 'Ploeg home'], ['research', 'Ploeg away']]);
  assert.deepEqual((await fleet.runs(admin, {})).runs.map(entry => entry.id), ['4', inSecond(3), '3']);
  assert.deepEqual((await fleet.events(admin, {})).events.map(entry => entry.id), ['22', inSecond(21), '21']);
  const now = await fleet.now(admin);
  assert.deepEqual(now.waiting.map(entry => entry.id), ['7', inSecond(7)], 'the oldest first');
  assert.deepEqual(now.active.map(entry => entry.id), ['9']);
  assert.deepEqual((await fleet.runs(admin, { team: 'research' })).runs.map(entry => entry.id), [inSecond(3)]);
});

test('a long list pages over both Ploegs without losing or repeating a row, in the order of time', async t => {
  const rows = (count: number, step: number, from: number) => Array.from({ length: count }, (_, index) => ({ id: index + 1, workItemId: 7, team: '', at: at(from + index * step) }));
  const home = await fleetPloeg(t, 'home', { teams: ['delivery'], work: [{ id: 7, team: 'delivery', at: at(0) }], runs: rows(90, 1, 0).map(row => ({ ...row, team: 'delivery' })), events: rows(90, 1, 0).map(row => ({ ...row, team: 'delivery' })) });
  const away = await fleetPloeg(t, 'away', { teams: ['research'], work: [{ id: 7, team: 'research', at: at(0) }], runs: rows(40, 7, -100).map(row => ({ ...row, team: 'research' })), events: rows(40, 7, -100).map(row => ({ ...row, team: 'research' })) });
  const { fleet } = connect(t, [home, away]);
  for (const read of [async (before?: string) => { const page = await fleet.runs(admin, { before }); return { rows: page.runs.map(row => ({ id: row.id, at: row.startedAt! })), next: page.nextBefore }; }, async (before?: string) => { const page = await fleet.events(admin, { before }); return { rows: page.events.map(row => ({ id: row.id, at: row.at })), next: page.nextCursor }; }]) {
    const seen: { id: string; at: string }[] = [];
    let before: string | undefined, pages = 0;
    do { const page = await read(before); seen.push(...page.rows); before = page.next ?? undefined; pages += 1; assert(pages < 20); } while (before);
    assert.equal(seen.length, 130);
    assert.equal(new Set(seen.map(row => row.id)).size, 130);
    assert.deepEqual(seen.map(row => row.at), seen.map(row => row.at).toSorted().toReversed());
  }
});

test('a Ploeg that does not answer leaves its part out, refuses only what is asked of it, and comes back by itself', async t => {
  const { fleet, ploegs, home, away } = await two(t);
  assert.equal((await fleet.teams(admin)).length, 2);
  away.mood = 'broken';
  assert.deepEqual((await fleet.runs(admin, {}, true)).runs.map(entry => entry.id), ['4', '3']);
  await assert.rejects(fleet.detail(admin, inSecond(7), true), refusal(503, 'ploeg_unavailable', /^Ploeg away: /));
  await assert.rejects(fleet.runs(admin, { team: 'research' }, true), refusal(503, 'ploeg_unavailable'));
  assert.equal((await fleet.detail(admin, '7', true)).item.id, '7');
  await ploegs.check();
  assert.deepEqual(ploegs.list().map(entry => [entry.id, entry.state]), [['home', 'working'], ['away', 'unreachable']]);
  assert.deepEqual(ploegs.away(), ['Ploeg away'], 'people read whose work is missing');
  const asked = away.asked.length;
  await fleet.now(admin, true);
  assert.equal(away.asked.length, asked, 'a list does not wait for a Ploeg that is known to be away');
  await assert.rejects(fleet.items(admin, 'nowhere'), refusal(503, 'ploeg_unavailable', /Ploeg away/));
  away.mood = 'well';
  await ploegs.check();
  assert.deepEqual((await fleet.runs(admin, {}, true)).runs.map(entry => entry.id), ['4', inSecond(3), '3']);
  assert.deepEqual(ploegs.away(), []);
  home.mood = 'refuses'; away.mood = 'broken';
  await ploegs.check();
  assert.deepEqual(ploegs.list().map(entry => entry.state), ['refused', 'unreachable']);
  await assert.rejects(fleet.runs(admin, {}, true), refusal(503, 'ploeg_credential_refused'), 'when nobody answers, the list says why');
});

test('each Ploeg keeps its own release: an old one says what it is missing, and one Unfold cannot work with is left out', async t => {
  const { fleet, ploegs, away } = await two(t);
  await ploegs.check();
  const [home, old] = ploegs.list();
  assert.deepEqual([home!.release, home!.missing, old!.release, old!.missing.length > 5], ['0.2.0-rc.308', [], '0.2.0-rc.134', true]);
  away.contracts = away.contracts.map(contract => contract.name === 'operator-api' ? { ...contract, versions: [2] } : contract);
  await ploegs.check();
  assert.deepEqual(ploegs.list().map(entry => entry.state), ['working', 'incompatible']);
  assert.equal(ploegs.status.state, 'incompatible');
  assert.deepEqual((await fleet.teams(admin, true)).map(team => team.id), ['delivery']);
  assert.equal((await fleet.detail(admin, '7')).item.id, '7');
});

test('a Team name two Ploegs share belongs to the first one, and the list says which is left out', async t => {
  const home = await fleetPloeg(t, 'home', { teams: ['delivery'], work: [{ id: 7, team: 'delivery', at: at(1) }], runs: [{ id: 3, workItemId: 7, team: 'delivery', at: at(1) }] });
  const away = await fleetPloeg(t, 'away', { teams: ['delivery', 'research'], work: [{ id: 7, team: 'delivery', at: at(2) }], runs: [{ id: 3, workItemId: 7, team: 'delivery', at: at(2) }] });
  const { fleet, ploegs } = connect(t, [home, away]);
  assert.deepEqual((await fleet.teams(admin)).map(team => [team.id, team.ploeg?.id]), [['delivery', 'home'], ['research', 'away']]);
  assert.deepEqual((await fleet.runs(admin, {})).runs.map(entry => entry.id), ['3']);
  await assert.rejects(fleet.detail(admin, inSecond(7)), refusal(404, 'ploeg_not_found'));
  assert.deepEqual(ploegs.list().map(entry => entry.hiddenTeams), [[], ['delivery']]);
});

test('work starts in the Ploeg that has the Team', async t => {
  const { fleet, home, away } = await two(t);
  const admission = { requestId: 'unfold-start-1', team: 'research', target: 'shop', title: 'Round half up', description: 'Do it.' };
  const started = await fleet.admitWorkItem(admin, admission as Parameters<PloegClient['admitWorkItem']>[1]);
  assert.deepEqual([started.id, home.posted.length, away.posted.map(entry => entry.path)], [inSecond(900), 0, ['work-items']]);
});

test('a repository names the Ploegs that have it, and a Team says so when its own Ploeg does not', async t => {
  const { fleet, home, away } = await two(t);
  home.repositories = ['acme/shop', 'acme/site']; away.repositories = ['acme/shop', 'acme/lab'];
  const { repositories } = await fleet.connections(admin, true);
  assert.deepEqual(repositories.map(({ key, ploegs }) => [key, ploegs]), [['shop', ['home', 'away']], ['site', ['home']], ['lab', ['away']]]);
  const start = (team: string, target: string) => fleet.admitWorkItem(admin, { requestId: `unfold-${team}-${target}`, team, target, title: 'Round half up', description: 'Do it.' } as Parameters<PloegClient['admitWorkItem']>[1]);
  await assert.rejects(start('research', 'site'), refusal(404, 'unknown_target', /^Team research is in Ploeg away, which does not have this repository\./));
  assert.equal((await start('research', 'lab')).id, inSecond(900));
});

test('following events keeps a place per Ploeg, and one that joins later starts at what it holds then', async t => {
  const { fleet, home, away, ploegs } = await two(t);
  const { lastCursor } = await fleet.latestEvents();
  assert.equal(lastCursor, `0:22,1:${inSecond(21)}`);
  assert.deepEqual((await fleet.followEvents(lastCursor)).events, []);
  home.events.push({ id: 23, workItemId: 7, team: 'delivery', at: at(8) });
  away.events.push({ id: 22, workItemId: 7, team: 'research', at: at(7) });
  away.mood = 'broken'; await ploegs.check();
  const partly = await fleet.followEvents(lastCursor);
  assert.deepEqual([partly.events.map(entry => entry.id), partly.lastCursor], [['23'], `0:23,1:${inSecond(21)}`]);
  away.mood = 'well'; await ploegs.check();
  const later = await fleet.followEvents(partly.lastCursor);
  assert.deepEqual([later.events.map(entry => entry.id), later.lastCursor], [[inSecond(22)], `0:23,1:${inSecond(22)}`], 'nothing it did while away is lost');
  const left = connect(t, [home]).fleet;
  assert.deepEqual([(await left.followEvents(later.lastCursor)).lastCursor, (await left.followEvents(`0:22,1:${inSecond(22)}`)).events.map(entry => entry.id)], [later.lastCursor, ['23']], 'the cursor still works when one of them is disconnected');
  const old = await fleet.followEvents('21');
  assert.deepEqual([old.events.map(entry => entry.id), old.lastCursor], [['22', '23'], `0:23,1:${inSecond(22)}`], 'a cursor from before there were two is the first Ploeg’s');
});

test('without a Ploeg every question says that none is connected, and with one the answers are that Ploeg’s own', async t => {
  const { fleet, ploegs } = connect(t, []);
  assert.deepEqual([ploegs.links, ploegs.list(), ploegs.status], [[], [], { state: 'unchecked' }]);
  for (const ask of [() => fleet.teams(admin), () => fleet.runs(admin, {}), () => fleet.now(admin), () => fleet.detail(admin, '7')]) await assert.rejects(ask, refusal(503, 'ploeg_unconfigured'));
  assert.deepEqual([await fleet.followRunning(), (await fleet.latestEvents()).lastCursor, await fleet.followEvents('')], [[], '', { events: [], lastCursor: '', more: false }], 'who follows work finds none');
  const home = await fleetPloeg(t, 'home', { teams: ['delivery'], events: [{ id: 21, workItemId: 7, team: 'delivery', at: at(1) }], work: [{ id: 7, team: 'delivery', at: at(1) }] });
  const single = connect(t, [home]).fleet;
  assert.deepEqual(await single.followEvents(''), { events: [], lastCursor: '21', more: false }, 'a Ploeg that joins later starts at what it holds now');
  assert.deepEqual([(await single.teams(admin)).map(team => team.ploeg), (await single.latestEvents()).lastCursor, (await single.detail(admin, '7')).item.id], [[undefined], '21', '7']);
});

test('a Ploeg keeps its place when the order, its address or its name changes, and a place is never given twice', async t => {
  const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(id => fleetPloeg(t, id)));
  const { db, ploegs } = connect(t, [a!, b!]);
  const places = (fakes: { settings: FakePloeg['settings'] }[]) => new Ploegs({ ...configuration('/unused', 'live'), ploeg: undefined, ploegs: fakes.map(fake => fake.settings) } as AppConfig, storeOf(db), '0.4.0').links.map(link => [link.id, link.place]);
  assert.deepEqual(ploegs.links.map(link => [link.id, link.place]), [['a', 0], ['b', 1]]);
  assert.deepEqual(places([b!, a!]), [['a', 0], ['b', 1]], 'the first one connected stays in front');
  assert.deepEqual(places([{ settings: { ...a!.settings, id: 'renamed' } }, { settings: { ...b!.settings, url: 'http://moved.invalid' } }]), [['renamed', 0], ['b', 1]]);
  assert.deepEqual(places([c!]), [['c', 2]]);
  assert.deepEqual(places([c!, a!]), [['a', 0], ['c', 2]], 'the same address is the same Ploeg, also after it was away');
  assert.deepEqual(places([await fleetPloeg(t, 'd')]), [['d', 3]], 'the next number, not one that is free now');
});
