import type { PloegRunRow, PloegRunsBetween } from './ploeg.ts';
import type { User } from './types.ts';

const hour = 3_600_000;
const week = 7 * 24 * hour;
const readAgainAfter = 5 * 60_000;
/** The most Runs answered by another model that the Status page lists. */
export const otherModelsShown = 5;

/** One model that answered Runs, by the name the gateway recorded, with how many Runs of each window it answered. `free` when the newest Run it answered alone used tokens and cost nothing. */
export type ModelUse = { name: string; day: number; week: number; teams: string[]; free?: true };
/** A Run another model answered than the one its Role is set to use. */
export type OtherModelRun = { runId: string; workItemId: string; title: string; role: string; team: string; at: string; models: string[]; insteadOf: string };
/** Which models answered the finished Runs of the last 7 days. `unnamed` counts the Runs no model is known for. */
export type ModelsUsed = { runs: number; unnamed: number; models: ModelUse[]; others: OtherModelRun[]; othersHidden: number; truncated: boolean };

/** The models that answered a Run. The gateway also records a call it refused, under the name that was asked for and without a token, and no model saw that one. */
export function answeredBy({ usage }: PloegRunRow): string[] {
  return usage && usage.inputTokens === 0 && usage.outputTokens === 0 ? [] : usage?.models ?? [];
}

function costNothing({ usage, settledUsd }: PloegRunRow): boolean {
  return settledUsd === 0 && (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0) > 0;
}

/** The models whose newest settled Run, of those they answered alone, used tokens and cost nothing. */
function freeModels(runs: PloegRunRow[]): Set<string> {
  const newest = new Map<string, PloegRunRow>();
  for (const run of runs) {
    const names = new Set(answeredBy(run));
    const [name] = names;
    if (names.size !== 1 || run.settledUsd === null) continue;
    const known = newest.get(name);
    if (!known || Date.parse(run.finishedAt!) > Date.parse(known.finishedAt!)) newest.set(name, run);
  }
  return new Set([...newest].filter(([, run]) => costNothing(run)).map(([name]) => name));
}

/** Adds up which models answered `runs`, the finished Runs of the last 7 days. */
export function modelsUsed({ runs, truncated }: PloegRunsBetween, now: number): ModelsUsed {
  const models = new Map<string, { day: number; week: number; teams: Set<string> }>();
  for (const run of runs) {
    const today = now - Date.parse(run.finishedAt!) < 24 * hour ? 1 : 0;
    for (const name of new Set(answeredBy(run))) {
      const use = models.get(name) ?? { day: 0, week: 0, teams: new Set<string>() };
      models.set(name, { day: use.day + today, week: use.week + 1, teams: use.teams.add(run.team) });
    }
  }
  const free = freeModels(runs);
  const others = runs.filter((run): run is PloegRunRow & { insteadOf: string } => run.insteadOf !== undefined && answeredBy(run).length > 0);
  return {
    runs: runs.length, unnamed: runs.filter(run => !answeredBy(run).length).length,
    models: [...models].map(([name, use]) => ({ name, day: use.day, week: use.week, teams: [...use.teams].sort(), ...(free.has(name) ? { free: true as const } : {}) })).sort((a, b) => b.week - a.week || a.name.localeCompare(b.name)),
    others: others.slice(0, otherModelsShown).map(run => ({ runId: run.id, workItemId: run.workItemId, title: run.workItemTitle, role: run.role, team: run.team, at: run.finishedAt!, models: answeredBy(run), insteadOf: run.insteadOf })),
    othersHidden: Math.max(0, others.length - otherModelsShown), truncated,
  };
}

/** Reads which models answered a person's Runs of the last 7 days, at most once per 5 minutes for each person. */
export class ModelsUsedReader {
  private readonly runs: (user: User, since: number, until: number) => Promise<PloegRunsBetween>;
  private readonly now: () => number;
  private readonly kept = new Map<string, { at: number; used: Promise<ModelsUsed> }>();
  constructor(runs: ModelsUsedReader['runs'], now: () => number = Date.now) { this.runs = runs; this.now = now; }

  read(user: User): Promise<ModelsUsed> {
    const now = this.now();
    for (const [id, entry] of this.kept) if (now - entry.at >= readAgainAfter) this.kept.delete(id);
    const known = this.kept.get(user.id);
    if (known) return known.used;
    const used = this.runs(user, now - week, now).then(found => modelsUsed(found, now));
    this.kept.set(user.id, { at: now, used });
    used.catch(() => this.kept.delete(user.id));
    return used;
  }
}
