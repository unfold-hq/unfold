import { setTimeout as delay } from 'node:timers/promises';
import { createHash, randomBytes } from 'node:crypto';
import type { Database } from './storage/database.ts';
import { PloegError, PloegOperatorRefusal, type PloegConnections } from './ploeg.ts';
import { optInRefusals, shownRefusal, type ChecklistLine, type OptInRefusal, type PloegSteps, type ShownRefusal, type StepId } from './onboarding.ts';
import { compareReleases } from './ploeg-features.ts';
import { asksRepair, lostAccounts, toolState, type ScreenTool } from './connected-tools.ts';
import { forgeAddressRefusal } from './forge-address.ts';
import type { PloegRegistration, PublicRepository } from './stored-repositories.ts';
import { defaultTenant, repositoryKey } from './tenancy.ts';
import type { User } from './types.ts';

/** How Unfold sends a person on to GitHub: a form they post with the App manifest, or a page they open to install the App. */
export type FlowMethod = 'github_app_manifest' | 'github_app_installation';
/** A connection app Ploeg holds (Ploeg ADR-0195 section 1): a GitHub App it created from a manifest. Never a secret. */
export type ConnectionApp = { id: string; slug: string; owner: string | null };
/** A forge connection as Ploeg reports it, with the vendor account by its display login only, the connection app it was installed from, and whether Ploeg can mint a Run's credential through it (null when Ploeg does not say). */
export type ForgeConnection = { id: string; kind: string; instance: string; method: string; source: 'runtime' | 'static'; state: string; invalidReason: string | null; account: string | null; app: string | null; canMint: boolean | null };
/** One repository a forge connection's grant reaches (Ploeg ADR-0193 section 3), and whether Ploeg already registered it. */
export type GrantedRepository = { repository: string; private: boolean; canWrite: boolean; registered: boolean; key: string | null; stored: boolean };
/** One check of a dry run or a registration, as Ploeg reported it. */
export type TargetCheck = { name: string; result: 'pass' | 'fail' | 'unknown'; text: string };
/** What a dry run or a registration came to: accepted with the target Ploeg would store, or refused with Ploeg's reason and, for a refusal a later Ploeg release lifts, the record and release it waits for. */
export type TargetOutcome = {
  dryRun: boolean; outcome: 'accepted' | 'refused'; reason: string | null; message: string;
  checks: TargetCheck[]; target: { key: string; repository: string; branch: string; state: string } | null;
  readiness: PloegRegistration['readiness']; reasons: string[]; prepareAvailable: boolean; repository?: PublicRepository;
  waitsFor?: { record: string; release: string | null };
};
/** Whether an installation that already pushes to another forge blocks this one, and the Ploeg record and release that lift it. */
export type SecondForge = { forges: string[]; unread: boolean; waitsFor: { record: string; release: string | null } } | null;
/** An Integration Account Unfold stored for a forge connection made from the screen: the Ploeg connection id, the group or the one repository it was made for with the other repositories that one's CI uses and the account may or may not read, and the state Ploeg last reported. */
export type ForgeAccount = { id: string; connection: string; account: string | null; group?: string; repository?: string; reads?: string[]; unread?: string[]; state: string; createdAt: string; createdBy: string };
/** A repository of this forge people added from the screen, by its path on the forge, and the Ploeg connection it goes through. */
export type AddedRepository = { id: string; repository: string; connection: string };
/** One thing Ploeg left at the forge when it removed a connection (Ploeg ADR-0195 `leftAtVendor`), such as a service account, a token it could not revoke or an App installation. */
export type LeftAtForge = { kind: string; id: string; url: string | null };
/** `GET /api/onboarding/github`: whether this Ploeg serves the steps, the apps and connections it holds, and what Unfold stored. */
export type GithubOverview = {
  demo: boolean; manage: boolean; offered: boolean; served: { connect: boolean | null; register: boolean | null };
  secondForge: SecondForge;
  refused: ShownRefusal | null;
  callbackUrl: string | null; apps: ConnectionApp[]; connections: ForgeConnection[];
  accounts: ForgeAccount[]; repositories: AddedRepository[];
};

type PloegCalls = {
  operatorCall(user: User, path: string, options?: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; slow?: boolean; ifMatch?: string }): Promise<Record<string, unknown> | null>;
  connections(user: User, fresh?: boolean): Promise<PloegConnections>;
  isDemo: boolean;
};
type Steps = {
  manages(user: User): boolean;
  offers(kind: string): boolean;
  connects(user: User, keys: readonly string[]): boolean;
  admit(user: User, id: StepId, team?: string, keys?: readonly string[]): Promise<void>;
  available(user: User, id: StepId, fresh?: boolean): Promise<{ served: boolean | null }>;
  notOptedIn(user: User, step: StepId, code: OptInRefusal): void;
  optedIn(step: StepId): void;
  unproven?(): ShownRefusal | null;
};
const newAccountPauses = [1_000, 2_000, 4_000, 8_000];

type Repositories = {
  admitRegistration(user: User, url: string): void;
  register(user: User, input: { url: string; baseBranch: string; integrationAccount?: string }, registration: PloegRegistration): PublicRepository;
  remove(user: User, id: string, usedBy: (id: string) => string[]): void;
  reachThrough(user: User, id: string, connection: string, integrationAccount?: string): void;
  repositories(): { id: string; key: string; url: string; tenant: string; name: string; ploeg?: PloegRegistration }[];
};
type StateStore = { getSecret<T>(id: string): T | undefined; setSecret(id: string, value: unknown): void };
type EntityFact = { action: 'create' | 'update' | 'delete'; type: string; uid: string; name: string; data?: Record<string, unknown> };
/** What every forge flow needs: Unfold's store, Ploeg, the checklist backbone, the repository store and the audit chain. */
export type ForgeOptions = {
  db: Database; store: StateStore; ploeg: PloegCalls; steps: Steps; repositories: Repositories;
  usedBy: (repositoryId: string) => string[]; audit: (user: User, fact: EntityFact) => void;
  /** The release of the connected Ploeg. */
  release: () => string; plan: PloegSteps; now?: () => Date; pause?: (ms: number) => Promise<unknown>;
};
type Options = ForgeOptions & { baseUrl: string | undefined };
/**
 * What one forge flow differs in: Ploeg's adapter kind, the name people read, the web origin its repositories live
 * on, the shape of a repository path and the hint that names it, the steps it is admitted through, the Ploeg record
 * and release that let it join an installation on another forge, the words for Ploeg's refusals, the fallback code,
 * and, where Ploeg cannot mint a Run's credential through it yet, the record and release that will.
 */
export type Forge = {
  kind: string; name: string; origin: string; repository: RegExp; repositoryHint: string;
  connect: StepId; register: StepId; gate: { record: string; release: string | null };
  flowWords: Record<string, string>; targetWords: Record<string, string>; flowRefused: { status: number; code: string };
  mint?: { record: string; release: string | null };
};

