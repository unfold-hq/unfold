import { join, resolve } from 'node:path';
import { forgetUnreadableSecrets, storeKeysFromEnvironment } from '../src/store.ts';

const usage = `Usage: node scripts/store-key.ts forget
  forget   remove the stored secrets that UNFOLD_STORE_KEY does not open, for a workbench whose store key is lost`;

function forget(): string {
  const forgotten = Object.entries(forgetUnreadableSecrets(join(resolve(process.env.UNFOLD_DATA_DIR || '.unfold'), 'unfold.sqlite'), storeKeysFromEnvironment()));
  if (!forgotten.length) return 'Nothing to remove: the store key opens every stored secret.';
  return `Removed the stored secrets no key opens: ${forgotten.map(([kind, count]) => `${count} ${kind}`).join(', ')}. The workbench starts now.`;
}

try {
  if (process.argv[2] !== 'forget') throw new Error(usage);
  console.log(forget());
} catch (error) { console.error((error as Error).message); process.exitCode = 1; }
