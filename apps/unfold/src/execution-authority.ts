import { ploegAttribution } from './action-records.ts';
import { randomUUID } from 'node:crypto';
import type { AppConfig, Credential, ExecutionBinding, Session, User } from './types.ts';
import type { Store } from './store.ts';
import { PloegError, contractRefusal } from './ploeg.ts';
import type { PloegContractGate } from './ploeg-compatibility.ts';
import { teamsGiven } from './ploeg-teams.ts';
import type { PloegRevision } from './investigation.ts';
import type { PersonProof } from './person-proof.ts';
import { logPloegWarning, personUnprovenCode, unprovenAnswer, unprovenMessage, type PloegAttribution } from './ploeg-attribution.ts';

type Command = { commandId: string; action: string; expectedRevision: number; generation: number; state?: string; text?: string; stopConfirmed?: boolean; authenticatedBy?: string };
/** The Operator Execution states Unfold accepts from Ploeg; `test/ploeg-contract.test.ts` checks them against Ploeg's domain model. */
export const executionStates = ['admitted', 'running', 'waiting_input', 'pause_requested', 'paused', 'cancel_requested', 'cancelled', 'completed', 'failed', 'interrupted'];
const unavailable = (failure: AuthorityFailure = { cause: 'invalid_response' }) => Object.assign(new PloegError(503, 'execution_unconfirmed', 'Ploeg did not confirm the change, so Unfold holds the session where it is. Wait until Ploeg answers again, reload, and check the session before you continue.'), { failure });

/** How long one authority request may take, except a credential request. */
export const authorityRequestTimeoutMs = 5000;

/**
 * Why an authority operation failed: no response in time, no connection, an HTTP error status, a stale or refused
 * operation, an unusable response, missing configuration, or a Ploeg whose contract this Unfold does not speak, so
 * nothing was sent. `reason` `person_unproven` marks a change Ploeg refused for want of proof of the person (Ploeg
 * ADR-0171): a definite refusal that changed nothing.
 */
export type AuthorityFailure = { cause: 'timeout' | 'network' | 'http' | 'stale' | 'refused' | 'invalid_response' | 'not_configured' | 'incompatible' | 'unknown'; status?: number; durationMs?: number; reason?: 'person_unproven' };

/** Whether an authority error is Ploeg refusing a change for want of proof of the person. */
export function refusedUnproven(error: unknown): boolean { return authorityFailure(error).reason === 'person_unproven' || (error as { code?: string } | undefined)?.code === personUnprovenCode; }

/** The recorded reason behind an authority error, or `unknown` for an error that did not come from an authority request. */
export function authorityFailure(error: unknown): AuthorityFailure {
  const failure = (error as { failure?: AuthorityFailure } | undefined)?.failure;
  if (failure) return failure;
  if ((error as { code?: string } | undefined)?.code === 'execution_generation') return { cause: 'stale' };
  return { cause: 'unknown' };
}

export class ExecutionAuthority {
  private queues = new Map<string, Promise<unknown>>();
  private store: Store;
  private config: AppConfig;
  private contract: PloegContractGate | undefined;
  private proof: PersonProof | undefined;
  private attribution: PloegAttribution | undefined;
  constructor(store: Store, config: AppConfig, contract?: PloegContractGate) {
    this.store = store;
    this.config = config;
    this.contract = contract;
    if (!config.ploeg?.url || config.ploeg.demo || !config.ploeg.tokenEnv || !config.execution) throw unavailable();
  }

  /** Sends each execution change with its owner's person token when one can be had (RFC-0011, Unfold ADR 0055), noting in `attribution` each one Ploeg refuses for want of it. */
  usePersonProof(proof: PersonProof | undefined, attribution?: PloegAttribution): void { this.proof = proof; this.attribution = attribution; }

  current(id: string): ExecutionBinding | undefined { return this.store.getSecret<ExecutionBinding>(`authority:${id}`); }

  authorize(user: User): void {
    const team = this.config.execution!.team;
    if (user.role === 'viewer' || (this.config.ploeg!.teams && !this.config.ploeg!.teams.includes(team)) || (user.role !== 'admin' && !teamsGiven(this.config.ploeg, user).includes(team))) throw new PloegError(403, 'execution_scope', 'Your account may not run work for this Team. Ask an administrator to give you access to it.');
  }

