import type { DatabaseSync } from 'node:sqlite';
import type { EstimateChoices, EstimateRules } from './desk.ts';

type Row = { body: string };

/** Unfold's record of how each Tenant estimates and what people decided about the amount of each Refinement. */
export class EstimateStore {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS estimate_rules (tenant TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS refinement_estimates (refinement_id TEXT PRIMARY KEY REFERENCES refinements(id) ON DELETE CASCADE, body TEXT NOT NULL);
    `);
  }

  rules(tenant: string): EstimateRules | undefined {
    const row = this.db.prepare('SELECT body FROM estimate_rules WHERE tenant=?').get(tenant) as Row | undefined;
    return row && JSON.parse(row.body) as EstimateRules;
  }

  saveRules(tenant: string, rules: EstimateRules): void {
    this.db.prepare('INSERT INTO estimate_rules(tenant,body) VALUES(?,?) ON CONFLICT(tenant) DO UPDATE SET body=excluded.body').run(tenant, JSON.stringify(rules));
  }

  removeRules(tenant: string): void { this.db.prepare('DELETE FROM estimate_rules WHERE tenant=?').run(tenant); }

  choices(refinement: string): EstimateChoices | undefined {
    const row = this.db.prepare('SELECT body FROM refinement_estimates WHERE refinement_id=?').get(refinement) as Row | undefined;
    return row && JSON.parse(row.body) as EstimateChoices;
  }

  saveChoices(refinement: string, choices: EstimateChoices): void {
    this.db.prepare('INSERT INTO refinement_estimates(refinement_id,body) VALUES(?,?) ON CONFLICT(refinement_id) DO UPDATE SET body=excluded.body').run(refinement, JSON.stringify(choices));
  }
}
