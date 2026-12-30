import { COUNT_RETENTION_MONTHS, SOURCES, STEPS, type Step } from '../config/counts.ts';
import { ensureTable, monthsBefore, type D1Like } from './database.ts';
import { readBodyWithin } from './signup.ts';

/** Three short fields fit in this; a longer body is not one of our pages. */
export const MAX_COUNT_BYTES = 512;

export interface CountEnv {
  SIGNUPS: D1Like;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** One number per day per thing: no column can hold who, when exactly, or what came before. */
export const CREATE_COUNTS = `CREATE TABLE IF NOT EXISTS counts (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  total INTEGER NOT NULL,
  PRIMARY KEY (day, kind, name)
) WITHOUT ROWID`;

export const ADD_ONE = `INSERT INTO counts (day, kind, name, total) VALUES (?1, ?2, ?3, 1)
ON CONFLICT(day, kind, name) DO UPDATE SET total = total + 1`;

export const DELETE_OLD_COUNTS = 'DELETE FROM counts WHERE day < ?1';

const dayOf = (moment: Date): string => moment.toISOString().slice(0, 10);

async function add(db: D1Like, day: string, kind: string, name: string): Promise<void> {
  await db.prepare(ADD_ONE).bind(day, kind, name).run();
}

/** Deletes every count that is older than the retention period. */
export async function deleteOldCounts(db: D1Like, now: Date): Promise<void> {
  await ensureTable(db, CREATE_COUNTS);
  await db
    .prepare(DELETE_OLD_COUNTS)
    .bind(dayOf(monthsBefore(now, COUNT_RETENTION_MONTHS)))
    .run();
}

async function isPage(path: string, request: Request, env: CountEnv): Promise<boolean> {
  if (!path.startsWith('/')) return false;
  const url = new URL(path, request.url);
  if (url.pathname !== path || url.origin !== new URL(request.url).origin) return false;
  const answer = await env.ASSETS.fetch(new Request(url, { method: 'HEAD' }));
  return answer.status === 200 && /^text\/html\b/.test(answer.headers.get('content-type') ?? '');
}

const asksToBeLeftAlone = ({ headers }: Request): boolean =>
  headers.get('sec-gpc') === '1' || headers.get('dnt') === '1';

const answer = (status: number, headers: Record<string, string> = {}): Response =>
  new Response(null, { status, headers: { 'cache-control': 'no-store', ...headers } });

type Counted = [kind: 'page' | 'from' | Step, name: string];

/** A step is counted under the page it was taken on; any other message says that the page was opened. */
function countedAs(fields: URLSearchParams, page: string): Counted[] {
  if (fields.has('step')) {
    const step = STEPS.find((name) => name === fields.get('step'));
    return step ? [[step, page]] : [];
  }
  const from = SOURCES.find((name) => name === fields.get('from'));
  return [['page', page], ...(from ? [['from', from] satisfies Counted] : [])];
}

/**
 * Handles POST /api/count: adds one to today's total of a page, of where an arrival came from, or of a step on a page.
 * Only names from our own lists and addresses of our own pages are counted, so nothing a visitor sends is stored.
 */
export async function handleCount(
  request: Request,
  env: CountEnv,
  now: Date = new Date(),
): Promise<Response> {
  if (request.method !== 'POST') return answer(405, { allow: 'POST' });
  if (request.headers.get('origin') !== new URL(request.url).origin) return answer(403);
  if (asksToBeLeftAlone(request)) return answer(204);
  const body = await readBodyWithin(request, MAX_COUNT_BYTES).catch(() => undefined);
  if (body === undefined) return answer(413);

  const fields = new URLSearchParams(new TextDecoder().decode(body));
  const page = fields.get('page') ?? '';
  if (!(await isPage(page, request, env))) return answer(204);
  const counted = countedAs(fields, page);
  if (counted.length === 0) return answer(204);

  try {
    await ensureTable(env.SIGNUPS, CREATE_COUNTS);
    const day = dayOf(now);
    await Promise.all(counted.map(([kind, name]) => add(env.SIGNUPS, day, kind, name)));
  } catch {
    return answer(503);
  }
  return answer(204);
}
