import type { PloegStatus } from './ploegs.ts';
import { randomUUID } from 'node:crypto';
import type { StatusNote, Store } from './store.ts';
import type { AppConfig, User } from './types.ts';
import { PloegError } from './ploeg.ts';
import type { PloegCompatibility } from './ploeg-compatibility.ts';
import type { PersonProofStatus } from './person-proof.ts';
import type { ModelsUsed } from './models-used.ts';
import { residencyReport, type Residency } from './residency.ts';
import type { TicketStarts, TicketStartState } from './ticket-starts.ts';
import type { BrokenConnection } from './broken-connections.ts';
import type { ReadingCheck } from './decider/watch.ts';

/** An answer the caller can act on: the HTTP status, a stable code and a sentence for the person. */
export class StatusError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

export type CheckState = 'ok' | 'degraded' | 'down' | 'idle' | 'not_used';
/** One check of the Status page. `detail` and `next`, what to look at to repair it, are for administrators only. */
export type StatusCheck = { id: 'gateway' | 'ploeg'; title: string; state: CheckState; summary: string; checkedAt: string; detail?: string; next?: string };
/** What the Status page shows: whether agents can start now and what administrators wrote. */
export type StatusReport = {
  generatedAt: string;
  overall: 'operational' | 'degraded' | 'down';
  checks: StatusCheck[];
  /** Whether agents start on the Work Items of the reader's Teams; absent without a Ploeg that answers. */
  tickets?: TicketStarts;
  /** The forges and trackers that stopped working until a person connects them again, with the page that repairs each for a reader who may; absent while none did. */
  brokenConnections?: BrokenConnection[];
  /** Whether the model that reads along with the agents answers; absent without one, or while it was asked nothing in the last day. */
  reading?: ReadingCheck;
  notes: StatusNote[];
  /** Whether the connected Ploeg serves the contract majors this Unfold requires; absent without a Ploeg to check (system ADR-0044). */
  ploegContract?: PloegCompatibility;
  /** Every connected Ploeg with its release and whether it answers (system ADR-0074); for an administrator. */
  ploegs?: PloegStatus[];
  /** Whether Ploeg records the reader's actions as proven by their sign-in; absent unless `ploeg.personTokens` is configured (Unfold ADR 0055). */
  personProof?: PersonProofStatus;
  /** Which models answered lately and where each part runs; it does not change `overall`. */
  residency: Residency;
};
export type PloegProbe = 'ok' | 'unconfigured' | 'credential' | 'down';
/** What a failed read of Ploeg's Teams says about the connection: an account without a Team still proves Ploeg answers. */
export function ploegProbeFailure(error: unknown): PloegProbe {
  if (!(error instanceof PloegError)) return 'down';
  if (error.code === 'ploeg_unconfigured') return 'unconfigured';
  if (error.code === 'ploeg_credential' || error.code === 'ploeg_credential_refused') return 'credential';
  return error.status === 403 ? 'ok' : 'down';
}
export type StatusProbes = { gateway(): Promise<boolean>; ploeg(user: User): Promise<PloegProbe>; tickets?(user: User): Promise<TicketStarts | null>; brokenConnections?(user: User): Promise<BrokenConnection[]>; models?(user: User): Promise<ModelsUsed>; contract?(): PloegCompatibility | undefined; ploegs?(): PloegStatus[]; reading?(admin: boolean): ReadingCheck | null };

const hour = 3_600_000;
export const resolvedNoteWindowMs = 7 * 24 * hour;
const probeCacheMs = 15_000;
const noteSeverities = new Set<StatusNote['severity']>(['info', 'degraded', 'outage']);
const repairs = {
  ploeg: 'Check that Ploeg runs and reaches its database. Its log says why it does not answer.',
  gateway: 'Check that the gateway runs and that Unfold may reach it over the network.',
} as const;
const rank: Record<CheckState | TicketStartState, number> = { not_used: 0, idle: 0, ok: 0, budget: 0, degraded: 1, down: 2 };

