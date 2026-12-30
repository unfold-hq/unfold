import assert from 'node:assert/strict';
import { test } from 'node:test';
import { healthAge, runHealthPart } from '../public/screens/work/run.js';
import { words } from './markup-support.mjs';

const now = Date.parse('2026-10-17T09:12:00Z');
const running = { id: '305', state: 'running' };
const signals = [{ key: 'quiet', health: 'on_track', reason: 'last activity 20 s ago', judged: true }, { key: 'pace', health: 'watch', reason: 'Plan 1 of 6 at 37 of 90 min: at this pace it runs past the time limit', judged: true }];
const data = (extra = {}) => ({ runId: '305', state: 'running', health: 'watch', signals, deciding: 'pace', reason: 'Plan 1 of 6 at 37 of 90 min: at this pace it runs past the time limit', combined: { health: 'watch', source: 'signals' }, judge: null, judgeState: 'off', judgements: 0, history: [], stale: false, asOf: '2026-10-17T09:12:00Z', demo: false, ...extra });
const judge = { id: 'j-1', runId: '305', workItemId: '190', at: '2026-10-17T09:11:30Z', health: 'off_track', reason: 'Times an unrelated script <b>now</b>.', evidence: [41, 44], model: 'hetzner-qwen3-8-27b', ploegAskId: 'a', signalsHealth: 'watch', costUsd: null, costStatus: null };

test('health shows only while the Run runs, in a word with its reason and every number it rests on', () => {
  const html = runHealthPart(running, { data: data(), at: now }, { now });
  assert.match(words(html), /^How it goes Watch .*Plan 1 of 6 at 37 of 90 min: at this pace it runs past the time limit/);
  assert.match(words(html), /Quiet: On track, last activity 20 s ago.*Pace: Watch, Plan 1 of 6/);
  assert.match(html, /data-tone="attention"/);
  assert.doesNotMatch(html, /An AI judge/, 'no judge without a verdict');
  for (const state of ['finished', 'pending']) assert.equal(runHealthPart({ ...running, state }, { data: data() }, { now }), '');
  assert.equal(runHealthPart(running, undefined, { now }), '');
});

test('a verdict of the judge stands with its model, its evidence, the rule and a way to say it was wrong', () => {
  const entry = { data: data({ judge, combined: { health: 'off_track', source: 'judge' }, judgeState: 'idle', judgements: 1 }), at: now, wrong: new Set() };
  const html = runHealthPart(running, entry, { now });
  assert.match(words(html), /An AI judge says: off track Times an unrelated script <b>now<\/b>\./);
  assert.doesNotMatch(html, /<b>now/, 'the reason is escaped');
  assert.match(words(html), /Judged by hetzner-qwen3-8-27b.*Evidence #41 , #44/);
  assert.match(words(html), /Together: Off track, the worst of what Unfold measures \(Watch\), raised but never lowered by the AI judge \(Off track\)\. The judge only advises\./);
  assert.match(html, /data-action="work-run-judge-wrong"[^>]*data-id="j-1"/);
  entry.wrong.add('j-1');
  const marked = runHealthPart(running, entry, { now });
  assert.match(marked, /Recorded as wrong/);
  assert.doesNotMatch(marked, /work-run-judge-wrong/);
});

test('judge on, allowance spent: signals only and the reason says the judge is paused', () => {
  const body = runHealthPart(running, { data: data({ judgeState: 'paused_allowance' }), at: now }, { now });
  assert.match(body, /Judge paused: this month’s allowance is spent\./);
  assert.doesNotMatch(body, /An AI judge says/);
});

test('judge on, judge failed or timed out: signals only, no judge line, quietly', () => {
  const body = runHealthPart(running, { data: data({ judgeState: 'failed' }), at: now }, { now });
  assert.doesNotMatch(body, /An AI judge says|Judge paused|failed/i);
});

test('a failed poll keeps the last health and says how old it is', () => {
  const entry = { data: data({ asOf: '2026-10-17T09:10:00Z' }), at: Date.parse('2026-10-17T09:10:00Z'), error: { message: 'offline' } };
  assert.equal(healthAge(entry, now), 2);
  assert.match(runHealthPart(running, entry, { now }), /As of 2 min ago: it could not be read again\./);
  assert.equal(healthAge({ data: data(), at: now }, now), 0);
  assert.equal(healthAge({ data: data({ stale: true, asOf: '2026-10-17T09:07:00Z' }), at: now }, now), 5, 'Ploeg\'s transcript unreadable on the server');
});

test('demo health is labelled as demo and says no judge runs', () => {
  const body = runHealthPart(running, { data: data({ demo: true, health: 'on_track', combined: { health: 'on_track', source: 'signals' }, reason: '18 of 90 min' }), at: now }, { now });
  assert.match(body, /Demo: computed from illustrative data\. No judge runs in the demo\./);
});
