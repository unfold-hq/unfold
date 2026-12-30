import type { Store } from './store.ts';

type PlaceRow = { place: number; id: string; url: string };

/**
 * The place each Ploeg took when Unfold was first connected to it (system ADR-0074). A place is in every id Unfold
 * gives to that Ploeg's work, so it never changes and never goes to another Ploeg, also not after a disconnection.
 */
export class PloegPlaces {
  private readonly db: Store['db'];
  constructor(db: Store['db']) {
    this.db = db;
    db.exec('CREATE TABLE IF NOT EXISTS ploeg_places (place INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, url TEXT NOT NULL, taken_at TEXT NOT NULL)');
  }

  private rows(): PlaceRow[] { return this.db.prepare('SELECT place, id, url FROM ploeg_places ORDER BY place').all() as PlaceRow[]; }

  /** The id that a Ploeg at this address had, when none of the `connected` ones has it. */
  idAt(url: string, connected: readonly string[]): string | undefined { return this.rows().find(row => row.url === url && !connected.includes(row.id))?.id; }
  /** An id made from a name that no Ploeg ever had. */
  newId(name: string): string {
    const taken = new Set(this.rows().map(row => row.id));
    const base = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32).replace(/^-+|-+$/g, '') || 'ploeg';
    for (let count = 1; ; count++) { const id = count === 1 ? base : `${base}-${count}`; if (!taken.has(id)) return id; }
  }

  /**
   * The place of each of these Ploegs, by id. A new id at the address of a Ploeg that is no longer named is that Ploeg
   * under another name, and keeps its place; any other new one takes the next place.
   */
  of(ploegs: readonly { id: string; url: string }[]): Map<string, number> {
    const rows = this.rows();
    const named = new Set(ploegs.map(ploeg => ploeg.id));
    const places = new Map<string, number>();
    let next = rows.length ? rows.at(-1)!.place + 1 : 0;
    for (const { id, url } of ploegs) {
      const held = rows.find(row => row.id === id) ?? rows.find(row => row.url === url && !named.has(row.id) && ![...places.values()].includes(row.place));
      const place = held?.place ?? next++;
      places.set(id, place);
      if (!held) this.db.prepare('INSERT INTO ploeg_places(place, id, url, taken_at) VALUES(?,?,?,?)').run(place, id, url, new Date().toISOString());
      else if (held.id !== id || held.url !== url) this.db.prepare('UPDATE ploeg_places SET id=?, url=? WHERE place=?').run(id, url, place);
    }
    return places;
  }
}
