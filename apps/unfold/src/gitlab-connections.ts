import { PloegError, PloegOperatorRefusal } from './ploeg.ts';
import { unavailableText, type ChecklistLine, type StepId } from './onboarding.ts';
import { ForgeConnections, connectionId, forgeConnection, object, sharedFlowWords, sharedTargetWords, short, type AddedRepository, type ForgeAccount, type ForgeConnection, type ForgeOptions, type SecondForge } from './forge-connections.ts';
import { DeviceApprovals, type ApprovalRequest, type ApprovedTokens, type DeviceApplication } from './device-approvals.ts';
import { projectsOfCi } from './gitlab-ci-files.ts';
import type { User } from './types.ts';

/** How Ploeg connects GitLab: it creates a service account from a temporary Owner token, or keeps the token of a service account the Admin made. */
export type GitlabMethod = 'gitlab_service_account' | 'token';
/** One way of connecting GitLab as the page offers it: whether this Ploeg serves it, and whether Ploeg's configuration refused it the last time. */
export type GitlabMethodState = {
  method: GitlabMethod; served: boolean | null; text: string | null; waitsFor: { record: string; release: string | null } | null;
  refused: { code: 'method_not_allowed'; instance: string; at: string } | null;
};
/** `GET /api/onboarding/gitlab`: the GitLab address, which methods this Ploeg serves, the connections it holds and what Unfold stored. */
export type GitlabOverview = {
  demo: boolean; manage: boolean; offered: boolean; gitlabUrl: string; instance: string; tokenPage: string; serviceAccountDocs: string; approval: boolean; perRepository: boolean;
  served: { connect: boolean | null; register: boolean | null }; methods: GitlabMethodState[];
  secondForge: SecondForge; refused: { code: string; message: string; install: string | null } | null;
  addressRefused: string | null;
  connections: ForgeConnection[]; accounts: ForgeAccount[]; repositories: AddedRepository[];
};
/** The GitLab service account Ploeg created from a temporary Owner token: its username, the group it is Maintainer on, that group's top-level group, whether this call created it, and when its token expires. */
export type GitlabServiceAccount = { username: string; group: string; topGroup: string; created: boolean; tokenExpiresAt: string | null };
/** One warning Ploeg answered a connection with, such as `owner_token_not_revoked`: the person must then revoke the Owner token by hand. */
export type GitlabWarning = { code: string; message: string };
/** What connecting GitLab answers: the connection Ploeg made, the service account it created, the Integration Account Unfold stored, and Ploeg's warnings. */
export type GitlabConnected = { connection: { id: string; account: string | null; state: string; method: GitlabMethod; canMint: boolean | null }; serviceAccount: GitlabServiceAccount | null; account: string; warnings: GitlabWarning[] };
/** A GitLab group an approval can connect: its path and its name. */
export type GitlabGroup = { path: string; name: string };
/** A GitLab repository an approval can give an account of its own: its path, whether it has one that works, and whether agents reach it through a wider connection now. */
export type GitlabRepository = { path: string; own: boolean; shared: boolean };
/** Where the approval of a GitLab connection stands: nobody approved yet, over without one, or given by the account `login`, who is Owner of `groups` and Maintainer of `repositories`. */
export type GitlabApproval = { state: 'waiting' } | { state: 'over'; reason: 'expired' | 'denied' } | { state: 'approved'; login: string; groups: GitlabGroup[]; repositories: GitlabRepository[] };
/** The other private repositories a repository's CI uses: those its GitLab account may read, and those it may not, so that a person starts that CI. */
export type GitlabCiReach = { reads: string[]; unread: string[] };
/** What giving one repository an account of its own answers: the connection Ploeg holds for it, whether agents that worked there through a wider connection go through this one now, and what its CI uses elsewhere. */
export type GitlabRepositoryConnected = { repository: string; connection: string; account: string | null; moved: boolean } & GitlabCiReach;
/** A top-level group an approval did not connect, with why. */
export type GitlabGroupRefusal = { group: string; code: string; message: string };
/** What connecting everything an approval reaches answers: the top-level groups that are connected now, those that are not, and warnings about the approval itself. */
export type GitlabEverything = { login: string; connected: string[]; refused: GitlabGroupRefusal[]; warnings: GitlabWarning[] };
type Attempt = { method: GitlabMethod; instance: string; token: string; group?: string; project?: string; reads?: string[]; reconnect?: string; words: Record<string, string> };
type Established = Omit<GitlabConnected, 'account'> & { made: ForgeConnection };
type Options = ForgeOptions & { gitlabUrl: string; application?: DeviceApplication; fetch?: typeof fetch };

