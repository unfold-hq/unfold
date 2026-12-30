/** The subset of Cloudflare's D1 binding the Worker uses. */
export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  run(): Promise<unknown>;
}

export interface D1Like {
  prepare(sql: string): D1Statement;
}

const tables = new Map<string, Promise<unknown>>();

/** Runs a `CREATE TABLE IF NOT EXISTS` once per isolate; a failed attempt is retried on the next request. */
export function ensureTable(db: D1Like, createTable: string): Promise<unknown> {
  const known = tables.get(createTable);
  if (known) return known;
  const created = db
    .prepare(createTable)
    .run()
    .catch((error: unknown) => {
      tables.delete(createTable);
      throw error;
    });
  tables.set(createTable, created);
  return created;
}

/** Forgets which tables exist, so tests start from a fresh isolate. */
export function resetTableCache(): void {
  tables.clear();
}

/** The moment that lies a number of months back. */
export function monthsBefore(now: Date, months: number): Date {
  const moment = new Date(now);
  moment.setUTCMonth(moment.getUTCMonth() - months);
  return moment;
}
