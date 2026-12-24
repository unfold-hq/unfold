# Governance

Unfold has one maintainer today, who is also its owner. This page says who decides what now, what the project holds, and what happens when that person is away. A rule that starts only when a second maintainer joins says so; every other rule holds today.

## Roles

| Role | Who | What they can do |
| --- | --- | --- |
| Contributor | Anyone who opens an issue, a pull request, a review or a Discussion post | Propose and review anything |
| Maintainer | Listed in [MAINTAINERS.md](MAINTAINERS.md) | Merge, release, answer security reports and hold the project's accounts |
| Owner | The maintainer marked as owner in [MAINTAINERS.md](MAINTAINERS.md) | Everything a maintainer can, and decide the product's direction, its prices, its name and who holds its accounts |

An agent is never a maintainer. An agent's work is merged under the name of a person who answers for it.

## How decisions are made

| Decision | Where | Who decides |
| --- | --- | --- |
| A code or documentation change | A pull request to `development` that passes [the gate](docs/operations/ci.md#the-pull-request-gate) | A maintainer. From the second maintainer on, one who did not write it. |
| A dependency update or a new Ploeg release | Its pull request | Nobody when it merges itself on a green gate; a maintainer for the updates that wait for a person |
| A decision that outlives its change | A new record in [the decision ledger](docs/adr/index.md), in a pull request | The owner, after comments. Without agreement the owner decides and records why. |
| What Unfold offers and what it costs | A record in the decision ledger | The owner |
| A release candidate | [The release train](docs/operations/ci.md#the-release-train), every hour, without a person | Nobody. A failed check stops it. |
| A stable release | A public release issue and [the promotion workflow](docs/operations/stable-releases.md), after a candidate ran for days ([ADR-0066](docs/adr/adr-0066-a-stable-unfold-release-is-a-candidate-that-ran-for-days-promoted-by-a-workflow.md)) | A maintainer. From the second maintainer on, one who did not start it approves it. |
| A security report | A private advisory, as [SECURITY.md](SECURITY.md) says | The maintainers |
| A new maintainer | A public nomination issue open for seven days, then a pull request to MAINTAINERS.md | The maintainers |
| A change to this page | A pull request open for at least seven days | The maintainers; with two or more, all of them agree |

A maintainer with a personal or commercial interest in a decision says so in the pull request before it merges.

## Companies and users

Anyone may use, sell, host or support Unfold under the [Apache-2.0 licence](LICENSE); the [trademark policy](docs/brand/TRADEMARK.md) covers the name. A request made for a company goes through the same public issues, pull requests and records as any other, and the pull request says that it was made for one, without naming it. Nobody gets a decision right by paying, hosting or sponsoring.

## What the project holds

No asset below should depend on one person. Today they do.

| Asset | Where it lives | When its only holder is away |
| --- | --- | --- |
| Source and history | [unfold-hq/unfold](https://github.com/unfold-hq/unfold), public, Apache-2.0 | Every clone keeps working, and anyone may fork. |
| The `unfold-hq` organisation, its rulesets, members and Actions secrets | GitHub, one owner | Nobody else can change a setting, set a secret or add a person. |
| Images and the chart | `ghcr.io/unfold-hq/*` | Published versions stay pullable. |
| Release candidates | The release train and `GITHUB_TOKEN` | They keep coming, but only from updates that merge themselves. Nobody else can merge a change or repair a failed release. |
| Signing identity | No key exists. The identity is `on_release_published.yml` in this repository, through GitHub's OIDC | Published signatures stay verifiable. A fork signs as itself. |
| The VS Code extension | The `unfold-hq` namespace on Open VSX and the `unfold-hq` publisher on the Visual Studio Marketplace, both published to without a stored token | Releases keep publishing. Nobody else can change the accounts behind them. |
| `unfoldhq.dev`: its DNS, the site and the documentation | The maintainer's own Cloudflare account, until an organisation can hold [an account of Unfold's own](docs/adr/adr-0068-unfolds-credentials-belong-to-the-project-and-its-cloudflare-account-moves-once-to-an-organisation.md) | The site stays up. Nobody else can change DNS in Cloudflare or replace its tokens, and deploys stop when those end, within a year. |
| Actions secrets | [Credentials](docs/operations/credentials.md) lists each one | Each one works until it expires. Nobody else can renew it. |
| The GitHub Apps that run Renovate and open the Ploeg pin | The `unfold-hq` organisation | They keep working until their key is revoked. |
| Private security advisories | GitHub, visible to organisation owners and repository administrators | Nobody else can read or answer one. |
| Name and mark | [Trademark policy](docs/brand/TRADEMARK.md), proposed | A fork takes another name. |

A new account, app, domain or stored credential gets a row here in the same pull request that starts using it.

## Continuity

**Who takes over is open.** There is no second owner yet, and this page names nobody who has not agreed to it in public.

These rules bind today:

1. Accounts, apps and credentials belong to the project's organisation at each provider, never to a person's own account, wherever the provider offers that.
2. The `unfold-hq` organisation requires two-factor authentication and accepts only secure methods: a passkey, a security key, an authenticator app or GitHub Mobile, and no text messages.
3. Every stored credential has a section in [Credentials](docs/operations/credentials.md) with what stops without it, who can replace it and when it ends. A pull request that adds a secret without one fails, and [the weekly CI overview](docs/operations/ci.md#the-weekly-ci-overview) lists each secret 30 days before it ends, or every week while its end date is unknown.
4. Every January the maintainers compare the table above with the live settings, in a public issue that records the result and names no secret value.

Rule 1 does not hold yet for the Cloudflare account ([ADR-0068](docs/adr/adr-0068-unfolds-credentials-belong-to-the-project-and-its-cloudflare-account-moves-once-to-an-organisation.md)). It has not been checked for the domain registration, the Open VSX namespace and the Marketplace publisher.

These rules start when a second maintainer joins:

1. Within 30 days they become an owner of every account in the table.
2. Within 60 days, and once a year after that, the project runs a drill. For one day one maintainer uses none of their access. Another ships a release, answers a test security report, renews a credential and changes a DNS record. A public issue records the date, what worked and what did not.
3. When a maintainer leaves, another removes their access within seven days and replaces every secret they could read.

When no maintainer answers an issue that mentions them for 60 days, the project has stalled. Anyone may say so in an issue and continue the code in a fork under another name.
