import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/**
 * What an agent is made of: the harness that does the work and the model that does the thinking, with what a person gives
 * them. An empty `model` leaves the model to the step. `skills` and `tools` name what it keeps of what a step has; null
 * keeps everything. `maxBudgetUsd` and `maxMinutes` hold for one step of one task; null leaves them to the step.
 */
export type AgentSettings = { harness: string; model: string; instructions: string; skills: string[] | null; tools: string[] | null; maxBudgetUsd: number | null; maxMinutes: number | null };
/**
 * An agent people of a Tenant made. `whenStuck` is the agent that goes on when this one gets stuck, or '' when a person is
 * asked. `version` goes up with every change to its settings, and not with its name or who goes on, so results tell which
 * agent they are about.
 */
export type Agent = AgentSettings & { whenStuck: string; id: string; tenant: string; name: string; version: number; createdAt: string; createdBy: string; updatedAt: string; updatedBy: string };

const tables = `
  CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, created_at TEXT NOT NULL, removed_at TEXT, body TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS agents_tenant ON agents(tenant, created_at);
  CREATE TABLE IF NOT EXISTS agent_versions (agent_id TEXT NOT NULL REFERENCES agents(id), version INTEGER NOT NULL, saved_at TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (agent_id, version));
`;

const agentOf = (row: { body: string }): Agent => ({ whenStuck: '', ...JSON.parse(row.body) });

/** The agents of every Tenant in the workbench database, with each version they had. */
export class AgentStore {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) { this.db = db; db.exec(tables); }

  /** The agents of `tenant` that nobody removed, the oldest first. */
  list(tenant: string): Agent[] { return (this.db.prepare('SELECT body FROM agents WHERE tenant=? AND removed_at IS NULL ORDER BY created_at, id').all(tenant) as { body: string }[]).map(agentOf); }

  /** Whether `tenant` ever had an agent, also one that was removed. */
  used(tenant: string): boolean { return this.db.prepare('SELECT 1 FROM agents WHERE tenant=? LIMIT 1').get(tenant) !== undefined; }

  /** One agent nobody removed, or undefined. */
  agent(id: string): Agent | undefined {
    const row = this.db.prepare('SELECT body FROM agents WHERE id=? AND removed_at IS NULL').get(id) as { body: string } | undefined;
    return row && agentOf(row);
  }

  /** Stores a new agent as its first version. */
  create(made: Omit<Agent, 'id' | 'version'>): Agent {
    const agent: Agent = { ...made, id: `ag-${randomBytes(6).toString('hex')}`, version: 1 };
    this.db.prepare('INSERT INTO agents(id,tenant,created_at,removed_at,body) VALUES(?,?,?,NULL,?)').run(agent.id, agent.tenant, agent.createdAt, JSON.stringify(agent));
    this.keep(agent);
    return agent;
  }

  /** Stores `agent` over the one with its id, and keeps it as a version when it is a new one. */
  save(agent: Agent): void {
    this.db.prepare('UPDATE agents SET body=? WHERE id=?').run(JSON.stringify(agent), agent.id);
    this.keep(agent);
  }

  private keep(agent: Agent): void { this.db.prepare('INSERT INTO agent_versions(agent_id,version,saved_at,body) VALUES(?,?,?,?) ON CONFLICT(agent_id,version) DO UPDATE SET body=excluded.body').run(agent.id, agent.version, agent.updatedAt, JSON.stringify(agent)); }

  /** Takes an agent out of the lists. Its versions stay, so work it did keeps its name. An agent it would go on for asks a person from now on. */
  remove(id: string, at: string): void {
    this.db.prepare('UPDATE agents SET removed_at=? WHERE id=?').run(at, id);
    for (const agent of this.list(this.tenantOf(id))) if (agent.whenStuck === id) this.save({ ...agent, whenStuck: '' });
  }

  private tenantOf(id: string): string { return (this.db.prepare('SELECT tenant FROM agents WHERE id=?').get(id) as { tenant: string } | undefined)?.tenant ?? ''; }
}
