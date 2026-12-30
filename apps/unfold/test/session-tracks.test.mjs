import test from 'node:test';
import assert from 'node:assert/strict';
import { attachSession, attachmentWords, roundWindows, sessionWindow, shiftWindows } from '../public/core/session-tracks.js';
import { clashesWithRun, collisions, collisionsOf, runningRunsOf, startedBy } from '../public/core/collisions.js';
import { streamLanes } from '../public/core/value-stream.js';

const t0 = Date.parse('2026-10-24T08:00:00.000Z');
const at = minutes => new Date(t0 + minutes * 60_000).toISOString();
const now = t0 + 300 * 60_000;

const detail = {
  item: { id: '184', target: { owner: 'acme', repo: 'unfold' } },
  shifts: [
    { id: 's1', branch: 'agent/vik-2051', round: 2, openedAt: at(0), closedAt: at(60) },
    { id: 's2', branch: 'agent/vik-2051', round: 1, openedAt: at(200), closedAt: null },
  ],
  runs: [
    { id: 'r1', workItemId: '184', shiftId: 's1', role: 'builder', round: 1, state: 'finished', startedAt: at(5), finishedAt: at(25), writes: true },
    { id: 'r2', workItemId: '184', shiftId: 's1', role: 'reviewer', round: 2, state: 'finished', startedAt: at(30), finishedAt: at(55), writes: false },
    { id: 'r3', workItemId: '184', shiftId: 's2', role: 'builder', round: 1, state: 'running', startedAt: at(205), finishedAt: null, writes: true },
  ],
};

const session = (id, fields = {}) => ({ id, harness: 'claude-code', ownerName: 'ryan', mine: true, displayTitle: `Session ${id}`, repository: 'https://forgejo.example.org/acme/unfold.git', branch: `feat/${id}`, state: 'ended', startedAt: at(0), lastSeenAt: at(0), endedAt: null, workItems: [{ id: '184', how: 'explicit' }], commits: [], handovers: [], ...fields });

test('attempts and Rounds become time windows; an open attempt and a running Round reach now', () => {
  assert.deepEqual(shiftWindows(detail, now).map(shift => [shift.id, shift.attempt, shift.open]), [['s1', 1, false], ['s2', 2, true]]);
  assert.equal(shiftWindows(detail, now)[1].to, now);
  assert.deepEqual(roundWindows(detail, now).map(round => [round.shiftId, round.round, round.runIds]), [['s1', 1, ['r1']], ['s1', 2, ['r2']], ['s2', 1, ['r3']]]);
  assert.equal(roundWindows(detail, now).at(-1).to, now);
  assert.deepEqual(sessionWindow(session('a', { state: 'idle', startedAt: at(10) }), now), { from: t0 + 600_000, to: now, open: true });
  assert.equal(sessionWindow(session('a', { state: 'stale', startedAt: at(10), lastSeenAt: at(20) }), now).to, t0 + 20 * 60_000);
  assert.equal(sessionWindow({ id: 'x' }, now), null);
});

test('a session attaches to the attempt and Round it overlapped most, or sits before, between or after them', () => {
  const during = attachSession(session('a', { startedAt: at(32), endedAt: at(50) }), detail, now);
  assert.deepEqual([during.place, during.shiftId, during.attempt, during.round], ['during', 's1', 1, 2]);
  assert.deepEqual(during.overlaps.map(run => run.runId), ['r2']);
  assert.equal(attachmentWords(during), 'During attempt 1, Round 2');
  const gap = attachSession(session('b', { startedAt: at(26), endedAt: at(29) }), detail, now);
  assert.equal(attachmentWords(gap), 'During attempt 1, between Rounds');
  const most = attachSession(session('c', { startedAt: at(50), endedAt: at(250) }), detail, now);
  assert.deepEqual([most.shiftId, most.round], ['s2', 1], 'the attempt it overlapped longest wins');
  assert.equal(attachmentWords(attachSession(session('d', { startedAt: at(100), endedAt: at(150) }), detail, now)), 'Between attempts 1 and 2');
  assert.equal(attachSession(session('e', { startedAt: at(-90), endedAt: at(-30) }), detail, now).place, 'before');
  const after = attachSession(session('f', { startedAt: at(100), endedAt: at(150) }), { ...detail, shifts: [detail.shifts[0]] }, now);
  assert.equal(attachmentWords(after), 'After Ploeg’s last attempt (1)');
  assert.equal(attachSession(session('g', { startedAt: at(1) }), { item: detail.item, shifts: [], runs: [] }, now).place, 'alone');
});

