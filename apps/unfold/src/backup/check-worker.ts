import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

const db = new DatabaseSync(String(workerData));
try {
  db.exec('PRAGMA journal_mode=DELETE');
  const problems = db.prepare('PRAGMA quick_check').all().map(row => String(row.quick_check));
  parentPort!.postMessage(problems.length === 1 && problems[0] === 'ok' ? [] : problems);
} finally { db.close(); }