type Tie = { user: string; signIn: string; at: string; flow: string; method: FlowMethod };
type Handoff = { user: string; signIn: string; expires: number; next: { kind: 'post'; url: string; manifest: string } | { kind: 'redirect'; url: string } };
/** Where the browser goes after Unfold relayed what GitHub handed back: a GitHub page, or the Connect GitHub page with the outcome. */
export type CallbackAnswer = { status: 303; location: string } | { status: 400; code: 'onboarding_state_invalid' };
/** The form a person posts to GitHub to create the App, served by Unfold because its pages may post forms only to itself. */
export type ManifestPage = { status: 200; action: string; manifest: string } | { status: 303; location: string } | { status: 404 };

/** The path GitHub sends a person back to after creating or installing the App; its query is never logged or stored. */
export const callbackPath = '/api/onboarding/github/callback';
const continuePath = '/api/onboarding/github/continue/';
const tieTtlMs = 10 * 60_000;
const connectGithubHref = '#settings/connections/github';
const tiesId = 'onboarding:github-flows';
const keyPattern = /^[a-z0-9][a-z0-9_.:-]{0,127}$/;
/** The shape of a Ploeg connection id. */
export const connectionId = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const branchPattern = /^(?!.*\.\.)(?!\/)(?!.*\/$)[A-Za-z0-9._/-]{1,255}$/;
const githubOrigin = 'https://github.com';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
/** A string field of Ploeg's answer, cut to `max`, or empty when it is not a string. */
export const short = (value: unknown, max = 200): string => typeof value === 'string' ? value.slice(0, max) : '';
/** A JSON object field of Ploeg's answer, or an empty object. */
export const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const items = (value: unknown, max: number): Record<string, unknown>[] => Array.isArray(value) ? value.slice(0, max).map(object) : [];

/** The Unfold codes a refusal from Ploeg's connection or registration routes comes back as, with their HTTP status. */
export const githubRefusalTable = [
  { status: 400, code: 'onboarding_state_invalid' },
  { status: 409, code: 'second_forge_unsupported' },
  { status: 409, code: 'onboarding_base_url_missing' },
  { status: 422, code: 'connections_not_accepted' },
  { status: 422, code: 'registration_not_accepted' },
  { status: 403, code: 'permission_required' },
  { status: 403, code: 'person_claim_required' },
  { status: 409, code: 'github_flow_refused' },
  { status: 503, code: 'connection_unavailable' },
  { status: 422, code: 'target_refused' },
  { status: 409, code: 'connection_in_use' },
  { status: 409, code: 'repository_in_use' },
  { status: 404, code: 'repository_not_found' },
] as const;
const optInStatus: Record<string, number> = { connections_not_accepted: 422, registration_not_accepted: 422, bindings_not_accepted: 422, permission_required: 403, person_claim_required: 403 };

const cursorPattern = /^[\x21-\x7e]{1,512}$/;
const maxGrantedPages = 50;
const registrarMs = 5 * 60_000;
const keptRegistrars = 1_000;
const optIn: ReadonlySet<string> = new Set(Object.keys(optInRefusals));
/** The words for Ploeg's flow refusals every forge shares. */
export const sharedFlowWords: Record<string, string> = {
  flow_in_progress: 'Unfold is already finishing this connection. Reload the page in a moment.',
  flow_limit: 'Too many connection attempts are open. Wait 15 minutes for them to expire, then start again.',
  id_taken: 'Another connection already has this name, now or before. Pick another one.',
  connection_limit: 'This installation allows no more connections (connections.max). Disconnect one first, or ask the person who installed Unfold to raise it.',
};
const githubFlowWords: Record<string, string> = {
  ...sharedFlowWords,
  unknown_flow: 'This attempt is over. Connect GitHub again.',
  flow_expired: 'The connection attempt expired before GitHub sent you back. Start Connect GitHub again.',
  account_mismatch: 'That is another GitHub account than this connection uses, so nothing changed. For another organisation, choose Connect another organisation.',
  already_connected: 'This GitHub organisation is already connected.',
  kind_not_allowed: 'The installation does not allow GitHub connections from the screen: connections.allow names no GitHub forge.',
  method_not_allowed: 'The installation does not allow this way of connecting GitHub: connections.allow does not list it.',
  redirect_uri_not_allowed: 'The installation does not list Unfold’s address among its connectionRedirectUris, so GitHub could not send you back.',
  webhook_base_missing: 'The installation has no public address GitHub can send events to (PLOEG_PUBLIC_WEBHOOK_BASE). The person who installed Unfold sets it.',
  capability_missing: 'This version cannot connect GitHub from the screen yet.',
  probe_failed: 'GitHub was asked with the new connection and did not accept it, so nothing was saved.',
  unknown_app: 'This installation has no such GitHub App any more.',
};
/** The words for Ploeg's registration refusals every forge shares. */
export const sharedTargetWords: Record<string, string> = {
  probe_failed: 'A check failed, so the repository was not added.',
  target_not_ready: 'Agents cannot work in this repository as it is.',
  conflicts_with_static: 'The installation’s own configuration already names this repository or its short name, and the configuration wins.',
  repository_excluded: 'The person who installed Unfold keeps agents out of this repository (targetRegistration.exclude). Choose another one.',
  key_taken: 'Another repository already has this short name. Pick another one.',
  target_exists: 'This repository was already added with other settings.',
  target_limit: 'This installation allows no more repositories (targetRegistration.max). Remove one first, or ask the person who installed Unfold to raise it.',
};
const githubTargetWords: Record<string, string> = {
  ...sharedTargetWords,
  not_granted: 'Unfold may not open this repository. Give it access on GitHub first.',
  grant_insufficient: 'Unfold may only read this repository. Agents need to push branches and open pull requests.',
  repository_not_found: 'GitHub has no such repository, or Unfold may not see it.',
  connection_unusable: 'The GitHub connection does not work right now. Install Unfold on GitHub again.',
  unknown_connection: 'This GitHub connection no longer exists. Reload the page.',
  capability_missing: 'This version cannot add GitHub repositories from the screen yet.',
};

function checksOf(value: unknown): TargetCheck[] {
  return items(value, 50).map(entry => {
    const result = short(entry.result, 16);
    return { name: short(entry.name, 100) || 'check', result: result === 'pass' || result === 'fail' ? result : 'unknown', text: short(entry.detail, 500) };
  });
}

function readinessOf(...sources: Record<string, unknown>[]): { readiness: PloegRegistration['readiness']; reasons: string[]; prepareAvailable: boolean } {
  let readiness: PloegRegistration['readiness'] = 'unknown';
  const reasons: string[] = [];
  let prepareAvailable = false;
  for (const source of sources) {
    const nested = object(source.readiness);
    const verdict = typeof source.readiness === 'string' ? source.readiness : nested.state ?? nested.verdict ?? (typeof nested.ready === 'boolean' ? (nested.ready ? 'ready' : 'not_ready') : undefined);
    if (verdict === 'ready' || verdict === 'not_ready') readiness = verdict;
    for (const reason of [...items(nested.reasons, 20), ...items(source.reasons, 20)]) { const code = short(reason.code ?? reason.reason, 64); if (code && !reasons.includes(code)) reasons.push(code); }
    for (const reason of [...(Array.isArray(nested.reasons) ? nested.reasons : []), ...(Array.isArray(source.reasons) ? source.reasons : [])]) if (typeof reason === 'string' && !reasons.includes(reason.slice(0, 64))) reasons.push(reason.slice(0, 64));
    if (source.prepareAvailable === true || nested.prepareAvailable === true) prepareAvailable = true;
  }
  return { readiness, reasons, prepareAvailable };
}

function githubUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4096) return undefined;
  try { const url = new URL(value); return url.protocol === 'https:' && url.origin === githubOrigin && !url.username && !url.password ? url.href : undefined; } catch { return undefined; }
}

/** A forge connection as Ploeg reports it, read field by field. */
export function forgeConnection(entry: Record<string, unknown>): ForgeConnection {
  const account = object(entry.account);
  return { id: short(entry.id, 128), kind: short(entry.kind, 64), instance: short(entry.instance, 128), method: short(entry.method, 64), source: entry.source === 'static' ? 'static' : 'runtime', state: short(entry.state, 64) || 'unknown', invalidReason: short(entry.invalidReason, 64) || null, account: short(account.login ?? account.username, 200) || null, app: short(entry.app, 128) || null, canMint: typeof entry.canMint === 'boolean' ? entry.canMint : null };
}

/**
 * What connecting any forge through Ploeg shares (OpenSpec change `self-serve-onboarding`, slice S4; system ADR-0060):
 * Ploeg's refusals in plain words, the second-forge gate, the repositories a connection's grant reaches, the dry run
 * and registration of a runtime Work Target (Ploeg ADR-0193), and the Integration Accounts that keep only the Ploeg
 * connection id. Each forge's own flow lives in its subclass.
 */
export class ForgeConnections {
  protected readonly options: ForgeOptions;
  protected readonly now: () => Date;
  protected readonly forge: Forge;
  private readonly registrars = new Map<string, { until: number; may: boolean }>();

  constructor(options: ForgeOptions, forge: Forge) { this.options = options; this.forge = forge; this.now = options.now ?? (() => new Date()); }

  /** Why Unfold can add no repository of this forge, by its address alone; null when it can. */
  protected get addressRefused(): string | null {
    const refusal = forgeAddressRefusal(this.forge.origin);
    return refusal && `Unfold adds repositories only from a ${this.forge.name} ${refusal.needs}. ${refusal.found}.`;
  }

  /** Refuses, before anything is sent, what could only end in a repository Unfold cannot add. */
  protected admitAddress(): void {
    if (this.addressRefused) throw new PloegError(409, 'forge_address_refused', `${this.addressRefused} The person who installed Unfold can add its repositories in the configuration instead.`);
  }

  protected refuse(user: User, step: StepId, error: unknown, words: Record<string, string>, fallback: { status: number; code: string }): never {
    if (!(error instanceof PloegOperatorRefusal)) throw error;
    if (optIn.has(error.code)) {
      this.options.steps.notOptedIn(user, step, error.code as OptInRefusal);
      throw new PloegError(optInStatus[error.code] ?? 422, error.code, `Ploeg serves this step, but the installation has not opted in (${error.code}). The person who installed Ploeg sets: ${optInRefusals[error.code as OptInRefusal].value}.`);
    }
    if (error.code === 'secret_store_unavailable' || error.code === 'vendor_unavailable') throw new PloegError(503, 'connection_unavailable', error.code === 'secret_store_unavailable' ? 'The installation’s secret store did not answer, so nothing was saved. The person who installed Unfold checks it; then try again.' : `${this.forge.name} did not answer. Try again in a minute.`);
    if (['person_token_required', 'ploeg_person_unproven'].includes(error.code)) throw new PloegError(403, 'person_claim_required', 'Ploeg makes this change only for a person it can prove. Sign out and in again, then try once more.');
    throw new PloegError(fallback.status, fallback.code, `${words[error.code] ?? (error.message || 'Ploeg refused it.')} (Ploeg: ${error.code})`);
  }

  protected async call(user: User, path: string, body?: Record<string, unknown>, slow = false): Promise<Record<string, unknown>> {
    return object(await this.options.ploeg.operatorCall(user, path, { ...(body === undefined ? {} : { method: 'POST' as const, body }), ...(slow ? { slow } : {}) }));
  }

  private async page(user: User, path: string, field: string, after: string | null, slow: boolean): Promise<{ found: Record<string, unknown>[]; nextCursor: string | null }> {
    const data = await this.call(user, `${path}?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`, undefined, slow);
    return { found: items(data[field], 100), nextCursor: typeof data.nextCursor === 'string' && data.nextCursor && data.nextCursor !== after ? data.nextCursor : null };
  }

  protected async pages(user: User, path: string, field: string, max: number, { slow }: { slow: boolean }): Promise<Record<string, unknown>[]> {
    const all: Record<string, unknown>[] = [];
    let after: string | null = null;
    do {
      const { found, nextCursor } = await this.page(user, path, field, after, slow);
      all.push(...found);
      after = nextCursor;
    } while (after && all.length < max);
    return all.slice(0, max);
  }

  protected items(value: unknown, max: number): Record<string, unknown>[] { return items(value, max); }

  protected gateOpen(): boolean {
    const since = this.forge.gate.release;
    const release = this.options.release();
    return since !== null && release !== 'unknown' && compareReleases(release, since) >= 0;
  }

  /** The other forges this installation pushes to, unless the connected Ploeg lets this forge join them; `unread` when Ploeg's connections read failed. */
  protected async secondForge(user: User): Promise<SecondForge> {
    const waitsFor = { record: this.forge.gate.record, release: this.forge.gate.release };
    if (this.gateOpen()) return null;
    const read = await this.options.ploeg.connections(user, true).catch(() => null);
    if (!read || !read.supported) return { forges: [], unread: true, waitsFor };
    const forges = [...new Set(read.repositories.map(repository => repository.forge))].filter(forge => forge !== this.forge.kind);
    return forges.length ? { forges, unread: false, waitsFor } : null;
  }

  /** Refuses, before anything is sent, a connection on an installation that pushes to another forge, or one whose forges Unfold could not read. */
  protected async admitSecondForge(user: User): Promise<void> {
    const secondForge = await this.secondForge(user);
    if (secondForge?.unread) throw new PloegError(503, 'ploeg_unavailable', `Unfold could not read which forges this installation pushes to, so it started no ${this.forge.name} connection and sent Ploeg nothing. Try again in a minute.`);
    if (secondForge) throw new PloegError(409, 'second_forge_unsupported', `This installation pushes to ${secondForge.forges.join(', ')}. Adding ${this.forge.name} needs Ploeg ${secondForge.waitsFor.release ?? `with ${secondForge.waitsFor.record}, not released yet`}, so Unfold sent Ploeg nothing.`);
  }

  /** The connections of this forge Ploeg holds, or how reading them failed: not served, refused with Ploeg's code, or Ploeg not answering. */
  protected async held(user: User): Promise<{ connections: ForgeConnection[] } | { served: false } | { unread: true } | { refused: ShownRefusal }> {
    try { return { connections: (await this.pages(user, 'forge-connections', 'connections', 200, { slow: false })).map(forgeConnection).filter(entry => entry.kind === this.forge.kind) }; }
    catch (error) {
      if (!(error instanceof PloegOperatorRefusal) || error.status >= 500) return { unread: true };
      if (error.status === 404 && error.code === 'not_found') return { served: false };
      return { refused: shownRefusal(error.code, error.message) };
    }
  }

