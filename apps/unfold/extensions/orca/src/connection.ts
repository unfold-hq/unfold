import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { Unfold, UnfoldError } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import type { ConnectionView } from './contract.ts';
import type { Gateway } from './gateway.ts';
import type { OrcaHost } from './host.ts';

type Json = Record<string, any>;
/** What this computer keeps to act for a person at one Unfold: an editor credential, the cookie of a password sign-in, or neither where Unfold asks for no sign-in. */
export type Credential = { server: string; user: string; demo: boolean; token?: string; cookie?: string; expiresAt?: string; familyExpiresAt?: string };
/** Where the credential is kept. */
export type Vault = { read(): Promise<string | null>; write(value: string): Promise<void>; forget(): Promise<void> };

const rotateWithinMs = 23 * 24 * 3600_000;
const sessionCookie = /^(?:__Host-)?unfold=[A-Za-z0-9_-]{32,200}$/;

/** The origin of an Unfold a person typed. Only HTTPS, or plain HTTP to this computer, so a credential never crosses a network unprotected. */
export function serverAddress(value: string): string {
  const typed = value.trim();
  const address = /^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`;
  if (!typed || !URL.canParse(address)) throw new Error('Enter the address of your Unfold, such as https://unfold.example.com.');
  const url = new URL(address);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('Use an https address. Plain http works only for this computer.');
  if (url.username || url.password) throw new Error('Leave the name and password out of the address. Unfold asks you to sign in.');
  return url.origin;
}

/** Orca's encrypted secrets, or a file only the person can read where this computer has no key store. */
export async function vaultOf(orca: Pick<OrcaHost, 'host' | 'secrets'>, file = credentialFile(), secretKey = 'credential'): Promise<Vault> {
  const protection = await orca.host.call('secrets.protection').then(answer => answer.status, () => 'unavailable');
  return protection === 'unavailable' ? fileVault(file) : { read: () => orca.secrets.get(secretKey), write: value => orca.secrets.set(secretKey, value), forget: () => orca.secrets.delete(secretKey) };
}

/** The file a computer without a key store keeps the credential in. */
export function credentialFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config'), 'unfold', 'orca.json');
}

function fileVault(file: string): Vault {
  return {
    read: () => readFile(file, 'utf8').catch(() => null),
    async write(value) {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(temporary, value, { mode: 0o600 });
      await chmod(temporary, 0o600);
      await rename(temporary, file);
    },
    forget: () => rm(file, { force: true }),
  };
}

/** The Unfold this person's Claude Code already reports to, to fill in the address with. */
export async function serverOfClaudeCode(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const settings = await readFile(join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude'), 'settings.json'), 'utf8').then(text => JSON.parse(text) as Json, () => ({}) as Json);
  try { return serverAddress(String(env.UNFOLD_URL || settings?.env?.UNFOLD_URL || '')); } catch { return ''; }
}

function parsed(stored: string | null): Credential | null {
  try {
    const value = JSON.parse(stored ?? '') as Credential;
    return typeof value?.server === 'string' && serverAddress(value.server) === value.server ? value : null;
  } catch { return null; }
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

export type ConnectionOptions = { vault: Vault; changed(): void; fetch?: typeof fetch; host?: string; wait?(ms: number): Promise<void> };

/** This computer's sign-in to Unfold: it starts, follows, keeps, renews and ends it. */
export class Connection {
  view: ConnectionView = { phase: 'signed-out', server: '', error: '' };
  #options: Required<ConnectionOptions>;
  #gateway: Gateway | undefined;
  #credential: Credential | null = null;
  #attempt = 0;

  constructor(options: ConnectionOptions, gateway?: Gateway) {
    this.#gateway = gateway;
    this.#options = { fetch, host: hostname().split('.')[0], wait: ms => new Promise(resolve => setTimeout(resolve, ms)), ...options };
  }

  /** Unfold as the person who signed in, or null. */
  get unfold(): Unfold | null { return this.#credential ? this.#client(this.#credential) : null; }

  /** Picks up the sign-in this computer kept, or shows the sign-in form for `server`. */
  async restore(server: string): Promise<void> {
    const kept = parsed(await this.#options.vault.read());
    if (!kept) return this.#show({ phase: 'signed-out', server, error: '' });
    this.#credential = kept;
    this.#show({ phase: 'ready', server: kept.server, user: kept.user, demo: kept.demo });
  }

  /** Finds out how `typed` wants a person to sign in, and starts that. */
  async connect(typed: string): Promise<void> {
    const attempt = ++this.#attempt;
    let server = typed.trim();
    try {
      server = serverAddress(typed);
      this.#show({ phase: 'connecting', server });
      const visitor = this.#client({ server });
      const open = await visitor.get('/api/bootstrap').catch((error: unknown) => { if (error instanceof UnfoldError && error.status === 401) return null; throw error; });
      if (attempt !== this.#attempt) return;
      if (open?.user) return await this.#accept({ server, user: String(open.user.name ?? ''), demo: open.mode === 'demo' });
      const methods = await visitor.get('/api/auth/methods');
      if (methods.oidc) return await this.#approve(server, attempt);
      if (attempt !== this.#attempt) return;
      if (methods.local) return this.#show({ phase: 'password', server, error: '' });
      throw new Error(`${server} offers no way to sign in from this app.`);
    } catch (error) {
      if (attempt === this.#attempt) this.#show({ phase: 'signed-out', server, error: messageOf(error) });
    }
  }

  /** Signs in with a name and password, at an Unfold without single sign-on. */
  async signInWithPassword(name: string, password: string): Promise<void> {
    const { server, phase } = this.view;
    if (phase !== 'password') return;
    const attempt = ++this.#attempt;
    try {
      const response = await this.#send(server)(`${server}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-unfold-request': '1', 'x-unfold-client': 'orca' }, body: JSON.stringify({ name, password }), redirect: 'manual', signal: AbortSignal.timeout(20_000) });
      const answer = await response.json().catch(() => ({})) as Json;
      const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).find(value => sessionCookie.test(value));
      if (!response.ok || !cookie) throw new Error(answer.error?.message ?? `Unfold answered ${response.status}.`);
      if (attempt === this.#attempt) await this.#accept({ server, user: String(answer.user?.name ?? name), demo: false, cookie });
    } catch (error) {
      if (attempt === this.#attempt) this.#show({ phase: 'password', server, error: messageOf(error) });
    }
  }

  /** Stops waiting for a sign-in. */
  cancel(): void {
    if (this.view.phase === 'ready') return;
    this.#attempt++;
    this.#show({ phase: 'signed-out', server: this.view.server, error: '' });
  }

  /** Ends the sign-in, at Unfold too. */
  async signOut(error = ''): Promise<void> {
    const { server } = this.view;
    const leaving = this.#credential && (this.#credential.token || this.#credential.cookie) && !error ? this.unfold : null;
    this.#attempt++;
    this.#credential = null;
    await this.#options.vault.forget();
    this.#show({ phase: 'signed-out', server, error });
    await leaving?.post('/api/logout').catch(() => undefined);
  }

  /** Extends the credential once a week, so a person who keeps using Orca does not have to sign in again each month. */
  async renew(now = Date.now()): Promise<void> {
    const current = this.#credential;
    const expires = Date.parse(current?.expiresAt ?? '');
    const family = Date.parse(current?.familyExpiresAt ?? '');
    if (!current?.token || !Number.isFinite(expires) || expires - now > rotateWithinMs || (Number.isFinite(family) && expires >= family)) return;
    const answer = await this.#client(current).post('/api/auth/editor/rotate');
    if (this.#credential === current && typeof answer.token === 'string') await this.#keep({ ...current, ...lifetime(answer), token: answer.token });
  }

  async #approve(server: string, attempt: number): Promise<void> {
    const visitor = this.#client({ server });
    const ticket = await visitor.post('/api/auth/editor', { client: 'orca', host: this.#options.host });
    if (attempt !== this.#attempt) return;
    this.#show({ phase: 'approving', server, url: String(ticket.url), userCode: String(ticket.userCode) });
    void this.#followApproval(visitor, ticket, attempt).catch((error: unknown) => {
      if (attempt === this.#attempt) this.#show({ phase: 'signed-out', server, error: messageOf(error) });
    });
  }

  async #followApproval(visitor: Unfold, ticket: Json, attempt: number): Promise<void> {
    let interval = Math.max(Number(ticket.interval) || 2, 1);
    for (let waited = 0; waited < Number(ticket.expiresIn); waited += interval) {
      await this.#options.wait(interval * 1000);
      if (attempt !== this.#attempt) return;
      const answer: Json = await visitor.post(`/api/auth/editor/${encodeURIComponent(ticket.code)}`, { secret: ticket.secret }).catch((error: unknown) => {
        if (!(error instanceof UnfoldError) || ![0, 429, 502, 503, 504].includes(error.status)) throw error;
        interval += 1;
        return {};
      });
      if (attempt !== this.#attempt) return;
      if (typeof answer.token === 'string') return this.#accept({ server: visitor.base, user: String(answer.user?.name ?? ''), demo: false, token: answer.token, ...lifetime(answer) });
    }
    throw new Error('Nobody approved the sign-in in time. Start it again.');
  }

  async #accept(credential: Credential): Promise<void> {
    await this.#keep(credential);
    this.#show({ phase: 'ready', server: credential.server, user: credential.user, demo: credential.demo });
  }

  async #keep(credential: Credential): Promise<void> {
    this.#credential = credential;
    await this.#options.vault.write(JSON.stringify(credential));
  }

  #send(server: string): typeof fetch {
    return this.#gateway?.forServer(server, this.#options.fetch) ?? this.#options.fetch;
  }

  #client({ server, token, cookie }: Pick<Credential, 'server' | 'token' | 'cookie'>): Unfold {
    return new Unfold({ url: server, token, cookie, client: 'orca', fetch: this.#send(server) });
  }

  #show(view: ConnectionView): void {
    this.view = view;
    this.#options.changed();
  }
}

function lifetime(answer: Json): Pick<Credential, 'expiresAt' | 'familyExpiresAt'> {
  return { expiresAt: String(answer.expiresAt ?? ''), ...(answer.familyExpiresAt ? { familyExpiresAt: String(answer.familyExpiresAt) } : {}) };
}
