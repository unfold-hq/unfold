import { verdict } from './states.js';

const startOf = run => { const at = Date.parse(run?.startedAt ?? ''); return Number.isFinite(at) ? at : null; };

/**
 * Whether a reading Run read the task before any agent wrote something, so that its verdict is about the task and not
 * about a change. Without a writing Run in the list nobody can tell: the Run may have read somebody else's pull request.
 * @param {{ writes?: boolean, startedAt?: string|null }} run
 * @param {{ runs?: { writes?: boolean, startedAt?: string|null }[], truncated?: { runs?: boolean } } | null} detail The Work Item detail the Run belongs to.
 */
export function readBeforeBuild(run, detail) {
  const started = startOf(run);
  if (!run || run.writes || started === null || !detail || detail.truncated?.runs) return false;
  const writers = (detail.runs || []).filter(entry => entry.writes);
  return writers.length > 0 && writers.every(writer => startOf(writer) === null || startOf(writer) > started);
}

const taskVerdict = value => ['approve', 'request_changes'].includes(value) ? `task_${value}` : value;

/** The meta of what a reading Run judged: the change, or the task when nothing was built yet. */
export function verdictOf(run, detail) { return verdict(readBeforeBuild(run, detail) ? taskVerdict(run.verdict) : run.verdict); }

/**
 * The Runs of a list over many Work Items, each verdict about the task under its own key. A list can miss the older Runs
 * of a Work Item, so only a Run of the first Round counts as one that read the task.
 * @param {{ workItemId: string, round?: number|null, verdict?: string|null }[]} runs
 */
export function withTaskVerdicts(runs) {
  return runs.map(run => run.verdict && run.round === 1 && readBeforeBuild(run, { runs: runs.filter(entry => entry.workItemId === run.workItemId) }) ? { ...run, verdict: taskVerdict(run.verdict) } : run);
}
