import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newCalendar } from '../src/cards/calendar.ts';
import { computeFlow, type FlowEntry, type FlowFacts } from '../src/cards/flow.ts';
import { defaultKind } from '../src/cards/statuses.ts';

const hour = 3600;
const utc = (day: number, h: number, minute = 0) => Date.UTC(2026, 9, day, h, minute) * 1000;
const moves = (...entries: [status: string, gate: string, at: number][]): FlowEntry[] => entries.map(([status, gate, at]) => ({ status, gate, at }));

function flowOf(facts: Partial<FlowFacts>) {
  return computeFlow({
    now: utc(7, 12), statuses: [], trackerCreated: null, firstSeen: utc(5, 8), runsStarted: [], merge: null, release: null, production: null, open: true, estimateSeconds: null,
    kindOf: defaultKind, calendar: newCalendar({ timezone: 'UTC' }), ...facts,
  });
}

test('a released Work Item counts from the task to production, and its blocked time once', () => {
  const flow = flowOf({
    trackerCreated: utc(2, 9), runsStarted: [utc(5, 9, 30)], merge: utc(6, 9, 50), release: utc(6, 12), production: { environment: 'production', at: utc(6, 12) },
    statuses: moves(['Backlog', '', utc(5, 8)], ['Doing', 'development', utc(5, 9)], ['Blocked', 'development', utc(5, 11)], ['blocked ', 'development', utc(5, 11, 30)], ['Doing', 'development', utc(5, 12)], ['Done', 'done', utc(6, 10)]),
  });
  assert.deepEqual(flow, {
    leadTime: { seconds: 99 * hour, workingSeconds: 19 * hour, running: false },
    cycleTime: { seconds: 27 * hour, workingSeconds: 11 * hour, running: false },
    timeToStart: { seconds: 72 * hour, workingSeconds: 8 * hour, running: false },
    blockedSeconds: hour, blockedWorkingSeconds: hour,
    timeToProduction: { environment: 'production', seconds: 7800, workingSeconds: 7800 },
    estimateSeconds: null,
  });
});

test('open work runs until now, and starts with the first Run or the first active status', () => {
  const flow = flowOf({ now: utc(6, 12), runsStarted: [utc(6, 11)], statuses: moves(['To do', '', utc(5, 8)], ['In progress', '', utc(5, 10)]) });
  assert.deepEqual(flow.leadTime, { seconds: 28 * hour, workingSeconds: 11 * hour, running: true });
  assert.deepEqual(flow.cycleTime, { seconds: 26 * hour, workingSeconds: 10 * hour, running: true });
  assert.deepEqual(flowOf({ runsStarted: [utc(5, 9)], statuses: moves(['In progress', '', utc(5, 10)]) }).timeToStart, { seconds: hour, workingSeconds: 0, running: false });
  assert.deepEqual(flowOf({ now: utc(5, 12) }).timeToStart, { seconds: 4 * hour, workingSeconds: 3 * hour, running: true }, 'nobody started yet');
});

test('merged work without a release ends its cycle at the merge while its lead time runs on', () => {
  const flow = flowOf({ runsStarted: [utc(5, 9)], merge: utc(5, 15), estimateSeconds: 7200 });
  assert.deepEqual([flow.cycleTime, flow.leadTime?.running, flow.timeToProduction, flow.estimateSeconds], [{ seconds: 6 * hour, workingSeconds: 6 * hour, running: false }, true, null, 7200]);
});

test('work that stopped has no lead or cycle time, and a figure nobody recorded is null, never zero', () => {
  const flow = flowOf({ open: false, runsStarted: [utc(5, 10)] });
  assert.deepEqual([flow.leadTime, flow.cycleTime, flow.blockedSeconds, flow.blockedWorkingSeconds], [null, null, null, null]);
  assert.equal(flowOf({ statuses: moves(['Doing', '', utc(5, 9)]) }).blockedSeconds, 0, 'recorded statuses without a blocked one are a real zero');
});
