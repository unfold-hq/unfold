import type { PloegRun } from '../ploeg.ts';
import type { TranscriptEntry } from '../run-transcript.ts';

/** What the course of one Run is read from: its transcript and what the decider said about it. */
export type CourseRecord = { run: PloegRun; entries: TranscriptEntry[]; checks: { id: string; check: string; score: number; at: string; verdict: null }[] };

const sampleLimits = Object.freeze({ promptSeconds: 5400, idleSeconds: 600 });
const planSteps = ['Read the task and the code around it', 'Make the change', 'Cover it with a test', 'Run the checks', 'Hand over'];
const straying = 0.3;
const stuckOnATest = [0.58, 0.61, 0.64, 0.67, 0.7, 0.73];
const goesQuiet = 0.9;

type Step = { at: number; kind: 'read' | 'edit' | 'execute'; input: string; paths?: string[] };

function writerSteps(running: boolean): Step[] {
  const change = (at: number, index: number): Step => ({ at, kind: 'edit', input: `sample change ${index + 1}`, paths: [`sample/file-${index + 1}`] });
  const reading = [0.03, 0.07, 0.11, 0.15].map((at, index): Step => ({ at, kind: 'read', input: `sample file ${index + 1}`, paths: [`sample/file-${index + 1}`] }));
  const changing = [0.19, 0.24, straying, 0.36, 0.42].map(change);
  if (running) return [...reading, ...changing, ...stuckOnATest.map((at): Step => ({ at, kind: 'execute', input: 'sample test run' })), ...[0.8, 0.88, 0.96].map(change)];
  return [
    ...reading,
    ...changing,
    ...[0.5, 0.54, 0.58, 0.62].map((at): Step => ({ at, kind: 'execute', input: 'sample test run' })),
    ...Array.from({ length: 10 }, (_, index): Step => ({ at: 0.66 + index * 0.03, kind: index % 3 ? 'edit' : 'execute', input: `sample step ${index + 1}`, ...(index % 3 ? { paths: [`sample/file-${index % 4 + 1}`] } : {}) })),
  ];
}

function readerSteps(until: number): Step[] {
  return Array.from({ length: 16 }, (_, index): Step => ({ at: 0.04 + index * 0.06, kind: 'read', input: `sample file ${index + 1}`, paths: [`sample/file-${index + 1}`] })).filter(step => step.at <= until);
}

function planAt(share: number, writes: boolean) {
  const done = Math.min(planSteps.length - 1, Math.floor((writes ? share * 1.1 : share) * planSteps.length));
  return planSteps.map((content, index) => ({ content, status: index < done ? 'completed' : index === done ? 'in_progress' : 'pending' }));
}

/**
 * The illustrative record the demo reads a Run's course from: the demo runs no agents, so these steps are sample data
 * and say so in every input. A writer strays from its task once and runs the same test four times; one that still runs
 * keeps running that test, so the demo shows how an agent that goes off course calls a person. A Run that ended stuck
 * goes quiet first, and any other Run flies straight. The course itself is computed as for a real Run.
 */
export function demoCourseRecord(run: PloegRun, now: number): CourseRecord {
  const start = Date.parse(run.startedAt ?? '');
  const end = run.finishedAt ? Date.parse(run.finishedAt) : now;
  const at = (share: number) => new Date(start + (end - start) * share).toISOString();
  const steps = run.writes ? writerSteps(run.state === 'running') : readerSteps(run.outcome === 'stuck' ? goesQuiet : 1);
  const plans = [0.02, 0.22, 0.46, 0.64, 0.86].map(share => ({ at: at(share), kind: 'plan' as const, plan: planAt(share, run.writes) }));
  const calls = steps.map((step, index) => ({ at: at(step.at), kind: 'tool_call' as const, toolCallId: `sample-${run.id}-${index + 1}`, toolKind: step.kind, title: step.input, status: 'completed', input: step.input, ...(step.paths ? { paths: step.paths } : {}) }));
  const entries = [...plans, ...calls].sort((a, b) => a.at.localeCompare(b.at)).map((entry, index) => ({ seq: index + 1, ...entry })) as TranscriptEntry[];
  return {
    run: { ...run, limits: run.limits ?? { ...sampleLimits, promptStartedAt: run.startedAt } } as PloegRun,
    entries,
    checks: run.writes ? [{ id: `sample-${run.id}-off_brief`, check: 'off_brief', score: 3, at: at(straying), verdict: null }] : [],
  };
}