/** The Unfold codes Connect GitLab answers with besides the ones it shares with Connect GitHub, with their HTTP status. */
export const gitlabRefusalTable = [
  { status: 400, code: 'connection_token_invalid' },
  { status: 400, code: 'invalid_input' },
  { status: 409, code: 'approval_unavailable' },
  { status: 409, code: 'approval_over' },
  { status: 503, code: 'approval_unreachable' },
  { status: 409, code: 'second_forge_unsupported' },
  { status: 409, code: 'method_not_allowed' },
  { status: 409, code: 'forge_address_refused' },
  { status: 409, code: 'gitlab_flow_refused' },
  { status: 503, code: 'ploeg_step_unavailable' },
  { status: 503, code: 'connection_unavailable' },
  { status: 422, code: 'connections_not_accepted' },
  { status: 422, code: 'target_refused' },
  { status: 403, code: 'person_claim_required' },
  { status: 409, code: 'connection_in_use' },
  { status: 409, code: 'repository_in_use' },
  { status: 404, code: 'repository_not_found' },
] as const;

const methodsId = 'onboarding:gitlab-methods';
const alreadyConnected = (error: unknown): string => {
  if (!(error instanceof PloegOperatorRefusal) || error.code !== 'already_connected') return '';
  return typeof error.detail.connection === 'string' ? error.detail.connection : short(object(error.detail.connection).id, 128);
};
const connectGitlabHref = '#settings/connections/gitlab';
const tokenPattern = /^[\x21-\x7e]{20,4096}$/;
const groupPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}(?:\/[A-Za-z0-9_.-]{1,255}){0,19}$/;
const ownerLevel = 50;
const maintainerLevel = 40;
const readPerPage = 100;
const readPages = 20;
const mostReads = 50;
const gitlabReadMs = 15_000;
const serviceAccountDocs = 'https://docs.gitlab.com/user/profile/service_accounts/';
const perRepository: StepId = 'connect-gitlab-project';
const steps: Record<GitlabMethod, StepId> = { gitlab_service_account: 'connect-gitlab-service-account', token: 'connect-gitlab' };
const flowWords: Record<string, string> = {
  ...sharedFlowWords,
  unknown_flow: 'This attempt is over. Connect GitLab again.',
  flow_expired: 'This attempt took too long. Connect GitLab again.',
  already_connected: 'This GitLab account is already connected.',
  account_mismatch: 'That is another GitLab account than this connection uses, so nothing changed. Choose Connect more of GitLab at the bottom of this page, then add the repositories again through it.',
  kind_not_allowed: 'The installation does not allow GitLab connections from the screen: connections.allow names no GitLab forge for this instance.',
  unknown_instance: 'The installation has no GitLab address by this name (connections.instances).',
  capability_missing: 'This version cannot connect GitLab this way yet.',
  probe_failed: 'GitLab did not accept this token, so nothing was saved. Check that it has the scope api and has not expired.',
  scopes_insufficient: 'The token lacks the api scope. Create it again with api ticked.',
  credential_refused: 'GitLab refused the token. Copy the whole token again, or create a new one.',
  group_not_found: 'GitLab has no such group, or the token cannot see it.',
  owner_required: 'The token does not belong to an Owner of this group. Create it as an Owner of the top-level group.',
};
const approvalWords: Record<string, string> = {
  ...flowWords,
  account_mismatch: 'Unfold already works in GitLab as another account for this connection, so nothing changed. Choose Connect more of GitLab at the bottom of this page, then add the repositories again through it.',
  probe_failed: 'GitLab did not let Unfold make an account there, so nothing was saved. Check whether your GitLab plan allows service accounts, and whether GitLab still asks you to verify your identity.',
};
const repositoryWords: Record<string, string> = {
  ...approvalWords,
  probe_failed: 'GitLab did not let Unfold make an account for this repository, so nothing was saved. You need to be Maintainer of it, and your GitLab needs version 18.11 or later.',
  account_mismatch: 'Unfold already works in this repository as another account, so nothing changed. Disconnect it first, then connect the repository again.',
};
const targetWords: Record<string, string> = {
  ...sharedTargetWords,
  not_granted: 'Unfold’s GitLab account is not a member of this project. Make it Maintainer of the project or its group first.',
  grant_insufficient: 'Unfold’s GitLab account needs the Maintainer role on this project, to push branches, open merge requests and hear about them. Make it Maintainer of the project or its group, then try again.',
  webhook_base_missing: 'The installation has no public address GitLab can send events to (PLOEG_PUBLIC_WEBHOOK_BASE). The person who installed Unfold sets it; then try again.',
  webhook_failed: 'GitLab refused the project webhook Unfold needs, so the project was not added. Check that Unfold’s account is Maintainer of the project and that GitLab can reach this installation, then try again.',
  repository_not_found: 'GitLab has no such project, or Unfold’s account may not see it.',
  connection_unusable: 'The GitLab connection does not work right now. Its token may be revoked or expired. Connect GitLab again.',
  unknown_connection: 'This GitLab connection no longer exists. Reload the page.',
  unknown_target: 'Ploeg no longer lists this repository. Reload the page.',
  revision_stale: 'Somebody changed this repository just now. Try again.',
  capability_missing: 'Unfold cannot give each agent its own GitLab access through this connection. It needs an account that is Maintainer of the project, with the scope api. Choose Connect more of GitLab under Settings › Connections › GitLab, or make the account Maintainer, then try again.',
};

