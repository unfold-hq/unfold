import { join, resolve } from 'node:path';
import { AuditTrail } from '../src/audit/service.ts';
import { AccountAdministration } from '../src/identity/administration.ts';
import { Store, storeKeysFromEnvironment } from '../src/store.ts';
import type { UserRole } from '../src/types.ts';

const usage = `Usage: node scripts/user-access.ts <command>
  list                     every account, its role and whether it is on
  off <name>               turn an account off and end its sign-ins
  on <name>                turn it on again
  role <name> <role>       give a password account the role admin, operator or viewer
  password <name>          give a password account a new password, shown once`;

const roles = ['admin', 'operator', 'viewer'];

function run(accounts: AccountAdministration, [command, name = '', role = '']: string[]): string {
  if (command === 'list') return accounts.list().map(account => `${account.name}  ${account.role}  ${account.signIn}  ${account.off ? `off since ${account.off.at} (${account.off.by})` : 'on'}`).join('\n');
  if (!name) throw new Error(usage);
  if (command === 'off') { accounts.turnOff(name); return `${name} is off. Every sign-in of this account has ended.`; }
  if (command === 'on') { accounts.turnOn(name); return `${name} is on again and can sign in.`; }
  if (command === 'role' && roles.includes(role)) { accounts.setRole(name, role as UserRole); return `${name} is now ${role}.`; }
  if (command === 'password') return `New password for ${name} (shown once): ${accounts.resetPassword(name, process.env.UNFOLD_USER_PASSWORD || undefined)}`;
  throw new Error(usage);
}

if (process.env.UNFOLD_STORAGE === 'postgres') throw new Error('This command requires a SQLite installation');

const store = new Store(join(resolve(process.env.UNFOLD_DATA_DIR || '.unfold'), 'unfold.sqlite'), storeKeysFromEnvironment());
try { console.log(run(new AccountAdministration(store, { trail: new AuditTrail({ store }) }), process.argv.slice(2))); }
catch (error) { console.error((error as Error).message); process.exitCode = 1; }
finally { store.close(); }
