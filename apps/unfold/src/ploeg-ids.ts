/**
 * Every Ploeg counts its Work Items, Shifts, Runs and events from 1, so two Ploegs give different work the same id.
 * Unfold therefore adds a Ploeg's place in the order it was first connected to each id, as `place × 10^12` (system
 * ADR-0074). The first Ploeg has place 0 and keeps its ids. The translation happens where a request leaves and an
 * answer arrives, so nothing past {@link PloegClient} knows of it.
 */
const span = 1_000_000_000_000n;

const idFields = new Set(['id', 'workItemId', 'shiftId', 'runId', 'shadowRunId', 'expectedShiftId', 'handedBackShiftId', 'insteadOf', 'versionOf', 'nextBefore', 'nextCursor', 'lastCursor', 'externalId', 'questionId', 'waitingQuestionIds', 'findingId']);
/** A Team or a Role goes by a name, which may be a number. */
const named = new Set(['teams', 'roles', 'team', 'role']);
/** What a program runs as it is, with Ploeg's own ids in it. */
const untouched = new Set(['pod']);
const plainId = /^[1-9][0-9]{0,18}$/;
/** An id, or one inside a question (`q12-1`), a finding (`f12-1`) or the origin of a follow-up (`run-12-1`). */
const heldId = /^(q|f|run-)?([1-9][0-9]{0,18})(-[1-9][0-9]{0,3})?$/;

const moved = (value: string, by: bigint): string => {
  const [, prefix = '', id, suffix = ''] = heldId.exec(value) ?? [];
  if (id === undefined || Boolean(prefix) !== Boolean(suffix)) return value;
  const next = BigInt(id) + by;
  return `${prefix}${next > 0n ? next : 0n}${suffix}`;
};

/** The place of the Ploeg that has the work with this id, or undefined when `id` is no id. */
export const placeOf = (id: string): number | undefined => plainId.test(id) ? Number(BigInt(id) / span) : undefined;
/** The id Ploeg itself uses, for a link or a query to another system that knows only that one. */
export const ownId = (id: string): string => plainId.test(id) ? String(BigInt(id) % span) : id;
/** The smallest cursor of a place: nothing of that Ploeg comes before it. */
export const firstOf = (place: number): bigint => BigInt(place) * span;

const carriesId = (key: string, within: string): boolean => idFields.has(key) && !(key === 'id' && named.has(within));

function shifted(value: unknown, by: bigint, key: string, within: string): unknown {
  if (typeof value === 'string') return carriesId(key, within) && (key !== 'externalId' || value.startsWith('run-')) ? moved(value, by) : value;
  if (Array.isArray(value)) return value.map(entry => shifted(entry, by, key, within));
  if (value === null || typeof value !== 'object' || untouched.has(key)) return value;
  return Object.fromEntries(Object.entries(value).map(([field, held]) => [field, shifted(held, by, field, key)]));
}

/** What a Ploeg at `place` answered, with ids that are unique in Unfold. */
export const inward = (value: unknown, place: number): unknown => shifted(value, firstOf(place), '', '');
/** A request body for the Ploeg at `place`, with that Ploeg's own ids. */
export const outward = (value: unknown, place: number): unknown => shifted(value, -firstOf(place), '', '');

const cursored = new Set(['events', 'runs', 'work-items']);

/** An operator path for the Ploeg at `place`, with that Ploeg's own ids. */
export function outwardPath(path: string, place: number): string {
  const by = -firstOf(place);
  const [route = '', query] = path.split('?', 2) as [string, string?];
  const segments = route.split('/');
  if (segments[0] === 'work-items' || segments[0] === 'runs') for (const index of [1, 3]) if (segments[index] !== undefined && (index === 1 || segments[2] === 'questions')) segments[index] = moved(segments[index], by);
  if (query === undefined) return segments.join('/');
  const asked = new URLSearchParams(query);
  if (cursored.has(route)) for (const key of ['before', 'after']) if (plainId.test(asked.get(key) ?? '')) asked.set(key, key === 'before' ? moved(asked.get(key)!, by).replace(/^0$/, '1') : moved(asked.get(key)!, by));
  return `${segments.join('/')}?${asked}`;
}