/** GitLab's page for a new personal access token, filled in with the name, description and the `api` scope; GitLab offers no parameter for the expiry date. */
export function tokenPage(gitlabUrl: string): string {
  const query = [['name', 'Unfold setup'], ['description', 'Temporary: Ploeg creates its service account with it, then revokes it.'], ['scopes', 'api']].map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `${gitlabUrl.replace(/\/+$/, '')}/-/user_settings/personal_access_tokens?${query}`;
}

type ReadProject = { path_with_namespace?: unknown; archived?: unknown; marked_for_deletion_on?: unknown };
type OwnedGroup = { full_path?: unknown; name?: unknown; archived?: unknown; marked_for_deletion_on?: unknown };

/** The groups a person can connect: the ones they own under a top-level group they own too, because GitLab makes a service account only there. */
export function connectable(owned: OwnedGroup[]): GitlabGroup[] {
  const groups = owned.filter(group => !group.archived && !group.marked_for_deletion_on).map(group => ({ path: short(group.full_path, 255), name: short(group.name, 255) })).filter(group => groupPattern.test(group.path));
  const tops = new Set(groups.map(group => group.path).filter(path => !path.includes('/')));
  return groups.filter(group => tops.has(group.path.split('/')[0])).sort((a, b) => a.path.localeCompare(b.path));
}

const notWithdrawn: GitlabWarning = { message: 'GitLab did not confirm that your approval is withdrawn. Remove Unfold under Applications in your GitLab settings.', code: 'approval_not_withdrawn' };

function accessOf(project: Record<string, unknown>): number {
  const { project_access: own, group_access: inherited } = object(project.permissions);
  return Math.max(...[own, inherited].map(access => Number(object(access).access_level) || 0));
}

const scrub = (text: string, secret: string) => secret && text.includes(secret) ? text.split(secret).join('[redacted]') : text;

function warningsOf(answer: Record<string, unknown>, token: string): GitlabWarning[] {
  return (Array.isArray(answer.warnings) ? answer.warnings.slice(0, 10) : []).map(object).map(entry => ({ code: short(entry.code, 64) || 'warning', message: scrub(short(entry.message, 1000), token) })).filter(entry => entry.message || entry.code !== 'warning');
}

function serviceAccountOf(value: unknown): GitlabServiceAccount | null {
  const entry = object(value);
  const username = short(entry.username, 255);
  return username ? { username, group: short(entry.group, 255), topGroup: short(entry.topGroup, 255), created: entry.created === true, tokenExpiresAt: short(entry.tokenExpiresAt, 64) || null } : null;
}

/**
 * Connect GitLab and register its projects from Settings → Connections (OpenSpec change `self-serve-onboarding`;
 * system ADR-0060). Ploeg owns the connection (Ploeg ADR-0195): Unfold relays the pasted token to Ploeg's connection
 * flow once, in a request body, and keeps only the Ploeg connection id. With `gitlab_service_account` the token is a
 * temporary one of a top-level group Owner, and Ploeg makes a service account, keeps that account's token and revokes
 * the pasted one; with `token` it is the token of a service account the Admin made. Each method is admitted through
 * its own step, so a Ploeg that does not serve the service-account method is never sent the Owner's token. Picking
 * and registering projects is shared with Connect GitHub.
 */
export class GitlabConnections extends ForgeConnections {
  private readonly gitlabUrl: string;
  private readonly application: DeviceApplication | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly approvals: DeviceApprovals;

  constructor(options: Options) {
    super(options, {
      kind: options.plan.gitlab.forge, name: options.plan.gitlab.forgeName, origin: options.gitlabUrl.replace(/\/+$/, ''),
      repository: /^[A-Za-z0-9_.-]{1,255}(?:\/[A-Za-z0-9_.-]{1,255}){1,20}$/, repositoryHint: 'group/subgroup/project',
      connect: 'connect-gitlab', register: 'register-repositories', gate: options.plan.gitlab.mint, mint: options.plan.gitlab.mint,
      flowWords, targetWords, flowRefused: { status: 409, code: 'gitlab_flow_refused' },
    });
    this.gitlabUrl = options.gitlabUrl.replace(/\/+$/, '');
    this.application = options.application;
    this.fetchImpl = options.fetch ?? fetch;
    this.approvals = new DeviceApprovals({ fetch: this.fetchImpl });
  }