/** Probes the model gateway's unauthenticated liveness route. */
export function gatewayProbe(config: AppConfig, fetcher: typeof fetch = fetch): () => Promise<boolean> {
  return async () => {
    if (!config.litellm) return false;
    try {
      const response = await fetcher(`${config.litellm.adminUrl.replace(/\/$/, '')}/health/liveliness`, { signal: AbortSignal.timeout(3000), redirect: 'error' });
      return response.ok;
    } catch { return false; }
  };
}

export class StatusBoard {
  readonly config: AppConfig;
  readonly store: Store;
  readonly probes: StatusProbes;
  private gatewayCache?: { at: number; up: boolean };
  private ploegCache?: { at: number; probe: PloegProbe };

  constructor(config: AppConfig, store: Store, probes: StatusProbes) {
    this.config = config; this.store = store; this.probes = probes;
  }

  async report(user: User, now = new Date()): Promise<StatusReport> {
    const admin = user.role === 'admin';
    const contract = this.probes.contract?.();
    const [gateway, ploeg] = await Promise.all([this.gatewayCheck(admin), this.ploegCheck(user, contract)]);
    const [tickets, broken, models] = ploeg.state === 'ok'
      ? await Promise.all([this.probes.tickets?.(user).catch(() => null) ?? null, this.probes.brokenConnections?.(user).catch(() => []) ?? [], this.probes.models?.(user).catch(() => null) ?? null])
      : [null, [], null];
    const reading = this.probes.reading?.(admin) ?? null;
    const checks = [ploeg, gateway];
    const notes = this.store.statusNotes(new Date(now.getTime() - resolvedNoteWindowMs).toISOString());
    const noted = notes.filter(note => !note.resolvedAt).reduce((worst, note) => Math.max(worst, note.severity === 'outage' ? 2 : note.severity === 'degraded' ? 1 : 0), 0);
    const worst = Math.max(noted, tickets ? rank[tickets.state] : 0, broken.length ? rank.degraded : 0, reading && reading.state !== 'ok' ? rank.degraded : 0, ...checks.map(check => rank[check.state]));
    return {
      generatedAt: now.toISOString(),
      overall: worst === 2 ? 'down' : worst === 1 ? 'degraded' : 'operational',
      checks,
      ...(tickets ? { tickets } : {}),
      ...(broken.length ? { brokenConnections: broken } : {}),
      ...(reading ? { reading } : {}),
      notes,
      residency: residencyReport({ config: this.config, admin, models }),
      ...(contract ? { ploegContract: contract } : {}),
      ...(admin && this.probes.ploegs ? { ploegs: this.probes.ploegs() } : {}),
    };
  }

  /** Reads Ploeg again at the next report, because what Unfold is connected to changed. */
  forgetPloeg(): void { this.ploegCache = undefined; }

  private repair(admin: boolean, of: keyof typeof repairs): { next?: string } { return admin ? { next: repairs[of] } : {}; }

  private async gatewayCheck(admin: boolean): Promise<StatusCheck> {
    const base = { id: 'gateway' as const, title: 'Model gateway', checkedAt: new Date().toISOString() };
    if (this.config.mode === 'demo') return { ...base, state: 'not_used', summary: 'The demo makes no model calls.' };
    if (!this.config.litellm) return { ...base, state: 'down', summary: 'No model gateway is configured, so Unfold cannot reach a model.' };
    if (!this.gatewayCache || Date.now() - this.gatewayCache.at > probeCacheMs) this.gatewayCache = { at: Date.now(), up: await this.probes.gateway() };
    base.checkedAt = new Date(this.gatewayCache.at).toISOString();
    const host = admin ? { detail: `LiteLLM at ${new URL(this.config.litellm.adminUrl).host}` } : {};
    return this.gatewayCache.up
      ? { ...base, state: 'ok', summary: 'The gateway answered.', ...host }
      : { ...base, state: 'down', summary: 'The gateway did not answer. Nothing can call a model through it until it is back.', ...host, ...this.repair(admin, 'gateway') };
  }