  /** Why the page cannot make a first connection, before a person creates a credential for it. */
  protected unproven(connections: ForgeConnection[]): ShownRefusal | null {
    return connections.length ? null : this.options.steps.unproven?.() ?? null;
  }

  /** The Integration Accounts made from this screen with the state Ploeg reports now, `removed` for one Ploeg no longer holds. */
  protected liveAccounts(connections: ForgeConnection[]): ForgeAccount[] {
    const live = new Map(connections.map(entry => [entry.id, entry]));
    return this.accounts().map(entry => { const found = live.get(entry.connection); return { ...entry, state: found ? found.state : 'removed', account: found?.account ?? entry.account }; });
  }

  /** The web origin the repositories of this forge live on. */
  get origin(): string { return this.forge.origin; }

  /**
   * Whether Ploeg lets `user` register a repository, asked with an empty dry run: Ploeg checks who asks before it reads
   * what was asked, so it answers `invalid_request` to whoever its `targetRegistration.requireClaims` admits and writes
   * nothing. The answer is kept for five minutes per person; a Ploeg that does not answer counts as no.
   */
  async registersFor(user: User): Promise<boolean> {
    const held = this.registrars.get(user.id);
    if (held && held.until > this.now().getTime()) return held.may;
    const may = await this.call(user, 'targets?dryRun=true', {}).then(() => false, error => error instanceof PloegOperatorRefusal ? error.code === 'invalid_request' : undefined);
    if (may === undefined) return false;
    if (this.registrars.size >= keptRegistrars) this.registrars.clear();
    this.registrars.set(user.id, { until: this.now().getTime() + registrarMs, may });
    return may;
  }

  private keyOf(repository: string): string { return repositoryKey(`${this.forge.origin}/${repository}`); }

  /** Every repository a forge connection's grant reaches, read page by page as {@link grantedPage} answers them. */
  async granted(user: User, connection: string): Promise<{ connection: string; repositories: GrantedRepository[] }> {
    const repositories: GrantedRepository[] = [];
    let after: string | null = null;
    for (let read = 0; read < maxGrantedPages; read++) {
      const page = await this.grantedPage(user, connection, after);
      repositories.push(...page.repositories);
      after = page.nextCursor;
      if (!after) break;
    }
    return { connection, repositories };
  }

  /**
   * At most a hundred of the repositories a forge connection's grant reaches, as Ploeg lists them, marked where Unfold
   * already stored one, with `nextCursor` for the ones after them. An administrator gets all of them, anyone else those they maintain.
   */
  async grantedPage(user: User, connection: string, after: string | null): Promise<{ connection: string; repositories: GrantedRepository[]; nextCursor: string | null }> {
    if (!this.options.steps.manages(user) && !user.maintains?.size) throw new PloegError(403, 'forbidden', 'Only an administrator, or a Maintainer of a repository who linked their own account, sees what this connection reaches.');
    if (!connectionId.test(connection)) throw new PloegError(400, 'invalid_input', `Name a ${this.forge.name} connection Ploeg holds.`);
    this.admitAddress();
    if (after !== null && !cursorPattern.test(after)) throw new PloegError(400, 'invalid_input', 'Ask for the next repositories with the nextCursor of the answer before.');
    let page: { found: Record<string, unknown>[]; nextCursor: string | null };
    try { page = await this.page(user, `forge-connections/${encodeURIComponent(connection)}/repositories`, 'repositories', after, true); }
    catch (error) { return this.refuse(user, this.forge.register, error, this.forge.targetWords, { status: 422, code: 'target_refused' }); }
    const stored = new Set(this.options.repositories.repositories().filter(entry => entry.tenant === defaultTenant).map(entry => entry.key));
    const repositories = page.found.map(entry => {
      const repository = short(entry.fullName, 300);
      return { repository, private: entry.private === true, canWrite: entry.canWrite === true, registered: entry.registered === true, key: short(entry.key, 128) || null, stored: stored.has(this.keyOf(repository)) };
    }).filter(entry => this.forge.repository.test(entry.repository) && this.options.steps.connects(user, [this.keyOf(entry.repository)]));
    return { connection, repositories, nextCursor: page.nextCursor };
  }

  /**
   * Registers one repository the connection reaches as a runtime Work Target (Ploeg ADR-0193) under an explicit
   * lower-case key: always a dry run first, then, unless `dryRun`, the registration, after which Unfold stores the
   * repository and grants it to Own work. A refused dry run answers its checks; a refused registration stores nothing.
   */
  async register(user: User, input: unknown): Promise<TargetOutcome> {
    const data = object(input);
    const dryRun = data.dryRun !== false;
    const connection = typeof data.connection === 'string' && connectionId.test(data.connection) ? data.connection : '';
    const repository = typeof data.repository === 'string' && this.forge.repository.test(data.repository) ? data.repository : '';
    const key = typeof data.key === 'string' ? data.key : '';
    const branch = data.branch === undefined || data.branch === '' ? undefined : typeof data.branch === 'string' && branchPattern.test(data.branch) ? data.branch : null;
    if (!connection || !repository || branch === null) throw new PloegError(400, 'invalid_input', `Send {connection, repository: "${this.forge.repositoryHint}", key}, and branch only to name a base branch other than the default.`);
    if (!keyPattern.test(key)) throw new PloegError(400, 'invalid_input', 'Name the repository’s key yourself, in lower case: letters, digits and . _ : - only, such as acme-shop. Tasks pick it with the label repo/<key>.');
    this.admitAddress();
    await this.options.steps.admit(user, this.forge.register, undefined, [this.keyOf(repository)]);
    this.options.repositories.admitRegistration(user, `${this.forge.origin}/${repository}`);
    const body = { connection, repository, key, ...(branch ? { branch } : {}) };
    const check = () => this.attempt(user, 'targets?dryRun=true', body, true);
    const first = await check();
    const trial = first.reason === 'capability_missing' && await this.reachesNow(user, connection) ? await check() : first;
    if (dryRun || trial.outcome === 'refused') return trial;
    const done = await this.attempt(user, 'targets', body, false);
    if (done.outcome === 'refused') throw new PloegError(422, 'target_refused', `${done.message} (Ploeg: ${done.reason})`);
    const account = this.accountFor(connection);
    const registration: PloegRegistration = { target: done.target?.key || key, connection, readiness: done.readiness, reasons: done.reasons, prepareAvailable: done.prepareAvailable, registeredAt: this.now().toISOString() };
    const stored = this.options.repositories.register(user, { url: `${this.forge.origin}/${repository}`, baseBranch: done.target?.branch || branch || 'main', ...(account ? { integrationAccount: account } : {}) }, registration);
    return { ...done, repository: stored };
  }

  /**
   * Whether Ploeg finds, looking again now, that it can give each agent access through this connection: it last looked
   * when the account behind it may not have had a repository yet. A forge shows a new account its one repository a
   * moment after it was let in, so for an account of one repository Unfold keeps looking for a while.
   */
  private async reachesNow(user: User, connection: string): Promise<boolean> {
    const look = async () => {
      const looked = await this.call(user, `forge-connections/${encodeURIComponent(connection)}/probe`, {}, true).catch(() => ({}));
      return forgeConnection(object(object(looked).connection)).canMint === true;
    };
    if (await look()) return true;
    if (!this.accounts().find(entry => entry.connection === connection)?.repository) return false;
    for (const ms of newAccountPauses) {
      await (this.options.pause ?? delay)(ms);
      if (await look()) return true;
    }
    return false;
  }

