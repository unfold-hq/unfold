/** Where a list that spans several Ploegs goes on: per place, the cursor of that Ploeg, or null where it has no more. */
export type PloegCursor = ReadonlyMap<number, string | null>;

const plain = /^[0-9]{1,20}$/;
const part = /^([0-9]{1,6}):(-|[A-Za-z0-9_-]{1,700})$/;
const kept = (cursor: string): string => plain.test(cursor) ? cursor : `~${Buffer.from(cursor).toString('base64url')}`;
const written = (cursor: string): string => cursor.startsWith('~') ? Buffer.from(cursor.slice(1), 'base64url').toString() : cursor;

/** Reads a cursor; a plain one is the first Ploeg's, as Unfold wrote it before it knew several. Undefined when it is none. */
export function readPloegCursor(cursor: string | undefined): PloegCursor | undefined {
  if (!cursor) return new Map();
  if (!cursor.includes(':')) return new Map([[0, cursor]]);
  const entries: [number, string | null][] = [];
  for (const text of cursor.split(',')) {
    const [, place, held] = part.exec(text.replace(':~', ':')) ?? [];
    if (place === undefined || held === undefined) return undefined;
    entries.push([Number(place), text.endsWith(':-') ? null : written(text.slice(text.indexOf(':') + 1))]);
  }
  return new Map(entries);
}

/** Writes a cursor: plain when only the first Ploeg is in it, and null when no Ploeg has more. */
export function writePloegCursor(cursor: PloegCursor): string | null {
  const entries = [...cursor].sort(([a], [b]) => a - b);
  if (!entries.some(([, held]) => held !== null)) return null;
  if (entries.length === 1 && entries[0]![0] === 0 && !entries[0]![1]!.includes(':')) return entries[0]![1];
  return entries.map(([place, held]) => `${place}:${held === null ? '-' : kept(held)}`).join(',');
}

type Page<Row> = { place: number; rows: Row[]; next: string | null };

/**
 * One page of a newest-first list out of a page of each Ploeg. It stops at the oldest row of the Ploeg that reached
 * back the least, so a later page never holds a row that belongs above one already shown.
 */
export function joinPages<Row extends { id: string }>(pages: Page<Row>[], asked: PloegCursor, at: (row: Row) => string | null): { rows: Row[]; next: string | null } {
  const timed = pages.map(page => {
    let last = Infinity;
    return { ...page, times: page.rows.map(row => { const time = at(row); last = Math.min(last, time === null ? last : Date.parse(time)); return last; }) };
  });
  const horizon = Math.max(-Infinity, ...timed.filter(page => page.next !== null && page.rows.length).map(page => page.times.at(-1)!));
  const next = new Map(asked);
  const rows = timed.flatMap(page => {
    const shown = page.times.findIndex(time => time < horizon);
    const kept = shown < 0 ? page.rows.length : shown;
    if (kept === page.rows.length) next.set(page.place, page.next);
    else next.set(page.place, kept > 0 ? page.rows[kept - 1]!.id : String(BigInt(page.rows[0]!.id) + 1n));
    return page.rows.slice(0, kept).map((row, index) => ({ row, time: page.times[index]! }));
  });
  return { rows: rows.sort((a, b) => b.time - a.time || 0).map(entry => entry.row), next: writePloegCursor(next) };
}