  private remembered(): Record<string, string> { return this.options.store.getSecret<Record<string, string>>(methodsId) ?? {}; }

  private remember(instance: string, method: GitlabMethod, refused: boolean): void {
    const held = this.remembered();
    const key = `${instance}:${method}`;
    if (refused) held[key] = this.now().toISOString(); else if (held[key]) delete held[key]; else return;
    this.options.store.setSecret(methodsId, held);
  }

  private methods(served: Record<GitlabMethod, boolean | null>, instance: string): GitlabMethodState[] {
    const held = this.remembered();
    return (['gitlab_service_account', 'token'] as const).map(method => {
      const step = this.options.plan.steps.find(entry => entry.id === steps[method])!;
      const at = held[`${instance}:${method}`];
      return { method, served: served[method], text: served[method] === false ? unavailableText(step, this.options.release()) : null, waitsFor: served[method] === false ? { record: step.record, release: step.release } : null, refused: at ? { code: 'method_not_allowed', instance, at } : null };
    });
  }

  /** What the Connect GitLab page shows. It asks Ploeg only reads and writes nothing. */
  async overview(user: User): Promise<GitlabOverview> {
    const manage = this.options.steps.manages(user);
    const instance = this.options.plan.gitlab.instance;
    const base = { manage, offered: this.offered, gitlabUrl: this.gitlabUrl, instance, tokenPage: tokenPage(this.gitlabUrl), serviceAccountDocs, approval: Boolean(this.application), perRepository: false, accounts: this.accounts(), repositories: this.added(), refused: null, addressRefused: this.addressRefused };
    if (this.options.ploeg.isDemo) return { demo: true, served: { connect: false, register: false }, methods: [], secondForge: null, connections: [], ...base };
    const available = (id: StepId) => this.options.steps.available(user, id, true).then(result => result.served).catch(() => null);
    const [connect, serviceAccount, ownAccounts, register] = await Promise.all([available('connect-gitlab'), available('connect-gitlab-service-account'), available(perRepository), available('register-repositories')]);
    base.perRepository = ownAccounts === true;
    const methods = this.methods({ gitlab_service_account: serviceAccount, token: connect }, instance);
    const served = { connect, register };
    if (connect === false) return { demo: false, served, methods, secondForge: null, connections: [], ...base };
    const held = await this.held(user);
    if ('unread' in held) return { demo: false, served: { ...served, connect: connect === true ? true : null }, methods, secondForge: null, connections: [], ...base };
    if ('served' in held) return { demo: false, served: { ...served, connect: false }, methods, secondForge: null, connections: [], ...base };
    if ('refused' in held) return { demo: false, served: { ...served, connect: true }, methods, secondForge: null, connections: [], ...base, refused: held.refused };
    return { demo: false, served: { ...served, connect: true }, methods, secondForge: await this.secondForge(user), connections: held.connections, ...base, refused: this.unproven(held.connections), accounts: this.liveAccounts(held.connections) };
  }

  /**
   * Stage 2 of the checklist with GitLab next to GitHub: green with Connect GitLab once Ploeg holds a GitLab
   * connection made from this screen, else the GitHub line with Connect GitLab as a second action while it waits, or
   * Connect GitLab alone where this installation does not offer GitHub.
   */
  lines(lines: Partial<Record<StepId, ChecklistLine>>, manage: boolean): Partial<Record<StepId, ChecklistLine>> {
    const github = lines['connect-github'];
    if (!github || github.status === 'ok') return lines;
    const action = { label: 'Connect GitLab', href: connectGitlabHref, kind: 'link' as const };
    if (this.usable() > 0) return { ...lines, 'connect-github': { id: 'connect-github', stage: 2, title: 'Connect GitLab', status: 'ok', text: 'Ploeg holds a GitLab connection made from this screen. Ploeg keeps its token; Unfold keeps none.', ...(manage ? { action: { ...action, label: 'Open Connect GitLab' } } : {}) } };
    if (github.status !== 'pending' || !this.offered) return lines;
    if (!this.options.steps.offers(this.options.plan.pair.forge)) return { ...lines, 'connect-github': { id: 'connect-github', stage: 2, title: 'Connect GitLab', status: 'pending', text: 'Give Unfold access to the GitLab group whose repositories agents work in. Ploeg keeps the token; Unfold keeps none.', ...(manage ? { action } : { fix: github.fix }) } };
    if (!manage) return lines;
    return { ...lines, 'connect-github': { ...github, text: `${github.text} Code on GitLab? Connect GitLab instead.`, actions: [...(github.actions ?? []), action] } };
  }

