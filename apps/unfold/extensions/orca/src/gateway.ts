import type { OrcaHost } from './host.ts';
import { spaceKey } from './spaces.ts';

const reserved = new Set(['accept', 'authorization', 'connection', 'content-length', 'content-type', 'cookie', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'forwarded', 'set-cookie', 'user-agent']);
type Change = { name?: string; value?: string };

function checked(name: string, value: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name) || reserved.has(name.toLowerCase()) || /^(proxy-|sec-|x-unfold-|x-forwarded-|x-http-method)/i.test(name)) throw new Error('Use a gateway header name that the app does not set itself.');
  if (!/^[\x20-\x7e]{1,8192}$/.test(value) || !value.trim()) throw new Error('Enter a non-empty gateway value on one line.');
}

export class Gateway {
  #host: OrcaHost;
  #stored = new Map<string, Map<string, string>>();

  constructor(host: OrcaHost) { this.#host = host; }

  async #read(server: string): Promise<Map<string, string>> {
    const cached = this.#stored.get(server);
    if (cached) return cached;
    const entries = new Map<string, string>();
    if (server.startsWith('https://')) {
      if ((await this.#host.host.call('secrets.protection')).status !== 'os-keyring') return entries;
      const raw = await this.#host.secrets.get('gateway.' + spaceKey(server));
      if (raw) {
        try {
          const saved: [string, string][] = JSON.parse(raw);
          for (const [name, value] of saved) {
            checked(name, value);
            entries.set(name, value);
          }
        } catch { throw new Error('Could not read the access gateway headers.'); }
      }
    }
    const current = this.#stored.get(server) ?? entries;
    this.#stored.set(server, current);
    return current;
  }

  async change(server: string, { name, value }: Change): Promise<string[]> {
    if (!server.startsWith('https://')) throw new Error('Access gateway headers require HTTPS.');
    if ((await this.#host.host.call('secrets.protection')).status !== 'os-keyring') throw new Error('Unlock the system keychain to store access gateway headers.');
    const entries = new Map(await this.#read(server));
    if (name !== undefined) {
      checked(name, value ?? 'remove');
      for (const key of entries.keys()) if (key.toLowerCase() === name.toLowerCase()) entries.delete(key);
      if (value !== undefined) entries.set(name, value.trim());
      if (entries.size > 16) throw new Error('Store at most 16 gateway headers per server.');
      if (entries.size) await this.#host.secrets.set('gateway.' + spaceKey(server), JSON.stringify([...entries]));
      else await this.forget(server);
      this.#stored.set(server, entries);
    }
    return [...entries.keys()];
  }

  async forget(server: string): Promise<void> {
    if (server.startsWith('https://')) await this.#host.secrets.delete('gateway.' + spaceKey(server));
    this.#stored.delete(server);
  }

  forServer(server: string, send: typeof fetch): typeof fetch {
    return async (input, init) => {
      if (new URL(String(input)).origin !== server) throw new Error('Unexpected Unfold server.');
      const entries = await this.#read(server);
      if (!entries.size) return send(input, init);
      const headers = new Headers(init?.headers);
      for (const [name, value] of entries) {
        if (headers.has(name)) throw new Error('A gateway header conflicts with an Unfold header.');
        headers.set(name, value);
      }
      return send(input, { ...init, headers, redirect: 'manual' });
    };
  }
}
