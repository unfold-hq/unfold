import { randomBytes } from 'node:crypto';
import { hashPassword } from '../auth.ts';
import type { AuditTrail } from '../audit/service.ts';
import type { Store, StoredUser } from '../store.ts';
import type { UserRole } from '../types.ts';
import { identityAccounts, type IdentityAccounts } from './accounts.ts';
import { Revocation } from './revocation.ts';

const turnedOffHere = 'administrator';

/** One account as an administrator lists it: `off` says since when and by whom, and is absent while the account is on. */
export type AccountSummary = { name: string; role: UserRole; signIn: 'password' | 'single sign-on'; off?: { at: string; by: string } };

/** Why an account cannot change as asked: it does not exist, is on already, was turned off by the identity provider, is the last administrator's, or has no password of its own. */
export type AccountRefusal = 'unknown' | 'already_on' | 'provider_decides' | 'last_administrator' | 'single_sign_on';

/** A change to an account that was refused, with the reason a caller can act on. */
export class AccountError extends Error {
  readonly refusal: AccountRefusal;
  constructor(refusal: AccountRefusal, message: string) { super(message); this.refusal = refusal; }
}

/** Where a change to an account is recorded, and what ends the person's sign-ins. */
export type AccountAdministrationOptions = {
  /** The trail each change is written to. The server leaves it out, because its audit tap records the request. */
  trail?: Pick<AuditTrail, 'record'>;
  /** The running server's revocation, which also ends what it holds in memory. */
  revocation?: Revocation;
};

/**
 * What an administrator does to other people's accounts: on the People page, or from the command line next to the server
 * or in place of it. Every change reaches the running server at the person's next request, because it reads accounts and
 * sign-ins from the same database. An installation always keeps one administrator whose account is on.
 */
export class AccountAdministration {
  private readonly store: Store;
  private readonly trail: Pick<AuditTrail, 'record'> | undefined;
  private readonly accounts: IdentityAccounts;
  private readonly revocation: Revocation;

  constructor(store: Store, { trail, revocation }: AccountAdministrationOptions = {}) {
    this.store = store;
    this.trail = trail;
    this.accounts = identityAccounts(store.db);
    this.revocation = revocation ?? new Revocation(store, { forgetPerson: () => 0 });
  }

  list(): AccountSummary[] {
    return this.store.listUsers().map(user => {
      const off = this.accounts.disabled(user.id);
      return { name: user.name, role: user.role, signIn: user.passwordHash === '' ? 'single sign-on' : 'password', ...(off ? { off: { at: off.at, by: off.by } } : {}) };
    });
  }

  /** Turns the account off and ends every browser and editor sign-in it has. */
  turnOff(name: string): void {
    const user = this.named(name);
    this.keepAnAdministrator(user);
    this.store.transaction(() => {
      this.accounts.disable(user.id, turnedOffHere, 'Turned off by an administrator');
      this.revocation.person(user.id);
    });
    this.record('disable', user);
  }

  /** Turns an account back on that {@link AccountAdministration.turnOff} turned off. */
  turnOn(name: string): void {
    const user = this.named(name);
    const off = this.accounts.disabled(user.id);
    if (!off) throw new AccountError('already_on', `${user.name} is already on.`);
    if (!this.accounts.enable(user.id, turnedOffHere)) throw new AccountError('provider_decides', `The identity provider turned ${user.name} off, so only the identity provider can turn the account on again.`);
    this.record('enable', user);
  }

  /** Gives a password account another role, from the person's next request on. */
  setRole(name: string, role: UserRole): void {
    const user = this.withPassword(name, 'its role comes from the identity provider');
    if (role !== 'admin') this.keepAnAdministrator(user);
    this.store.upsertUser({ ...user, role });
  }

  /** Replaces the password, ends every sign-in made with the old one, and returns the new password. */
  resetPassword(name: string, password = newPassword()): string {
    const user = this.withPassword(name, 'it has no password');
    this.store.transaction(() => {
      this.store.setPasswordHash(user.id, hashPassword(password));
      this.revocation.person(user.id);
    });
    this.record('password_reset', user);
    return password;
  }

  private named(name: string): StoredUser {
    const user = this.store.getUserByName(name);
    if (!user) throw new AccountError('unknown', `No account is named ${name}. List them with user:list.`);
    return user;
  }

  private withPassword(name: string, why: string): StoredUser {
    const user = this.named(name);
    if (user.passwordHash === '') throw new AccountError('single_sign_on', `${user.name} signs in with single sign-on, so ${why}.`);
    return user;
  }

  private keepAnAdministrator(user: StoredUser): void {
    const others = this.store.listUsers().filter(entry => entry.id !== user.id && entry.role === 'admin' && !this.accounts.disabled(entry.id));
    if (user.role === 'admin' && !others.length) throw new AccountError('last_administrator', `${user.name} is the only administrator. Add another administrator first with user:add.`);
  }

  private record(action: 'disable' | 'enable' | 'password_reset', user: StoredUser): void {
    this.trail?.record({ fact: { kind: 'account', action, user: { id: user.id, name: user.name, role: user.role } }, actor: { invokedBy: 'local account administration' } });
  }
}

/** A password for a new or reset account, to show once. */
export function newPassword(): string { return randomBytes(18).toString('base64url'); }
