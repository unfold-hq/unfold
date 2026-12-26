import assert from 'node:assert/strict';
import { test } from 'node:test';
import { healthAge, runHealthBadge, runHealthMarkup } from '../public/ploeg.js';

const now = Date.parse('2026-10-17T09:12:00Z');
const running = { id: '305', state: 'running' };
const signals = [{ key: 'quiet', health: 'on_track', reason: 'last activity 20 s ago', judged: true }, { key: 'pace', health: 'watch', reason: 'Plan 1 of 6 at 37 of 90 min: at this pace it runs past the time limit', judged: true }];
const data = (extra = {}) => ({ runId: '305', state: 'running', health: 'watch', signals, deciding: 'pace', reason: 'Plan 1 of 6 at 37 of 90 min: at this pace it runs past the time limit', stale: false, asOf: '2026-10-17T09:12:00Z', demo: false, ...extra });

test('the health badge shows only while the Run runs, with a glyph and a word, never colour alone', () => {
  const badge = runHealthBadge(running, { data: data(), at: now }, now);
  assert.match(badge, /data-tone="attention"/);
  assert.match(badge, /<svg[^>]*class="icon/);
  assert.match(badge, />Watch<\/span>/);
  assert.match(badge, /title="Health: Watch · Plan 1 of 6 at 37 of 90 min/);
  assert.equal(runHealthBadge({ ...running, state: 'finished' }, { data: data() }, now), '');
  assert.equal(runHealthBadge({ ...running, state: 'pending' }, { data: data() }, now), '');
  assert.equal(runHealthBadge(running, undefined, now), '');
});

test('the signals line names the numbers and lists every signal in its title', () => {
  const body = runHealthMarkup(running, { data: data(), at: now }, { now });
  assert.match(body, /<strong>Signals: Watch<\/strong> · Plan 1 of 6 at 37 of 90 min/);
  assert.match(body, /title="Quiet: On track, last activity 20 s ago\nPace: Watch, Plan 1 of 6/);
  assert.doesNotMatch(body, /AI judgement/, 'no judge line');
});

test('a failed poll greys the last health and says how old it is', () => {
  const entry = { data: data({ asOf: '2026-10-17T09:10:00Z' }), at: Date.parse('2026-10-17T09:10:00Z'), error: { message: 'offline' } };
  assert.equal(healthAge(entry, now), 2);
  assert.match(runHealthBadge(running, entry, now), /data-stale/);
  assert.match(runHealthBadge(running, entry, now), /health as of 2 min ago/);
  assert.match(runHealthMarkup(running, entry, { now }), /<section class="work-run-health" aria-label="Run health" data-stale>.*Health as of 2 min ago/s);
  assert.equal(healthAge({ data: data(), at: now }, now), 0);
  assert.equal(healthAge({ data: data({ stale: true, asOf: '2026-10-17T09:07:00Z' }), at: now }, now), 5, 'Ploeg\'s transcript unreadable on the server');
});

test('demo health is labelled as demo', () => {
  const body = runHealthMarkup(running, { data: data({ demo: true, health: 'on_track', reason: '18 of 90 min' }), at: now }, { now });
  assert.match(body, /Demo: health computed from illustrative data\./);
});
