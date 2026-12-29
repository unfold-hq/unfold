import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { ModelsUsedReader, modelsUsed } from '../src/models-used.ts';
import { PloegClient, type PloegRunRow } from '../src/ploeg.ts';
import { residencyReport } from '../src/residency.ts';
import type { AppConfig, User } from '../src/types.ts';
import { configuration } from './api-support.ts';

const now = Date.parse('2026-12-25T06:00:00Z');
const hour = 3_600_000;
const ada: User = { id: 'ada', name: 'Ada', role: 'admin' };
const row = (id: number, hoursAgo: number, models: string[], extra: Partial<PloegRunRow> = {}): PloegRunRow => ({
  id: String(id), workItemId: String(id), workItemTitle: `Task ${id}`, externalRef: '', team: 'delivery', role: 'builder', round: 1, writes: true, state: 'finished', outcome: 'pr_opened', verdict: '', failureReason: '',
  startedAt: new Date(now - hoursAgo * hour - 600_000).toISOString(), finishedAt: new Date(now - hoursAgo * hour).toISOString(), durationSeconds: 600,
  authorizedUsd: 1, settledUsd: 0.1, observedUsd: null, reservedModels: ['coding'], usage: { inputTokens: 10, outputTokens: 5, models }, ...extra,
} as PloegRunRow);

test('each model counts the Runs it answered in the last day and week, most used first, with the Teams that used it', () => {
  const used = modelsUsed({ truncated: false, runs: [
    row(6, 1, ['local/qwen3']), row(5, 2, ['anthropic/claude-sonnet-4-5', 'local/qwen3'], { insteadOf: 'coding' }), row(4, 30, ['local/qwen3'], { team: 'docs' }),
    row(3, 40, []), row(2, 50, [], { usage: null }),
  ] }, now);
  assert.deepEqual(used.models, [
    { name: 'local/qwen3', day: 2, week: 3, teams: ['delivery', 'docs'] },
    { name: 'anthropic/claude-sonnet-4-5', day: 1, week: 1, teams: ['delivery'] },
  ]);
  assert.deepEqual([used.runs, used.unnamed, used.truncated], [5, 2, false]);
  assert.deepEqual(used.others.map(other => [other.runId, other.models, other.insteadOf]), [['5', ['anthropic/claude-sonnet-4-5', 'local/qwen3'], 'coding']]);
});

test('a call the gateway refused counts for no model, and a Run without token counts keeps the models Ploeg names', () => {
  const refused = { inputTokens: 0, outputTokens: 0, models: ['litellm_proxy/coding'] };
  const used = modelsUsed({ truncated: false, runs: [
    row(3, 1, [], { usage: refused, insteadOf: 'coding' }), row(2, 1, ['local/qwen3']), row(1, 1, [], { usage: { inputTokens: null, outputTokens: null, models: ['local/qwen3'] } }),
  ] }, now);
  assert.deepEqual([used.models.map(model => [model.name, model.week]), used.runs, used.unnamed, used.others], [[['local/qwen3', 2]], 3, 1, []]);
});

test('a model costs nothing when the newest settled Run it answered alone used tokens for free, and only an administrator reads that', () => {
  const free = { settledUsd: 0 }, untouched = { inputTokens: 0, outputTokens: 0, models: ['idle'] };
  const runs = [
    row(8, 1, ['local/qwen3'], { settledUsd: null }), row(7, 2, ['local/qwen3'], free), row(6, 3, ['local/qwen3']),
    row(5, 1, ['repriced']), row(4, 2, ['repriced'], free),
    row(3, 1, ['shared', 'local/qwen3'], free), row(2, 1, ['idle'], { ...free, usage: untouched }), row(1, 2, ['paid']),
  ];
  const used = modelsUsed({ truncated: false, runs }, now);
  assert.deepEqual(used.models.filter(model => model.free).map(model => model.name), ['local/qwen3']);
  const config = { ...configuration('/unused', 'live'), execution: { broker: 'ploeg' } } as unknown as AppConfig;
  const read = (admin: boolean) => residencyReport({ config, sessions: [], now: new Date(now), admin, visible: () => true, models: used }).models?.models.map(model => model.free);
  assert.deepEqual([read(true)?.includes(true), read(false)?.includes(true)], [true, false]);
});

