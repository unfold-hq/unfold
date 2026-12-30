import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Auth } from '../auth.ts';
import type { Store } from '../store.ts';
import type { PersonProofs } from '../person-proof.ts';
import type { AppConfig } from '../types.ts';
import { recordedInputs, type ActionTarget } from '../action-records.ts';
import { membershipsFromGroups, type Membership } from '../tenancy.ts';
import { identityAccounts, type IdentityAccounts, type ScimScope, type ScimUserRecord } from './accounts.ts';
import { Revocation, type AgentsWindowTokens, type RevocationCounts } from './revocation.ts';
import { ScimService, disabledBy, scimBase, signInMemberships, type ScimEffect, type ScimTarget } from './scim.ts';

/** What the lifecycle needs from the rest of the server. */
export type LifecycleDependencies = {
  config: AppConfig;
  store: Store;
  auth: Auth;
  agentHost?: AgentsWindowTokens;
  proof?: Pick<PersonProofs, 'forget'>;
  fetch?: typeof fetch;
};

/** Who signed in, as the lifecycle needs it: the account, the email, the customer identity provider's user id and the sign-in's memberships. */
export type SigningIn = { id: string; email?: string; idpUserId?: string; memberships?: readonly Membership[] };

type Actor = { id: string; name: string; channel: string };

const scimActor = (scope: ScimScope): Actor => scope === null ? { id: 'scim', name: 'SCIM provisioning', channel: 'scim' } : { id: `scim:${scope}`, name: `SCIM provisioning: ${scope}`, channel: 'scim' };

/**
 * Provisioning and deprovisioning from the identity provider: the SCIM service provider at `/scim/v2`,
 * sign-out, and the sign-in check that refuses an account the provider turned
 * off. Every change and every revocation is an Action Record and a log line.
 */
export class IdentityLifecycle {
  readonly revocation: Revocation;
  private readonly deps: LifecycleDependencies;
  private readonly accounts: IdentityAccounts;
  private readonly scim: ScimService | undefined;

  constructor(deps: LifecycleDependencies) {
    this.deps = deps;
    this.accounts = identityAccounts(deps.store.db);
    this.revocation = new Revocation(deps.store, deps.auth, deps.agentHost, deps.proof);
    const { identity, auth, baseUrl } = deps.config;
    this.scim = identity?.scim && auth.oidc ? new ScimService({
      accounts: this.accounts,
      store: deps.store,
      oidc: auth.oidc,
      settings: identity.scim,
      revoke: (userId, cause, scope) => this.revoke(userId, cause, scimActor(scope)),
      effect: effect => this.provisioned(effect),
      location: `${(baseUrl ?? '').replace(/\/+$/, '')}${scimBase}`,
    }) : undefined;
  }

  /** Whether `path` is one this module serves. */
  handles(path: string): boolean { return path === scimBase || path.startsWith(`${scimBase}/`); }

