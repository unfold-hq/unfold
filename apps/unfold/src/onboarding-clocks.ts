/** What onboarding remembers of one Tenant's two clocks: when it started, its first agent pull request with its kind, and its first pull request for a task. */
export type TenantClocks = { startedAt?: string; firstAgent?: { at: string; kind: 'readiness' | 'task' }; firstTask?: string };
/** Seconds from the start of onboarding over `count` Tenants: the nearest-rank median and 90th percentile. */
export type ClockSpread = { count: number; p50: number; p90: number };
/**
 * `GET /api/onboarding/clocks`: how long Tenants took from the start of onboarding to their first agent pull request of
 * any kind and to their first pull request for a task, the second split by whether a readiness pull request, which a
 * person reviews and merges, came first. `waitingSince` is the start of the Tenant that waits longest for its first
 * agent pull request. A clock no Tenant stopped is null.
 */
export type OnboardingClocks = { targetSeconds: number; started: number; waitingSince: string | null; agent: ClockSpread | null; task: { ready: ClockSpread | null; afterReadiness: ClockSpread | null } };

/** The goal of ADR-0059: a first agent pull request within 15 minutes at the median. */
export const firstPullRequestTargetSeconds = 900;

export function onboardingClocks(tenants: readonly TenantClocks[]): OnboardingClocks {
  const started = tenants.filter((tenant): tenant is TenantClocks & { startedAt: string } => Boolean(tenant.startedAt));
  const seconds = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  const task = (afterReadiness: boolean) => spread(started.flatMap(tenant => tenant.firstTask && (tenant.firstAgent?.kind === 'readiness') === afterReadiness ? [seconds(tenant.startedAt, tenant.firstTask)] : []));
  return {
    targetSeconds: firstPullRequestTargetSeconds, started: started.length,
    waitingSince: started.filter(tenant => !tenant.firstAgent).map(tenant => tenant.startedAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null,
    agent: spread(started.flatMap(tenant => tenant.firstAgent ? [seconds(tenant.startedAt, tenant.firstAgent.at)] : [])),
    task: { ready: task(false), afterReadiness: task(true) },
  };
}

function spread(values: number[]): ClockSpread | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (share: number) => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];
  return { count: sorted.length, p50: rank(0.5), p90: rank(0.9) };
}