test('Status says which models answered, that nothing ran, or that Ploeg knows no model, and never names a provider or region', () => {
  const config = { ...configuration('/unused', 'live'), execution: { broker: 'ploeg' } } as unknown as AppConfig;
  const report = (runs: PloegRunRow[], truncated = false) => residencyReport({ config, sessions: [], now: new Date(now), admin: true, visible: () => true, models: modelsUsed({ runs, truncated }, now) });
  const one = report([row(1, 1, ['local/qwen3'])]);
  assert.deepEqual([one.state, one.models?.models.length], ['named', 1]);
  assert.equal(one.summary, 'One model, local/qwen3, answered one Run of the last 7 days. The gateway decides which provider and region serve a model, and Unfold cannot read that.');
  assert.match(report([row(2, 1, ['a']), row(1, 1, ['b'])], true).summary, /^2 models answered the newest 2 Runs of the last 7 days\./);
  assert.deepEqual([report([]).state, report([]).summary], ['idle', 'No agent finished a Run in the last 7 days, so no model was sent anything.']);
  assert.deepEqual([report([row(1, 1, [])]).state, report([row(1, 1, [])]).summary.startsWith('Ploeg knows no model for one Run')], ['unknown', true]);
});

test('a person’s models are read again only after 5 minutes, and a read that failed is not kept', async () => {
  let clock = now, reads = 0, broken = true;
  const reader = new ModelsUsedReader(async (_, since, until) => {
    reads += 1;
    if (broken) throw new Error('Ploeg did not answer');
    assert.equal(until - since, 7 * 24 * hour);
    return { runs: [], truncated: false };
  }, () => clock);
  await assert.rejects(reader.read(ada), /did not answer/);
  broken = false;
  await reader.read(ada);
  await reader.read(ada);
  assert.equal(reads, 2);
  await reader.read({ ...ada, id: 'olaf' });
  assert.equal(reads, 3, 'another person has other Teams');
  clock += 5 * 60_000;
  await reader.read(ada);
  assert.equal(reads, 4);
});

test('the finished Runs of a period are read page by page until a Run started a day before it', async t => {
  const token = 'UNFOLD_MODELS_USED_TEST_TOKEN';
  process.env[token] = 'fixture';
  const listed = Array.from({ length: 900 }, (_, index) => {
    const id = 900 - index;
    return { ...row(id, index, ['local/qwen3']), configuredModel: 'coding', modelMismatch: id % 100 === 0, agent: id === 900 ? { ref: 'ag-000000000001@3', name: 'House builder' } : null };
  });
  const asked: URLSearchParams[] = [];
  const server = createServer((req, res) => {
    const { searchParams } = new URL(req.url!, 'http://fixture.invalid');
    asked.push(searchParams);
    const before = searchParams.get('before'), limit = Number(searchParams.get('limit'));
    const older = listed.filter(run => !before || BigInt(run.id) < BigInt(before));
    const runs = older.slice(0, limit);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', runs, nextBefore: older.length > limit ? runs.at(-1)!.id : null }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[token]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  const ploeg = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { url: `http://127.0.0.1:${address.port}`, tokenEnv: token } });
  const week = await ploeg.runsBetween(ada, now - 168 * hour, now + 1);
  assert.deepEqual([week.runs.length, week.runs[0]!.id, week.runs.at(-1)!.id, week.truncated], [169, '900', '732', false]);
  assert.deepEqual(week.runs.filter(run => run.insteadOf).map(run => [run.id, run.insteadOf]), [['900', 'coding'], ['800', 'coding']]);
  assert.equal(week.runs.at(-1)!.configuredModel, 'coding');
  assert.deepEqual([week.runs[0]!.agent, 'agent' in week.runs[1]!], [{ id: 'ag-000000000001', version: 3, name: 'House builder' }, false]);
  assert.deepEqual(asked.map(query => [query.get('state'), query.get('limit')]).at(-1), ['finished', '200']);
  const reads = asked.length;
  const earlier = await ploeg.runsBetween(ada, now - 600 * hour, now - 500 * hour);
  assert.deepEqual([earlier.runs.length, earlier.runs[0]!.id, earlier.runs.at(-1)!.id], [100, '399', '300']);
  assert(asked.length - reads < 30, 'an earlier period is found by its time, not by reading everything after it');
  assert.equal((await ploeg.runsBetween(ada, now - 900 * hour, now + 1, { maxPages: 2 })).truncated, true);
});