  private async attempt(user: User, path: string, body: Record<string, unknown>, dryRun: boolean): Promise<TargetOutcome> {
    try {
      const answer = await this.call(user, path, body);
      this.options.steps.optedIn(this.forge.register);
      const refusal = object(answer.refusal);
      if (typeof refusal.code === 'string') throw new PloegOperatorRefusal(422, short(refusal.code, 64), short(refusal.message, 1000), answer);
      const target = object(answer.target);
      const { readiness, reasons, prepareAvailable } = readinessOf(answer, target);
      return { dryRun, outcome: 'accepted', reason: null, message: dryRun ? 'This repository can be added.' : 'The repository is added.', checks: checksOf(answer.checks ?? target.checks), target: { key: short(target.key, 128) || String(body.key), repository: short(target.repository, 300) || String(body.repository), branch: short(target.branch, 255), state: short(target.state, 64) || (dryRun ? 'not_registered' : 'active') }, readiness, reasons, prepareAvailable };
    } catch (error) {
      if (!(error instanceof PloegOperatorRefusal) || optIn.has(error.code) || ['secret_store_unavailable', 'vendor_unavailable', 'person_token_required', 'ploeg_person_unproven'].includes(error.code)) return this.refuse(user, this.forge.register, error, this.forge.targetWords, { status: 422, code: 'target_refused' });
      const { readiness, reasons, prepareAvailable } = readinessOf(error.detail, object(error.detail.target));
      const waitsFor = error.code === 'capability_missing' && this.forge.mint ? { waitsFor: { record: this.forge.mint.record, release: this.forge.mint.release } } : {};
      const said = this.forge.targetWords[error.code];
      const message = said ? `${said}${waitsFor.waitsFor && error.message ? ` Ploeg says: ${error.message}` : ''}` : error.message || 'Ploeg refused this repository.';
      return { dryRun, outcome: 'refused', reason: error.code, message, checks: checksOf(error.detail.checks), target: null, readiness, reasons, prepareAvailable, ...waitsFor };
    }
  }

  protected accounts(): ForgeAccount[] {
    return (this.options.db.prepare("SELECT body FROM integration_accounts WHERE tenant=? AND role='forge' AND provider=? ORDER BY created_at, id").all(defaultTenant, this.forge.kind) as { body: string }[])
      .map(row => JSON.parse(row.body) as { id: string; ploegConnection?: string; account?: string | null; group?: string; repository?: string; reads?: string[]; unread?: string[]; state?: string; createdAt: string; createdBy: string })
      .filter(entry => entry.ploegConnection)
      .map(entry => ({ id: entry.id, connection: entry.ploegConnection!, account: entry.account ?? null, ...(entry.group ? { group: entry.group } : {}), ...(entry.repository ? { repository: entry.repository } : {}), ...(entry.reads?.length ? { reads: entry.reads } : {}), ...(entry.unread?.length ? { unread: entry.unread } : {}), state: entry.state ?? 'unknown', createdAt: entry.createdAt, createdBy: entry.createdBy }));
  }

  /** Forgets the Integration Account of a connection Ploeg removed, audited as deleted. */
  protected forgetAccount(user: User, connection: string): void {
    const found = this.accounts().find(entry => entry.connection === connection);
    if (!found) return;
    this.options.db.prepare("DELETE FROM integration_accounts WHERE id=? AND tenant=? AND role='forge' AND provider=?").run(found.id, defaultTenant, this.forge.kind);
    this.options.audit(user, { action: 'delete', type: 'Integration Account', uid: found.id, name: `${this.forge.name} connection ${connection}`, data: { role: 'forge', provider: this.forge.kind, ploegConnection: connection } });
  }

  /** How many connections of this forge made from this screen Ploeg last reported usable. */
  usable(): number { return this.accounts().filter(entry => entry.state === 'active' || entry.state === 'awaiting_consent').length; }

  /** Whether this installation lets people connect this forge from the screen. */
  protected get offered(): boolean { return this.options.steps.offers(this.forge.kind); }

  /** Ploeg's adapter kind of this forge. */
  get kind(): string { return this.forge.kind; }

  /** The connections of this forge made from the screen that Ploeg can use now. */
  async usableConnections(user: User): Promise<{ id: string; account: string; repository?: string }[]> {
    const held = this.accounts().length ? await this.held(user) : null;
    return held && 'connections' in held ? this.liveAccounts(held.connections).filter(entry => entry.state === 'active').map(entry => ({ id: entry.connection, account: entry.account ?? '', ...(entry.repository ? { repository: entry.repository } : {}) })) : [];
  }

  /** This forge as a tool people connect from the screen: how its connections fare in Ploeg now, and the repositories Ploeg registered through them. */
  async tool(user: User): Promise<ScreenTool> {
    const accounts = this.accounts();
    const held = accounts.length ? await this.held(user) : null;
    const live = held && 'connections' in held ? this.liveAccounts(held.connections).map(entry => ({ connection: entry.connection, account: entry.account || entry.connection, state: entry.state })) : accounts.map(entry => ({ connection: entry.connection, account: entry.account || entry.connection, state: 'unknown' }));
    const states = new Map(live.map(entry => [entry.connection, entry.state]));
    const added = this.added().filter(entry => states.has(entry.connection));
    return { kind: this.forge.kind, offered: this.offered, role: 'code', state: toolState(live.map(entry => entry.state)), reaches: added.map(entry => entry.repository), lost: lostAccounts(live), stopped: added.filter(entry => asksRepair(states.get(entry.connection)!)).map(entry => entry.repository) };
  }

  /** The repositories of this forge people added from the screen, oldest first, also those added while the forge had another address. */
  protected added(): AddedRepository[] {
    const connections = new Set(this.accounts().map(entry => entry.connection));
    return this.options.repositories.repositories().flatMap(entry => entry.tenant === defaultTenant && entry.ploeg && (connections.has(entry.ploeg.connection) || entry.url.startsWith(`${this.forge.origin}/`)) ? [{ id: entry.id, repository: new URL(entry.url).pathname.slice(1), connection: entry.ploeg.connection }] : []);
  }

  /**
   * Lets Ploeg reach a repository people added from the screen through another connection of this forge. Ploeg keeps
   * its target, so the Lists and the work that name it go on. One that goes through `connection` already stays.
   */
  protected async moveTo(user: User, id: string, connection: string): Promise<boolean> {
    const found = this.options.repositories.repositories().find(entry => entry.id === id && entry.ploeg);
    if (!found || found.ploeg!.connection === connection) return false;
    const { target } = found.ploeg!;
    try {
      const held = this.items((await this.call(user, 'targets')).targets, 1_000).find(entry => entry.key === target && entry.source === 'runtime');
      if (!held) throw new PloegOperatorRefusal(404, 'unknown_target', 'Ploeg no longer lists this repository.', {});
      if (held.connection !== connection) {
        const move = () => this.options.ploeg.operatorCall(user, `targets/${encodeURIComponent(target)}`, { method: 'PUT', body: { connection }, slow: true, ifMatch: `"${Number(held.revision)}"` });
        await move().catch(async (error: unknown) => {
          if (!(error instanceof PloegOperatorRefusal) || error.code !== 'capability_missing' || !await this.reachesNow(user, connection)) throw error;
          return move();
        });
      }
    } catch (error) { return this.refuse(user, this.forge.register, error, this.forge.targetWords, { status: 422, code: 'target_refused' }); }
    this.options.repositories.reachThrough(user, id, connection, this.accountFor(connection));
    return true;
  }

