---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
---

# The public site rebuilds itself every day from what Unfold is now

## Context and Problem Statement

On 2026-12-30 the owner called the site out of date and full of vague standards, asked for a way to bring it up to date and keep it so, and left the design to Claude.

The site had 26 pages of copy in two languages. A feature catalogue, a port board, a standards list, planned prices and four audience pages were written by hand, and Unfold cut more than 300 candidates since the start of October. The recorded video still showed the application of 1 October. Nothing failed when any of this stopped being true. A change reached the public site only when somebody promoted `development` to `main` ([ADR-0012](adr-0012-the-marketing-site-releases-and-deploys-on-its-own.md)), and between 4 October and 24 December nobody did.

How does the public site stay true without anybody remembering to update it?

## Decision Drivers

* A statement about Unfold on the site comes from Unfold itself, or a check fails when it stops being true, or it is not on the site.
* A visitor sees the Unfold that exists this week, not the one of the last promotion.
* Nobody has to do anything while all is well, and somebody hears about it when it is not.
* A failed run leaves the site that is live alone.
* No new secret, service or account.

## Considered Options

* A. Say less, generate the rest, and rebuild the public site from trunk every day
* B. Keep the pages, and have a person or an agent review them every month
* C. Rebuild and deploy the public site on every push to `development`
* D. Build the page in the visitor's browser from the GitHub API

## Decision Outcome

Chosen option: "A. Say less, generate the rest, and rebuild the public site from trunk every day", because the pages that went stale were the ones nothing checked, and a review nobody remembers is what the site already had.

* The site is a short home page, a page for each thing Unfold does for people, a page with what is new, a blog, a privacy page and the pages behind the form. The feature catalogue, the integration and audience pages, the planned prices and the standards list are gone, and their addresses redirect.
* What the site says about Unfold has a source:

  | On the site | Comes from | What notices when it is wrong |
  | --- | --- | --- |
  | The pictures of Unfold on the feature pages | A script that opens Unfold's demo and photographs one part of a screen | `validate:film` looks every part up in the merge queue and names the page whose part is gone |
  | The made-up tasks and the made-up change on two feature pages | `apps/site/src/data/task-examples.ts` and `merge-example.ts` | Their tests compare them with the demo's records and with Unfold's own review code |
  | The film and its chapters | A script that uses Unfold's demo in a browser | `validate:film` walks every chapter in the merge queue and names the chapter that no longer works |
  | The version, the date and what is new | The release tags and the release notes in `apps/unfold/changes` | The release build stops when it finds no release |
  | What Unfold works with | [`docs/integrations.yml`](../integrations.yml), checked against the pinned Ploeg | `mise run docs-check` |
  | The demo behind every "try it" link | A recording of Unfold's own interface, made in the same build | The recorder stops on an API path it does not know |

* [`on_site_refresh.yml`](../../.github/workflows/on_site_refresh.yml) runs every day at 05:17 UTC, and by hand, only on `development`. It records the film, builds the site with the newest releases and the demo, deploys it to `https://unfoldhq.dev` and checks the live pages and redirects. It uses the Cloudflare credential the other site deploys use.
* When a scheduled refresh fails, its `report` job opens one issue, and closes it when a later run passes. The site of the day before stays live, because the deploy is the last step.
* The site keeps its own `unfold-site-v…` releases. A candidate still deploys staging, and a stable release from `main` still deploys the public site, for a change that should not wait until the morning.

### Consequences

* Good, because the film, the version and the news are at most a day behind Unfold, and no person takes part in that.
* Good, because a change that removes a feature from the film stops in the merge queue, where its author still knows why.
* Bad, because a site change merged to `development` is public the next morning. The review of that pull request is the review of the public site. This replaces "production changes only with a stable site release" in ADR-0012.
* Bad, because a page that is live no longer always belongs to a site tag. The footer names the Unfold version, and the run names the commit.
* Bad, because the site says less. Somebody who wants every feature or integration goes to the documentation.
* Neutral, because the text of the home page is still written by hand. It is short, and it says what the film shows.

### Confirmation

* [`scripts/github-workflow-policy.test.cjs`](../../scripts/github-workflow-policy.test.cjs) holds the schedule, the branch, the order of the film, the build and the deploy, and which jobs may read the deploy credential.
* `UNFOLD_VERIFY_ONLY=site-film mise run verify` walks the film. Rename a button that a chapter uses and it fails with the name of the chapter.
* `apps/site/src/lib/releases.test.ts` and `scripts/docs-rules.test.py` hold what may reach the page: released changes only, and no integration that is only planned.

## Pros and Cons of the Options

### B. Keep the pages, and have a person or an agent review them every month

* Good, because long pages can stay.
* Bad, because nothing fails when a review is skipped, and between reviews the site is wrong.

### C. Rebuild and deploy the public site on every push to `development`

* Good, because the site is minutes behind instead of a day.
* Bad, because a busy day would record the film and deploy the public site dozens of times.

### D. Build the page in the visitor's browser from the GitHub API

* Good, because it is always current.
* Bad, because every visit would call a third party, which the site promises not to do, and the page would be empty when that call fails.

## More Information

* Refines [ADR-0012](adr-0012-the-marketing-site-releases-and-deploys-on-its-own.md) and [ADR-0015](adr-0015-the-hosted-demo-is-a-recorded-replay-of-the-deterministic-demo.md): the public `/demo` now follows trunk every day.
* [The site's architecture](../../apps/site/docs/architecture.md) says where each part lives, and [the deploy guide](../../apps/site/docs/deploy.md) how a change goes live.
* The owner asked for this on 2026-12-30 and left the choices to Claude. This record is proposed until the owner accepts it.
