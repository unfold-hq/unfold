import { createHash } from 'node:crypto';
import { agentPattern } from './client-projects.ts';
import { PloegError, PloegOperatorRefusal, type PloegConnectionRepository, type PloegConnections, type PloegTeam } from './ploeg.ts';
import { runtimeRepositories, type PloegBinding, type PloegBindingCheck, type PloegConnectionApi, type PloegScopeLevel, type PloegTrackerConnection, type PloegWorkTarget } from './ploeg-connection-api.ts';
import { optInRefusals, pinnedRelease, ploegSteps, shownRefusal, unavailableText, type Availability, type ChecklistAction, type ChecklistLine, type OptInRefusal, type ShownRefusal, type StepId } from './onboarding.ts';
import { findDeliveryPublisher } from './delivery-publishers/index.ts';
import { asksRepair, lostAccounts, toolState, type ScreenTool } from './connected-tools.ts';
import type { HandOverList } from './first-task.ts';
import { matchListStatuses, type ListStatuses } from './list-statuses.ts';
import { findTaskProvider, type ServiceAccountGuide } from './task-providers/index.ts';
import { apiRoot, type TaskTarget } from './tasks.ts';
import { defaultTenant, repositoryKey } from './tenancy.ts';
import type { BoundList } from './agent-placements.ts';
import type { ListChoices } from './ploeg-role-choices.ts';
import type { ConnectionSource, SourceBinding, TrackerConnection, TrackerConnections } from './tracker-connections.ts';
import type { AppConfig, User } from './types.ts';

/** What the onboarding needs from the checklist backbone (slice S1) and the spend-cap gate (slice S6). */
type Steps = { manages(user: User): boolean; offers(kind: string): boolean; connects(user: User, keys: readonly string[]): boolean; admit(user: User, id: StepId, team?: string, keys?: readonly string[]): Promise<void>; notOptedIn(user: User, step: StepId, code: OptInRefusal): void; optedIn(step: StepId): void; available(user: User, id: StepId, fresh?: boolean): Promise<Availability>; unproven?(): ShownRefusal | null };
type Reads = { connections(user: User, fresh?: boolean): Promise<PloegConnections>; routing(user: User, fresh?: boolean): Promise<{ all: PloegTeam[] }> };
type Pending = { user: string; signIn: string; at: string };
/** What identifies the signed-in Admin's own ClickUp account: its immutable user ids where Unfold knows them, and the names and email addresses it goes by. */
export type Personal = { ids: string[]; names: string[] };
/** One change the onboarding made, for the Tenant's audit chain. Never a token, code or `state`. */
export type ClickUpChange = { user: User; tenant: string; entity: 'Tracker connection' | 'Tracker binding'; action: 'create' | 'update' | 'delete'; uid: string; name: string; data: Record<string, string> };
type Options = {
  steps: Steps; api: PloegConnectionApi; reads: Reads; connections: TrackerConnections; config: Pick<AppConfig, 'baseUrl' | 'links'>;
  store: { getSecret<T>(id: string): T | undefined; setSecret(id: string, value: unknown): void; deleteSecret(id: string): void };
  personal?: (user: User) => Personal; now?: () => Date; audit?: (change: ClickUpChange) => void; demo?: boolean; release?: () => string;
};

/** A repository the map step offers: a Work Target Ploeg reports ready, and the Unfold repository with the same owner/name and base branch. */
export type BindableRepository = { key: string; repositoryId: string; name: string; target: TaskTarget };
/** A Team the map step offers, and whether a List may be bound to it during onboarding (its spend cap is not null). */
export type BindableTeam = { id: string; bindable: boolean };
/** A check of the map step as the page shows it. */
export type ShownCheck = PloegBindingCheck;
/** How an administrator connects the member: by pasting its token, or by signing in where Ploeg takes no pasted token. */
export type ClickUpMethod = 'token' | 'oauth';
/** What Connect ClickUp shows: the member guide for the method this installation takes, which steps this Ploeg serves, the connections Ploeg holds and the Lists bound through them. A connection's `ploeg` is null when Ploeg could not be asked, and its state `removed` when Ploeg no longer has it. */
export type ClickUpView = {
  manage: boolean; demo: boolean; offered: boolean; method: ClickUpMethod; guide: { why: string; steps: string[]; docs: string; tokenLabel: string; tokenShape: string } | null;
  steps: { connect: boolean | null; lists: boolean | null; bind: boolean | null }; refused: ShownRefusal | null;
  connections: { id: string; account: string; method: string; setAt: string | null; ploeg: { id: string; state: string; invalidReason: string | null } | null; sources: (ConnectionSource & { line: ChecklistLine })[] }[];
  unrecorded: { id: string; account: string; state: string }[];
};