  /**
   * Takes a repository people added from the screen out of Ploeg (Ploeg ADR-0193 section 6) and out of Unfold.
   * Refused with `409 repository_in_use` while a List still sends its tasks there. One Ploeg no longer has is
   * forgotten; nothing changes at the forge.
   */
  async unregister(user: User, id: string): Promise<{ removed: string }> {
    if (!this.options.steps.manages(user)) throw new PloegError(403, 'forbidden', 'Only an administrator connects accounts and adds repositories and Lists.');
    const found = this.options.repositories.repositories().find(entry => entry.id === id && entry.ploeg && this.added().some(added => added.id === id));
    if (!found) throw new PloegError(404, 'repository_not_found', 'This repository is no longer here. Reload the page to see the ones there are.');
    const using = this.options.usedBy(id);
    if (using.length) throw new PloegError(409, 'repository_in_use', `${using.join(', ')} still ${using.length === 1 ? 'sends' : 'send'} tasks to this repository. Remove ${using.length === 1 ? 'that List' : 'those Lists'} first.`);
    await this.options.steps.admit(user, this.forge.register);
    try { await this.options.ploeg.operatorCall(user, `targets/${encodeURIComponent(found.ploeg!.target)}`, { method: 'DELETE' }); }
    catch (error) {
      if (error instanceof PloegOperatorRefusal && error.code === 'target_in_use') throw new PloegError(409, 'repository_in_use', 'A List still sends tasks to this repository. Remove that List first.');
      if (!(error instanceof PloegOperatorRefusal && error.status === 404)) return this.refuse(user, this.forge.register, error, this.forge.targetWords, { status: 422, code: 'target_refused' });
    }
    this.options.repositories.remove(user, id, () => []);
    return { removed: id };
  }

  /**
   * Removes a connection of this forge in Ploeg and forgets its Integration Account. Ploeg answers what it left at the
   * forge, such as a service account or a token it could not revoke, and the page shows it. One Ploeg no longer holds
   * is forgotten as removed; one a repository or binding still uses is refused with `409 connection_in_use`.
   */
  async remove(user: User, connection: string): Promise<{ removed: string; leftAtVendor: LeftAtForge[] }> {
    if (!this.options.steps.manages(user)) throw new PloegError(403, 'forbidden', 'Only an administrator connects accounts and adds repositories and Lists.');
    if (!connectionId.test(connection)) throw new PloegError(400, 'invalid_input', `Name a ${this.forge.name} connection Ploeg holds.`);
    await this.options.steps.admit(user, this.forge.connect);
    let answer: Record<string, unknown> = {};
    try { answer = object(await this.options.ploeg.operatorCall(user, `forge-connections/${encodeURIComponent(connection)}`, { method: 'DELETE' })); }
    catch (error) {
      if (error instanceof PloegOperatorRefusal && error.code === 'connection_in_use') throw new PloegError(409, 'connection_in_use', `Repositories still go through this ${this.forge.name} connection. Remove them first, then disconnect.`);
      if (!(error instanceof PloegOperatorRefusal && error.status === 404)) return this.refuse(user, this.forge.connect, error, this.forge.flowWords, this.forge.flowRefused);
    }
    const leftAtVendor = (Array.isArray(answer.leftAtVendor) ? answer.leftAtVendor.slice(0, 50) : []).map(object).map(entry => ({ kind: short(entry.kind, 64), id: short(entry.id, 255), url: short(entry.url, 2048) || null })).filter(entry => entry.kind);
    this.forgetAccount(user, connection);
    return { removed: connection, leftAtVendor };
  }

  private accountFor(connection: string): string | undefined { return this.accounts().find(entry => entry.connection === connection)?.id; }

  protected saveAccount(user: User, connection: ForgeConnection, data: Record<string, string> = {}, ci: Pick<ForgeAccount, 'reads' | 'unread'> = {}): string {
    const at = this.now().toISOString();
    const existing = this.accounts().find(entry => entry.connection === connection.id);
    const id = existing?.id ?? `ia-${randomBytes(6).toString('hex')}`;
    const group = data.group ?? existing?.group;
    const repository = data.repository ?? existing?.repository;
    const body = { id, tenant: defaultTenant, role: 'forge', provider: this.forge.kind, baseUrl: this.forge.origin, ploegConnection: connection.id, account: connection.account, ...(group ? { group } : {}), ...(repository ? { repository } : {}), ...(ci.reads?.length ? { reads: ci.reads } : {}), ...(ci.unread?.length ? { unread: ci.unread } : {}), state: connection.state, createdAt: existing?.createdAt ?? at, createdBy: existing?.createdBy ?? user.name, updatedAt: at, updatedBy: user.name };
    this.options.db.prepare("INSERT INTO integration_accounts(id,tenant,role,provider,base_url,account_id,created_at,body) VALUES(?,?,'forge',?,?,?,?,?) ON CONFLICT(tenant,provider,base_url,account_id) DO UPDATE SET body=excluded.body ON CONFLICT(id) DO UPDATE SET base_url=excluded.base_url, body=excluded.body").run(id, defaultTenant, body.provider, this.forge.origin, connection.id, body.createdAt, JSON.stringify(body));
    this.options.steps.optedIn(this.forge.connect);
    this.options.audit(user, { action: existing ? 'update' : 'create', type: 'Integration Account', uid: id, name: `${this.forge.name} connection ${connection.id}${connection.account ? ` (${connection.account})` : ''}`, data: { role: 'forge', provider: body.provider, ploegConnection: connection.id, state: connection.state, ...data, ...(ci.reads?.length ? { reads: ci.reads.join(',') } : {}) } });
    return id;
  }
}

/**
 * Connect GitHub and register repositories from Settings → Connections (OpenSpec change `self-serve-onboarding`,
 * slice S4; system ADR-0060). Ploeg owns the connection: it starts each flow and issues its `state` (Ploeg ADR-0195),
 * converts the manifest code, holds every key and registers each repository (Ploeg ADR-0193). Unfold ties each
 * `state` to the person's sign-in, sends the person to GitHub, relays the code or installation id once without keeping
 * it, and stores only the Ploeg connection id and the repositories Ploeg registered, granted to Own work. The
 * one-time step from Unfold to GitHub lives in this process's memory, so it assumes one Unfold replica, as its SQLite
 * store does; a restart between starting and continuing only means starting again.
 */
export class GithubConnections extends ForgeConnections {
  private readonly baseUrl: string | undefined;
  private readonly handoffs = new Map<string, Handoff>();

  constructor(options: Options) {
    super(options, {
      kind: options.plan.pair.forge, name: options.plan.pair.forgeName, origin: githubOrigin, repository: /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/, repositoryHint: 'owner/name',
      connect: 'connect-github', register: 'register-repositories', gate: options.plan.secondForge,
      flowWords: githubFlowWords, targetWords: githubTargetWords, flowRefused: { status: 409, code: 'github_flow_refused' },
    });
    this.baseUrl = options.baseUrl;
  }

