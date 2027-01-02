import { randomUUID } from 'node:crypto';
import type { AppConfig, User } from './types.ts';
import type { Store } from './store.ts';
import { accountDisabled } from './identity/accounts.ts';
import { Oidc, subjectUserId } from './oidc.ts';

const actions = new Set(['folder_open', 'folder_close', 'folder_menu', 'folder_create', 'project', 'session', 'chat', 'cli', 'input_frame', 'startup', 'long_frame', 'output_frame']);
const outcomes = new Set(['ok', 'failed', 'cancelled', 'timeout']);
const day = 86_400_000;
type Choice = { enabled: boolean; revision: string };
type Sample = { action: string; outcome: string; ms: number };

function valid(value: unknown): value is Sample {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Sample;
  return Object.keys(item).length === 3 && actions.has(item.action) && outcomes.has(item.outcome) && Number.isInteger(item.ms) && item.ms >= 0 && item.ms <= 120000;
}

export function desktopChoice(store: Store, actor: string): Choice {
  return store.getSecret<Choice>('desktop:' + actor) ?? { enabled: false, revision: actor };
}

export function recordDesktop(store: Store, actor: string, data: Record<string, unknown>, admit: (count: number) => void, now = Date.now()) {
  const choice = desktopChoice(store, actor);
  if (data.revision !== choice.revision) return { status: 403, body: { accepted: 0 } };
  if (typeof data.enabled === 'boolean' && Object.keys(data).length === 2) {
    const next = { enabled: data.enabled, revision: randomUUID() };
    store.setSecret('desktop:' + actor, next);
    if (!next.enabled) store.db.prepare('DELETE FROM desktop_sample WHERE actor=?').run(actor);
    return { status: 200, body: next };
  }
  if (!choice.enabled) return { status: 403, body: { accepted: 0 } };
  const samples = data.samples;
  if (Object.keys(data).length !== 2 || !Array.isArray(samples) || !samples.length || samples.length > 50 || !samples.every(valid)) return { status: 400, body: { accepted: 0 } };
  admit(samples.length);
  const statement = store.db.prepare('INSERT INTO desktop_sample(day,actor,action,outcome,ms,n) VALUES (?,?,?,?,?,1) ON CONFLICT(day,actor,action,outcome,ms) DO UPDATE SET n=desktop_sample.n+1');
  store.db.exec('BEGIN IMMEDIATE');
  try {
    for (const sample of samples) {
      const unit = sample.ms < 100 ? 1 : sample.ms < 1000 ? 10 : 100;
      statement.run(Math.floor(now / day), actor, sample.action, sample.outcome, Math.ceil(sample.ms / unit) * unit);
    }
    store.db.exec('COMMIT');
  } catch (error) {
    store.db.exec('ROLLBACK');
    throw error;
  }
  return { status: 202, body: { accepted: samples.length } };
}

export function desktopMetrics(store: Store, actor: string | null, now = Date.now()) {
  const today = Math.floor(now / day);
  const end = actor === null ? today : today + 1;
  const rows = store.db.prepare(`WITH buckets AS (
    SELECT action,outcome,ms,sum(n) AS hits FROM desktop_sample
    WHERE day>=? AND day<? AND (CAST(? AS TEXT) IS NULL OR actor=?)
    GROUP BY action,outcome,ms
  ), ranked AS (
    SELECT *,sum(hits) OVER (PARTITION BY action,outcome ORDER BY ms) AS cumulative,
    sum(hits) OVER (PARTITION BY action,outcome) AS total FROM buckets
  ), visible AS (
    SELECT action,outcome FROM desktop_sample WHERE day>=? AND day<? AND (CAST(? AS TEXT) IS NULL OR actor=?)
    GROUP BY action,outcome HAVING count(DISTINCT actor)>=?
  )
  SELECT action,outcome,max(total) AS count,min(CASE WHEN cumulative*100>=95*total THEN ms END) AS p95_ms
  FROM ranked JOIN visible USING(action,outcome) GROUP BY action,outcome`).all(end-7,end,actor,actor,end-7,end,actor,actor,actor === null ? 5 : 1);
  return { status: 'success', data: { resultType: 'vector', result: rows.flatMap(row =>
    ['count', 'p95_ms'].map(stat => ({ metric: { __name__: 'desktop_summary', action: row.action, outcome: row.outcome, stat }, value: [Math.floor(now / 1000), String(row[stat])] }))) } };
}

export function grafanaIdentity(config: AppConfig, store: Store, issuer = process.env.UNFOLD_GRAFANA_ISSUER, audience = process.env.UNFOLD_GRAFANA_AUDIENCE, fetcher: typeof fetch = fetch) {
  const primary = config.auth.oidc;
  if (!primary || !issuer || !audience || !issuer.startsWith('https://') || new URL(issuer).origin !== new URL(primary.issuer).origin) return;
  const verifier = new Oidc({ ...config, auth: { ...config.auth, oidc: { ...primary, issuer, clientId: audience, exchange: { audiences: [audience], match: 'subject', provision: false } } } }, fetcher);
  return async (header?: string): Promise<User | undefined> => {
    if (!header || !/^Bearer [!-~]{1,16384}$/.test(header)) return;
    const claims = await verifier.exchangeClaims(header.slice(7)).catch(() => undefined);
    if (!claims || typeof claims.sub !== 'string' || !claims.sub) return;
    const id = subjectUserId(primary.subjectNamespace ?? primary.issuer, claims.sub);
    const user = store.getUser(id);
    if (!user || accountDisabled(store.db, id)) return;
    return { id, role: user.role, name: user.name };
  };
}
