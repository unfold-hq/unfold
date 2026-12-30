interface Line {
  id: string;
  /** In euro cents, so that the lines add up exactly. */
  cents: number;
}

interface Result extends Line {
  tasks: number;
  merged: boolean;
}

/** One made-up month of AI costs, as the suppliers bill it. */
export const BY_SUPPLIER = [
  { id: 'first', cents: 13_120 },
  { id: 'second', cents: 5_840 },
  { id: 'third', cents: 2_500 },
] as const satisfies readonly Line[];

/** The same month, by what it was spent on. */
export const BY_RESULT = [
  { id: 'shop', cents: 11_820, tasks: 38, merged: true },
  { id: 'portal', cents: 6_110, tasks: 21, merged: true },
  { id: 'nothing', cents: 3_530, tasks: 6, merged: false },
] as const satisfies readonly Result[];

export const totalOf = (lines: readonly Line[]): number =>
  lines.reduce((total, { cents }) => total + cents, 0);

export const STATEMENT_TOTAL = totalOf(BY_SUPPLIER);

export const SPENT_ON_NOTHING = totalOf(BY_RESULT.filter(({ merged }) => !merged));

export const TASKS_MERGED = BY_RESULT.filter(({ merged }) => merged).reduce(
  (total, { tasks }) => total + tasks,
  0,
);