  /** Unfold's callback for GitHub's `redirect_url` and `setup_url`, or null without a `baseUrl`. */
  callbackUrl(): string | null { return this.baseUrl ? `${this.baseUrl.replace(/\/+$/, '')}${callbackPath}` : null; }

  private ties(): Record<string, Tie> {
    const cutoff = this.now().getTime() - tieTtlMs;
    return Object.fromEntries(Object.entries(this.options.store.getSecret<Record<string, Tie>>(tiesId) ?? {}).filter(([, tie]) => Date.parse(tie.at) > cutoff));
  }

  private tie(user: User, signIn: string, state: string, flow: string, method: FlowMethod): void {
    this.options.store.setSecret(tiesId, { ...this.ties(), [hash(state)]: { user: user.id, signIn: hash(signIn), at: this.now().toISOString(), flow, method } });
  }

  private tied(state: string): Tie | undefined { return this.ties()[hash(state)]; }

  private untie(state: string): void {
    const ties = this.ties();
    delete ties[hash(state)];
    this.options.store.setSecret(tiesId, ties);
  }

  /**
   * What the Connect GitHub page shows. It asks Ploeg only reads and writes nothing: a refused read is shown with the
   * install value that opts the installation in, and each connection's state is Ploeg's live one.
   */
  async overview(user: User): Promise<GithubOverview> {
    const manage = this.options.steps.manages(user);
    const base = { manage, offered: this.offered, callbackUrl: manage ? this.callbackUrl() : null, accounts: this.accounts(), repositories: this.added(), refused: null };
    if (this.options.ploeg.isDemo) return { demo: true, served: { connect: false, register: false }, secondForge: null, apps: [], connections: [], ...base };
    const [connect, register] = await Promise.all([this.options.steps.available(user, 'connect-github', true), this.options.steps.available(user, 'register-repositories', true)]);
    const served = { connect: connect.served, register: register.served };
    if (served.connect === false) return { demo: false, served, secondForge: null, apps: [], connections: [], ...base };
    const held = await this.held(user);
    if ('unread' in held) return { demo: false, served: { ...served, connect: served.connect === true ? true : null }, secondForge: null, apps: [], connections: [], ...base };
    if ('served' in held) return { demo: false, served: { ...served, connect: false }, secondForge: null, apps: [], connections: [], ...base };
    if ('refused' in held) return { demo: false, served: { ...served, connect: true }, secondForge: null, apps: [], connections: [], ...base, refused: held.refused };
    const [apps, secondForge] = await Promise.all([
      this.call(user, 'connection-apps').then(data => this.items(data.connectionApps, 50).filter(entry => entry.kind === this.forge.kind).map(entry => ({ id: short(entry.id, 128), slug: short(entry.slug, 100), owner: short(object(entry.owner).login, 100) || null }))).catch(() => []),
      this.secondForge(user),
    ]);
    return { demo: false, served: { ...served, connect: true }, secondForge, apps, connections: held.connections, ...base, refused: this.unproven(held.connections), accounts: this.liveAccounts(held.connections) };
  }

  /**
   * The Connect GitHub and Register repositories lines of the onboarding checklist, once Ploeg serves the steps: the
   * second-forge state, then green from the connections and repositories made on this screen.
   */
  lines(manage: boolean, context: { otherForges: string[] }): Partial<Record<StepId, ChecklistLine>> {
    const { pair, secondForge } = this.options.plan;
    const ask = manage ? {} : { fix: 'Ask an administrator to connect this.' };
    const link = (label: string) => manage ? { action: { label, href: connectGithubHref, kind: 'link' as const } } : {};
    const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    const registered = this.options.repositories.repositories().filter(entry => entry.tenant === defaultTenant && entry.ploeg);
    const blocked = context.otherForges.length > 0 && !this.gateOpen();
    return {
      'connect-github': blocked
        ? { id: 'connect-github', stage: 2, title: 'Connect GitHub', status: 'unavailable', reason: 'second_forge_unsupported', text: `This installation pushes to ${list(context.otherForges)}. Adding ${pair.forgeName} needs Ploeg ${secondForge.release ?? `with ${secondForge.record}, not released yet`}.`, waitsFor: { record: secondForge.record, release: secondForge.release }, ...ask }
        : this.usable() > 0
          ? { id: 'connect-github', stage: 2, title: 'Connect GitHub', status: 'ok', text: `Ploeg holds a ${pair.forgeName} connection made from this screen.`, ...link('Add another installation') }
          : { id: 'connect-github', stage: 2, title: 'Connect GitHub', status: 'pending', text: `Create the ${pair.forgeName} App with ${pair.forgeName}’s App manifest flow, or install the App Ploeg already holds, on the repositories agents may work on. Ploeg keeps every key; Unfold keeps none.`, ...ask, ...link('Connect GitHub') },
      'register-repositories': registered.length
        ? { id: 'register-repositories', stage: 3, title: 'Register repositories', status: 'ok', text: `Ploeg registered ${registered.length === 1 ? '1 repository' : `${registered.length} repositories`} from this screen: ${list(registered.map(entry => entry.name))}.`, ...link('Register more') }
        : { id: 'register-repositories', stage: 3, title: 'Register repositories', status: 'pending', text: 'Pick repositories the forge connection reaches. Ploeg checks each one in a dry run before it registers it.', ...ask, ...link('Pick repositories') },
    };
  }

  /**
   * Starts a Ploeg flow for `user`: the App manifest flow, or installing an App Ploeg already holds, again for
   * `connection` to repair that connection or change the repositories it reaches. Ploeg issues the
   * `state`; Unfold ties its hash to this sign-in for ten minutes and answers a one-time address on Unfold that sends
   * the person on to GitHub. Refused before anything is sent for someone who is not an Admin, a Ploeg that does not
   * serve the step, an installation that serves another forge, or an Unfold without a `baseUrl`.
   */
  async start(user: User, signIn: string | undefined, input: unknown): Promise<{ flow: { id: string; method: FlowMethod; expiresAt: string }; continue: string }> {
    await this.options.steps.admit(user, 'connect-github');
    if (!signIn) throw new PloegError(403, 'browser_only', 'Connect GitHub from Unfold in your browser.');
    const data = object(input);
    const method: FlowMethod = data.method === 'install' ? 'github_app_installation' : 'github_app_manifest';
    const app = typeof data.app === 'string' && connectionId.test(data.app) ? data.app : undefined;
    const owner = typeof data.owner === 'string' && data.owner !== '' ? data.owner : undefined;
    const connection = data.connection === undefined ? undefined : typeof data.connection === 'string' && connectionId.test(data.connection) ? data.connection : null;
    if (method === 'github_app_installation' && !app) throw new PloegError(400, 'invalid_input', 'Name the GitHub App Ploeg holds to install it: {method: "install", app}.');
    if (connection === null || connection && method === 'github_app_manifest') throw new PloegError(400, 'invalid_input', 'Name the GitHub connection to install again as {method: "install", app, connection}.');
    if (owner !== undefined && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) throw new PloegError(400, 'invalid_input', 'owner must be a GitHub organisation login, or left out for your own account.');
    const callback = this.callbackUrl();
    if (!callback) throw new PloegError(409, 'onboarding_base_url_missing', 'Unfold has no baseUrl, so GitHub could not send you back. The person who installed Unfold sets baseUrl to its public address.');
    await this.admitSecondForge(user);
    let answer: Record<string, unknown>;
    try { answer = await this.call(user, 'connection-flows', { port: 'forge', kind: this.forge.kind, instance: this.forge.kind, method, redirectUri: callback, ...(app && method === 'github_app_installation' ? { app } : {}), ...(connection ? { connection } : {}), ...(owner && method === 'github_app_manifest' ? { owner } : {}) }); }
    catch (error) { return this.refuse(user, 'connect-github', error, this.forge.flowWords, this.forge.flowRefused); }
    const flow = object(answer.flow);
    const state = short(flow.state, 512);
    const next = this.nextOf(method, object(answer.next));
    if (!state || !next || !short(flow.id, 128)) throw new PloegError(502, 'ploeg_response', 'Ploeg answered the start of the connection in a form this Unfold cannot read.');
    this.tie(user, signIn, state, short(flow.id, 128), method);
    const handoff = randomBytes(24).toString('base64url');
    this.handoffs.set(handoff, { user: user.id, signIn: hash(signIn), expires: this.now().getTime() + tieTtlMs, next });
    return { flow: { id: short(flow.id, 128), method, expiresAt: short(flow.expiresAt, 64) }, continue: `${continuePath}${handoff}` };
  }