  private async request(session: Session, path: string, body?: unknown, actingUser = session.ownerId): Promise<Record<string, any>> {
    const refusal = contractRefusal(this.contract);
    if (refusal) throw Object.assign(refusal, { failure: { cause: 'incompatible' } satisfies AuthorityFailure });
    const token = process.env[this.config.ploeg!.tokenEnv!];
    if (!token || token.length < 32 || token.length > 4096 || /[^\x21-\x7e]/.test(token)) throw unavailable({ cause: 'not_configured' });
    const started = Date.now();
    try {
      const send = (extra: Record<string, string>) => fetch(`${this.config.ploeg!.url}/api/v1/operator/executions${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, 'X-Ploeg-Actor': session.ownerId, 'X-Ploeg-Acting-User': actingUser, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json', ...ploegAttribution() }), ...extra }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(path.endsWith('/credential') ? 30000 : authorityRequestTimeoutMs), redirect: 'manual' });
      const response = body !== undefined && this.proof ? await this.proof.send(session.ownerId, actingUser, send) : await send({});
      logPloegWarning(response, `executions${path.replace(/^\/[a-f0-9]{32}/, '/{id}').split('?')[0]}`);
      const unproven = body !== undefined ? await unprovenAnswer(response, actingUser, this.attribution, this.proof?.rejection?.(response)) : undefined;
      if (unproven) { await response.body?.cancel().catch(() => undefined); throw Object.assign(new PloegError(403, personUnprovenCode, unprovenMessage(unproven)), { failure: { cause: 'refused', status: 403, reason: 'person_unproven' } satisfies AuthorityFailure }); }
      if (!response.ok) { await response.body?.cancel(); throw Object.assign(new PloegError(response.status === 409 ? 409 : 503, 'execution_unconfirmed', response.status === 409 ? 'Ploeg refused the change because the session changed meanwhile. Reload the page to see where it stands before you continue.' : 'Ploeg did not confirm the change, so nothing new was started. Try again in a minute.'), { failure: { cause: response.status === 409 ? 'stale' : 'http', status: response.status } satisfies AuthorityFailure }); }
      if (!response.body || !(response.headers.get('content-type') ?? '').includes('application/json')) throw unavailable();
      const chunks: Uint8Array[] = []; let size = 0;
      const reader = response.body.getReader();
      try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 262144) throw unavailable(); chunks.push(part.value); } } finally { await reader.cancel().catch(() => undefined); }
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!data || data.schemaVersion !== '1.0') throw unavailable();
      return data;
    } catch (error) {
      const durationMs = Date.now() - started;
      if (error instanceof PloegError) throw Object.assign(error, { failure: { ...authorityFailure(error), durationMs } });
      const name = (error as Error | undefined)?.name;
      throw unavailable({ cause: name === 'TimeoutError' ? 'timeout' : name === 'SyntaxError' ? 'invalid_response' : 'network', durationMs });
    }
  }

  private bind(session: Session, value: any): ExecutionBinding {
    const prior = this.current(session.id);
    if (!value || !/^[a-f0-9]{32}$/.test(value.id) || !/^[1-9][0-9]{0,19}$/.test(value.workItemId) || value.sessionId !== session.id || value.actor !== session.ownerId || value.team !== (prior?.team ?? this.config.execution!.team) || value.demo !== (session.runtime === 'demo') || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Number.isSafeInteger(value.generation) || value.generation < 1 || !executionStates.includes(value.state) || !['human', 'background'].includes(value.supervision) || typeof value.stopConfirmed !== 'boolean' || !Number.isFinite(Date.parse(value.expiresAt))) throw unavailable();
    const binding: ExecutionBinding = { id: value.id, workItemId: value.workItemId, team: value.team, state: value.state, revision: value.revision, generation: value.generation, supervision: value.supervision, expiresAt: value.expiresAt, stopConfirmed: value.stopConfirmed };
    if (prior && prior.id !== binding.id || session.sourceTask?.ploeg && session.sourceTask.ploeg.workItemId !== binding.workItemId) throw unavailable();
    if (prior && prior.revision > binding.revision) return prior;
    this.store.transaction(() => {
      this.store.setSecret(`authority:${session.id}`, binding);
      const latest = this.store.getSession(session.id)!;
      latest.execution = binding;
      this.store.saveSession(latest);
      if (!prior || prior.state !== binding.state || prior.supervision !== binding.supervision || prior.generation !== binding.generation) this.store.appendEvent(session.id, 'execution.authority', 'ploeg', binding);
    });
    return binding;
  }

  private serial<T>(id: string, work: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(work);
    this.queues.set(id, next);
    void next.finally(() => { if (this.queues.get(id) === next) this.queues.delete(id); }).catch(() => undefined);
    return next;
  }

  private async accepted(session: Session, value: unknown): Promise<ExecutionBinding> {
    const binding = this.bind(session, value);
    if ((value as { revision: number }).revision < binding.revision) return this.bind(session, (await this.request(session, `/${binding.id}`)).execution);
    return binding;
  }

  async admit(session: Session): Promise<void> {
    await this.serial(session.id, async () => {
      if (this.current(session.id)) return;
      const repository = this.config.repositories.find(item => item.id === session.repositoryId)!;
      const payload = this.store.getSecret<Record<string, unknown>>(`admission:${session.id}`) ?? { sessionId: session.id, team: this.config.execution!.team, title: session.title, objective: session.objective, repositoryId: repository.id, repositoryUrl: repository.url, baseBranch: repository.baseBranch, crewId: session.teamId, budgetUsd: session.budgetUsd, demo: session.runtime === 'demo', ...(session.sourceTask?.ploeg ? { source: session.sourceTask.ploeg } : {}) };
      this.store.setSecret(`admission:${session.id}`, payload);
      const data = await this.request(session, '', payload);
      this.bind(session, data.execution);
    });
  }

  async command(session: Session, action: string, detail: Pick<Command, 'state' | 'text' | 'stopConfirmed'> = {}, actingUser = session.ownerId): Promise<ExecutionBinding> {
    return this.serial(session.id, async () => {
      let binding = this.current(session.id);
      if (!binding) throw unavailable();
      const pendingKey = `command:${session.id}`;
      const pending = this.store.getSecret<Command>(pendingKey);
      if (pending) {
        try { binding = await this.accepted(session, (await this.request(session, `/${binding.id}/commands`, pending, pending.authenticatedBy)).execution); }
        catch (error) { if (error instanceof PloegError && (error.status === 409 || refusedUnproven(error))) this.store.deleteSecret(pendingKey); throw error; }
        this.store.deleteSecret(pendingKey);
        if (pending.action === action && pending.state === detail.state && pending.text === detail.text && Boolean(pending.stopConfirmed) === Boolean(detail.stopConfirmed)) return binding;
      }
      const command: Command = { commandId: randomUUID(), action, expectedRevision: binding.revision, generation: binding.generation, authenticatedBy: actingUser, ...detail };
      this.store.setSecret(pendingKey, command);
      try { binding = await this.accepted(session, (await this.request(session, `/${binding.id}/commands`, command, actingUser)).execution); }
      catch (error) { if (error instanceof PloegError && (error.status === 409 || refusedUnproven(error))) this.store.deleteSecret(pendingKey); throw error; }
      this.store.deleteSecret(pendingKey);
      return binding;
    });
  }

  async refresh(session: Session): Promise<ExecutionBinding> {
    return this.serial(session.id, async () => {
      const current = this.current(session.id);
      if (!current) throw unavailable();
      return this.bind(session, (await this.request(session, `/${current.id}`)).execution);
    });
  }

  async verify(session: Session, generation = session.execution?.generation): Promise<void> {
    const binding = await this.refresh(session);
    if (generation !== binding.generation || !['running', 'waiting_input'].includes(binding.state) || Date.parse(binding.expiresAt) <= Date.now() + 5000) throw unavailable({ cause: 'refused' });
  }

  async credential(session: Session): Promise<Credential | undefined> {
    if (session.runtime === 'demo') return undefined;
    return this.serial(session.id, async () => {
      const binding = this.current(session.id)!;
      const saved = this.store.getSecret<Credential>(`inference:${session.id}`);
      const account = await this.request(session, `/${binding.id}/spend`);
      if (saved) {
        if (account.capabilityState !== 'issued') throw new PloegError(409, 'inference_blocked', 'This session\'s agent key was locked when it stopped, so it cannot continue. Press Duplicate as a new session to try again, or Cancel.');
        return saved;
      }
      if (account.capabilityState !== 'reserved') throw new PloegError(409, 'inference_unresolved', 'No model key can be recovered for this session, and Unfold will not pay for the same work twice. Wait for the previous attempt to settle, then start a new session.');
      const data = await this.request(session, `/${binding.id}/credential`, { generation: binding.generation });
      const c = data.credential;
      if (!c || typeof c.key !== 'string' || !c.key || c.key.length > 4096 || typeof c.alias !== 'string' || c.alias.length > 256 || c.reference !== binding.id || !Number.isFinite(c.budgetUsd) || c.budgetUsd <= 0 || c.budgetUsd > session.budgetUsd) throw unavailable();
      const credential = { key: c.key, alias: c.alias, reference: c.reference, budgetUsd: c.budgetUsd };
      this.store.setSecret(`inference:${session.id}`, credential);
      return credential;
    });
  }

  async checkResume(session: Session): Promise<void> {
    if (await this.canPayAgain(session)) return;
    throw new PloegError(409, 'inference_blocked', `This session's agent key ${session.status === 'paused' ? 'expired during the pause, or Ploeg locked it' : 'was locked when it stopped'}, so it cannot continue. Press Duplicate as a new session to try again, or Cancel.`);
  }

  /** Whether the execution's inference capability can pay for another generation: never minted, or minted and still held by this workbench. */
  async canPayAgain(session: Session): Promise<boolean> {
    const binding = this.current(session.id)!;
    const account = await this.request(session, `/${binding.id}/spend`);
    const saved = this.store.getSecret<Credential>(`inference:${session.id}`);
    return (account.capabilityState === 'reserved' && !saved) || (account.capabilityState === 'issued' && Boolean(saved));
  }

  async block(session: Session): Promise<void> {
    const binding = this.current(session.id);
    if (!binding) return;
    const data = await this.request(session, `/${binding.id}/block`, {});
    if (data.blocked !== true) throw unavailable();
    this.store.deleteSecret(`inference:${session.id}`);
  }

  /** Every revision Ploeg recorded for this session's execution, oldest first, at most 2,000. */
  async revisions(session: Session): Promise<PloegRevision[]> {
    const binding = this.current(session.id);
    if (!binding) throw unavailable({ cause: 'not_configured' });
    const revisions: PloegRevision[] = [];
    let after = 0;
    for (let page = 0; page < 10; page++) {
      const data = await this.request(session, `/${binding.id}/events?after=${after}`);
      if (!Array.isArray(data.events)) throw unavailable();
      for (const event of data.events) if (Number.isSafeInteger(event?.revision) && typeof event.at === 'string' && typeof event.kind === 'string') revisions.push({ revision: event.revision, at: event.at, actor: String(event.actor ?? ''), kind: event.kind, detail: event.detail && typeof event.detail === 'object' ? event.detail : {} });
      if (!data.hasMore || !Number.isSafeInteger(data.nextCursor) || data.nextCursor <= after) break;
      after = data.nextCursor;
    }
    return revisions;
  }

  async observe(session: Session): Promise<void> {
    const binding = this.current(session.id);
    if (!binding || session.runtime === 'demo') return;
    const data = await this.request(session, `/${binding.id}/spend`);
    const latest = this.store.getSession(session.id)!;
    const observed = data.costStatus === 'observed' && typeof data.observedUsd === 'number' && Number.isFinite(data.observedUsd) && data.observedUsd >= 0 ? data.observedUsd as number : undefined;
    const settles = observed !== undefined && data.capabilityState === 'reconciled';
    const wasSettled = latest.costStatus === 'settled';
    if (settles) { latest.observedUsd = observed; latest.spentUsd = Math.round(observed * 1e8) / 1e8; latest.costStatus = 'settled'; }
    else if (observed !== undefined) { latest.observedUsd = Math.max(latest.observedUsd ?? 0, observed); latest.costStatus = 'observed'; }
    else latest.costStatus = 'unknown';
    this.store.transaction(() => {
      this.store.saveSession(latest);
      if (settles && !wasSettled) this.store.appendEvent(session.id, 'budget.settled', 'ploeg', { spentUsd: latest.spentUsd, costStatus: 'settled', source: 'gateway', capabilityState: 'reconciled' });
    });
  }
}
