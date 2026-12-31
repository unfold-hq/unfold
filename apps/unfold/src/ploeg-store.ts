import type { Store } from './store.ts';
import type { NamedPloeg } from './ploeg-settings.ts';
import { rememberSecret } from './redaction.ts';

type Row = { id: string; name: string; url: string; shared_teams: string };
const tokenKey = (id: string): string => `ploeg-token:${id}`;

/** The Ploegs an administrator connected on the screen. The token of each is sealed in Unfold's own database and never leaves the server. */
export class StoredPloegs {
  private readonly store: Pick<Store, 'db' | 'setSecret' | 'getSecret' | 'deleteSecret'>;
  private readonly tokens = new Map<string, string | undefined>();
  constructor(store: Pick<Store, 'db' | 'setSecret' | 'getSecret' | 'deleteSecret'>) {
    this.store = store;
    store.db.exec('CREATE TABLE IF NOT EXISTS connected_ploegs (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE, shared_teams TEXT NOT NULL, added_at TEXT NOT NULL)');
  }

  all(): NamedPloeg[] {
    return (this.store.db.prepare('SELECT id, name, url, shared_teams FROM connected_ploegs ORDER BY added_at, id').all() as Row[])
      .map(({ id, name, url, shared_teams }) => ({ id, name, url, stored: true, sharedTeams: JSON.parse(shared_teams) as string[] }));
  }

  token(id: string): string | undefined {
    if (!this.tokens.has(id)) this.keep(id, this.store.getSecret<string>(tokenKey(id)));
    return this.tokens.get(id);
  }
  private keep(id: string, token: string | undefined): void { rememberSecret(token); this.tokens.set(id, token); }

  /** Saves a Ploeg; without `token` it keeps the one it has. */
  save({ id, name, url, sharedTeams = [] }: NamedPloeg, token?: string): void {
    this.store.db.prepare('INSERT INTO connected_ploegs(id, name, url, shared_teams, added_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, url=excluded.url, shared_teams=excluded.shared_teams').run(id, name, url, JSON.stringify(sharedTeams), new Date().toISOString());
    if (token === undefined) return;
    this.store.setSecret(tokenKey(id), token);
    this.keep(id, token);
  }
  remove(id: string): void {
    this.store.db.prepare('DELETE FROM connected_ploegs WHERE id=?').run(id);
    this.store.deleteSecret(tokenKey(id));
    this.tokens.delete(id);
  }
}
