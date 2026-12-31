import { plainRedactedText } from './redaction.ts';
import type { TranscriptEntry, TranscriptToolStatus } from './run-transcript.ts';

export const runStepFilters = ['failed', 'skills', 'all'] as const;
export type RunStepFilter = typeof runStepFilters[number];
export type RunStep = { seq: number; startedAt: string; seconds: number | null; tool: string; program: string; skill: string; status: TranscriptToolStatus; exitCode: number | null; failure: string; missingProgram: string; outputBytes: number; input?: string; output?: string };
export type RunStepsPage = { steps: RunStep[]; hasMore: boolean; upToDate: boolean };
type Unavailable = { available: boolean; reason?: 'demo' | 'unsupported'; message?: string; demo: boolean; fetchedAt: string };
export type RunSteps = RunStepsPage & Unavailable & { workItemId: string; runId: string; show: RunStepFilter };
export type AgentFailure = { reason: string; tool: string; program: string; calls: number; runs: number };
export type AgentWork = { agent: string; version: string; model: string; runs: number; failedRuns: number; stuckRuns: number; calls: number; failedCalls: number; toolSeconds: number; runSeconds: number; failures: AgentFailure[]; missingPrograms: { program: string; calls: number; runs: number }[]; skills: { name: string; offered: number; opened: number }[] };
export type AgentsWork = Unavailable & { window: string; team: string | null; agents: AgentWork[] };

export const runStepLimits = Object.freeze({ page: 200, input: 300, output: 600, transcriptPages: 20 });

/** The reasons Ploeg gives for a failed tool call (Ploeg ADR-0235). One this Unfold does not know reads as `other`. */
export const stepFailures = ['invalid_arguments', 'unknown_tool', 'command_not_found', 'missing_file', 'edit_mismatch', 'denied', 'no_route', 'timed_out', 'nonzero_exit', 'other'] as const;

export class AgentWorkError extends Error {
  constructor(path: string) { super(`invalid tool calls at ${path}`); this.name = 'AgentWorkError'; }
}

const statuses = new Set<string>(['pending', 'in_progress', 'completed', 'failed']);

function object(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AgentWorkError(path);
  return value as Record<string, unknown>;
}

function list<T>(value: unknown, path: string, max: number, parse: (value: unknown, path: string) => T): T[] {
  if (!Array.isArray(value) || value.length > max) throw new AgentWorkError(path);
  return value.map((entry, index) => parse(entry, `${path}[${index}]`));
}

function name(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length > 256) throw new AgentWorkError(path);
  return plainRedactedText(value);
}

function amount(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new AgentWorkError(path);
  return value;
}

function time(value: unknown, path: string): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new AgentWorkError(path);
  return value;
}

function flag(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new AgentWorkError(path);
  return value;
}

const failure = (value: unknown, path: string): string => { const reason = name(value, path); return !reason || (stepFailures as readonly string[]).includes(reason) ? reason : 'other'; };

function step(value: unknown, path: string): RunStep {
  const raw = object(value, path);
  const startedAt = time(raw.startedAt, `${path}.startedAt`);
  const finishedAt = raw.finishedAt === null ? null : time(raw.finishedAt, `${path}.finishedAt`);
  if (typeof raw.status !== 'string' || !statuses.has(raw.status)) throw new AgentWorkError(`${path}.status`);
  if (raw.exitCode !== null && !Number.isSafeInteger(raw.exitCode)) throw new AgentWorkError(`${path}.exitCode`);
  return {
    seq: amount(raw.seq, `${path}.seq`), startedAt, seconds: finishedAt === null ? null : Math.max(0, (Date.parse(finishedAt) - Date.parse(startedAt)) / 1000),
    tool: name(raw.tool, `${path}.tool`) || name(raw.kind, `${path}.kind`), program: name(raw.program, `${path}.program`), skill: name(raw.skill, `${path}.skill`),
    status: raw.status as TranscriptToolStatus, exitCode: raw.exitCode as number | null, failure: failure(raw.failure, `${path}.failure`), missingProgram: name(raw.missingProgram, `${path}.missingProgram`), outputBytes: amount(raw.outputBytes, `${path}.outputBytes`),
  };
}

/** Reads the tool calls of `runId` as Ploeg's operator API answers them (`toolCallsResponse`, Ploeg ADR-0235). Anything malformed throws {@link AgentWorkError}. */
export function parseRunSteps(value: unknown, runId: string): RunStepsPage {
  const data = object(value, '$');
  if (data.schemaVersion !== '1.0' || data.runId !== runId) throw new AgentWorkError('$.runId');
  return { steps: list(data.toolCalls, '$.toolCalls', 500, step), hasMore: flag(data.hasMore, '$.hasMore'), upToDate: flag(data.upToDate, '$.upToDate') };
}