  private nextOf(method: FlowMethod, next: Record<string, unknown>): Handoff['next'] | undefined {
    if (method === 'github_app_installation') { const url = githubUrl(next.installUrl); return url ? { kind: 'redirect', url } : undefined; }
    const url = githubUrl(next.postUrl);
    if (typeof next.manifest !== 'string' || next.manifest.length > 65_536) return undefined;
    let manifest: Record<string, unknown>;
    try { manifest = object(JSON.parse(next.manifest)); } catch { return undefined; }
    return url && Object.keys(manifest).length ? { kind: 'post', url, manifest: JSON.stringify(manifest) } : undefined;
  }

  /** The one-time step from Unfold to GitHub for the person who started the flow, in the same sign-in. */
  continue(user: User | undefined, signIn: string | undefined, id: string): ManifestPage {
    for (const [key, entry] of this.handoffs) if (entry.expires < this.now().getTime()) this.handoffs.delete(key);
    const handoff = this.handoffs.get(id);
    if (!handoff || !user || !signIn || handoff.user !== user.id || handoff.signIn !== hash(signIn)) return { status: 404 };
    this.handoffs.delete(id);
    return handoff.next.kind === 'redirect' ? { status: 303, location: handoff.next.url } : { status: 200, action: handoff.next.url, manifest: handoff.next.manifest };
  }

  /**
   * Handles GitHub sending the person back: checks that the `state` is one Unfold tied to this person's sign-in in
   * the last ten minutes, then relays the manifest code or the installation id to Ploeg. It forgets the `state` once
   * Ploeg completed the flow or refused it, and keeps it when Ploeg could not answer, so reloading the page gets Ploeg's
   * `replayed` answer (Ploeg ADR-0195 section 11). Nothing GitHub sent is stored or logged. After the App is created,
   * the person goes straight on to install it.
   */
  async callback(user: User | undefined, signIn: string | undefined, query: URLSearchParams): Promise<CallbackAnswer> {
    const state = query.get('state') ?? '';
    const code = query.get('code');
    const installation = query.get('installation_id');
    const tie = state && state.length <= 512 ? this.tied(state) : undefined;
    const method: FlowMethod | undefined = installation ? 'github_app_installation' : code ? 'github_app_manifest' : undefined;
    if (!tie || !user || !signIn || tie.user !== user.id || tie.signIn !== hash(signIn) || tie.method !== method || !this.options.steps.manages(user)) return { status: 400, code: 'onboarding_state_invalid' };
    const back = (outcome: string, value: string) => ({ status: 303 as const, location: `/?${outcome}=${encodeURIComponent(value)}#settings/connections/github` });
    try {
      if (method === 'github_app_manifest') {
        if (!/^[A-Za-z0-9_-]{1,200}$/.test(code!)) return { status: 400, code: 'onboarding_state_invalid' };
        const answer = await this.call(user, 'connection-flows/complete', { state, code }, true);
        this.untie(state);
        const app = object(answer.connectionApp);
        if (short(app.id, 128)) this.options.audit(user, { action: 'create', type: 'GitHub App', uid: short(app.id, 128), name: `GitHub App ${short(app.slug, 100) || short(app.id, 128)} created through Ploeg`, data: { change: 'created_from_manifest' } });
        const flow = object(answer.flow);
        const next = this.nextOf('github_app_installation', object(answer.next));
        const nextState = short(flow.state, 512);
        if (!next || !nextState || !short(flow.id, 128)) return back('github', 'app_created');
        this.tie(user, signIn, nextState, short(flow.id, 128), 'github_app_installation');
        return { status: 303, location: next.url };
      }
      if (!/^[1-9][0-9]{0,19}$/.test(installation!)) return { status: 400, code: 'onboarding_state_invalid' };
      const setupAction = query.get('setup_action') === 'request' ? 'request' : query.get('setup_action') === 'update' ? 'update' : 'install';
      const answer = await this.call(user, 'connection-flows/complete', { state, installationId: installation, setupAction }, true);
      this.untie(state);
      const connection = forgeConnection(object(answer.connection));
      if (!connection.id) return back('github', 'connected');
      this.saveAccount(user, connection);
      return back('github', connection.state === 'awaiting_consent' ? 'awaiting_consent' : 'connected');
    } catch (error) {
      if (error instanceof PloegOperatorRefusal && error.status < 500) this.untie(state);
      try { this.refuse(user, 'connect-github', error, this.forge.flowWords, this.forge.flowRefused); }
      catch (refused) { return back('github_error', refused instanceof PloegError ? refused.code : 'connection_unavailable'); }
      return back('github_error', 'connection_unavailable');
    }
  }
}

/** The page that posts the App manifest to GitHub: one button, no script, its only form target GitHub. */
export function manifestPage(action: string, manifest: string): { html: string; csp: string } {
  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Continue to GitHub</title><link rel="stylesheet" href="/styles.css"></head><body><main><h1>Continue to GitHub</h1><p>Everything is filled in there. Choose Create GitHub App, and GitHub sends you back to Unfold.</p><form method="post" action="${escapeHtml(action)}"><input type="hidden" name="manifest" value="${escapeHtml(manifest)}"><button type="submit" class="button">Continue to GitHub</button></form><p><a href="/#settings/connections/github">Back to Unfold</a></p></main></body></html>`;
  return { html, csp: `default-src 'none'; style-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action ${githubOrigin}` };
}

/** The page a callback Unfold cannot match to the person's sign-in answers with: nothing was relayed. */
export function invalidStatePage(): string {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect GitHub again</title><link rel="stylesheet" href="/styles.css"></head><body><main><h1>Connect GitHub again</h1><p>That took longer than ten minutes, or it started in another browser. Nothing was changed (onboarding_state_invalid).</p><p><a href="/#settings/connections/github">Back to Unfold</a></p></main></body></html>';
}
