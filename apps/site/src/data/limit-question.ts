/** The work somebody can tap away on the home page, from the top of the stack down. */
export const ROUTINE = ['bugs', 'tests', 'updates', 'screens', 'docs'] as const;

/** The work that stays, under it. */
export const THINKING = ['architecture', 'design', 'puzzle'] as const;

export type LimitLine = 'full' | 'one' | 'some' | 'all';

/** Which line stands above the stack when somebody has given this much away. */
export function limitLine(given: number): LimitLine {
  if (given <= 0) return 'full';
  if (given >= ROUTINE.length) return 'all';
  return given === 1 ? 'one' : 'some';
}
