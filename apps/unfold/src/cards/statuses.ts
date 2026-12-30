/** A stage of delivery on a board. */
export type Gate = 'development' | 'test' | 'acceptance' | 'done';
/** What a status means for flow: someone works on it, it waits, something stops it, or it is finished. */
export type Kind = 'active' | 'waiting' | 'blocked' | 'done';
/** One board's statuses per gate, as configuration writes them. */
export type Statuses = Partial<Record<Gate, readonly string[]>>;
/** One board's statuses per kind, overriding `defaultKind`. */
export type Kinds = Partial<Record<Kind, readonly string[]>>;
/** The kind of a status that stands in `gate`, which is empty when the status maps to none. */
export type KindOf = (status: string, gate: string) => Kind;

const gates: readonly Gate[] = ['development', 'test', 'acceptance', 'done'];
const kinds: readonly Kind[] = ['active', 'waiting', 'blocked', 'done'];

/** Trims and lowercases a status name, which is how statuses compare. */
export const statusKey = (status: string): string => status.trim().toLowerCase();

function tableOf<T extends string>(groups: readonly T[], listed: Partial<Record<T, readonly string[]>>): Map<string, T> {
  const table = new Map<string, T>();
  for (const group of groups) for (const name of listed[group] ?? []) {
    if (name === '' || name.trim() !== name || name.length > 256) throw new Error(`${group}: status ${JSON.stringify(name)} must be 1 to 256 characters with no surrounding space`);
    const before = table.get(statusKey(name));
    if (before !== undefined) throw new Error(`${group}: status ${JSON.stringify(name)} is ${before === group ? 'listed twice' : `already mapped to ${before}`}`);
    table.set(statusKey(name), group);
  }
  return table;
}

/** Validates one board's gates and answers which gate a status is in, or null for none. Throws when a status is empty, padded or listed twice, or when no status is listed. */
export function gatesOf(statuses: Statuses): (status: string) => Gate | null {
  const table = tableOf(gates, statuses);
  if (!table.size) throw new Error('maps no status to any gate');
  return status => table.get(statusKey(status)) ?? null;
}

const blockedWords = ['blocked', 'on hold', 'on-hold', 'impeded'];
const doneNames = ['done', 'closed', 'complete', 'completed', 'released', 'resolved'];
const waitingWords = ['ready', 'waiting', 'awaiting', 'pending', 'to review', 'to test', 'to do', 'todo', 'backlog', 'queue', 'icebox'];
const waitingNames = ['new', 'open'];
const activeWords = ['in progress', 'doing', 'progress', 'develop', 'review', 'testing', 'in test', 'qa', 'build', 'working'];

/** The kind of a status its board says nothing about, read from its name and its gate. */
export const defaultKind: KindOf = (status, gate) => {
  const name = statusKey(status);
  const says = (words: readonly string[]) => words.some(word => name.includes(word));
  if (says(blockedWords)) return 'blocked';
  if (gate === 'done' || doneNames.includes(name)) return 'done';
  if (says(waitingWords) || waitingNames.includes(name)) return 'waiting';
  if (gate === 'development' || gate === 'test') return 'active';
  return gate === '' && says(activeWords) ? 'active' : 'waiting';
};

/** Validates one board's kinds and answers the kind of a status: what the board says, else `defaultKind`. */
export function kindsOf(listed: Kinds): KindOf {
  const table = tableOf(kinds, listed);
  return (status, gate) => table.get(statusKey(status)) ?? defaultKind(status, gate);
}
