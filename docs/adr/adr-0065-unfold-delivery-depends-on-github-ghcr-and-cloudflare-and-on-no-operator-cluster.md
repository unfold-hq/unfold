---
status: accepted
date: 2026-12-19
decision-makers: Ryan Grippeling
---

# Unfold's delivery depends on GitHub, GHCR and Cloudflare, and on no cluster the operator runs

## Context and Problem Statement

[ADR-0055](adr-0055-github-unfold-hq-is-the-project-home.md) moved CI, releases and publication to GitHub Actions, but three parts of Unfold's delivery still ran on the operator's own cluster: Renovate ran there as a scheduled job, an hourly reconciler there applied [the site's DNS config](../../apps/site/ops/dns/dnsconfig.js) to Cloudflare, and the repository secrets were published to `unfold-hq/unfold` from the operator's secret store, where a roller rotated the Cloudflare deploy token. When that cluster could not schedule jobs, Renovate stopped touching any branch after 2026-12-04, and a DNS change merged to `development` would have reached no zone. The owner can no longer rely on that cluster.

Which systems may Unfold's delivery, from a merged commit to a published release, a deployed site and an applied DNS zone, depend on?

## Decision Drivers

* A merged change is built, released, deployed and applied without any machine the operator runs.
* Every step is visible to a contributor in the repository and its public CI runs.
* A credential is readable only by the job that needs it, and can be reasoned about from this repository.
* The fewest moving parts: no second scheduler, store or bridge to keep alive.

## Considered Options

* GitHub Actions, GHCR and Cloudflare only, with secrets set by the owner
* Keep the cluster jobs and repair the cluster
* Move the cluster jobs to another machine the operator runs, such as a self-hosted runner

## Decision Outcome

Chosen option: "GitHub Actions, GHCR and Cloudflare only, with secrets set by the owner", because it is the only option in which the cluster's next outage cannot stop a merge from reaching a release, the site or the zone, and it needs no system beyond the three that delivery already used.

1. **Renovate (amended 2027-01-01 by Ryan Grippeling).** Move dependency discovery from [the original workflow](https://github.com/unfold-hq/unfold/pull/310) to scheduled jobs in the Unfold cluster. A dedicated GitHub App provides a short-lived installation token per repository. This exception covers dependency proposals only. The cluster cannot gate delivery. An outage delays dependency discovery, so retain the previous provider until all three scans succeed and then retire both previous schedules.
2. **DNS** is applied from GitHub Actions: the `apply` job of [`on_dns_change.yml`](../../.github/workflows/on_dns_change.yml) pushes the config on a push to `development`, from the GitHub environment `dns`, after [the guard](../../scripts/dns-apply-guard.mjs) refuses a zone creation and any deletion the pushed commits do not name in a `DNS-Allow-Delete` trailer ([the site deploy guide](../../apps/site/docs/deploy.md#dns), [pull request #320](https://github.com/unfold-hq/unfold/pull/320)). The daily drift check keeps the read-only token.
3. **Secrets.** The owner sets and rotates every repository and environment secret with `gh secret set` (`--env dns` for `CLOUDFLARE_DNS_WRITE_TOKEN`). Nothing publishes them from the operator's secret store any more, and no roller rotates them.
4. **Cloudflare tokens** carry an expiry of at most one year and the narrowest permissions their job needs. The owner renews each one before it expires and sets the new value with `gh secret set`.
5. **Delivery stays independent.** No workflow, job or document in this repository describes a job on a cluster the operator runs as part of delivery. Running Unfold, its production desired state and the pins a cluster takes from GHCR stay in the operator's cluster repository: a cluster consumes Unfold's releases, it does not deliver them.

[CI and release workflows](../operations/ci.md#settings-secrets-and-variables) lists every secret and the job that reads it.

### Consequences

* Good, because a merge reaches a release, the site and the zone while the operator's cluster is down.
* Good, because every delivery step runs in a public workflow run, and the DNS write token is readable only by one job in one environment.
* Good, because the DNS deletion rule is now a tested script in this repository instead of a shell loop elsewhere.
* Bad, because rotation is manual: the owner has to remember each token's expiry, and an expired token fails its job (a 401 from Cloudflare) until the owner sets a new one.
* Bad, because DNS is applied only on a push that changes the DNS config or its workflow, not hourly, so drift that Cloudflare's dashboard introduces stays until the daily check fails and someone pushes; a refused or failed apply needs a new commit to retry with another range.
* Bad, because Renovate now runs on GitHub's scheduler, which drops scheduled runs under load, and spends this repository's Actions minutes.
* Neutral, because GitHub and Cloudflare were already single points of failure for delivery; this adds no new provider.

### Confirmation

* [`scripts/github-workflow-policy.test.cjs`](../../scripts/github-workflow-policy.test.cjs), run by `mise run release-check-github` and the `release-policy` pull request job, fails when a workflow or action names the operator's hosts or secret store, when a job reads a secret outside the allowed list, when `CLOUDFLARE_DNS_WRITE_TOKEN` is read by any job but `apply` in the `dns` environment, or when `apply` runs on another event or branch, skips the guard or pushes before it.
* [`scripts/dns-apply-guard.test.mjs`](../../scripts/dns-apply-guard.test.mjs), run by `mise run verify`, fails when the guard allows a zone creation or a deletion without its trailer.
* The daily `dns` run of `on_dns_change.yml` fails when the live zone differs from the config, which is also how a DNS apply that never happened shows.
* The owner reads each Cloudflare token's expiry in Cloudflare's dashboard under API Tokens, and `gh secret list --repo unfold-hq/unfold` and `gh secret list --env dns --repo unfold-hq/unfold` show when each secret was last set.

## Pros and Cons of the Options

### Keep the cluster jobs and repair the cluster

* Good, because rotation stays automatic and DNS keeps an hourly reconcile.
* Bad, because delivery keeps depending on a cluster the owner can no longer rely on, which already stopped Renovate for two weeks.
* Bad, because the jobs and their rules live outside this repository, where a contributor cannot read or test them.

### Move the cluster jobs to another machine the operator runs

* Good, because the jobs would keep their current shape.
* Bad, because it trades one machine the operator runs for another, with the same failure and visibility problems, and a self-hosted runner would run code from this public repository on it.

## Re-evaluation triggers

* GitHub Actions or GHCR becomes unavailable or unaffordable for this repository, or its scheduler drops Renovate's runs often enough that updates stall.
* Cloudflare offers tokens that rotate without a person, or GitHub OIDC federation to Cloudflare, so a stored long-lived token is no longer needed.
* A missed renewal lets a token expire and stops a deploy or DNS apply.
* Unfold gains a delivery step that cannot run on a GitHub-hosted runner.

## More Information

* Refines [ADR-0055](adr-0055-github-unfold-hq-is-the-project-home.md), which moved CI, releases and publication to GitHub and left Renovate, the DNS apply and the secrets on the operator's cluster.
* 2026-12-19 — Accepted by the owner. Renovate moves in [pull request #310](https://github.com/unfold-hq/unfold/pull/310) and the DNS apply in [pull request #320](https://github.com/unfold-hq/unfold/pull/320); neither has run on GitHub yet.
* 2026-12-24 — Points 3 and 4 are replaced by [ADR-0068](adr-0068-unfolds-credentials-belong-to-the-project-and-its-cloudflare-account-moves-once-to-an-organisation.md): the credentials belong to the project instead of the owner, and the Cloudflare account moves once, to an organisation.
