import pg from 'pg';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';

export class StandbyReads {
  private sessions = new Map<string, pg.Client>();
  recovering = false;
  get ready() { return !this.closed && !this.recovering && this.sessions.size === 2; }
  private closed = false;
  private host: string;
  private settings: pg.ClientConfig;
  constructor(host: string, settings: pg.ClientConfig) {
    this.host = host;
    this.settings = settings;
  }

  private async refresh() {
    for (const [address, session] of this.sessions) {
      const response = await session.query('SELECT pg_is_in_recovery() AS replica').catch(() => undefined);
      if (response?.rows[0].replica || this.recovering) continue;
      this.sessions.delete(address);
      await session.end().catch(() => undefined);
    }
  }

  async warm() {
    while (!this.closed) {
      if (this.sessions.size < 2) await this.add();
      else if (!this.recovering) await this.refresh();
      await wait(this.sessions.size === 2 ? 1000 : 250);
    }
  }

  private async add() {
    const client = new pg.Client({
      ...this.settings, host: this.host, application_name: 'unfold-standby',
      connectionTimeoutMillis: 350, statement_timeout: 550, query_timeout: 650,
      options: this.settings.options + ' -c default_transaction_read_only=on'
    });
    let address = '';
    const retire = () => {
      if (this.sessions.get(address) === client) this.sessions.delete(address);
    };
    client.on('error', retire);
    client.on('end', retire);
    try {
      await client.connect();
      const result = await client.query("SELECT COALESCE(inet_server_addr()::text, 'socket:' || current_setting('port')) AS address WHERE (pg_is_in_recovery() OR $1) AND current_setting('synchronous_commit')='remote_apply' AND current_setting('transaction_read_only')='on'", [this.recovering]);
      address = result.rows[0]?.address;
      if (address && !this.closed && this.sessions.size < 2 && !this.sessions.has(address)) {
        this.sessions.set(address, client);
        return;
      }
    } catch { retire(); }
    await client.end().catch(() => undefined);
  }

  async read(text: string, values: unknown[], deadline: number) {
    while (this.recovering && !this.closed && Date.now() < deadline) {
      if (this.sessions.size < 2) await Promise.all([this.add(), this.add()]);
      if (!this.recovering || this.closed || Date.now() >= deadline) return;
      if (this.sessions.size === 2) {
        const pair = [...this.sessions];
        try {
          const [a, b] = await Promise.all(pair.map(([, session]) => session.query(text, values)));
          return a && b && isDeepStrictEqual(a.rows, b.rows) ? a : undefined;
        } catch {
          if (pair.every(([address, session]) => this.sessions.get(address) === session)) return;
        }
      }
      await wait(40);
    }
  }

  close() {
    this.closed = true;
    for (const session of this.sessions.values()) void session.end().catch(() => undefined);
    this.sessions.clear();
  }
}
