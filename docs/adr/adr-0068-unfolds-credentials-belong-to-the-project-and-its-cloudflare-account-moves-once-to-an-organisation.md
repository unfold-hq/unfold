---
status: accepted
date: 2026-12-24
decision-makers: Ryan Grippeling
---

# Unfold's credentials belong to the project, and its Cloudflare account moves once, to an organisation

## Context and Problem Statement

Points 3 and 4 of [ADR-0065](adr-0065-unfold-delivery-depends-on-github-ghcr-and-cloudflare-and-on-no-operator-cluster.md) moved Unfold's delivery off the operator's cluster and made the owner the one who sets and renews every secret. That was right about the cluster and wrong about the person: when the owner is away, nobody can renew a token, change a DNS record or repair the site. The domain `unfoldhq.dev`, the site and the documentation run in the maintainer's own Cloudflare account, beside things that have nothing to do with Unfold, so nobody else can be let in without reaching those too.

Who holds Unfold's credentials and its Cloudflare account, so that one person's absence stops nothing, and when does the account move?

## Decision Drivers

* For one day without the maintainer, somebody else can renew every credential and change DNS.
* A second person gets access to Unfold and to nothing else.
* No credential stops working because a person leaves.
* Live systems move once: a zone, two sites, a database with sign-ups and a mail address.

## Considered Options

* An account of Unfold's own, in the name of an organisation, once there is one to hold it
* An account of Unfold's own now, in the maintainer's name, handed over later
* A second administrator in the maintainer's account
* Another provider for DNS and hosting

## Decision Outcome

Chosen option: "An account of Unfold's own, in the name of an organisation, once there is one to hold it", because it lets a second person in without opening a private account, and because an account in a person's name would only have to change hands again.

1. **When.** The account moves once, when an organisation that is not a person can hold it. Until then everything stays where it is, and nobody else is let into the maintainer's account.
2. **What.** The zone `unfoldhq.dev`, the registration of the domain where Cloudflare holds it, the Workers of the site and the documentation, the sign-up databases and email routing. Nothing else lives in the new account. [Move Unfold to its own Cloudflare account](../operations/move-cloudflare-account.md) has the steps.
3. **People.** Every owner of the `unfold-hq` organisation is a Super Administrator of the new account and signs in with a second factor. The second one joins within 30 days of becoming a maintainer ([GOVERNANCE.md](../../GOVERNANCE.md#continuity)).
4. **Tokens, from today.** A new Cloudflare token is an account-owned token, which keeps working when the person who made it leaves. It ends after at most one year and has only the permissions its section in [Credentials](../operations/credentials.md) names.
5. **Renewal, from today.** Any owner of `unfold-hq` renews a secret by the steps in its section, and no step names a person. The [weekly CI overview](../operations/ci.md#the-weekly-ci-overview) lists each secret 30 days before it ends.
6. **New credentials, from today.** A new credential takes the first that works: no secret, a GitHub App of the organisation, or a stored secret with an end date. It is never a token of a person's own account.

These points replace points 3 and 4 of ADR-0065. Its points 1, 2 and 5 stand.

### Consequences

* Good, because after the move a second person can hold everything Unfold needs, and only that.
* Good, because live systems are touched once.
* Bad, because until the move only the maintainer can change DNS or repair the site and the documentation. The published pages stay up, and releases of Unfold itself need none of it.
* Bad, because the part of the [yearly drill](../../GOVERNANCE.md#continuity) that changes a DNS record cannot pass before the move.
* Bad, because the move is manual, with a pause in which the site may be unreachable and sign-ups and mail can be missed. The steps say how to keep that short and how to get missed sign-ups back.
* Bad, because a Cloudflare account has nobody above its Super Administrators, so it depends on one person until there are two of them.
* Neutral, because renewing stays manual, once a year for each token.

### Confirmation

* [`scripts/github-workflow-policy.test.cjs`](../../scripts/github-workflow-policy.test.cjs), run by the `release-policy` pull request job, fails when a workflow reads a secret that has no section in [Credentials](../operations/credentials.md), or when a section misses who can replace it, when it ends or how.
* The weekly CI overview lists every secret whose end date is near or unknown.
* The move is done when the `dns` job of `on_dns_change.yml`, a documentation deploy and a site deploy pass with the new account's tokens, and the old account holds no `unfoldhq.dev` zone.
* The yearly drill proves the rest: somebody else renews a credential and changes a DNS record while the maintainer uses none of their access.

## Pros and Cons of the Options

### An account of Unfold's own now, in the maintainer's name, handed over later

* Good, because a second person could be let in as soon as there is one.
* Bad, because the account would be a person's again, with a second handover to follow, and nobody waits to be let in today.

### A second administrator in the maintainer's account

* Good, because it is done in a minute and moves nothing.
* Bad, because deploying Workers and making tokens need rights over the whole account, so the second person also reaches what is not Unfold's.

### Another provider for DNS and hosting

* Good, because it could bring automatic rotation or finer roles.
* Bad, because it moves the site, the documentation, the sign-ups and the DNS checks to something new to solve a problem of ownership, not of the provider.

## Re-evaluation triggers

* A second maintainer joins before there is an organisation to hold the account.
* An organisation takes over Unfold and has its own Cloudflare account.
* Cloudflare accepts GitHub's OIDC identity for Workers and DNS, so that the stored tokens can go.
* The drill shows a credential that a second person could not renew.

## More Information

* Replaces points 3 and 4 of [ADR-0065](adr-0065-unfold-delivery-depends-on-github-ghcr-and-cloudflare-and-on-no-operator-cluster.md).
* Cloudflare documents [account-owned tokens](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/), [moving a domain between accounts](https://developers.cloudflare.com/fundamentals/manage-domains/move-domain/) and [moving a registration](https://developers.cloudflare.com/registrar/faq/).
* 2026-12-24 — Accepted by the owner. The account has not moved.
