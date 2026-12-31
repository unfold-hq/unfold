import type { SQLInputValue, SQLOutputValue, StatementResultingChanges } from 'node:sqlite';

export type Parameter = SQLInputValue | Record<string, SQLInputValue>;
export type Row = Record<string, SQLOutputValue>;
export interface Database {
  acquire?(key: string): (() => void) | undefined;
  onLeadership?(start: () => void): void;
  healthy?(): boolean;
  readable?(): boolean;
  replicationReady?(): boolean;
  waitForWriter?(): Promise<boolean>;
  readonly isTransaction: boolean;
  location(): string | null;
  close(): void;
  exec(sql: string): void;
  prepare(sql: string): {
    all(...args: Parameter[]): Row[];
    get(...args: Parameter[]): Row | undefined;
    iterate(...args: Parameter[]): Iterable<Row>;
    run(...args: Parameter[]): StatementResultingChanges;
  };
}

export function onLeadership(database: Database, start: () => void) {
  if (database.onLeadership) database.onLeadership(start);
  else start();
}
