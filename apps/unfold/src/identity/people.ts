import type { Store, StoredUser } from '../store.ts';
import type { SessionStatus, User, UserRole } from '../types.ts';
import type { AccountAdministration, AccountRefusal } from './administration.ts';
import { AccountError, newPassword } from './administration.ts';
import { hashPassword } from '../auth.ts';
import type { IdentityAccounts } from './accounts.ts';
import { isRemoved, personalDataCopy, removePerson } from './personal-data.ts';

/** One account as an administrator reads it: whether it is on, where it is signed in, and which channels carry notices to it. */
export type Person = {
  id: string;
  name: string;
  role: UserRole;
  signIn: 'password' | 'single sign-on';
  you: boolean;
  /** The live sign-ins, and when the browser sign-in that lasts longest ends. */
  signedIn: { browsers: number; editors: number; until: string | null };
  notices: string[];
  /** Since when the account is off, and who decides whether it turns on again; null while it is on. */
  off: { at: string; by: 'administrator' | 'identity provider' } | null;
  /** Whether the person was removed from what Unfold keeps, so the account carries a name that says nothing about them. */
  removed: boolean;
};

/** What removing a person answers: the account under its new name, how many records went or changed, and until when the audit trail still names them. */
export type PersonRemoved = { person: Person; deleted: number; renamed: number; auditUntil: string | null };

/** The copy of what Unfold keeps about a person, as a file in parts. */
export type PersonCopy = { filename: string; parts: Iterable<string> };

/** What the People page shows. */
export type PeopleView = {
  people: Person[];
  /** How the installation learns that somebody left: the identity provider says so, somebody turns the account off here as well, or accounts exist only here. */
  leaving: 'provider' | 'by_hand' | 'here';
  /** How long a browser sign-in lasts. */
  sessionHours: number;
  /** How many administrators hear when the platform stops, or null where notices cannot tell. */
  alerted: number | null;
  /** How many days the audit trail keeps a record, and so names a person who was removed. */
  auditDays: number;
};

/** What the People page needs from the application. */
export type PeopleOptions = {
  store: Store;
  accounts: IdentityAccounts;
  administration: AccountAdministration;
  /** Whether Tenant checks are enforced (`tenancy.enforce`): an administrator then sees only people whose every Tenant they administer. */
  enforced: boolean;
  singleSignOn: boolean;
  sessionHours: number;
  /** Whether the identity provider reports people who leave, with SCIM or Shared Signals, to the Tenants `user` administers. */
  providerReports(user: User): Promise<boolean>;
  /** The channels that carry notices to a person now, by the name people know them by. */
  noticesTo(userId: string): Promise<string[]>;
  /** How many administrators a notice about the platform reaches now, or undefined where there are none to send. */
  alerted(user: User): Promise<number | undefined>;
  /** Forgets the accounts a person linked at a forge or tracker and revokes their tokens there. */
  unlink(userId: string): Promise<void>;
  /** Configured secret values, which no copy may hold. */
  secrets: readonly string[];
  /** How many days the audit trail keeps a record. */
  auditDays: number;
  now?: () => Date;
};

/** A People request that cannot be done, with the HTTP status and code the API answers. */
export class PeopleError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

const fail = (status: number, code: string, message: string): never => { throw new PeopleError(status, code, message); };

const personPath = /^\/api\/admin\/people\/([^/]{1,200})\/(access|data)$/;

/** The account a People request names and whether it is about its access or about what Unfold keeps, or undefined for any other path. */
export function personTarget(path: string): { id: string; about: 'access' | 'data' } | undefined {
  const [, named, about] = personPath.exec(path) ?? [];
  if (named === undefined) return undefined;
  try { return { id: decodeURIComponent(named), about: about as 'access' | 'data' }; } catch { return undefined; }
}

const atWork: ReadonlySet<SessionStatus> = new Set(['queued', 'running', 'waiting_input', 'exporting', 'paused']);

/** Whether `path` is one of the People routes. */
export function isPeopleRoute(path: string): boolean { return path === '/api/admin/people' || path.startsWith('/api/admin/people/'); }

const refusals: Record<AccountRefusal, (name: string) => string> = {
  unknown: () => 'Unfold has no such account.',
  already_on: name => `${name} is already on.`,
  provider_decides: name => `The identity provider turned ${name} off. Turn the person on there, and the account here follows.`,
  last_administrator: name => `${name} is the only administrator whose account is on. Give somebody else the administrator role first.`,
  single_sign_on: name => `${name} signs in with single sign-on.`,
};

/**
 * The people of an installation as an administrator manages them on the People page: who can get in, where they are
 * signed in, who gets notices, and turning an account off when somebody leaves.
 */
export class People {
  private readonly options: PeopleOptions;
  constructor(options: PeopleOptions) { this.options = options; }

  private manages(user: User, person: StoredUser): boolean {
    if (!this.options.enforced || person.id === user.id) return true;
    const administered = new Set((user.memberships ?? []).flatMap(held => held.kind === 'tenant' && held.role === 'admin' ? [held.tenant] : []));
    const held = person.memberships ?? [];
    return held.length > 0 && held.every(membership => administered.has(membership.tenant));
  }

