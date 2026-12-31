import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detail } from '../src/ploeg.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';

test('a Work Item detail parses when an earlier Shift and Run ran under the team the item had then', () => {
  const sample = structuredClone((ploegDemo.details as any)['104']) as any;
  const earlier = { ...structuredClone(sample.shifts[0]), id: String(Number(sample.shifts[0].id) - 1), team: 'copper', closedAt: '2026-09-11T06:00:00.000Z', closeReason: 'operator_failed' };
  sample.shifts.push(earlier);
  const earlierRun = { ...structuredClone(sample.runs.at(-1)), id: String(Number(sample.runs.at(-1).id) + 100), shiftId: earlier.id, team: 'copper', state: 'finished' };
  sample.runs.push(earlierRun);
  const parsed = detail({ schemaVersion: '1.0', ...sample });
  assert.equal(parsed.item.team, sample.item.team);
  assert.deepEqual(parsed.shifts.map(shift => shift.team), [sample.item.team, 'copper']);
  assert.equal(parsed.runs.at(-1)!.team, 'copper');
  sample.runs[0].team = 'copper';
  assert.throws(() => detail({ schemaVersion: '1.0', ...sample }), /unsupported operator response/, 'a Run of the latest Shift must still carry the item\'s team');
});

test('a Work Item detail is still refused when a Run belongs to another Work Item', () => {
  const sample = structuredClone((ploegDemo.details as any)['104']) as any;
  sample.runs.at(-1).workItemId = '999';
  assert.throws(() => detail({ schemaVersion: '1.0', ...sample }), /unsupported operator response/);
});

test('a Work Item detail parses when a finished Run from before Shifts existed ran under another team', () => {
  const sample = structuredClone((ploegDemo.details as any)['104']) as any;
  const legacy = { ...structuredClone(sample.runs.at(-1)), id: String(Number(sample.runs.at(-1).id) + 200), shiftId: null, round: 0, team: 'bronze', role: '', state: 'finished' };
  sample.runs.push(legacy);
  const parsed = detail({ schemaVersion: '1.0', ...sample });
  assert.equal(parsed.runs.at(-1)!.team, 'bronze');
  legacy.state = 'running';
  assert.throws(() => detail({ schemaVersion: '1.0', ...sample }), /unsupported operator response/, 'a Run of another team that is still running is refused');
});

test('a Work Item Ploeg calls active reads as leased, and a state from a newer Ploeg is named', () => {
  const sample = structuredClone((ploegDemo.details as any)['102']) as any;
  assert.equal(detail({ schemaVersion: '1.0', ...sample }).item.state, 'leased');
  sample.item.state = 'active';
  assert.equal(detail({ schemaVersion: '1.0', ...sample }).item.state, 'leased');
  sample.item.state = 'borrowed';
  assert.throws(() => detail({ schemaVersion: '1.0', ...sample }), (error: any) => error.code === 'ploeg_state_unknown' && error.status === 501 && /this Work Item is borrowed, which this Unfold does not know yet/.test(error.message));
  sample.item.state = 7;
  assert.throws(() => detail({ schemaVersion: '1.0', ...sample }), /unsupported operator response/);
});

test('a Run in a state or with a cost status from a newer Ploeg still reads', () => {
  const sample = structuredClone((ploegDemo.details as any)['104']) as any;
  const read = (change: object) => { const run = Object.assign(sample.runs[0], { state: 'resting', costStatus: 'guessed' }, change); return detail({ schemaVersion: '1.0', ...sample }).runs.find(each => each.id === run.id)!; };
  const times = { startedAt: '2026-12-30T10:00:00Z', finishedAt: '2026-12-30T10:05:00Z' };
  assert.deepEqual([read(times).state, read(times).costStatus], ['finished', 'unknown']);
  assert.equal(read({ ...times, finishedAt: null }).state, 'running');
  assert.equal(read({ startedAt: null, finishedAt: null }).state, 'pending');
});

test('a Run reads every Cost Status Ploeg reports, and a Shift reads its Hold from heldUsd or the older reservedUsd', () => {
  const sample = structuredClone((ploegDemo.details as any)['104']) as any;
  const costed = sample.runs.find((run: any) => run.usage?.costUsd !== undefined) ?? sample.runs[0];
  costed.usage = { ...(costed.usage ?? {}), costUsd: 0.25 };
  for (const status of ['observed', 'provisional', 'settled', 'unknown']) {
    costed.costStatus = status;
    assert.equal(detail({ schemaVersion: '1.0', ...sample }).runs.find(run => run.id === costed.id)!.costStatus, status);
  }
  costed.costStatus = 'pending';
  assert.equal(detail({ schemaVersion: '1.0', ...sample }).runs.find(run => run.id === costed.id)!.costStatus, 'unknown', 'a status from a newer Ploeg claims nothing about the cost');
  costed.costStatus = 'settled';
  delete costed.usage.costUsd;
  assert.throws(() => detail({ schemaVersion: '1.0', ...sample }), /unsupported operator response/, 'a cost status other than unknown carries a figure');
  costed.costStatus = 'unknown';
  const shift = sample.shifts[0];
  shift.reservedUsd = 0.5;
  assert.equal(detail({ schemaVersion: '1.0', ...sample }).shifts[0].reservedUsd, 0.5);
  shift.heldUsd = 0.5;
  assert.equal(detail({ schemaVersion: '1.0', ...sample }).shifts[0].reservedUsd, 0.5);
  delete shift.reservedUsd;
  assert.equal(detail({ schemaVersion: '1.0', ...sample }).shifts[0].reservedUsd, 0.5);
});

