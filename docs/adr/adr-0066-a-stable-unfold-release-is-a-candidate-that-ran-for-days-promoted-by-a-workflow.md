---
status: accepted
date: 2026-12-24
decision-makers: Ryan Grippeling
---

# A stable Unfold release is a candidate that ran for days, promoted by a workflow

## Context and Problem Statement

Unfold has only ever published candidates. The newest on 2026-12-24 is `0.4.0-rc.213`, and a busy day adds several. Whoever runs Unfold must choose a candidate themselves, `latest` on GitHub names nothing, the Claude Code plugin installs from whatever `development` holds that minute, and VS Code offers the extension only as a pre-release. "Can I run this?" is a question for the one maintainer. Ploeg answered it for itself in [Ploeg ADR 0158](../../apps/ploeg/docs/adrs/0158-a-stable-release-is-a-soaked-candidate-promoted-by-fast-forwarding-main.md).

Does Unfold get a stable channel, by which rules, and how does a candidate become a stable release?

## Decision Drivers

* A stable release is the thing that was tested, not a rebuild of it.
* The rules are written down and checked, so a second maintainer can release without asking the first.
* The same rules in Ploeg and Unfold: whoever runs both learns them once.
* A stable release needs no credential and no machine that candidates do not already need.

## Considered Options

* The rules of Ploeg ADR 0158, with a workflow that tags the candidate's commit
* The rules of Ploeg ADR 0158, with Ploeg's mechanism: fast-forward `main`
* Candidates only
* Rebuild a stable release from a reviewed tag

## Decision Outcome

Chosen option: "The rules of Ploeg ADR 0158, with a workflow that tags the candidate's commit", because one set of rules serves both projects, and `main` in this repository has another job.

**The rules, the same as Ploeg's:**

1. **What it is.** `unfold-v0.Y.Z` is one published candidate `unfold-v0.Y.Z-rc.N`, on the same commit, with the same images. The images are copied, never rebuilt.
2. **Soak.** The candidate of a new minor runs at least three days on an installation pinned to it, that of a patch at least one day, doing real work without a repair. An urgent fix, such as a security fix, may skip the soak when its release issue says why.
3. **Record.** Every promotion has a public release issue from [the form](../../.github/ISSUE_TEMPLATE/stable-release.yml). An open gate stops the promotion.
4. **Approval.** A maintainer promotes. From the second maintainer on, one of them who did not start the promotion approves it.
5. **Rhythm.** No fixed dates before 1.0. Every four weeks the maintainers look whether a candidate is ready.
6. **Support.** The newest stable minor gets bug and security fixes. The one before it gets security fixes until the newer one is four weeks old. Older ones get nothing.
7. **Notes.** A person writes the notes of a stable release for the people who run Unfold. They live on its GitHub release only.

**How it works here:**

* [`on_stable_promotion.yml`](../../.github/workflows/on_stable_promotion.yml), which only a person can start, reads the release issue and the candidate, holds the candidate's images to today's CVE findings, tags its commit, drafts the release and starts the publication at the tag. [Promote a candidate to a stable release](../operations/stable-releases.md) is the procedure.
* `main` stays out of it. A push to `main` releases the site and deploys it to production ([ADR-0012](adr-0012-the-marketing-site-releases-and-deploys-on-its-own.md)), so a promotion would ship the site as well. `main` also holds commits that `development` lacks, so it cannot be fast-forwarded to a candidate.
* [`on_release_published.yml`](../../.github/workflows/on_release_published.yml) checks that the candidate signed its images at its own tag, puts the stable version on the same manifests, signs them again at the stable tag, and packages the chart and the extension at the stable version, because Helm and the marketplaces read the version from the package. The stable release's `release-artifacts-unfold.json` names the candidate.
* The approval of rule 4 is a required reviewer on the GitHub environment `stable`, which the `promote` job already runs in. The owner sets the reviewer when there is a second maintainer.
* The plugin marketplace in this repository installs the plugins of the newest stable release, by tag and commit. It moves in a pull request after each promotion; until the first stable release exists it keeps installing from `development`.
* Security fixes for the previous minor ship from a maintenance branch `0.Y.x`. That branch has no workflow yet. It is needed before the second stable minor.