function agent(value: unknown, path: string): AgentWork {
  const raw = object(value, path);
  const number = (key: string) => amount(raw[key], `${path}.${key}`);
  const counted = (entry: Record<string, unknown>, at: string) => ({ calls: amount(entry.calls, `${at}.calls`), runs: amount(entry.runs, `${at}.runs`) });
  return {
    agent: name(raw.agent, `${path}.agent`), version: name(raw.version, `${path}.version`), model: name(raw.model, `${path}.model`),
    runs: number('runs'), failedRuns: number('failedRuns'), stuckRuns: number('stuckRuns'), calls: number('calls'), failedCalls: number('failedCalls'), toolSeconds: number('toolSeconds'), runSeconds: number('runSeconds'),
    failures: list(raw.failures, `${path}.failures`, 100, (item, at) => { const entry = object(item, at); return { reason: failure(entry.reason, `${at}.reason`), tool: name(entry.tool, `${at}.tool`), program: name(entry.program, `${at}.program`), ...counted(entry, at) }; }),
    missingPrograms: list(raw.missingPrograms, `${path}.missingPrograms`, 500, (item, at) => { const entry = object(item, at); return { program: name(entry.program, `${at}.program`), ...counted(entry, at) }; }),
    skills: list(raw.skills, `${path}.skills`, 500, (item, at) => { const entry = object(item, at); return { name: name(entry.name, `${at}.name`), offered: amount(entry.offered, `${at}.offered`), opened: amount(entry.opened, `${at}.opened`) }; }),
  };
}

/** Reads how each agent did in `window` as Ploeg's operator API answers it (`agentsResponse`, Ploeg ADR-0235). Anything malformed throws {@link AgentWorkError}. */
export function parseAgentsWork(value: unknown, window: string): AgentWork[] {
  const data = object(value, '$');
  if (data.schemaVersion !== '1.0' || data.window !== window) throw new AgentWorkError('$.window');
  return list(data.agents, '$.agents', 500, agent);
}

function bothEnds(text: string, max: number): string {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max / 2)}\n…\n${clean.slice(-max / 2)}`;
}

/**
 * Adds to each step what was run and the start and end of what came back, from the Run's transcript that `read` pages
 * through. A step starts at the transcript entry with its seq. It stops after the last step, or after
 * {@link runStepLimits}`.transcriptPages` pages.
 */
export async function withStepText(steps: RunStep[], read: (after: number) => Promise<{ entries: TranscriptEntry[]; nextAfter: number; hasMore: boolean }>): Promise<RunStep[]> {
  if (!steps.length) return steps;
  const starts = new Map(steps.map(each => [each.seq, { ...each }]));
  const calls = new Map<string, RunStep>();
  const last = steps.at(-1)!.seq;
  let after = steps[0].seq - 1;
  for (let page = 0; page < runStepLimits.transcriptPages; page++) {
    const { entries, nextAfter, hasMore } = await read(after);
    for (const entry of entries) {
      if (!entry.toolCallId) continue;
      const begun = starts.get(entry.seq);
      if (begun) calls.set(entry.toolCallId, begun);
      const call = calls.get(entry.toolCallId);
      if (!call) continue;
      if (entry.input) call.input = entry.input.length > runStepLimits.input ? `${entry.input.slice(0, runStepLimits.input)}…` : entry.input;
      if (entry.kind === 'tool_output' && entry.text) call.output = bothEnds(entry.text, runStepLimits.output);
    }
    if (!hasMore || nextAfter <= after || (nextAfter > last && starts.get(last)!.output)) break;
    after = nextAfter;
  }
  return steps.map(each => starts.get(each.seq)!);
}

const unavailable = (reason: 'demo' | 'unsupported', demoSays: string): Unavailable => ({ available: false, reason, message: reason === 'demo' ? demoSays : 'The Ploeg behind this Unfold does not keep what its agents did per step yet. An administrator can upgrade Ploeg.', demo: reason === 'demo', fetchedAt: new Date().toISOString() });

/** The answer when there are no steps to read: the demo, which runs no agents, or a Ploeg without the tool-call read. */
export const unavailableSteps = (workItemId: string, runId: string, show: RunStepFilter, reason: 'demo' | 'unsupported'): RunSteps => ({ workItemId, runId, show, steps: [], hasMore: false, upToDate: true, ...unavailable(reason, 'The demo runs no agents, so its Runs have no steps to show.') });

/** The answer when nobody can say how agents do: the demo, which runs no agents, or a Ploeg without the agents read. */
export const unavailableAgents = (window: string, team: string | null, reason: 'demo' | 'unsupported'): AgentsWork => ({ window, team, agents: [], ...unavailable(reason, 'The demo runs no agents, so there is nothing to say about how they do.') });

type Counted = Record<string, unknown>;
const added = (sum: Counted, entry: Counted): Counted => Object.fromEntries(Object.entries(sum).map(([field, held]) => [field, typeof held === 'number' ? held + Number(entry[field]) : Array.isArray(held) ? [...held, ...entry[field] as unknown[]] : held]));
function summed<Entry extends object>(entries: readonly Entry[], named: readonly (keyof Entry)[]): Entry[] {
  const found = new Map<string, Counted>();
  for (const entry of entries) {
    const name = JSON.stringify(named.map(field => entry[field]));
    const sum = found.get(name);
    found.set(name, sum ? added(sum, entry as Counted) : { ...entry } as Counted);
  }
  return [...found.values()] as Entry[];
}

/** What agents did in several Ploegs, as one answer: an agent with the same version and model counts once. */
export function joinAgents(read: readonly [AgentsWork, ...AgentsWork[]]): AgentsWork {
  const served = read.filter(entry => entry.available);
  if (!served.length) return read[0];
  const agents = summed(served.flatMap(entry => entry.agents), ['agent', 'version', 'model']).map(agent => ({
    ...agent, failures: summed(agent.failures, ['reason', 'tool', 'program']).sort((a, b) => b.calls - a.calls), missingPrograms: summed(agent.missingPrograms, ['program']).sort((a, b) => b.calls - a.calls), skills: summed(agent.skills, ['name']),
  }));
  return { ...served[0]!, team: null, agents: agents.sort((a, b) => b.runs - a.runs) };
}