test('an idle session never collides with a Run, and a session never collides with the Run it claimed or handed over', () => {
  const runs = runningRunsOf(detail);
  assert.equal(runs[0].shiftOpenedAt, at(200));
  const idle = session('idle', { state: 'idle', branch: 'agent/vik-2051' });
  assert.deepEqual(collisions({ sessions: [idle], runs }), [], 'idle and linked after "Let Ploeg finish this": no clash');
  const handedWorking = session('handed', { state: 'working', handovers: [{ kind: 'handoff', workItemId: '184', at: at(190) }] });
  assert.equal(startedBy(handedWorking, runs[0]), true);
  assert.deepEqual(collisions({ sessions: [handedWorking], runs }), []);
  const claimer = session('claimer', { state: 'working', handovers: [{ kind: 'claim', workItemId: '184', runId: 'r3', at: at(204) }] });
  assert.deepEqual(collisions({ sessions: [claimer], runs }), [], 'the /unfold:start session and its client-carried Run');
  const earlier = session('earlier', { state: 'working', handovers: [{ kind: 'handoff', workItemId: '184', at: at(201) }] });
  assert.equal(clashesWithRun(earlier, runs[0]), true, 'a Run of an attempt opened before the hand-off was not started by it');
  const other = session('other', { state: 'waiting', mine: false, ownerName: 'sam' });
  const found = collisions({ sessions: [other, claimer], runs });
  assert.deepEqual(found[0].members.map(member => `${member.kind}:${member.id}`), ['session:other', 'session:claimer', 'run:r3'], 'someone else’s session still collides with the Run');
  assert.equal(collisionsOf(collisions({ sessions: [idle, session('idle2', { state: 'idle', mine: false, ownerName: 'sam' })] }), { workItemId: '184' }).length, 0, 'two idle sessions edit nothing, so they do not collide');
});

test('linked sessions join the value stream as one lane per person and harness that links to each session', () => {
  const lanes = streamLanes({ stream: null, shifts: detail.shifts, runs: detail.runs, runTone: () => ({ tone: 'neutral', label: 'x' }), sessions: [session('a', { startedAt: at(70), endedAt: at(150) }), session('b', { startedAt: at(160), state: 'working' }), session('c', { mine: false, ownerName: 'sam', harness: 'codex', startedAt: at(10), endedAt: at(20) })] });
  const people = lanes.filter(lane => lane.group === 'people');
  assert.deepEqual(people.map(lane => [lane.label, lane.sublabel, lane.bars.length]), [['You', 'Claude Code', 2], ['sam', 'Codex', 1]]);
  assert.equal(people[0].bars[1].end, null, 'a working session still runs');
  assert.equal(lanes.at(-1).group, 'people', 'after the Runs');
});

test('a session takes part from when it was linked to the Work Item, not from its start', () => {
  const long = session('long', { state: 'idle', startedAt: at(-1440), linkedAt: at(210) });
  assert.equal(sessionWindow(long, now).from, Date.parse(at(210)), 'a day-old session joins the Work Item when it was linked');
  assert.equal(sessionWindow(session('early', { startedAt: at(10), linkedAt: at(0), endedAt: at(20) }), now).from, Date.parse(at(10)), 'linked before it started, it starts at its start');
  assert.equal(sessionWindow(session('unknown', { startedAt: at(10), endedAt: at(20) }), now).from, Date.parse(at(10)));
  const lane = streamLanes({ stream: null, runTone: () => ({ tone: 'neutral', label: 'x' }), sessions: [long] }).find(each => each.group === 'people');
  assert.equal(lane.bars[0].start, at(210));
  assert.equal(attachSession(long, detail, now).attempt, 2, 'it sits in the attempt it was linked during');
});