### Consequences

* Good, because a person who runs Unfold follows `0.Y.Z` and gets only what ran for days first.
* Good, because the images that ran are the images that ship.
* Good, because the next maintainer starts one workflow and reads its refusals, instead of asking what "ready" means.
* Bad, because a stable Unfold shows its candidate's version, such as `0.4.0-rc.213`: the version is inside the image. The release notes say so.
* Bad, because the chart and the VSIX are packaged again, so those two are not the same bytes as the candidate's. The image digests inside the chart are.
* Bad, because a stable Unfold carries the Ploeg its candidate was tested with, which is a Ploeg candidate for as long as Ploeg has no recent stable release.
* Bad, because an advisory published during the soak stops the promotion, and the fix needs a newer candidate.
* Bad, because one installation has to stay on one candidate for days while newer ones appear.
* Neutral, because the first stable release still needs a person to run a candidate, check an upgrade and write the notes. This record creates the channel, not the release.

### Confirmation

* [`scripts/test_release_stable.py`](../../scripts/test_release_stable.py), run by `mise run verify`, fails when a promotion passes with an open gate, before the soak ends without a reason, for a candidate that is not published or not on `development`, or with an issue nobody with write access opened; when an image is tagged that the candidate did not sign; and when a stable tag could move.
* [`scripts/github-workflow-policy.test.cjs`](../../scripts/github-workflow-policy.test.cjs) and [`scripts/release-policy.test.cjs`](../../scripts/release-policy.test.cjs), run by the `release-policy` pull request job, fail when the promotion can start without a person or outside `development`, when `promote` leaves the environment `stable`, when the publication builds an image for a stable version, and when the release train computes a stable version itself or reuses the promoted one.
* Not proven until the first promotion: that GitHub lets the workflow's `GITHUB_TOKEN` create the stable tag, and that the Visual Studio Marketplace accepts a stable `0.4.0` below the pre-releases it already holds as `0.4.1xxxx`. [The procedure](../operations/stable-releases.md#when-something-refuses) says what to do in both cases.

## Pros and Cons of the Options

### The rules of Ploeg ADR 0158, with Ploeg's mechanism: fast-forward `main`

* Good, because the promotion is one push, and `main` always shows the newest stable release.
* Bad, because `main` is the production branch of the site here, and has diverged from `development`.
* Bad, because a separate `stable` branch has the same shape and a new problem: `GITHUB_TOKEN` may not move a branch over a commit that changes a workflow, so it would need a stored credential.

### Candidates only

* Good, because it is no work.
* Bad, because everyone who runs Unfold decides alone which candidate is good, and the plugin and the extension keep following `development`.

### Rebuild a stable release from a reviewed tag

* Good, because the application would show its stable version.
* Bad, because the images that ship are not the ones that ran.

## Re-evaluation triggers

* A second maintainer joins: the owner sets the required reviewer, and the support window is looked at again.
* Ploeg publishes a stable release newer than the one before its candidates: a stable Unfold may then have to carry a stable Ploeg.
* A stable release shows a fault its candidate did not show during the soak.
* Someone who runs Unfold needs a longer support window.
* Unfold declares 1.0.

## More Information

* Follows [Ploeg ADR 0158](../../apps/ploeg/docs/adrs/0158-a-stable-release-is-a-soaked-candidate-promoted-by-fast-forwarding-main.md) in its rules and differs in its mechanism.
* Refines [ADR-0043](adr-0043-an-unfold-release-is-one-chart-that-carries-the-ploeg-it-was-tested-with.md) and [ADR-0046](adr-0046-an-hourly-release-train-versions-unfold-from-a-checked-development-head.md): the train keeps cutting candidates only.
* 2026-12-24 — Accepted by the owner. No stable release exists yet.
* 2026-12-24 — Refined by [ADR-0067](adr-0067-unfold-warns-in-a-stable-release-before-something-people-build-on-disappears.md): what a stable release may take away, and when.
