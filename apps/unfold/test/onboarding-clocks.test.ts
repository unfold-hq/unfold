import test from 'node:test';
import assert from 'node:assert/strict';
import { onboardingClocks, type TenantClocks } from '../src/onboarding-clocks.ts';
import { onboardingSection } from '../public/ploeg-activity.js';

const startedAt = '2026-11-18T10:00:00.000Z';
const after = (minutes: number) => new Date(Date.parse(startedAt) + minutes * 60_000).toISOString();
const ready = (minutes: number): TenantClocks => ({ startedAt, firstAgent: { at: after(minutes), kind: 'task' }, firstTask: after(minutes) });
const prepared = (minutes: number, task?: number): TenantClocks => ({ startedAt, firstAgent: { at: after(minutes), kind: 'readiness' }, ...(task === undefined ? {} : { firstTask: after(task) }) });
const helpers = { escape: (value: unknown) => String(value), icon: () => '' };

test('the first clock counts every kind of agent pull request; the second is split by whether a readiness pull request came first', () => {
  const clocks = onboardingClocks([ready(8), prepared(7, 70), prepared(12), { startedAt: after(-30) }, { startedAt: after(-10) }, {}]);
  assert.deepEqual(clocks, {
    targetSeconds: 900, started: 5, waitingSince: after(-30),
    agent: { count: 3, p50: 480, p90: 720 },
    task: { ready: { count: 1, p50: 480, p90: 480 }, afterReadiness: { count: 1, p50: 4200, p90: 4200 } },
  });
});

test('percentiles are nearest rank: ten Tenants give the fifth and the ninth', () => {
  const clocks = onboardingClocks(Array.from({ length: 10 }, (_, index) => ready(10 - index)));
  assert.deepEqual(clocks.agent, { count: 10, p50: 300, p90: 540 });
});

test('Insights shows nothing before onboarding started, and one Tenant without a median', () => {
  const show = (tenants: TenantClocks[], now = after(0)) => onboardingSection(onboardingClocks(tenants), helpers, Date.parse(now)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(show([{}]), '');
  assert.equal(onboardingSection(undefined, helpers), '');
  const waiting = show([{ startedAt }], after(12));
  assert.match(waiting, /First agent pull request Not yet Started 12 min ago · goal 15 min/);
  assert.doesNotMatch(waiting, /First task pull request/);
  const halfway = show([prepared(7)]);
  assert.match(halfway, /First agent pull request 7 min From the first sign-in · goal 15 min/);
  assert.match(halfway, /First task pull request Not yet/);
  assert.match(show([prepared(7, 70)]), /First task pull request 1 h 10 min After a readiness pull request a person merged/);
  assert.match(show([ready(8), ready(20)]), /First agent pull request 8 min Median of 2 · 90% within 20 min · goal 15 min/);
});