  /** Serves a SCIM request, or 404 while SCIM is unconfigured. */
  async handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.scim) return notFound(res);
    const caller = this.scim.authenticate(req);
    let target: ScimTarget | undefined;
    res.once('finish', () => this.record(scimActor(caller?.tenant ?? null), `${req.method ?? 'GET'} ${scimBase}${routeShape(url.pathname.slice(scimBase.length))}`, req.method ?? 'GET', target ? { kind: target.kind, id: target.id } : null, { ...(url.search ? { query: Object.fromEntries(url.searchParams) } : {}) }, res.statusCode, req.method !== 'GET'));
    await this.scim.handle(req, res, url, caller, value => { target = value; });
  }

  /**
   * The memberships a person signs in with: what the sign-in's groups grant, and what every Tenant's SCIM Users of the
   * person grant, so a Tenant's provisioning survives a sign-in whose groups do not name that Tenant.
   */
  signInMemberships(userId: string, claimed: readonly Membership[]): Membership[] {
    return signInMemberships(this.accounts, userId, claimed);
  }

  /**
   * Whether a Tenant's SCIM token provisioned the person signing in: an active Tenant SCIM User names their account, or
   * waits for them by the identity provider's user id or email. Such a person gets the role `viewer` when their sign-in
   * entitles none; what they may do in the Tenant comes from its memberships.
   */
  tenantProvisioned(person: { id: string; email?: string; idpUserId?: string }): boolean {
    const active = (records: ScimUserRecord[], waiting: boolean) => records.some(record => record.tenant !== null && record.active && (waiting ? record.userId === null : record.userId === person.id));
    if (active(this.accounts.usersOf(person.id), false)) return true;
    if (person.idpUserId && active(this.accounts.users(undefined, { field: 'externalId', value: person.idpUserId }, 0, 50).items, true)) return true;
    return Boolean(person.email && (active(this.accounts.users(undefined, { field: 'email', value: person.email }, 0, 50).items, true) || active(this.accounts.users(undefined, { field: 'userName', value: person.email }, 0, 50).items, true)));
  }

  /** Ends one sign-in, for sign-out: its session or editor credential, its Agents-window tokens and kept sign-in tokens. */
  signOut(signIn: string, userId: string | undefined): RevocationCounts {
    const counts = this.revocation.signIn(signIn);
    console.log(JSON.stringify({ level: 'info', event: 'identity.signed_out', user: userId ?? null, ...counts }));
    return counts;
  }

  /**
   * Whether a person who just signed in with single sign-on may have a session: false when the provider turned their
   * account off. A SCIM User of the installation token waiting to be linked by email is linked to them first, with its
   * state and Groups. So is each Tenant's waiting SCIM User whose externalId is the customer identity provider's user
   * id the sign-in carries, or else whose email is the sign-in's, one per Tenant.
   */
  admit(identity: SigningIn): boolean {
    if (identity.idpUserId) this.accounts.rememberIdpUserId(identity.id, identity.idpUserId);
    this.linkTenantUsers(identity);
    if (identity.email) {
      const waiting = this.accounts.users(null, { field: 'email', value: identity.email }, 0, 5).items.find(user => user.userId === null) ?? this.accounts.users(null, { field: 'userName', value: identity.email }, 0, 1).items.find(user => user.userId === null);
      if (waiting && !this.accounts.usersOf(identity.id).some(record => record.tenant === null)) {
        const linked = this.accounts.saveUser({ ...waiting, userId: identity.id });
        if (!linked.active) this.accounts.disable(identity.id, 'scim', 'SCIM set active to false');
        const names = this.accounts.groupNamesOf(linked.id);
        if (names.length && this.deps.store.getUser(identity.id)) this.deps.store.setMemberships(identity.id, membershipsFromGroups(names));
        this.provisioned({ userId: identity.id, change: 'updated', detail: { linkedBy: 'email' } });
      }
    }
    const off = this.accounts.disabled(identity.id);
    if (off) console.error(JSON.stringify({ level: 'warn', event: 'login.refused', user: identity.id, disabledBy: off.by }));
    return !off;
  }

  private linkTenantUsers(identity: SigningIn): void {
    const waiting = (records: ScimUserRecord[]) => records.filter(record => record.tenant !== null && record.userId === null);
    const byIdp = identity.idpUserId ? waiting(this.accounts.users(undefined, { field: 'externalId', value: identity.idpUserId }, 0, 50).items) : [];
    const byEmail = identity.email ? waiting([...this.accounts.users(undefined, { field: 'email', value: identity.email }, 0, 50).items, ...this.accounts.users(undefined, { field: 'userName', value: identity.email }, 0, 50).items]) : [];
    const linkedTenants = new Set(this.accounts.usersOf(identity.id).map(record => record.tenant));
    for (const [record, linkedBy] of [...byIdp.map(item => [item, 'idpUserId'] as const), ...byEmail.map(item => [item, 'email'] as const)]) {
      if (linkedTenants.has(record.tenant)) continue;
      linkedTenants.add(record.tenant);
      const tenant = record.tenant!;
      const linked = this.accounts.saveUser({ ...record, userId: identity.id });
      const elsewhere = signInMemberships(this.accounts, identity.id, identity.memberships ?? []).some(entry => entry.tenant !== tenant);
      if (!linked.active && linkedBy === 'idpUserId' && !elsewhere && !this.accounts.disabled(identity.id)) this.accounts.disable(identity.id, disabledBy(tenant), `SCIM of Tenant ${tenant} set active to false`);
      this.provisioned({ userId: identity.id, change: 'updated', detail: { tenant, linkedBy } });
    }
  }

  /** Ends every credential `userId` holds and records it. */
  private revoke(userId: string, cause: string, actor: Actor): RevocationCounts {
    const counts = this.revocation.person(userId);
    console.log(JSON.stringify({ level: 'info', event: 'identity.revoked', user: userId, cause, by: actor.id, ...counts }));
    this.record(actor, `REVOKE ${cause}`, 'REVOKE', { kind: 'person', id: userId }, { cause, ended: { browserSessions: counts.browserSessions, editors: counts.editorCredentials, agentsWindow: counts.agentsWindowTokens, delegated: counts.delegatedCredentials, keptSignIns: counts.personGrants } }, 200, true);
    return counts;
  }

  private provisioned(effect: ScimEffect): void {
    console.log(JSON.stringify({ level: 'info', event: `identity.${effect.change}`, user: effect.userId, by: 'scim', ...(effect.detail ? { detail: effect.detail } : {}) }));
  }

  private record(actor: Actor, action: string, method: string, target: { kind: string; id: string } | null, inputs: Record<string, unknown>, status: number, changed: boolean): void {
    if (!changed && status < 400 && method === 'GET') return;
    try {
      this.deps.store.recordAction({ at: new Date().toISOString(), userId: actor.id, userName: actor.name, role: 'system', channel: actor.channel, action, method, target: target as ActionTarget | null, inputs: recordedInputs(inputs) as Record<string, unknown>, confirmation: null, status, outcome: status >= 200 && status < 300 ? 'done' : status >= 400 && status < 500 ? 'refused' : 'failed' });
    } catch (error) { console.error(JSON.stringify({ level: 'error', event: 'action_record.failed', action, message: String((error as Error).message).slice(0, 300) })); }
  }
}

function notFound(res: ServerResponse): void {
  res.writeHead(404, { 'Content-Type': 'application/scim+json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'], status: '404', detail: 'SCIM provisioning is off on this workbench.' }));
}

function routeShape(path: string): string { return path.replace(/\/(Users|Groups)\/[A-Za-z0-9-]{1,64}/, '/$1/:id'); }
