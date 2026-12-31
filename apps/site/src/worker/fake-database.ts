import type { D1Like, D1Statement } from './database.ts';

interface Call {
  sql: string;
  values: unknown[];
}

/** A database for tests that remembers what it was asked. */
export function fakeDb(options: { fail?: boolean } = {}): D1Like & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    prepare(sql: string): D1Statement {
      const call: Call = { sql, values: [] };
      const statement: D1Statement = {
        bind(...values: unknown[]) {
          call.values = values;
          return statement;
        },
        run() {
          calls.push(call);
          return options.fail ? Promise.reject(new Error('D1 down')) : Promise.resolve({});
        },
      };
      return statement;
    },
  };
}
