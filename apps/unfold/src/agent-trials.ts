import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { FactsRun, WorkItemFacts } from './cards/facts.ts';

/**
 * Another agent that does a step as well, next to who stands there, for `tasks` tasks: in one project, or in every
 * project of the Tenant when `project` is ''. Ploeg counts the tasks under `id` and stops by itself (Ploeg ADR-0224).
 */
export type Trial = { id: string; project: string; team: string; role: string; agent: string; tasks: number; startedAt: string };
/** Where a trial is: a step of a Team in one place. */
export type TrialPlace = Pick<Trial, 'project' | 'team' | 'role'>;
/**
 * What came of a trial so far. `tasks` got the tried agent as well. Of those where it gave a verdict next to the one that
 * counts, `compared` in all, it said the `same`; of the versions it built people `merged` some.
 */
export type TrialCount = { trial: string; tasks: number; compared: number; same: number; merged: number };

/** How many tasks a trial takes. */
export const trialTasks = 5;
const trialId = /^tr-[0-9a-f]{12}$/;

const table = `
  CREATE TABLE IF NOT EXISTS agent_trials (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, project TEXT NOT NULL, team TEXT NOT NULL, role TEXT NOT NULL, agent TEXT NOT NULL, tasks INTEGER NOT NULL, started_at TEXT NOT NULL, started_by TEXT NOT NULL, ended_at TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS agent_trials_running ON agent_trials(tenant, project, team, role) WHERE ended_at IS NULL;
`;
const here = 'tenant=:tenant AND project=:project AND team=:team AND role=:role';

/** Which agents are on trial, for every Tenant in the workbench database. */
export class TrialStore {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) { this.db = db; db.exec(table); }

  /** Every trial of `tenant` that nobody ended. */
  list(tenant: string): Trial[] { return this.db.prepare('SELECT id, project, team, role, agent, tasks, started_at AS startedAt FROM agent_trials WHERE tenant=? AND ended_at IS NULL ORDER BY project, team, role').all(tenant).map(row => ({ ...row }) as Trial); }

  /** Starts a trial, in place of the one that was there. */
  start(tenant: string, { project, team, role, agent }: TrialPlace & Pick<Trial, 'agent'>, by: string, at: string): void {
    this.end(tenant, { project, team, role }, at);
    this.db.prepare('INSERT INTO agent_trials(id,tenant,project,team,role,agent,tasks,started_at,started_by) VALUES(?,?,?,?,?,?,?,?,?)').run(`tr-${randomBytes(6).toString('hex')}`, tenant, project, team, role, agent, trialTasks, at, by);
  }

  /** Ends the trial in a place, or only the one of `agent` when it is named. */
  end(tenant: string, { project, team, role }: TrialPlace, at: string, agent = ''): void {
    this.db.prepare(`UPDATE agent_trials SET ended_at=:at WHERE ${here} AND ended_at IS NULL AND (:agent='' OR agent=:agent)`).run({ tenant, project, team, role, at, agent });
  }

  /** Goes on with a trial of this place that ended, with the tasks it had. False when there is none, or when another runs there. */
  goOn(tenant: string, { project, team, role }: TrialPlace, id: string): boolean {
    return Number(this.db.prepare(`UPDATE agent_trials SET ended_at=NULL WHERE id=:id AND ${here} AND NOT EXISTS (SELECT 1 FROM agent_trials WHERE ${here} AND ended_at IS NULL AND id<>:id)`).run({ tenant, project, team, role, id }).changes) > 0;
  }

  /** Forgets every trial of an agent. */
  forgetAgent(agent: string): void { this.db.prepare('DELETE FROM agent_trials WHERE agent=?').run(agent); }

  /** Forgets the trials of a project that is gone. */
  forgetProject(project: string): void { this.db.prepare('DELETE FROM agent_trials WHERE project=?').run(project); }
}

/**
 * The trials that hold for a Team's work in one project, by Role: its own, and those of every project on the steps where
 * it chose nobody itself (`own`). An agent is not tried next to itself (`stands` has who does each step).
 */
export function trialsOn(trials: Trial[], { project, team }: Pick<Trial, 'project' | 'team'>, { own, stands }: { own: Set<string>; stands: Map<string, string> }): Map<string, Trial> {
  const at = (scope: string) => trials.filter(trial => trial.project === scope && trial.team === team);
  const holding = [...at('').filter(({ role }) => !project || !own.has(role)), ...project ? at(project) : []];
  return new Map(holding.map((trial): [string, Trial] => [trial.role, trial]).filter(([role, { agent }]) => stands.get(role) !== agent));
}

const verdictBeside = (run: FactsRun, { runs }: WorkItemFacts) => runs.find(other => !other.shadow && other.verdict && other.shiftId === run.shiftId && other.round === run.round && other.role === run.role)?.verdict;

/** What came of every trial that has work in `facts`. */
export function trialCounts(facts: WorkItemFacts[]): TrialCount[] {
  const counts = new Map<string, TrialCount>();
  for (const item of facts) {
    for (const id of new Set(item.runs.flatMap(run => run.trial && trialId.test(run.trial) ? [run.trial] : []))) {
      const count = counts.get(id) ?? { trial: id, tasks: 0, compared: 0, same: 0, merged: 0 }, tried = item.runs.filter(run => run.trial === id);
      const pairs = tried.flatMap(run => { const beside = run.shadow && run.verdict ? verdictBeside(run, item) : undefined; return beside ? [run.verdict === beside] : []; });
      counts.set(id, { ...count, tasks: count.tasks + 1, compared: count.compared + pairs.length, same: count.same + pairs.filter(Boolean).length, merged: count.merged + (tried.some(run => run.writes) && item.pullRequests.some(pull => pull.mergedAt) ? 1 : 0) });
    }
  }
  return [...counts.values()];
}
