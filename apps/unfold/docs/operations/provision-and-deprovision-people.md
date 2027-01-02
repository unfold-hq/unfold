---
type: how-to
audience: [owner, operator, integrator]
owner: unfold
last_verified: 2027-01-02
verified_by: "SCIM per Tenant written with its implementation on branch feat/scim-per-tenant: src/identity/scim.ts, scim-admin.ts, accounts.ts, lifecycle.ts and public/views/scim.js; test/identity-scim-tenants.test.ts passed. Earlier written with the implementation on branch feat/scim-and-shared-signals: src/identity/ (settings.ts, accounts.ts, revocation.ts, scim.ts, lifecycle.ts), src/auth.ts, src/ahp/host.ts and src/http.ts; test/identity-scim.test.ts and test/identity-revocation.test.ts passed. The specifications were read at the URLs cited on 2026-10-30. The identity provider rows were read in each vendor's documentation on 2026-10-30; none was run against a real Okta or Entra ID tenant, Authentik 2026.11.1 was on 2027-01-02, and the rows marked unverified were not confirmed at all."
---

# Provision and deprovision people (SCIM)

Your identity provider decides who may use Unfold. **SCIM 2.0** ([RFC 7643](https://www.rfc-editor.org/rfc/rfc7643.html), [RFC 7644](https://www.rfc-editor.org/rfc/rfc7644.html)) carries its decisions to Unfold as they happen, instead of at the person's next browser sign-in. Unfold is the *service provider* at `/scim/v2`; the identity provider is the client that pushes Users and Groups to it.

SCIM needs single sign-on (`auth.oidc`, see [live operation](live.md#signing-in-with-the-estate)), because it names the people single sign-on signs in. Its path answers 404 until `identity.scim` is configured.

## What ending someone's access ends

When the identity provider deactivates or deletes a person, Unfold turns their account off and ends every credential they hold, in one call ([`Revocation.person`](../../src/identity/revocation.ts)). Sign-out ends one sign-in through the same code ([`Revocation.signIn`](../../src/identity/revocation.ts)).

| Credential | How long it lasts on its own | After revocation |
| --- | --- | --- |
| Browser session | `auth.sessionHours` (12 at the estate) | Deleted; the next request is 401 |
| Editor credential (`vle_…`, VS Code and `unfold-mcp`) | 30 days, 14 idle | Deleted; the next request is 401 |
| Agents-window connection token | Slides with use | Deleted, and its open connections close with 1008 |
| Delegated credential (`vlm_…`, MCP over HTTP and the Agents-window chat) | 5 minutes, in memory | Dropped |
| Kept sign-in tokens (access and refresh token for [person proof](live.md)) | Until the refresh token stops | Deleted, so no new Ploeg person token can be minted |
| Editor sign-in approved but not yet collected | 10 minutes | Dropped |
| Account linked at GitLab or ClickUp | Until the person unlinks it | Kept, encrypted, for when the account is on again. Nothing uses it while the account is off; [removing the person](personal-data.md#remove-them) deletes it |
| [Notices](notifications.md) on a phone, in a browser or in Slack | Until the person turns them off | None are sent, also none that wait; the choices stay for when the account is on again. The buttons in Slack stop working |

A turned-off account cannot sign in again: the single sign-on callback answers `/?login_error=account_disabled`, MCP over HTTP refuses its access token, and an Agents-window token that survived a restart is refused at its next use. The account turns back on only through the channel that turned it off: SCIM `active: true` undoes a SCIM deactivation or deletion, and `user:on` undoes an administrator's `user:off` ([account commands](live.md#local-sign-in)).

Memberships and roles read from the store on every request, so a Group change applies to the very next request. An open Agents-window connection picks up a role change at its next message or its once-a-minute check.

## When somebody leaves and the identity provider does not tell Unfold

Without SCIM, turning a person off at the identity provider keeps them from signing in again and nothing more. A browser that is signed in keeps working for up to `auth.sessionHours`, an editor for up to 30 days, and notices do not stop. So do both:

1. Turn the person off at the identity provider.
2. Open **Settings → People** (`#settings/people`) and choose **Turn off**. Everything in the table above ends at once. From a shell, `npm run user:off -- <name>` does the same ([account commands](live.md#local-sign-in)).

The page lists every account with its role, where it is signed in and which notices reach it. It warns when no administrator is left who hears that the platform stopped. An administrator cannot turn off their own account or the last administrator's. When somebody asks what you keep about them, or asks to be removed, see [What Unfold keeps about a person](personal-data.md).

## Turn it on

1. Generate a long random token, at least 32 characters, and put it in the workbench's environment, for example `UNFOLD_SCIM_TOKEN` from the credentials Secret. Never put it in the configuration file.
2. Add the `identity` block to the configuration profile:

   ```json
   "identity": {
     "scim": { "tokenEnv": "UNFOLD_SCIM_TOKEN", "linkBy": "externalId" }
   }
   ```

3. Restart Unfold. SCIM works as soon as it is configured.

| Setting | Meaning |
| --- | --- |
| `scim.tokenEnv` | The `UNFOLD_` environment variable holding the installation-wide bearer token. Unfold refuses to start when it names a variable that is unset or shorter than 32 characters. Leave it out to accept only [Tenant tokens](#scim-per-tenant) |
| `scim.linkBy` | For Users the installation token pushes: which SCIM attribute names the person single sign-on signs in: `externalId` (the default) or `userName` when that attribute carries the identity provider's OIDC `sub`, or `email` to link by the email the person signs in with |
| `scim.userIdClaim` | For Users a Tenant's token pushes: the sign-in claim that carries the customer identity provider's user id, matched to the User's `externalId`. Without it, or when a sign-in lacks it, they link by email |

## SCIM

### What Unfold serves

| Path | Behaviour |
| --- | --- |
| `GET /scim/v2/ServiceProviderConfig` | PATCH and filtering supported; bulk, sort, ETags and password change not |
| `GET /scim/v2/ResourceTypes`, `/Schemas` | `User` and `Group`, with the attributes below |
| `GET /scim/v2/Users`, `/Groups` | Pages with `startIndex` (from 1) and `count` (at most 200); `filter` takes one `eq` on `userName`, `externalId`, `id` or `emails` for Users, and `displayName`, `externalId` or `id` for Groups; `excludedAttributes=members` leaves Group members out |
| `POST /scim/v2/Users`, `/Groups` | 201 with `Location`; 409 `uniqueness` for a `userName` or `displayName` already held, without regard to case |
| `GET`, `PUT`, `PATCH`, `DELETE /scim/v2/Users/{id}`, `/Groups/{id}` | `PATCH` takes `add`, `replace` and `remove` in any case, with or without a path; `remove` on `members[value eq "…"]` or on `members` with a list; booleans also as `"True"` and `"False"` |

A User keeps `userName`, `externalId`, `displayName` (or `name.formatted`, or given and family name), `name`, `emails` with their `type`, and `active`, and shows its `groups`. It answers with the name and emails as they were sent, so an identity provider that compares them writes only what changed. Unfold ignores other attributes. Errors are SCIM Error responses (`urn:ietf:params:scim:api:messages:2.0:Error`) with a `scimType` where RFC 7644 defines one. Every request without the right `Authorization: Bearer <token>`, the installation token or a Tenant's, is 401.

### How a User becomes an Unfold account

Unfold keys an account by the identity provider's issuer and OIDC `sub`. With `linkBy: externalId` or `userName`, a new SCIM User names that account straight away, and Unfold creates it if the person never signed in. The attribute that links cannot change afterwards; a `PUT` that changes it is 400 `mutability`. With `linkBy: email`, a User whose primary email (or email-shaped `userName`) is already an account's name links to it; otherwise it waits and links at that person's first sign-in with that email.

### Groups

A Group's `displayName` grants what a sign-in group grants:

- `unfold/<tenant>/viewer`, `unfold/<tenant>/member` or `unfold/<tenant>/admin`: that Access Role in the Tenant ([system ADR-0017](../../../../docs/adr/adr-0017-a-tenant-sits-above-teams-and-bounds-what-users-sources-and-budgets-reach.md));
- `unfold/<tenant>/client/<client>`: that Client membership;
- a group in `auth.oidc.roles` (such as `unfold-admins`): that role.

When a Group changes, each member whose Groups changed gets their memberships recomputed from all their SCIM Groups, and their role set from the role groups. A member who loses the last role group a SCIM Group gave them is signed out everywhere, so their next sign-in asks the identity provider again. Push every `unfold/…` group the identity provider grants: a group it does not push is a membership Unfold removes at the next Group change.

### SCIM per Tenant

An Agency's own identity provider, such as Entra ID or Okta, pushes its people straight to Unfold with a token of its Tenant, without going through the sign-in broker ([ADR 0059](../adrs/0059-the-identity-provider-provisions-and-deprovisions-people-through-scim-and-pushed-shared-signals.md#amendment-2026-11-27-each-tenants-identity-provider-pushes-scim-straight-to-unfold)). The URL is the same `/scim/v2`; the token decides the Tenant.

1. The operator configures `identity.scim` (a `tokenEnv` is optional).
2. A Tenant administrator opens **Settings → SCIM provisioning** (`#settings/scim`) and chooses **Issue token**, or calls `POST /api/admin/scim/tenants/{tenant}/token` from a browser session. Unfold shows the token (`unfold_scim_…`) once and keeps only its SHA-256 hash. **New token** replaces it, and the old one stops working at once; **Withdraw** removes it.
3. The administrator pastes the SCIM base URL and the token into the identity provider.

What a Tenant's token can do:

* It lists, reads, changes and deletes only the Users and Groups it pushed. Another Tenant's User or Group is 404, and a Group never takes another Tenant's User as a member. A `userName` or Group `displayName` is unique within the Tenant only.
* Its Groups grant memberships only in its own Tenant: `unfold/<tenant>/…` names for that Tenant, and the groups the Tenant mapped. A Group named after another Tenant, or after a sign-in role list such as `unfold-admins`, grants nothing. It never sets the installation-wide account role, which the sign-in decides. A person it provisioned whose sign-in entitles no role still signs in, as `viewer`; what they may do in the Tenant comes from its memberships. That fallback never applies when the sign-in entitles a role, and never grants `admin`.
* It never creates an account. A User links to an account whose sign-in carried the customer identity provider's user id equal to the User's `externalId` (`scim.userIdClaim`), else to the account named by the User's email. A User that names nobody waits and links at that person's first sign-in, by the same two rules.
* Deactivating or deleting a User turns the account off and ends every credential, exactly as above, only when the User is linked by the identity provider's user id (`scim.userIdClaim`) and the person holds no membership of another Tenant. Otherwise, and always for a User linked only by email, only this Tenant's memberships go: the account stays on and keeps its sessions. Only the same Tenant's SCIM turns an account it turned off back on.
* While the Tenant has a token, SCIM is the only source of its memberships: groups in the sign-in that name the Tenant, such as `unfold/<tenant>/admin`, are ignored, so a membership SCIM removed stays removed. Provision the Tenant's administrators through SCIM too. A Tenant without a token keeps taking its memberships from the sign-in's groups. **Withdraw** hands the Tenant back to the sign-in's groups from the person's next sign-in.

**Group mappings.** Under **Map a group**, or with `PUT /api/admin/scim/tenants/{tenant}/group-mappings`, the administrator maps one of the customer's groups, by display name (without regard to case) or by externalId, to an Access Role (viewer, developer, admin), Client memberships, or both. A change applies at once to everyone the Tenant's SCIM Users name.

Issuing, rotating and withdrawing a token and changing the mappings are Action Records and Entity Management records in the Tenant's audit trail. A Tenant's SCIM calls are recorded with the person `scim:<tenant>`.

Not built: Google Workspace pushes SCIM only through its beta [custom SCIM profiles](https://knowledge.workspace.google.com/admin/users/advanced/automated-user-provisioning-with-custom-scim-profiles), for SAML apps and limited participants, and the fallback of reading its Directory API does not exist. Nor does a broker event that deprovisions a person removed at the broker, or the broker Action that adds the user id claim.

### Set up the identity provider

| | Authentik | Okta | Entra ID |
| --- | --- | --- | --- |
| Where | A SCIM provider as a backchannel provider of the Unfold application ([docs](https://docs.goauthentik.io/add-secure-apps/providers/scim/)) | Provisioning on a SCIM 2.0 app integration ([docs](https://developer.okta.com/docs/guides/scim-provisioning-integration-prepare/main/)) | Enterprise application → Provisioning → Automatic ([docs](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups)) |
| URL | `https://unfold.example/scim/v2` | `https://unfold.example/scim/v2`, user name field `userName` | Tenant URL `https://unfold.example/scim/v2` |
| Token | The token, as the provider's token | HTTP header authentication with the token | Secret Token: the token |
| `linkBy` | `externalId`: Authentik sends `externalId` = the user's `uid`, which is its default OIDC `sub` (subject mode "hashed user ID") | `email`: the OIDC `sub` is the Okta user id, which Okta does not send in SCIM by default (unverified) | `email`: the ID token's `sub` is pairwise per application and is not a SCIM attribute; check the ID token carries `email` (unverified) |
| Updates | `PUT` for Users, `PATCH` for membership, a full sync [every four hours](https://github.com/goauthentik/authentik/blob/version/2026.11.1/authentik/lib/sync/outgoing/models.py#L124) | `PUT` for attributes, `PATCH` for `active` and membership | `PATCH` with capitalised `op` and string booleans, unless the `aadOptscim062020` flag is set; both forms work |
| Deprovisioning | Deactivated: `PUT` with `active: false`, at once. Deleted: `DELETE /Users/{id}`, at once. Only access to the application taken away: `DELETE` at the next full sync | `active: false`; Okta never deletes Users | `active: false` on unassignment or soft delete, `DELETE` at hard delete |
| Groups | Every group bound to the application, by `displayName` | Only groups chosen under Push Groups | Assigned groups, by `displayName` |

The Authentik column was run on 2027-01-02 against Authentik 2026.11.1 with its own worker, provisioning a live workbench with the installation token. Okta's and Entra ID's come from their documentation and were not run against a real tenant.

With Authentik, deactivate somebody who leaves. Taking away only their access to the application leaves them signed in until the next full sync, up to four hours later. Keep the sign-in provider's subject mode on "hashed user ID": with another mode `externalId` no longer names the account the person signs in to, and deactivating them does not reach it.

## Audit

Every SCIM call that changes something, every refused SCIM call and every revocation is an Action Record, readable at `GET /api/actions` with channel `scim` ([HTTP contract](../contracts/api.md#provisioning)). Its person is `scim` (SCIM provisioning) or `scim:<tenant>` (a Tenant's token), its role `system`, and its target the Unfold account (`person`) or SCIM Group (`group`). A revocation is recorded as `REVOKE <cause>` with what it ended. Each also writes a log line: `identity.provisioned`, `identity.updated`, `identity.deactivated`, `identity.reactivated`, `identity.deleted`, `identity.memberships`, `identity.reauthenticate`, `identity.revoked`, `identity.signed_out` and `login.refused`.
