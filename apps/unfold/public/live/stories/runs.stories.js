import { pageHeader } from '../../core/ui.js';
import { runsPage } from '../../screens/runs/page.js';
import { meta } from './shared.js';

const now = Date.now();
const ago = minutes => new Date(now - minutes * 60_000).toISOString();

function run(id, workItemId, title, role, round, minutes, more = {}) {
  return {
    id, workItemId, workItemTitle: title, externalRef: `ORDER-${workItemId}`, team: 'delivery', role, round, writes: role === 'implementer', state: 'finished', outcome: 'pr_updated', verdict: '', failureReason: '',
    startedAt: ago(minutes), finishedAt: ago(minutes - 12), durationSeconds: 720, authorizedUsd: 1.5, settledUsd: 0.42, observedUsd: null, reservedModels: [], harness: 'opencode', harnessVersion: '1.19.6',
    usage: { inputTokens: 184_200, outputTokens: 9_640, models: ['claude-sonnet-5-6'] }, ...more,
  };
}

const active = { state: 'running', outcome: '', finishedAt: null, durationSeconds: null, settledUsd: null };
const review = verdict => ({ writes: false, outcome: 'no_change_needed', verdict });
const delivery = 'Show the delivery date on the order confirmation';
const pickUp = 'Keep the reservation when a customer changes the pick-up location while the payment is still being processed';
const runs = [
  run('412', '318', 'Send a reminder a day before the delivery', 'implementer', 2, 9, { ...active, observedUsd: 0.31 }),
  run('409', '305', 'Say why an order cannot be cancelled', 'reviewer', 1, 200, { ...active, ...review(''), outcome: '', observedUsd: 0.12, team: 'research' }),
  run('413', '320', 'Count returns in the stock overview', 'implementer', 1, 1, { ...active, state: 'pending', startedAt: null, usage: null, harness: null }),
  run('406', '311', delivery, 'reviewer', 2, 60, review('approve')),
  run('404', '311', delivery, 'implementer', 2, 90),
  run('399', '311', delivery, 'reviewer', 1, 150, review('request_changes')),
  run('395', '311', delivery, 'implementer', 1, 200, { outcome: 'pr_opened', settledUsd: 0.88 }),
  run('402', '309', pickUp, 'implementer', 3, 110, { outcome: 'failed', failureReason: 'agent_error', settledUsd: null, observedUsd: 1.62, insteadOf: 'claude-opus-5-6' }),
  run('398', '308', 'Explain the return costs', 'implementer', 1, 160, { outcome: 'failed', failureReason: 'infra_node', settledUsd: 0.04 }),
  run('397', '308', 'Explain the return costs', 'implementer', 1, 175, { outcome: 'failed', failureReason: 'infra_llm', settledUsd: 0 }),
  run('390', '302', 'Clarify the refund period', 'analyst', 1, 1500, { writes: false, outcome: 'stuck', authorizedUsd: null, settledUsd: null }),
];

function draw({ unfolded = [], teams = ['delivery', 'research'], ...more }) {
  const view = { runs, nextBefore: null, filter: {}, demo: false, error: null, stopped: new Set(['305']), ...more, unfolded: new Set(unfolded) };
  return `${pageHeader({ title: 'Runs', subtitle: 'Each Run is one Role working once on a Work Item.' })}${runsPage(view, teams, now)}`;
}

export default meta({ title: 'Screens/Runs', frame: 'page', render: draw });

export const AWeek = { args: { nextBefore: '390' } };
export const Unfolded = { args: { unfolded: ['311', '309', '308'] } };
export const Demo = { args: { demo: true, unfolded: ['311'] } };
export const OnlyRunning = { args: { runs: runs.slice(0, 2), filter: { state: 'running' } } };
export const SinceAMoment = { args: { filter: { state: 'finished', since: ago(100) }, runs: runs.slice(3) } };
export const NoMatch = { args: { runs: [], filter: { outcome: 'stuck' } } };
export const NothingYet = { args: { runs: [] } };
export const Loading = { args: { runs: null } };
export const NotReachable = { args: { runs: null, error: { code: '', message: 'Ploeg did not answer in 10 seconds.' } } };
export const Older = { args: { loadedAt: now - 600_000, error: { code: '', message: 'Ploeg did not answer in 10 seconds.' } } };