const provider = 'clickup';
const connectClickupHref = '#settings/connect-clickup';
const methodId = 'onboarding:clickup-method';
const pendingId = (state: string) => `clickup-flow:${createHash('sha256').update(state).digest('hex')}`;
const pendingMinutes = 10;
const namesOf = (roles: ListChoices['roles']) => roles.map(({ role, agent }) => `${role}: ${agent?.name ?? ''}`).join(', ');
const agentRefusals = new Set(['harness_not_allowed', 'harness_unqualified', 'model_not_allowed', 'model_requires_managed_inference', 'role_not_in_plan', 'role_budget_above_cap', 'skill_not_offered', 'tool_not_offered']);
const listId = /^[A-Za-z0-9_-]{1,64}$/;
const scopeRef = /^[a-z][a-z_]{0,31}:[\x21-\x7e]{1,256}$/;
const targetKey = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const repositoryPath = (url: string) => { try { return new URL(url).pathname.replace(/^\//, '').replace(/\.git$/, '').toLowerCase(); } catch { return ''; } };
const fail = (status: number, code: string, message: string) => new PloegError(status, code, message);

/**
 * Connect ClickUp and bind Lists (OpenSpec change `self-serve-onboarding`, slice S5; system ADR-0060): the member's
 * token or an OAuth code goes once to Ploeg's connection flow (Ploeg ADR-0195) and Unfold keeps only the connection
 * id; Lists come from Ploeg's Scope read; a List is bound to a Team and ready repositories through Ploeg ADR-0186,
 * dry run first. Every step is admitted through the checklist backbone, so nothing reaches a Ploeg that does not
 * serve it, and binding passes the spend-cap gate.
 */
export class ClickUpOnboarding {
  private readonly options: Options;
  constructor(options: Options) { this.options = options; }

  private get connections(): TrackerConnections { return this.options.connections; }
  private now(): Date { return this.options.now?.() ?? new Date(); }
  private manage(user: User): void { if (!this.options.steps.manages(user)) throw fail(403, 'forbidden', 'Only an administrator connects ClickUp and adds Lists.'); }
  /** Admits whoever chooses Lists: an administrator, or a Maintainer of these repositories. */
  private admitLists(user: User, keys: readonly string[]): void { if (!this.options.steps.connects(user, keys)) throw fail(403, 'forbidden', 'Only an administrator, or a Maintainer of every repository the work goes to, adds and removes Lists.'); }

  /** The member guide of the ClickUp adapter's setup capability, in plain words, ending in the step this installation's method takes. */
  guide(): ClickUpView['guide'] {
    const guide: ServiceAccountGuide | undefined = findTaskProvider(provider)?.setup?.serviceAccount;
    if (!guide?.member) return null;
    const steps = this.method() === 'oauth' ? [...guide.member.steps.slice(0, -1), guide.member.signInStep] : [...guide.member.steps];
    return { why: guide.member.why, steps, docs: guide.docs, tokenLabel: guide.tokenLabel, tokenShape: guide.tokenShape };
  }

  /** The method Ploeg last asked for: pasting a token until Ploeg refuses it with `oauth_required`, and again once it refuses signing in with `method_not_allowed`. */
  private method(): ClickUpMethod { return this.options.store.getSecret<ClickUpMethod>(methodId) === 'oauth' ? 'oauth' : 'token'; }

  /** What Connect ClickUp shows to `user`, with each bound List's state read from Ploeg again when Ploeg serves the binding read. */
  async view(user: User): Promise<ClickUpView> {
    const manage = this.options.steps.manages(user);
    const asked = async (id: StepId) => { try { return await this.options.steps.available(user, id, true); } catch { return { served: null, refused: null }; } };
    const [{ served: connect, refused }, { served: lists }, { served: bind }] = await Promise.all([asked('connect-clickup'), asked('read-scopes'), asked('bind-lists')]);
    const held = connect && !refused ? await this.options.api.trackerConnections(user).catch(() => null) : null;
    if (bind && manage) await this.refresh(user).catch(() => undefined);
    const recorded = new Set(this.held().map(connection => connection.ploeg.connection));
    const sources = this.connections.sources();
    return {
      manage, demo: this.options.demo === true, offered: this.options.steps.offers(provider), method: this.method(), guide: this.guide(), steps: { connect, lists, bind }, refused: refused ? shownRefusal(refused) : connect && !held?.length ? this.options.steps.unproven?.() ?? null : null,
      connections: this.held().map(connection => {
        const found = held?.find(entry => entry.id === connection.ploeg!.connection);
        return { id: connection.id, account: connection.account ?? '', method: connection.ploeg!.method, setAt: connection.tokenSetAt ?? null, ploeg: found ? { id: found.id, state: found.state, invalidReason: found.invalidReason } : held ? { id: connection.ploeg.connection, state: 'removed', invalidReason: null } : null, sources: sources.filter(source => source.connection === connection.id).map(source => ({ ...source, line: sourceLine(source, manage) })) };
      }),
      unrecorded: manage ? (held ?? []).filter(entry => entry.kind === provider && entry.source === 'runtime' && !recorded.has(entry.id)).map(entry => ({ id: entry.id, account: entry.account?.login || entry.account?.email || '', state: entry.state })) : [],
    };
  }

  /** Ploeg's adapter kind of this tracker. */
  get kind(): string { return provider; }

  /** The ClickUp connections that work in Ploeg now. */
  async usableConnections(user: User): Promise<{ id: string; account: string }[]> {
    const held = this.held();
    const read = held.length ? await this.options.api.trackerConnections(user).catch(() => []) : [];
    return held.filter(connection => read.find(entry => entry.id === connection.ploeg.connection)?.state === 'active').map(connection => ({ id: connection.id, account: connection.account ?? '' }));
  }

  /** The Lists of one Client Project with how each fares in Ploeg now, and the member people assign their tasks to. */
  async projectLists(user: User, project: string): Promise<{ id: string; list: string; connection: string; name: string; member: string; repository: string; agent: string; versions: string[]; paused: boolean; line: ChecklistLine }[]> {
    const held = new Map(this.held().map(connection => [connection.id, connection]));
    const own = () => this.connections.sources().filter(source => source.clientProject === project && held.has(source.connection));
    if (!own().length) return [];
    const [read] = await Promise.all([this.options.api.trackerConnections(user).catch(() => null), this.refresh(user).catch(() => undefined)]);
    const manage = this.options.steps.manages(user);
    return own().map(source => {
      const connection = held.get(source.connection)!;
      const state = read?.find(entry => entry.id === connection.ploeg.connection)?.state ?? (read ? 'removed' : 'active');
      return { id: source.id, list: source.project, connection: source.connection, name: source.name, member: connection.account ?? '', repository: source.binding ? `${source.binding.target.owner}/${source.binding.target.repo}` : '', agent: source.binding?.agent ?? '', versions: source.binding?.versions ?? [], paused: state !== 'active', line: sourceLine(source, manage) };
    });
  }

  /** ClickUp as a tool people connect from the screen: how its connections fare in Ploeg now, and the Lists bound through them. */
  async tool(user: User): Promise<ScreenTool> {
    const held = this.held();
    const read = held.length ? await this.options.api.trackerConnections(user).catch(() => null) : null;
    const live = held.map(connection => ({ id: connection.id, account: connection.account || connection.ploeg.connection, state: read ? read.find(entry => entry.id === connection.ploeg.connection)?.state ?? 'removed' : 'unknown' }));
    const states = new Map(live.map(entry => [entry.id, entry.state]));
    const sources = this.connections.sources().filter(source => states.has(source.connection));
    return { kind: provider, offered: this.options.steps.offers(provider), role: 'tasks', state: toolState(live.map(entry => entry.state)), reaches: sources.map(source => source.name), lost: lostAccounts(live), stopped: sources.filter(source => asksRepair(states.get(source.connection)!)).map(source => source.name) };
  }

  /** The checklist lines of Connect ClickUp and Add your Lists, from what Unfold holds, for a Ploeg that serves the steps. */
  lines(manage: boolean): Partial<Record<StepId, ChecklistLine>> {
    const held = this.held();
    const action = (label: string) => manage ? { action: { label, href: connectClickupHref, kind: 'link' as const } } : { fix: 'Ask an administrator to connect this.' };
    const connect: ChecklistLine = held.length
      ? { id: 'connect-clickup', stage: 4, title: 'Connect ClickUp', status: 'ok', text: `Unfold works in ClickUp as ${held.map(connection => connection.account || connection.ploeg!.connection).join(' and ')}.`, ...(manage ? { action: { label: 'Open Connect ClickUp', href: connectClickupHref, kind: 'link' as const } } : {}) }
      : { id: 'connect-clickup', stage: 4, title: 'Connect ClickUp', status: 'pending', text: 'Give Unfold its own member in ClickUp, so your team can assign tasks to it.', ...action('Connect ClickUp') };
    const bound = this.connections.sources().filter(source => held.some(connection => connection.id === source.connection));
    const lines = bound.map(source => sourceLine(source, manage));
    const status = !lines.length ? 'pending' : lines.some(line => line.status === 'problem') ? 'problem' : lines.some(line => line.status !== 'ok') ? 'warning' : 'ok';
    const bind: ChecklistLine = { id: 'bind-lists', stage: 9, title: 'Add your Lists', status, text: lines.length ? `Unfold takes tasks from ${lines.filter(line => line.status === 'ok').length} of ${lines.length} ${lines.length === 1 ? 'List' : 'Lists'}.` : 'Unfold takes tasks from no List yet.', ...(status === 'ok' ? {} : action(lines.length ? 'Check the Lists' : 'Add a List')) };
    return { 'connect-clickup': connect, 'bind-lists': bind };
  }

  /** The bound Lists a person hands tasks over on by assigning them in ClickUp to the member Ploeg's connection works as; not one the installation's configuration routes instead. */
  handOverLists(): HandOverList[] {
    const members = new Map(this.held().map(connection => [connection.id, connection.account ?? '']));
    return this.connections.sources().filter(source => source.binding && source.binding.state !== 'shadowed' && members.has(source.connection)).map(source => ({ list: source.name, tracker: ploegSteps.pair.trackerName, member: members.get(source.connection)!, team: source.binding!.team, repository: `${source.binding!.target.owner}/${source.binding!.target.repo}`, active: source.binding!.state === 'active' }));
  }

  private held(): (TrackerConnection & { ploeg: NonNullable<TrackerConnection['ploeg']> })[] {
    return this.connections.connections().filter((connection): connection is TrackerConnection & { ploeg: NonNullable<TrackerConnection['ploeg']> } => connection.provider === provider && Boolean(connection.ploeg) && connection.tenant === defaultTenant);
  }

  /** Whether `url` is a page on ClickUp's own HTTPS origin, the only place Unfold sends a person to sign in. */
  private clickUpPage(url: string): boolean {
    try { const parsed = new URL(url); return parsed.protocol === 'https:' && parsed.origin === new URL(this.options.config.links?.clickup?.appUrl ?? 'https://app.clickup.com').origin && !parsed.username && !parsed.password; }
    catch { return false; }
  }

  private root(): string { return apiRoot(`${(this.options.config.links?.clickup?.apiUrl ?? 'https://api.clickup.com').replace(/\/+$/, '')}/api/v2`, provider); }

  /**
   * Hands a pasted member token to Ploeg's token flow and keeps nothing: `400 connection_token_invalid` before any
   * request when it does not have ClickUp's token shape, and `400 connection_token_personal`, after asking Ploeg to
   * remove the connection again, when the account Ploeg names is the signed-in Admin's own. That check is best effort:
   * it matches the account's immutable id against the Admin's linked ClickUp account where Unfold knows that id, and
   * otherwise only names and email addresses, so a member that shares none of them passes.
   */
  async connectWithToken(user: User, input: Record<string, unknown>): Promise<TrackerConnection> {
    this.manage(user);
    const guide = findTaskProvider(provider)?.setup?.serviceAccount;
    const token = input.token;
    if (typeof token !== 'string' || token.length > 4096 || /[^\x21-\x7e]/.test(token) || !guide?.tokenPattern.test(token)) throw fail(400, 'connection_token_invalid', `That is not ${guide?.tokenShape ?? 'a ClickUp token'}. Copy the whole token again from ClickUp.`);
    await this.options.steps.admit(user, 'connect-clickup');
    return this.keep(user, await this.handOver(user, token), 'token');
  }

  /** Gives Ploeg the pasted token; when Ploeg already holds a connection for that account, the token replaces the one that connection uses and its id stays. */
  private async handOver(user: User, token: string, connection?: string): Promise<PloegTrackerConnection> {
    const { flow } = await this.ploeg(user, 'connect-clickup', () => this.options.api.startFlow(user, { kind: provider, instance: ploegSteps.pair.tracker, method: 'token', label: 'Unfold member', ...(connection ? { connection } : {}) }));
    try { return (await this.ploeg(user, 'connect-clickup', () => this.options.api.completeFlow(user, { state: flow.state, token }))).connection; }
    catch (error) {
      const held = connection ? '' : alreadyConnected(error);
      if (!held) throw error;
      return this.handOver(user, token, held);
    }
  }

  /** Starts Ploeg's OAuth flow for the installation's ClickUp OAuth application and remembers its `state` for this person's sign-in only, as a hash, for ten minutes. */
  async startOAuth(user: User, signIn: string | undefined): Promise<{ authorizeUrl: string }> {
    this.manage(user);
    if (!signIn) throw fail(403, 'browser_only', 'Sign in to ClickUp from the workbench in your browser.');
    if (!this.options.config.baseUrl) throw fail(409, 'onboarding_base_url_missing', 'Unfold does not know its own public address, so ClickUp could not send you back. Set baseUrl in the server configuration.');
    await this.options.steps.admit(user, 'connect-clickup');
    const redirectUri = `${this.options.config.baseUrl.replace(/\/+$/, '')}/api/onboarding/clickup/callback`;
    const flow = await this.ploeg(user, 'connect-clickup', () => this.options.api.startFlow(user, { kind: provider, instance: ploegSteps.pair.tracker, method: 'oauth', label: 'Unfold member', redirectUri }));
    if (!flow.authorizeUrl || !this.clickUpPage(flow.authorizeUrl)) throw fail(502, 'ploeg_response', 'Ploeg started the ClickUp sign-in without an address to send you to.');
    this.options.store.setSecret(pendingId(flow.flow.state), { user: user.id, signIn, at: this.now().toISOString() } satisfies Pending);
    return { authorizeUrl: flow.authorizeUrl };
  }

  /**
   * Relays the code ClickUp sent back to Ploeg: only for the same signed-in person within ten minutes of the start,
   * else `400 onboarding_state_invalid` and nothing is relayed. The `state` is kept until Ploeg completes the flow or
   * refuses it for good, so a callback retried after a lost answer gets Ploeg's `replayed` outcome (ADR-0195 section
   * 11) instead of a refusal; Ploeg exchanges the code at most once.
   */
  async completeOAuth(user: User, signIn: string | undefined, code: string, state: string): Promise<TrackerConnection> {
    this.manage(user);
    const id = /^[\x21-\x7e]{16,512}$/.test(state) ? pendingId(state) : '';
    const pending = id ? this.options.store.getSecret<Pending>(id) : undefined;
    const fresh = pending && Date.parse(pending.at) > this.now().getTime() - pendingMinutes * 60_000;
    if (!pending || !fresh || pending.user !== user.id || !signIn || pending.signIn !== signIn) throw fail(400, 'onboarding_state_invalid', 'This sign-in was not started by you in this browser in the last ten minutes, so nothing was connected. Start it again.');
    if (!/^[\x21-\x7e]{1,1024}$/.test(code)) { this.options.store.deleteSecret(id); throw fail(400, 'onboarding_code_invalid', 'ClickUp sent back no usable code. Start the sign-in again.'); }
    let done: PloegTrackerConnection;
    try { done = await this.exchange(user, state, code); }
    catch (error) {
      if (error instanceof PloegError && error.status >= 400 && error.status < 500 && error.code !== 'flow_in_progress') this.options.store.deleteSecret(id);
      throw error;
    }
    this.options.store.deleteSecret(id);
    return this.keep(user, done, 'oauth');
  }

  /** Completes an OAuth flow; `409 already_connected` names the live connection Ploeg already holds for that account, which is adopted instead, because the code is spent. */
  private async exchange(user: User, state: string, code: string): Promise<PloegTrackerConnection> {
    try { return (await this.ploeg(user, 'connect-clickup', () => this.options.api.completeFlow(user, { state, code }))).connection; }
    catch (error) {
      const named = alreadyConnected(error);
      if (!named) throw error;
      const found = (await this.options.api.trackerConnections(user)).find(entry => entry.id === named);
      if (!found) throw error;
      return found;
    }
  }

  /**
   * Adopts a ClickUp connection Ploeg holds that Unfold has not recorded, such as one whose answer was lost: the same
   * own-account check as connecting, then recorded. `404 connection_not_found` for an id Ploeg does not report.
   */
  async adopt(user: User, ploegId: string): Promise<TrackerConnection> {
    this.manage(user);
    await this.options.steps.admit(user, 'connect-clickup');
    const found = (await this.ploeg(user, 'connect-clickup', () => this.options.api.trackerConnections(user))).find(entry => entry.id === ploegId && entry.kind === provider && entry.source === 'runtime');
    if (!found) throw fail(404, 'connection_not_found', 'This ClickUp connection no longer exists. Reload the page to see the ones there are.');
    return this.keep(user, found, found.method || 'token');
  }

  /** Removes a ClickUp connection Ploeg holds that Unfold has not recorded. One Unfold has recorded is removed with {@link removeConnection}. */
  async removeUnrecorded(user: User, ploegId: string): Promise<{ removed: string }> {
    this.manage(user);
    if (this.held().some(connection => connection.ploeg.connection === ploegId)) throw fail(409, 'connection_recorded', 'Unfold has recorded this connection. Remove it from its own line, which checks the Lists that use it first.');
    await this.options.steps.admit(user, 'connect-clickup');
    await this.ploeg(user, 'connect-clickup', () => this.options.api.removeConnection(user, ploegId)).catch(error => { if (!(error instanceof PloegOperatorRefusal && error.status === 404)) throw error; });
    this.options.audit?.({ user, tenant: defaultTenant, entity: 'Tracker connection', action: 'delete', uid: ploegId, name: ploegId, data: { ploeg_connection: ploegId, change: 'unrecorded' } });
    return { removed: ploegId };
  }

  private async keep(user: User, connection: PloegTrackerConnection, method: string): Promise<TrackerConnection> {
    this.options.steps.optedIn('connect-clickup');
    const personal = this.options.personal?.(user) ?? { ids: [], names: [user.name] };
    const own = new Set(personal.names.map(name => name.trim().toLowerCase()).filter(Boolean));
    const names = [connection.account?.email, connection.account?.login].filter((name): name is string => Boolean(name)).map(name => name.trim().toLowerCase());
    const sameId = Boolean(connection.account?.id) && personal.ids.includes(connection.account!.id);
    if (sameId || names.some(name => own.has(name))) {
      await this.options.api.removeConnection(user, connection.id).catch(error => { if (!(error instanceof PloegOperatorRefusal && error.status === 404)) throw error; });
      throw fail(400, 'connection_token_personal', 'That is your own ClickUp account, so nothing was connected. Unfold’s comments would look like yours. Sign in to ClickUp as the new member first, in a private browser window, and use that account.');
    }
    const kept = this.connections.recordPloegConnection(user, { provider, baseUrl: this.root(), tenant: defaultTenant, account: connection.account?.login || connection.account?.email || connection.id, ploeg: { connection: connection.id, method, accountId: connection.account?.id ?? '' } });
    this.options.audit?.({ user, tenant: kept.tenant, entity: 'Tracker connection', action: 'create', uid: kept.id, name: kept.account ?? kept.id, data: { change: 'connected_through_ploeg', ploeg_connection: connection.id, method } });
    return kept;
  }

  /** Removes a connection Ploeg holds: refused with `409 connection_in_use` while a saved source uses it, then removed in Ploeg and forgotten here. Removing it twice succeeds twice. */
  async removeConnection(user: User, id: string): Promise<{ removed: string }> {
    this.manage(user);
    const connection = this.held().find(entry => entry.id === id);
    if (!connection) return { removed: id };
    const using = this.connections.sources().filter(source => source.connection === id);
    if (using.length) throw fail(409, 'connection_in_use', `Remove ${using.map(source => source.name).join(', ')} first; ${using.length === 1 ? 'it uses' : 'they use'} this connection.`);
    await this.options.steps.admit(user, 'connect-clickup');
    await this.ploeg(user, 'connect-clickup', () => this.options.api.removeConnection(user, connection.ploeg.connection)).catch(error => { if (!(error instanceof PloegOperatorRefusal && error.status === 404)) throw error; });
    this.connections.forgetPloegConnection(user, id);
    this.options.audit?.({ user, tenant: connection.tenant, entity: 'Tracker connection', action: 'delete', uid: id, name: connection.account ?? id, data: { ploeg_connection: connection.ploeg.connection } });
    return { removed: id };
  }

  /**
   * One level of the containers a connection Ploeg holds reaches, read through Ploeg's Scope read (Ploeg ADR-0196):
   * the top level without `parent`, else the level under the `ref` of a browsable Scope. Only a bindable Scope (a
   * ClickUp List) can be bound. Refused with `503 ploeg_step_unavailable` until the connected Ploeg serves the read.
   */
  async lists(user: User, id: string, parent?: string, after?: string): Promise<PloegScopeLevel> {
    const own = [...user.maintains ?? []];
    this.admitLists(user, own);
    const connection = this.connection(id);
    if (parent !== undefined && !scopeRef.test(parent)) throw fail(400, 'invalid_input', 'Open a level from the list Unfold showed; its reference is kind:id.');
    await this.options.steps.admit(user, 'read-scopes', undefined, own);
    return this.ploeg(user, 'read-scopes', () => this.options.api.scopes(user, connection.ploeg.connection, parent, after && /^[\x21-\x7e]{1,512}$/.test(after) ? after : undefined));
  }

  /** What the map step offers: Teams, each with whether a List may be bound to it now, and only the repositories Ploeg reports ready. */
  async mapOptions(user: User): Promise<{ teams: BindableTeam[]; repositories: BindableRepository[]; waiting: string[] }> {
    this.manage(user);
    const [connections, teams, registered] = await Promise.all([this.options.reads.connections(user, true), this.options.reads.routing(user, true), this.registeredTargets(user)]);
    const { ready, waiting } = this.bindable(connections, registered);
    return { teams: teams.all.map(team => ({ id: team.id, bindable: team.spendCap !== null })), repositories: ready, waiting };
  }

  private async registeredTargets(user: User): Promise<PloegWorkTarget[]> {
    try { return await this.options.api.targets(user); } catch { return []; }
  }

  private keysOf(repositoryIds: string[]): string[] {
    const held = this.connections.repositoriesOf(defaultTenant);
    return repositoryIds.map(id => { const found = held.find(repository => repository.id === id); return found ? repositoryKey(found.url) : ''; });
  }

  /** The repositories a bound List sends work to, by repository key; an empty one for a repository Unfold cannot name. */
  private async routedKeys(user: User, source: ConnectionSource): Promise<string[]> {
    const { default: main = '', allow = [] } = source.binding ?? {};
    const [connections, registered] = await Promise.all([this.options.reads.connections(user, true), this.registeredTargets(user)]);
    const targets = this.targetsOf(connections, registered);
    return this.keysOf([source.repositoryId, ...[main, ...allow].filter(Boolean).map(key => { const target = targets.find(entry => entry.key === key); return target && this.repositoryOf(target)?.id || ''; })]);
  }

  private targetsOf(connections: PloegConnections, registered: PloegWorkTarget[]): PloegConnectionRepository[] { return [...connections.repositories, ...runtimeRepositories(registered, connections.repositories)]; }

  private repositoryOf(target: PloegConnectionRepository) {
    const path = `${target.owner}/${target.repo}`.toLowerCase();
    return this.connections.repositoriesOf(defaultTenant).find(repository => repositoryPath(repository.url) === path && repository.baseBranch === target.baseBranch);
  }

  private bindable(connections: PloegConnections, registered: PloegWorkTarget[]): { ready: BindableRepository[]; waiting: string[] } {
    const ready: BindableRepository[] = [];
    const waiting: string[] = [];
    for (const target of this.targetsOf(connections, registered)) {
      const own = this.repositoryOf(target);
      if (!own) continue;
      if (target.readiness !== 'ready') { waiting.push(`${target.owner}/${target.repo}`); continue; }
      ready.push({ key: target.key, repositoryId: own.id, name: own.name, target: { forge: target.forge, owner: target.owner, repo: target.repo, baseBranch: target.baseBranch } });
    }
    return { ready, waiting };
  }

  /**
   * Binds one List to a Team and ready repositories through Ploeg ADR-0186: the dry run always runs first, and with
   * `dryRun` it is all that runs. A repository that is not ready is refused before anything is sent. A create that
   * Ploeg answers with the binding that already exists stores that one, so a retried create leaves one binding.
   * `409 conflicts_with_static` means the installation's configuration routes the List; nothing is stored then.
   * `statuses` are the List's statuses its tasks move to while agents work (design D18), found by name.
   * `agent` does the tasks of the List; a Team that does not allow it, or a Ploeg that cannot take it, leaves them to the Team's own.
   * Each agent in `versions` builds those tasks too, in a pull request of its own, where this Ploeg takes them.
   * `choices` are what single steps of those tasks use, from the agents that stand on them, and what those with a label use instead.
   */
  async bind(user: User, input: Record<string, unknown>, { roles, byLabel }: ListChoices = { roles: [], byLabel: [] }): Promise<{ dryRun: boolean; checks: ShownCheck[]; binding: PloegBinding | null; source?: ConnectionSource; created: boolean; statuses: ListStatuses }> {
    const own = [...user.maintains ?? []];
    this.admitLists(user, own);
    const connection = this.connection(typeof input.connection === 'string' ? input.connection : '');
    const list = input.list && typeof input.list === 'object' && !Array.isArray(input.list) ? input.list as Record<string, unknown> : {};
    const scope = typeof list.id === 'string' ? list.id.trim() : '';
    const team = typeof input.team === 'string' ? input.team.trim() : '';
    const defaultKey = typeof input.default === 'string' ? input.default : '';
    const allow = Array.isArray(input.allow) ? [...new Set(input.allow.filter((key): key is string => typeof key === 'string'))] : [];
    if (!listId.test(scope) || !team || team.length > 128 || !targetKey.test(defaultKey) || allow.length > 20 || allow.some(key => !targetKey.test(key))) throw fail(400, 'invalid_input', 'Send the connection, the List id, the Team, the default repository key and at most 20 further repository keys.');
    const agent = typeof input.agent === 'string' && agentPattern.test(input.agent) ? input.agent : '';
    const versions = Array.isArray(input.versions) ? input.versions.filter((key): key is string => typeof key === 'string' && agentPattern.test(key)) : [];
    await this.options.steps.admit(user, 'bind-lists', team, own);
    const [connections, registered] = await Promise.all([this.options.reads.connections(user, true), this.registeredTargets(user)]);
    const { ready, waiting } = this.bindable(connections, registered);
    const chosen = [defaultKey, ...allow].map(key => ready.find(repository => repository.key === key));
    if (chosen.some(found => !found)) throw fail(409, 'repository_not_ready', `That repository is not ready for agents yet, so the List was not added${waiting.length ? `. ${waiting.join(', ')} ${waiting.length === 1 ? 'waits' : 'wait'} until someone merges the pull request that prepares it` : ''}.`);
    this.admitLists(user, this.keysOf(chosen.map(repository => repository!.repositoryId)));
    const name = typeof list.name === 'string' && list.name.trim() ? list.name.trim().slice(0, 100) : '';
    const named = { connection: connection.ploeg.connection, scope: { id: scope }, default: defaultKey, allow: allow.filter(key => key !== defaultKey), ...(name ? { label: name } : {}) };
    const withStatuses = (statuses: ListStatuses) => Object.keys(statuses).length ? { ...named, statuses } : named;
    const { statuses, dry } = await matchListStatuses(found => this.ploeg(user, 'bind-lists', () => this.options.api.bind(user, team, withStatuses(found), true)));
    this.options.steps.optedIn('bind-lists');
    if (input.dryRun === true || dry.checks.some(check => check.status === 'problem')) return { dryRun: true, checks: dry.checks, binding: dry.binding, created: false, statuses };
    let made: Awaited<ReturnType<PloegConnectionApi['bind']>>;
    const store = (agents: { harness?: string; versions?: string[]; roles?: ListChoices['roles']; rolesByLabel?: ListChoices['byLabel'] }) => this.ploeg(user, 'bind-lists', () => this.options.api.bind(user, team, { ...withStatuses(statuses), ...agents }, false));
    const agents = { ...(agent && dry.binding?.agent != null ? { harness: agent } : {}), ...(versions.length && dry.binding?.versions != null ? { versions } : {}), ...(roles.length && dry.binding?.roles != null ? { roles } : {}), ...(byLabel.length && dry.binding?.byLabel != null ? { rolesByLabel: byLabel } : {}) };
    try {
      made = await store(agents).catch(error => {
        if (error instanceof PloegOperatorRefusal && agentRefusals.has(error.code)) return store({});
        throw error;
      });
    }
    catch (error) {
      if (error instanceof PloegOperatorRefusal && error.code === 'binding_limit') throw new PloegOperatorRefusal(409, 'binding_limit', `Team ${team} takes tasks from as many Lists as it may. Choose another Team for this List.`, error.detail);
      if (!(error instanceof PloegOperatorRefusal && error.code === 'binding_exists')) throw error;
      throw new PloegOperatorRefusal(409, 'binding_exists', 'This List is already added for this Team with another repository. Remove it first, then add it again.', error.detail);
    }
    if (!made.binding?.id) throw fail(502, 'ploeg_response', 'Ploeg answered the binding without its id.');
    const repository = chosen[0]!;
    const source = this.saveSource(user, connection, scope, name || made.binding.scopeName || dry.binding?.scopeName || `List ${scope}`, repository, team, made.binding);
    if (made.created) this.options.audit?.({ user, tenant: connection.tenant, entity: 'Tracker binding', action: 'create', uid: made.binding.id, name: source.name, data: { team, list: scope, default: defaultKey, state: made.binding.state } });
    return { dryRun: false, checks: dry.checks, binding: made.binding, source, created: made.created, statuses };
  }

  private saveSource(user: User, connection: TrackerConnection, scope: string, name: string, repository: BindableRepository, team: string, binding: PloegBinding): ConnectionSource {
    const existing = this.connections.sources().find(source => source.connection === connection.id && source.project === scope);
    const source = existing && existing.repositoryId === repository.repositoryId ? existing
      : existing ? this.connections.updateSource(user, connection.id, existing.id, { repositoryId: repository.repositoryId, executionOwner: 'ploeg' })
        : this.connections.addSource(user, connection.id, { project: scope, name, repositoryId: repository.repositoryId, executionOwner: 'ploeg' });
    const held: SourceBinding = { id: binding.id, team, state: binding.state === 'unknown' ? 'unknown' : binding.state, reason: binding.reason ?? binding.invalidReason, default: binding.default || repository.key, allow: binding.allow, target: repository.target, checkedAt: this.now().toISOString(), ...(binding.agent ? { agent: binding.agent } : {}), ...(binding.versions?.length ? { versions: binding.versions } : {}) };
    return this.connections.setBinding(source.id, held);
  }

  /** Reads every bound List's state from Ploeg again (the checklist and **Check again**): a binding Ploeg no longer has is `removed`, and its source loses its target. */
  async refresh(user: User): Promise<ConnectionSource[]> {
    const held = new Set(this.held().map(connection => connection.id));
    const bound = this.connections.sources().filter(source => source.binding && held.has(source.connection));
    if (!bound.length) return [];
    const bindings = await this.options.api.bindings(user);
    return bound.map(source => {
      const found = bindings.find(entry => entry.id === source.binding!.id);
      const state: SourceBinding['state'] = found ? found.state : 'removed';
      const reason = found ? found.reason ?? found.invalidReason : null;
      if (state === source.binding!.state && reason === source.binding!.reason) return source;
      return this.connections.setBinding(source.id, { ...source.binding!, state, reason, checkedAt: this.now().toISOString() });
    });
  }

  /** Whether this Ploeg lets a List name the agent of its tasks, as far as the Lists it knows show. */
  async listsNameAgents(user: User): Promise<boolean> {
    return (await this.ploeg(user, 'bind-lists', () => this.options.api.bindings(user))).some(entry => entry.agent !== null);
  }

  /** Every List bound in Ploeg with the agents on the steps of its tasks, read from Ploeg now. */
  async listsWithAgents(user: User): Promise<BoundList[]> {
    const held = new Set(this.held().map(connection => connection.id));
    const sources = this.connections.sources().filter(source => source.binding && held.has(source.connection));
    if (!sources.length) return [];
    const bindings = await this.options.api.bindings(user);
    return sources.flatMap(({ id, name, tenant, clientProject: project = '', binding }) => {
      const found = bindings.find(entry => entry.id === binding!.id);
      return found ? [{ id, tracker: provider, name, tenant, project, team: found.team, versions: found.versions ?? [], roles: found.roles ?? null, byLabel: found.byLabel ?? null }] : [];
    });
  }

  /** Puts agents on the steps of the tasks of a List from now on. The rest of its binding stays as it is. */
  async assign(user: User, sourceId: string, choices: ListChoices): Promise<void> {
    const source = this.boundSource(sourceId);
    if (!this.options.steps.manages(user)) this.admitLists(user, await this.routedKeys(user, source));
    const { id, team } = source.binding!;
    await this.serving(user, 'bind-lists');
    await this.ploeg(user, 'bind-lists', () => this.options.api.assign(user, team, id, choices));
    this.options.audit?.({ user, tenant: source.tenant, entity: 'Tracker binding', action: 'update', uid: id, name: source.name, data: { team, list: source.project, agents: namesOf(choices.roles), ...(choices.byLabel.length ? { labels: choices.byLabel.map(({ label, roles }) => `${label} (${namesOf(roles)})`).join('; ') } : {}) } });
  }

  /** **Check again** for one bound List. */
  async check(user: User, sourceId: string): Promise<ConnectionSource> {
    this.manage(user);
    const source = this.boundSource(sourceId);
    await this.serving(user, 'bind-lists');
    return (await this.ploeg(user, 'bind-lists', () => this.refresh(user))).find(entry => entry.id === source.id) ?? source;
  }

  /** Removes a List: its binding in Ploeg and the saved source. Ploeg answers an already removed binding with success, and a List that is already gone answers null, so a retry succeeds and records nothing twice. */
  async unbind(user: User, sourceId: string): Promise<{ removed: string | null }> {
    const source = this.heldSource(sourceId);
    if (!this.options.steps.manages(user)) this.admitLists(user, source ? await this.routedKeys(user, source) : []);
    if (!source && !this.connections.sources().some(entry => entry.id === sourceId)) return { removed: null };
    if (!source) throw fail(404, 'source_not_found', 'This List no longer exists here. Reload the page to see the ones there are.');
    if (!source.binding) {
      this.connections.removeSource(user, source.connection, source.id);
      return { removed: null };
    }
    const { id, team } = source.binding;
    await this.serving(user, 'bind-lists');
    await this.ploeg(user, 'bind-lists', () => this.options.api.unbind(user, team, id)).catch(error => { if (!(error instanceof PloegOperatorRefusal && error.status === 404)) throw error; });
    this.connections.setBinding(source.id, null);
    this.connections.removeSource(user, source.connection, source.id);
    this.options.audit?.({ user, tenant: source.tenant, entity: 'Tracker binding', action: 'delete', uid: id, name: source.name, data: { team, list: source.project } });
    return { removed: id };
  }

  /** Whether `user` connects ClickUp, binds Lists and removes a binding: a Tenant admin. */
  manages(user: User): boolean { return this.options.steps.manages(user); }

  /** The Lists bound to a Team through this Tenant's Ploeg-held ClickUp connections, for the agent host's automation catalogue. A binding Ploeg no longer holds is left out. */
  boundLists(): { id: string; name: string; list: string; repositoryId: string; team: string; state: string; account: string }[] {
    const held = new Map(this.held().map(connection => [connection.id, connection]));
    return this.connections.sources().flatMap(source => {
      const connection = held.get(source.connection);
      if (!connection || !source.binding || source.binding.state === 'removed') return [];
      return [{ id: source.id, name: source.name, list: source.project, repositoryId: source.repositoryId, team: source.binding.team, state: source.binding.state, account: connection.account ?? '' }];
    });
  }

  /** Admits a step that only reads or undoes, without the spend-cap gate: `503 ploeg_step_unavailable` while this Ploeg does not serve it. */
  private async serving(user: User, id: StepId): Promise<void> {
    const { step, served } = await this.options.steps.available(user, id, true);
    if (served === true) return;
    if (served === null) throw fail(503, 'ploeg_unavailable', 'Ploeg could not be reached to check this step. Try again in a minute.');
    throw fail(503, 'ploeg_step_unavailable', unavailableText(step, (this.options.release ?? pinnedRelease)()));
  }

  /** A saved source of a connection this Tenant's Ploeg-held ClickUp connections include; any other source is absent. */
  private heldSource(sourceId: string): ConnectionSource | undefined {
    const held = new Set(this.held().map(connection => connection.id));
    return this.connections.sources().find(entry => entry.id === sourceId && held.has(entry.connection));
  }

  private boundSource(sourceId: string): ConnectionSource {
    const source = this.heldSource(sourceId);
    if (!source?.binding) throw fail(404, 'binding_not_found', 'No repository is linked to this List. Add the List again and choose one.');
    return source;
  }

  private connection(id: string): TrackerConnection & { ploeg: NonNullable<TrackerConnection['ploeg']> } {
    const found = this.held().find(entry => entry.id === id);
    if (!found) throw fail(404, 'connection_not_found', 'This ClickUp connection no longer exists. Reload the page to see the ones there are.');
    return found;
  }

  /** Runs one Ploeg call and turns an opt-in refusal into the installation line that names its install value. */
  private async ploeg<T>(user: User, step: StepId, call: () => Promise<T>): Promise<T> {
    try { return await call(); }
    catch (error) {
      if (error instanceof PloegOperatorRefusal && Object.hasOwn(optInRefusals, error.code)) {
        this.options.steps.notOptedIn(user, step, error.code as OptInRefusal);
        const notYet = error.code === 'bindings_not_accepted' ? 'This Team does not take Lists from the screen yet.' : 'This installation does not allow this from the screen yet.';
        throw new PloegOperatorRefusal(error.status, error.code, `${notYet} The person who installed Unfold turns it on with this setting: ${optInRefusals[error.code as OptInRefusal].value}.`, error.detail);
      }
      if (error instanceof PloegOperatorRefusal && error.code === 'oauth_required') {
        this.options.store.setSecret(methodId, 'oauth' satisfies ClickUpMethod);
        throw new PloegOperatorRefusal(409, 'oauth_required', 'This installation signs in to ClickUp instead of taking a token. Choose Sign in to ClickUp.', {});
      }
      if (error instanceof PloegOperatorRefusal && error.code === 'method_not_allowed') {
        this.options.store.deleteSecret(methodId);
        throw new PloegOperatorRefusal(409, 'method_not_allowed', 'This installation does not allow this way of connecting ClickUp. Paste the member’s token instead. If that is refused too, ask the person who installed Unfold which way it allows.', {});
      }
      throw error;
    }
  }
}

const existingId = (value: unknown): string => typeof value === 'string' ? value : value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string' ? (value as { id: string }).id : '';
const alreadyConnected = (error: unknown): string => error instanceof PloegOperatorRefusal && error.code === 'already_connected' ? existingId(error.detail.connection) : '';

/** A List's line in plain words, each state with the one thing that repairs it: green only when Ploeg reports the binding `active`, amber while ClickUp sends nothing yet, red when nothing can start from it. */
export function sourceLine(source: ConnectionSource, manage: boolean): ChecklistLine {
  const base = { id: `bind-${source.id}`, stage: 9, title: source.name };
  const fix = (text: string, action: ChecklistAction) => manage ? { fix: text, action } : { fix: 'Ask an administrator to connect this.' };
  const checkAgain: ChecklistAction = { label: 'Check again', kind: 'refresh' };
  const open: ChecklistAction = { label: 'Open Connect ClickUp', href: connectClickupHref, kind: 'link' };
  const binding = source.binding;
  if (!binding) return { ...base, status: 'pending', text: 'No repository is linked to this List, so nothing starts from it.', ...fix('Add the List again and choose its repository.', open) };
  const repository = `${binding.target.owner}/${binding.target.repo}`;
  if (binding.state === 'active') return { ...base, status: 'ok', text: `Assign a task in this List to the Unfold member, and Team ${binding.team} starts on it in ${repository}.` };
  if (binding.state === 'awaiting_webhook') return { ...base, status: 'warning', reason: 'awaiting_webhook', text: `ClickUp does not tell Unfold about tasks in this List yet${binding.reason ? ` (${binding.reason})` : ''}. Nothing starts from it until it does.`, ...fix('Check again in a few minutes. If this stays, ask the person who installed Unfold whether ClickUp can reach it.', checkAgain) };
  if (binding.state === 'shadowed') return { ...base, status: 'ok', configured: true, text: `The installation’s own configuration decides where tasks in this List go${binding.reason ? ` (${binding.reason})` : ''}, so what you chose here is not used.` };
  if (binding.state === 'removed') return { ...base, status: 'problem', reason: 'binding_removed', text: 'The link between this List and its repository is gone, so nothing starts from it.', ...fix('Add the List again.', open) };
  if (binding.state === 'unknown') return { ...base, status: 'unknown', reason: binding.reason ?? 'unknown', text: 'Unfold could not read how this List is doing.', ...fix('Check again in a minute.', checkAgain) };
  if (binding.reason === 'target_unavailable') return { ...base, status: 'problem', reason: binding.reason, text: `Unfold cannot reach ${repository}, so nothing starts from this List.`, ...fix('Repair the connection to the repository. The List then starts working again by itself.', repositoryAction(binding.target.forge)) };
  if (binding.reason === 'team_removed') return { ...base, status: 'problem', reason: binding.reason, text: `Team ${binding.team} no longer exists, so nothing starts from this List.`, ...fix('Remove the List and add it again.', open) };
  return { ...base, status: 'problem', reason: binding.reason ?? binding.state, text: `This List stopped working${binding.reason ? ` (${binding.reason})` : ''}, so nothing starts from it.`, ...fix('Remove the List and add it again.', open) };
}

function repositoryAction(forge: string): ChecklistAction {
  const adapter = findDeliveryPublisher(forge);
  return adapter?.connectPage ? { label: `Open the ${adapter.label} connection`, href: adapter.connectPage, kind: 'link' } : { label: 'Open Connections', href: '#settings/connections', kind: 'link' };
}
