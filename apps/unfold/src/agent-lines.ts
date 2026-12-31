import type { DatabaseSync } from 'node:sqlite';
import { TaskError } from './task-providers/shared.ts';

/** Other agents for the tickets that carry `label`, by Role. A step that is not named keeps who stands there. */
export type LabelLine = { label: string; agents: Record<string, string> };
/** The lines of a Team's work in one project, or in every project of the Tenant when `project` is ''. The first one that fits a ticket decides. */
export type LabelLines = { project: string; team: string; lines: LabelLine[] };

/** The most lines one place has. Ploeg takes no more for one List (Ploeg ADR-0223). */
export const mostLines = 20;
const longestLabel = 200;

const table = `
  CREATE TABLE IF NOT EXISTS agent_label_lines (tenant TEXT NOT NULL, project TEXT NOT NULL, team TEXT NOT NULL, lines TEXT NOT NULL, changed_at TEXT NOT NULL, changed_by TEXT NOT NULL, PRIMARY KEY (tenant, project, team));
`;

/** Whether two labels are one to a reader, as Ploeg compares them. */
export const sameLabel = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase();

/** Which agents do the tickets with a label, for every Tenant in the workbench database. */
export class LineStore {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) { this.db = db; db.exec(table); }

  /** Every line of `tenant`, by project and Team. */
  list(tenant: string): LabelLines[] { return this.db.prepare('SELECT project, team, lines FROM agent_label_lines WHERE tenant=? ORDER BY project, team').all(tenant).map(row => ({ project: String(row.project), team: String(row.team), lines: JSON.parse(String(row.lines)) as LabelLine[] })); }

  /** Replaces the lines of one place, or takes them away when there are none. */
  save(tenant: string, { project, team, lines }: LabelLines, by: string, at: string): void {
    if (lines.length) this.db.prepare('INSERT INTO agent_label_lines(tenant,project,team,lines,changed_at,changed_by) VALUES(?,?,?,?,?,?) ON CONFLICT(tenant,project,team) DO UPDATE SET lines=excluded.lines, changed_at=excluded.changed_at, changed_by=excluded.changed_by').run(tenant, project, team, JSON.stringify(lines), at, by);
    else this.db.prepare('DELETE FROM agent_label_lines WHERE tenant=? AND project=? AND team=?').run(tenant, project, team);
  }

  /** Takes an agent off every line. A line that names nobody any more goes with it. */
  forgetAgent(agent: string): void {
    for (const { tenant, project, team, lines, changed_at: at, changed_by: by } of this.db.prepare('SELECT * FROM agent_label_lines WHERE lines LIKE ?').all(`%"${agent}"%`)) {
      const kept = (JSON.parse(String(lines)) as LabelLine[]).map(line => ({ ...line, agents: Object.fromEntries(Object.entries(line.agents).filter(([, id]) => id !== agent)) })).filter(line => Object.keys(line.agents).length);
      this.save(String(tenant), { project: String(project), team: String(team), lines: kept }, String(by), String(at));
    }
  }
}

/** The lines for a Team's work in one project: its own first, then those of every project for the labels it has no line for. */
export function linesFor(all: LabelLines[], project: string, team: string): LabelLine[] {
  const at = (scope: string) => all.find(entry => entry.project === scope && entry.team === team)?.lines ?? [];
  const own = project ? at(project) : [];
  return [...own, ...at('').filter(line => !own.some(({ label }) => sameLabel(label, line.label)))];
}

const invalid = (message: string): never => { throw new TaskError(400, 'line_invalid', message); };

function readLabel(value: unknown): string {
  const label = typeof value === 'string' ? value.trim() : '';
  if (!label) return invalid('Name the label this line is for.');
  if (label.length > longestLabel || /[\u0000-\u001f\u007f]/.test(label)) return invalid(`A label is one line of at most ${longestLabel} characters.`);
  return label.startsWith('repo/') ? invalid('A label that starts with repo/ chooses the repository. Use another label to choose agents.') : label;
}

/** Reads the lines a person sent: each label once, and somebody on at least one step. */
export function readLines(value: unknown): LabelLine[] {
  if (!Array.isArray(value)) return invalid('Send the lines as a list.');
  if (value.length > mostLines) return invalid(`A Team has at most ${mostLines} lines here.`);
  const lines = value.map(entry => {
    const { label, agents } = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const chosen = Object.entries(agents && typeof agents === 'object' ? agents : {}).filter((pair): pair is [string, string] => typeof pair[1] === 'string' && pair[1] !== '');
    const line = { label: readLabel(label), agents: Object.fromEntries(chosen) };
    return chosen.length ? line : invalid(`Choose an agent for at least one step of the line for ${line.label}, or remove the line.`);
  });
  const twice = lines.find((line, index) => lines.some((other, at) => at < index && sameLabel(other.label, line.label)));
  return twice ? invalid(`There is a line for ${twice.label} already.`) : lines;
}