  private mismatchCheck(contract: Extract<PloegCompatibility, { state: 'incompatible' }>): StatusCheck {
    return { id: 'ploeg', title: 'Ploeg', checkedAt: contract.checkedAt, state: 'down', summary: 'Ploeg’s version does not match this Unfold, so managed actions are paused and Unfold sends nothing to Ploeg until they match.' };
  }

  private async ploegCheck(user: User, contract?: PloegCompatibility): Promise<StatusCheck> {
    const ploegs = this.probes.ploegs?.() ?? [];
    const silent = ploegs.filter(ploeg => ploeg.state !== 'working' && ploeg.state !== 'unchecked');
    if (ploegs.length > 1 && silent.length && silent.length < ploegs.length) {
      const names = user.role === 'admin' ? { detail: silent.map(ploeg => ploeg.name).join(', '), next: 'Settings says under Ploegs what is wrong with each.' } : {};
      const [away, all] = [silent.length, ploegs.length];
      return { id: 'ploeg', title: 'Ploeg', checkedAt: new Date().toISOString(), state: 'degraded', summary: `${away} of the ${all} connected Ploegs cannot be used now. Their work is left out until they answer again; the work of the others goes on.`, ...names };
    }
    if (contract?.state === 'incompatible') return this.mismatchCheck(contract);
    const base = { id: 'ploeg' as const, title: 'Ploeg', checkedAt: new Date().toISOString() };
    if (this.config.mode === 'demo' && (!this.config.ploeg || this.config.ploeg.demo === true)) return { ...base, state: 'not_used', summary: 'Ploeg shows illustrative demo data. Nothing is dispatched and no model is called.' };
    if (!this.ploegCache || Date.now() - this.ploegCache.at > probeCacheMs) this.ploegCache = { at: Date.now(), probe: await this.probes.ploeg(user).catch((): PloegProbe => 'down') };
    const probe = this.ploegCache.probe;
    base.checkedAt = new Date(this.ploegCache.at).toISOString();
    if (probe === 'unconfigured') return { ...base, state: 'not_used', summary: 'This workbench is not connected to Ploeg.' };
    if (probe === 'credential') return { ...base, state: 'down', summary: 'Unfold has no credential that Ploeg accepts. Runs that Ploeg started go on, but Unfold cannot read or start work until an administrator gives both the same token.' };
    return probe === 'ok'
      ? { ...base, state: 'ok', summary: 'Ploeg answered. Work Items and Runs are up to date.' }
      : { ...base, state: 'down', summary: 'Ploeg did not answer. Work it dispatches waits, and pages show the last data they read.', ...this.repair(user.role === 'admin', 'ploeg') };
  }

  addNote(user: User, input: { severity?: unknown; text?: unknown }): StatusNote {
    if (user.role !== 'admin') throw new StatusError(403, 'forbidden', 'Only administrators post status notes.');
    const severity = input.severity as StatusNote['severity'];
    if (!noteSeverities.has(severity)) throw new StatusError(400, 'severity', 'Choose info, degraded or outage.');
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text || text.length > 500) throw new StatusError(400, 'text', 'Write the note in 1 to 500 characters.');
    const note: StatusNote = { id: randomUUID(), severity, text, author: user.name, createdAt: new Date().toISOString() };
    this.store.addStatusNote(note);
    return note;
  }

  resolveNote(user: User, id: string): StatusNote {
    if (user.role !== 'admin') throw new StatusError(403, 'forbidden', 'Only administrators resolve status notes.');
    const note = this.store.resolveStatusNote(id, user.name, new Date().toISOString());
    if (!note) throw new StatusError(404, 'not_found', 'This status note does not exist.');
    return note;
  }
}
