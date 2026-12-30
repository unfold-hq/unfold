import type { Store } from '../store.ts';
import { defaultMemberships } from '../tenancy.ts';
import type { User } from '../types.ts';
import { accountDisabled } from './accounts.ts';

const sharedAccount = /^(admin|administrator|root)$/i;
const namesSent = 3;

type Accounts = Pick<Store, 'db' | 'listUsers' | 'loginExpiries'>;

/**
 * Whom `user` can ask for what only an administrator does: the names of the accounts `manages` admits that are turned
 * on, those who signed in last first, at most {@link namesSent}. An account named after its job, such as `admin`, names
 * nobody. Empty for a viewer, who may be a client and learns no names, and for an administrator, who asks nobody.
 */
export function administratorsToAsk(user: User, store: Accounts, manages: (person: User) => boolean): string[] {
  if (user.role === 'viewer' || manages(user)) return [];
  const lastSeen = new Map<string, string>();
  const seen = (id: string) => { if (!lastSeen.has(id)) lastSeen.set(id, store.loginExpiries(id)[0] ?? ''); return lastSeen.get(id)!; };
  return store.listUsers()
    .filter(person => manages({ ...person, memberships: person.memberships ?? defaultMemberships(person.role) }) && !accountDisabled(store.db, person.id) && !sharedAccount.test(person.name.trim()))
    .sort((one, other) => seen(other.id).localeCompare(seen(one.id)))
    .slice(0, namesSent).map(person => person.name);
}
