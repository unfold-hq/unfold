# Identity lifecycle

## ADDED Requirements

### Requirement: Deprovisioning ends every credential at once

When the identity provider deactivates or deletes a person through SCIM,
Unfold SHALL turn the
account off and, in the same request, end every browser session, editor
credential, Agents-window connection token, delegated credential and kept
sign-in token of that person. A turned-off account MUST NOT sign in again
until the channel that turned it off turns it back on. Revocation spends
nothing, and a retry revokes nothing more.

#### Scenario: SCIM sets active to false

- **WHEN** the identity provider PATCHes a User with `active` false
- **THEN** the person's next request with any credential they held is 401,
  and their next single sign-on is refused with `account_disabled`

### Requirement: Membership changes apply to the next request

A SCIM Group change SHALL recompute the Tenant and Client memberships and role
of each member it touched, so that the next request of that member is
authorized with them.

#### Scenario: A member is removed from a Tenant group

- **WHEN** the identity provider removes a User from `unfold/acme/member`
  while `tenancy.enforce` is on
- **THEN** the person's next request no longer reaches Tenant acme's
  repositories

### Requirement: SCIM is off by default

`/scim/v2` SHALL answer 404 while the `identity.scim` settings are absent.

#### Scenario: A fresh install

- **WHEN** a workbench starts without `identity` settings
- **THEN** a SCIM request is 404 and changes nothing