test('a Run reads the limits Ploeg reports defensively: an offset start time passes, an unusable limit is dropped, and an older Ploeg sends none', () => {
  const sample = structuredClone((ploegDemo.details as any)['102']) as any;
  const running = sample.runs.find((run: any) => run.state === 'running');
  const read = () => detail({ schemaVersion: '1.0', ...sample }).runs.find(run => run.id === running.id)!;
  running.limits = { promptSeconds: 5400, idleSeconds: 600, promptStartedAt: '2026-10-17T10:34:05+02:00' };
  assert.deepEqual(read().limits, { promptSeconds: 5400, idleSeconds: 600, promptStartedAt: '2026-10-17T10:34:05+02:00' });
  running.limits = { promptSeconds: -1, idleSeconds: 'ten', promptStartedAt: '2026-10-17T08:34:05Z', extra: true };
  assert.deepEqual(read().limits, { promptStartedAt: '2026-10-17T08:34:05Z' });
  running.limits = { promptSeconds: 5400, promptStartedAt: 'soon' };
  assert.equal('limits' in read(), false);
  running.limits = null;
  assert.equal('limits' in read(), false);
  delete running.limits;
  assert.equal('limits' in read(), false);
});

test('a Run reads the cache-read tokens and models Ploeg reports in its usage, and leaves out what it does not report', () => {
  const sample = structuredClone((ploegDemo.details as any)['104']) as any;
  const costed = sample.runs[0];
  costed.costStatus = 'observed';
  const read = () => detail({ schemaVersion: '1.0', ...sample }).runs.find(run => run.id === costed.id)!.usage;
  costed.usage = { inputTokens: 10, outputTokens: 5, costUsd: 0.1, cacheReadInputTokens: 40, cacheCreationInputTokens: 3, modelUsage: { 'claude-sonnet-4-5': { inputTokens: 10 } } };
  assert.deepEqual(read(), { inputTokens: 10, outputTokens: 5, costUsd: 0.1, cacheReadInputTokens: 40, models: ['claude-sonnet-4-5'] });
  costed.usage = { inputTokens: 10, outputTokens: 5, costUsd: 0.1 };
  assert.deepEqual(read(), { inputTokens: 10, outputTokens: 5, costUsd: 0.1 }, 'nothing is added that Ploeg did not send');
  costed.usage = { inputTokens: 10, outputTokens: 5, costUsd: 0.1, cacheReadInputTokens: -1, modelUsage: [] };
  assert.deepEqual(read(), { inputTokens: 10, outputTokens: 5, costUsd: 0.1 }, 'an unusable cache count or model map is dropped, not read as zero');
});

test('a Run keeps only bounded counts and the versions Ploeg reported for that Run', () => {
  const sample = structuredClone((ploegDemo.details as any)['104']);
  const run = sample.runs[0];
  const read = () => detail({ schemaVersion: '1.0', ...sample }).runs.find(each => each.id === run.id)!;
  run.usage = { costUsd: 0, toolCalls: 9, toolCallsByKind: { execute: 7, read: 2, negative: -1, 'bad key': 4, extra: '3' }, turns: 0 };
  run.harnessAgent = { name: 'Worker', version: '2.1', extra: 'private' };
  run.ploegdVersion = '0.2.0-rc.1';
  const recorded = read();
  assert.deepEqual(recorded.usage, { costUsd: 0, toolCalls: 9, toolCallsByKind: { execute: 7, read: 2 }, turns: 0 });
  assert.deepEqual(recorded.harnessAgent, { name: 'Worker', version: '2.1' });
  assert.equal(recorded.ploegdVersion, '0.2.0-rc.1');
  run.usage = { costUsd: 0, toolCalls: -1, toolCallsByKind: [], turns: 0.1 };
  run.harnessAgent = { version: '2.1' };
  run.ploegdVersion = 'x'.repeat(129);
  assert.deepEqual(read().usage, { costUsd: 0 });
  assert.equal(read().harnessAgent, undefined);
  assert.equal(read().ploegdVersion, undefined);
});