  private async person(user: User, stored: StoredUser): Promise<Person> {
    const { store, accounts, noticesTo } = this.options;
    const off = accounts.disabled(stored.id);
    const logins = store.loginExpiries(stored.id);
    return {
      id: stored.id, name: stored.name, role: stored.role, signIn: stored.passwordHash === '' ? 'single sign-on' : 'password', you: stored.id === user.id,
      signedIn: { browsers: logins.length, editors: store.editorCredentials(stored.id).length, until: logins[0] ?? null },
      notices: await noticesTo(stored.id),
      off: off ? { at: off.at, by: off.by === 'administrator' ? 'administrator' : 'identity provider' } : null,
      removed: isRemoved(stored),
    };
  }

  /** The answer to `GET /api/admin/people`. */
  async overview(user: User): Promise<PeopleView> {
    const { store, singleSignOn, sessionHours, providerReports, alerted, auditDays } = this.options;
    const people = await Promise.all(store.listUsers().filter(person => this.manages(user, person)).map(person => this.person(user, person)));
    const leaving = !singleSignOn ? 'here' : await providerReports(user) ? 'provider' : 'by_hand';
    return { people, leaving, sessionHours, alerted: await alerted(user) ?? null, auditDays };
  }

  private managed(user: User, id: string): StoredUser {
    const stored = this.options.store.getUser(id);
    return stored && this.manages(user, stored) ? stored : fail(404, 'person_not_found', refusals.unknown(id));
  }

  /** Turns an account off, which ends every sign-in and notice it has, or on again. */
  async setAccess(user: User, id: string, on: boolean): Promise<Person> {
    const { administration } = this.options;
    const stored = this.managed(user, id);
    if (stored.id === user.id) return fail(409, 'own_account', 'You cannot turn your own account off or on. Ask another administrator.');
    try { if (on) administration.turnOn(stored.name); else administration.turnOff(stored.name); }
    catch (error) {
      if (error instanceof AccountError) return fail(409, error.refusal, refusals[error.refusal](stored.name));
      throw error;
    }
    return this.person(user, stored);
  }

  /** The copy of everything Unfold keeps that names a person, for when they ask for it. */
  copy(user: User, id: string): PersonCopy {
    const stored = this.managed(user, id);
    const now = this.options.now?.() ?? new Date();
    return { filename: `unfold-person-${now.toISOString().slice(0, 10)}.json`, parts: personalDataCopy(this.options.store, stored, { secrets: this.options.secrets, now }) };
  }

  /** Removes a person who left from what Unfold keeps. What agents made for them stays, under a name that says nothing about them. */
  async remove(user: User, id: string): Promise<PersonRemoved> {
    const { store, accounts, unlink, auditDays } = this.options;
    const stored = this.managed(user, id);
    if (!accounts.disabled(id)) return fail(409, 'person_still_on', `The account of ${stored.name} is on. Turn it off first.`);
    if (accounts.usersOf(id).some(listed => listed.active)) return fail(409, 'provider_lists_person', `The identity provider still lists ${stored.name}, and would send the name again. Remove the person there first.`);
    if (store.listSessions().some(session => session.ownerId === id && atWork.has(session.status))) return fail(409, 'person_has_work', `An agent still works in a session of ${stored.name}. Stop it or let it finish first.`);
    await unlink(id);
    const { deleted, renamed, audit } = removePerson(store, stored);
    if (stored.passwordHash !== '') store.setPasswordHash(id, hashPassword(newPassword()));
    return { person: await this.person(user, store.getUser(id)!), deleted, renamed, auditUntil: audit.newest ? new Date(Date.parse(audit.newest) + auditDays * 86_400_000).toISOString() : null };
  }
}

/** What a People route needs from the request. */
export type PeopleRequest = { method: string; path: string; user: User; scope: string | undefined; body: () => Promise<Record<string, unknown>> };

/**
 * Serves the People routes under `/api/admin/people`. Answers the status and JSON body, or the copy to send as a file, or throws a {@link PeopleError}.
 * Every route takes a browser sign-in of an administrator: an editor or MCP credential cannot turn a person off.
 */
export async function peopleRoute(people: People, { method, path, user, scope, body }: PeopleRequest): Promise<{ status: number; body: unknown } | { copy: PersonCopy }> {
  if (user.role !== 'admin') fail(403, 'forbidden', 'Only administrators manage people.');
  if (scope !== 'browser') fail(403, 'browser_only', 'Manage people from the workbench in your browser.');
  if (path === '/api/admin/people') {
    if (method === 'GET') return { status: 200, body: await people.overview(user) };
    fail(405, 'method', 'Read the people of this Unfold with GET.');
  }
  const target = personTarget(path);
  if (target === undefined) return fail(404, 'not_found', 'The API has no such address. The API reference at /api/openapi.yaml lists the addresses it has.');
  const { id, about } = target;
  if (about === 'data') {
    if (method === 'GET') return { copy: people.copy(user, id) };
    if (method === 'DELETE') return { status: 200, body: await people.remove(user, id) };
    return fail(405, 'method', 'Read what Unfold keeps about a person with GET, or remove them with DELETE.');
  }
  if (method !== 'PUT') fail(405, 'method', 'Turn an account on or off with PUT.');
  const input = await body();
  if (typeof input.on !== 'boolean' || Object.keys(input).length !== 1) return fail(400, 'person_access', 'Send { "on": true } to turn the account on, or { "on": false } to turn it off.');
  return { status: 200, body: { person: await people.setAccess(user, id, input.on) } };
}