  private reconnected(value: unknown): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !connectionId.test(value)) throw new PloegError(400, 'invalid_input', 'connection must name the GitLab connection to repair, or be left out.');
    return value;
  }

  private async admitConnecting(user: User, method: GitlabMethod, reconnect: string | undefined): Promise<void> {
    if (!reconnect) this.admitAddress();
    await this.options.steps.admit(user, steps[method]);
    await this.admitSecondForge(user);
  }

  private admitAdministrator(user: User): void {
    if (!this.options.steps.manages(user)) throw new PloegError(403, 'forbidden', 'Only an administrator connects accounts and adds repositories and Lists.');
  }

  /**
   * Starts connecting GitLab by approval: an Owner of the group opens the page this answers and approves Unfold there.
   * Everything that would refuse the connection later is checked first, so nobody approves for nothing.
   */
  async approve(user: User, input: unknown): Promise<ApprovalRequest> {
    this.admitAdministrator(user);
    const reconnect = this.reconnected(object(input).connection);
    if (!this.application) throw new PloegError(409, 'approval_unavailable', 'This installation knows no application to approve at this GitLab. Connect it with a token instead.');
    await this.admitConnecting(user, 'gitlab_service_account', reconnect);
    return this.approvals.start(user.id, this.application);
  }

  /** Where the approval `id` stands, with the groups and repositories its person can connect once it is given. */
  async approval(user: User, id: string): Promise<GitlabApproval> {
    this.admitAdministrator(user);
    const found = await this.approvals.state(user.id, id);
    if (found.state !== 'approved') return found;
    const [person, owned, maintained, connections] = await Promise.all([
      this.read(found.tokens, 'user'), this.everyPage(found.tokens, `groups?min_access_level=${ownerLevel}&order_by=path`),
      this.everyPage(found.tokens, `projects?min_access_level=${maintainerLevel}&archived=false&simple=true&order_by=path&sort=asc`), this.heldNow(user),
    ]);
    return { state: 'approved', login: short(object(person).username, 255), groups: connectable(owned), repositories: this.repositoriesOf(maintained, connections) };
  }

  private repositoriesOf(maintained: ReadProject[], connections: ForgeConnection[]): GitlabRepository[] {
    const working = new Set(connections.filter(({ state }) => state === 'active').map(({ id }) => id));
    const own = new Set(this.accounts().flatMap(({ repository, connection }) => repository && working.has(connection) ? [`${repository.toLowerCase()} ${connection}`] : []));
    const hasOwn = new Set([...own].map(entry => entry.split(' ')[0]));
    const shared = new Set(this.added().filter(({ repository, connection }) => !own.has(`${repository.toLowerCase()} ${connection}`)).map(({ repository }) => repository.toLowerCase()));
    return maintained.filter(project => !project.archived && !project.marked_for_deletion_on).map(project => short(project.path_with_namespace, 512)).filter(path => this.forge.repository.test(path))
      .map(path => ({ path, own: hasOwn.has(path.toLowerCase()) && !shared.has(path.toLowerCase()), shared: shared.has(path.toLowerCase()) }));
  }

  private async heldNow(user: User): Promise<ForgeConnection[]> {
    const held = await this.held(user);
    return 'connections' in held ? held.connections : [];
  }

  /** Stops connecting by approval and withdraws at GitLab what was approved. Answers whether nothing of it is left there. */
  async cancelApproval(user: User, id: string): Promise<{ withdrawn: boolean }> {
    this.admitAdministrator(user);
    return { withdrawn: await this.approvals.end(user.id, id) };
  }

  /**
   * Gives one repository a GitLab account of its own with the approval `id`: Ploeg makes a service account that belongs
   * to that repository alone and keeps its token. Where the repository's CI uses other private repositories, the account
   * may read those, because GitLab starts a pipeline only for somebody who can. That takes an Owner of the top-level
   * group; without one the account reaches the repository alone and a person starts its CI. A repository that has an
   * account stays as it is, and a broken one is repaired. When agents work there through a wider connection, they go through the new one from now on. The approval
   * stays until it is cancelled, so a page connects one repository after another with it.
   */
  async connectRepository(user: User, id: string, input: unknown): Promise<GitlabRepositoryConnected> {
    this.admitAdministrator(user);
    const { repository: asked } = object(input);
    const project = typeof asked === 'string' && asked.length <= 512 && this.forge.repository.test(asked) && !asked.includes('..') ? asked : '';
    if (!project) throw new PloegError(400, 'invalid_input', 'Name the GitLab repository by its path, such as acme/shop.');
    const tokens = await this.approvedTokens(user, id);
    await this.options.steps.admit(user, perRepository);
    const held = await this.ownConnection(user, project);
    await this.admitConnecting(user, 'gitlab_service_account', held?.id);
    const { instance } = this.options.plan.gitlab;
    let connection = held;
    let reach: GitlabCiReach = { reads: held?.reads ?? [], unread: held?.unread ?? [] };
    if (held?.state !== 'active') {
      if (!held) reach = await this.ciReach(tokens, project);
      const established = await this.establish(user, { method: 'gitlab_service_account', instance, token: tokens.accessToken, project, reads: reach.reads, reconnect: held?.id, words: reach.reads.length ? { ...repositoryWords, probe_failed: `GitLab did not let Unfold make an account for this repository, so nothing was saved. Its account also reads repositories its CI uses, so approve Unfold as an Owner of ${project.split('/')[0]}.` } : repositoryWords });
      connection = established.made;
      this.keep(user, { ...established, warnings: established.warnings.filter(({ code }) => code !== 'owner_token_not_revoked') }, instance, { repository: project }, reach);
    }
    const added = this.added().find(({ repository }) => repository.toLowerCase() === project.toLowerCase());
    return { repository: project, connection: connection!.id, account: connection!.account, moved: added ? await this.moveTo(user, added.id, connection!.id) : false, ...reach };
  }

  private async ownConnection(user: User, project: string): Promise<ForgeConnection & Partial<GitlabCiReach> | undefined> {
    const named = new Map(this.accounts().filter(({ repository }) => repository?.toLowerCase() === project.toLowerCase()).map(({ connection, reads, unread }) => [connection, { reads, unread }]));
    const found = named.size ? (await this.heldNow(user)).filter(({ id }) => named.has(id)).map(entry => ({ ...entry, ...named.get(entry.id) })) : [];
    return found.find(({ state }) => state === 'active') ?? found[0];
  }

  private async ciReach(tokens: ApprovedTokens, project: string): Promise<GitlabCiReach> {
    const lint = await this.read(tokens, `projects/${encodeURIComponent(project)}/ci/lint`, true);
    const used = projectsOfCi(lint, project, new URL(this.gitlabUrl).host);
    if (!used.length) return { reads: [], unread: [] };
    const found = await Promise.all(used.slice(0, mostReads).map(async name => ({ name, at: object(await this.read(tokens, `projects/${encodeURIComponent(name)}`, true)) })));
    const hidden = found.filter(({ at }) => !at.path_with_namespace).map(({ name }) => name).filter(name => name.includes('/'));
    const closed = found.filter(({ at }) => at.visibility === 'private').map(({ at }) => ({ path: short(at.path_with_namespace, 512), level: accessOf(at) })).filter(({ path }) => this.forge.repository.test(path) && path.toLowerCase() !== project.toLowerCase());
    const owns = closed.length > 0 && (await this.everyPage(tokens, `groups?min_access_level=${ownerLevel}&order_by=path`)).some(group => group.full_path === project.split('/')[0]);
    const mayRead = ({ level }: { level: number }) => owns && level >= maintainerLevel;
    const paths = (entries: { path: string }[]) => [...new Set(entries.map(({ path }) => path))].sort();
    return { reads: paths(closed.filter(mayRead)), unread: [...paths(closed.filter(entry => !mayRead(entry))), ...hidden] };
  }

  private async read(tokens: ApprovedTokens, path: string, mayLack = false): Promise<unknown> {
    const silent = () => new PloegError(503, 'approval_unreachable', 'You approved Unfold, but GitLab did not say what you may connect. Try again in a minute.');
    const response = await this.fetchImpl(`${this.gitlabUrl}/api/v4/${path}`, { headers: { authorization: `Bearer ${tokens.accessToken}`, accept: 'application/json' }, signal: AbortSignal.timeout(gitlabReadMs), redirect: 'error' }).catch(() => { throw silent(); });
    const answer = await response.json().catch(() => undefined);
    if (mayLack && (response.status === 403 || response.status === 404)) return undefined;
    if (!response.ok || answer === undefined) throw silent();
    return answer;
  }

  private async everyPage(tokens: ApprovedTokens, path: string): Promise<Record<string, unknown>[]> {
    const found: Record<string, unknown>[] = [];
    for (let page = 1; page <= readPages; page += 1) {
      const answer = await this.read(tokens, `${path}&per_page=${readPerPage}&page=${page}`);
      const entries = Array.isArray(answer) ? answer.map(object) : [];
      found.push(...entries);
      if (entries.length < readPerPage) break;
    }
    return found;
  }

  private async approvedToken(user: User, approval: string): Promise<string> { return (await this.approvedTokens(user, approval)).accessToken; }

  private async approvedTokens(user: User, approval: string): Promise<ApprovedTokens> {
    const found = await this.approvals.state(user.id, approval);
    if (found.state === 'approved') return found.tokens;
    throw new PloegError(409, 'approval_over', found.state === 'waiting' ? 'Approve Unfold in GitLab first.' : 'This approval is over. Continue to GitLab again.');
  }

  /**
   * Connects GitLab through Ploeg with an approval or a pasted token, or with `connection` repairs that connection as
   * the same GitLab account, which keeps its repositories. Refused before anything is sent for someone who is not an
   * Admin, a token or group of the wrong shape, a GitLab whose repositories Unfold could not add, a method this Ploeg does not serve (`503 ploeg_step_unavailable`), or
   * an installation that pushes to another forge. The token goes to Ploeg once, in the body of the completion, and is
   * never stored, logged, audited or answered; a refusal Ploeg words with it is shown without it. An approval is
   * withdrawn at GitLab once the connection stands, and kept for another try when it does not.
   */
  async connect(user: User, input: unknown): Promise<GitlabConnected> {
    this.admitAdministrator(user);
    const data = object(input);
    const method: GitlabMethod | undefined = data.method === 'service_account' || data.method === 'gitlab_service_account' ? 'gitlab_service_account' : data.method === 'token' ? 'token' : undefined;
    if (!method) throw new PloegError(400, 'invalid_input', 'Send {method: "service_account", approval, group} to let Ploeg create the service account, with token instead of approval for a token you made, or {method: "token", token} for a service account you made.');
    const instance = data.instance === undefined || data.instance === '' ? this.options.plan.gitlab.instance : typeof data.instance === 'string' && connectionId.test(data.instance) ? data.instance : '';
    if (!instance) throw new PloegError(400, 'invalid_input', 'instance must name a GitLab instance of Ploeg’s connections.instances, or be left out.');
    const approval = method === 'gitlab_service_account' && typeof data.approval === 'string' ? data.approval : '';
    const token = approval ? await this.approvedToken(user, approval) : typeof data.token === 'string' ? data.token.trim() : '';
    if (!tokenPattern.test(token)) throw new PloegError(400, 'connection_token_invalid', 'That is not a GitLab personal access token. Copy the whole token again from GitLab, without spaces.');
    const reconnect = this.reconnected(data.connection);
    const group = method === 'gitlab_service_account' ? (typeof data.group === 'string' ? data.group.trim().replace(/^\/+|\/+$/g, '') : '') : undefined;
    if (group !== undefined && !groupPattern.test(group)) throw new PloegError(400, 'invalid_input', 'Name the GitLab group whose projects Ploeg may use by its path, such as acme or acme/web.');
    await this.admitConnecting(user, method, reconnect);
    const { made, ...done } = await this.establish(user, { method, instance, token, group, reconnect, words: approval ? approvalWords : this.forge.flowWords });
    const warnings = approval ? await this.withdrawn(user, approval, done.warnings) : done.warnings;
    return { ...done, account: this.keep(user, { ...done, made, warnings }, instance, group ? { group } : {}), warnings };
  }

  /**
   * Connects every top-level group whose Owner gave the approval `id`: all of GitLab they decide about, because a
   * project inherits the members of the groups above it. A group that is connected already stays as it is, and one
   * whose connection broke is repaired. A group GitLab or Ploeg refuses does not stop the others. The approval is
   * withdrawn at GitLab once anything is connected.
   */
  async connectEverything(user: User, id: string): Promise<GitlabEverything> {
    const given = await this.approval(user, id);
    const token = await this.approvedToken(user, id);
    const method = 'gitlab_service_account';
    const { instance } = this.options.plan.gitlab;
    const standing = await this.standing(user);
    const connected: string[] = [];
    const refused: GitlabGroupRefusal[] = [];
    let failure: unknown;
    for (const { path: group } of given.state === 'approved' ? given.groups.filter(({ path }) => !path.includes('/')) : []) {
      const held = standing.get(group);
      try {
        if (held?.state !== 'active') {
          await this.admitConnecting(user, method, held?.id);
          this.keep(user, await this.establish(user, { method, instance, token, group, reconnect: held?.id, words: approvalWords }), instance, { group });
        }
        connected.push(group);
      } catch (error) {
        if (!(error instanceof PloegError) || error.status >= 500) throw error;
        failure ??= error;
        refused.push({ group, code: error.code, message: error.message });
      }
    }
    if (!connected.length && failure) throw failure;
    return { login: given.state === 'approved' ? given.login : '', connected, refused, warnings: await this.withdrawn(user, id, []) };
  }

  /** The connections Unfold made for a whole group, by that group, a working one before a broken one. */
  private async standing(user: User): Promise<Map<string, ForgeConnection>> {
    const connections = await this.heldNow(user);
    const found = this.accounts().flatMap(({ group, connection }) => connections.filter(({ id, method }) => group && id === connection && method === 'gitlab_service_account').map(entry => [group!, entry] as const));
    return new Map(found.sort(([, one], [, other]) => Number(one.state === 'active') - Number(other.state === 'active')));
  }

  private async establish(user: User, { method, instance, token, group, project, reads = [], reconnect, words }: Attempt): Promise<Established> {
    const reach = project ?? group;
    const label = reach ? `Unfold service account for ${reach}`.slice(0, 200) : 'Unfold service account';
    const handOver = async (connection?: string): Promise<Record<string, unknown>> => {
      const started = await this.call(user, 'connection-flows', { port: 'forge', kind: this.forge.kind, instance, method, label, ...(connection ? { connection } : {}) });
      const state = short(object(started.flow).state, 512);
      if (!state) throw new PloegError(502, 'ploeg_response', 'Ploeg answered the start of the connection in a form this Unfold cannot read.');
      return this.call(user, 'connection-flows/complete', { state, token, ...(project ? { project, ...(reads.length ? { reads } : {}) } : group ? { group } : {}) }, true);
    };
    let answer: Record<string, unknown>;
    try {
      answer = await handOver(reconnect).catch(async (error: unknown) => {
        const existing = reconnect ? '' : alreadyConnected(error);
        if (!existing) throw error;
        if (method === 'token') return handOver(existing);
        const adopted = await this.heldConnection(user, existing);
        if (!adopted) throw error;
        return { connection: adopted };
      });
    } catch (error) { return this.refused(user, error, instance, method, token, words); }
    const made = forgeConnection(object(answer.connection));
    if (!made.id || made.kind && made.kind !== this.forge.kind) throw new PloegError(502, 'ploeg_response', 'Ploeg answered the connection in a form this Unfold cannot read.');
    this.remember(instance, method, false);
    return { made, connection: { id: made.id, account: made.account, state: made.state, method, canMint: made.canMint }, serviceAccount: serviceAccountOf(answer.serviceAccount), warnings: warningsOf(answer, token) };
  }

  private keep(user: User, { made, connection: { method }, serviceAccount, warnings }: Established, instance: string, reach: { group?: string; repository?: string }, ci?: GitlabCiReach): string {
    return this.saveAccount(user, made, { method, instance, ...reach, ...(serviceAccount ? { serviceAccount: serviceAccount.username } : {}), ...(warnings.length ? { warnings: warnings.map(entry => entry.code).join(',') } : {}) }, ci);
  }

  private async withdrawn(user: User, approval: string, warnings: GitlabWarning[]): Promise<GitlabWarning[]> {
    const others = warnings.filter(entry => entry.code !== 'owner_token_not_revoked');
    return await this.approvals.end(user.id, approval) ? others : [...others, notWithdrawn];
  }

  private async heldConnection(user: User, named: string): Promise<Record<string, unknown> | null> {
    const held = await this.held(user);
    if (!('connections' in held)) return null;
    const found = held.connections.find(entry => entry.id === named);
    return found ? { id: found.id, kind: found.kind, instance: found.instance, method: found.method, source: found.source, state: found.state, invalidReason: found.invalidReason, account: found.account ? { login: found.account } : null, ...(found.canMint === null ? {} : { canMint: found.canMint }) } : null;
  }

  private refused(user: User, error: unknown, instance: string, method: GitlabMethod, token: string, words: Record<string, string>): never {
    if (error instanceof Error) error.message = scrub(error.message, token);
    if (error instanceof PloegOperatorRefusal && error.code === 'method_not_allowed') {
      this.remember(instance, method, true);
      throw new PloegError(409, 'method_not_allowed', `The installation does not allow ${method === 'token' ? 'a pasted service-account token' : 'Unfold to make its own service account'} for the GitLab instance ${instance}: connections.allow does not list ${method} for it. ${method === 'token' ? 'Let Unfold make its own account instead, or ask' : 'Use a service account you made instead, or ask'} the person who installed Unfold to add the method. (Ploeg: method_not_allowed)`);
    }
    return this.refuse(user, steps[method], error, words, this.forge.flowRefused);
  }
}
