---
status: accepted
date: 2026-12-24
decision-makers: Ryan Grippeling
---

# Unfold warns in a stable release before something people build on disappears

## Context and Problem Statement

[ADR-0066](adr-0066-a-stable-unfold-release-is-a-candidate-that-ran-for-days-promoted-by-a-workflow.md) gives Unfold a stable channel. It does not say what an upgrade from one stable release to the next may take away. Comparing `0.4.0-rc.110` with `0.4.0-rc.214` finds two breaks that nobody marked as one: since `rc.126` the chart refuses an unknown key under `config` that it accepted before, and between `rc.178` and `rc.180` three fields of `GET /api/season` became nullable. The [retired names of a Team](https://github.com/unfold-hq/unfold/blob/3670ecc3d/apps/unfold/docs/contracts/api.md#team-keys) wait to be dropped, with no rule for when. [Ploeg ADR 0134](../../apps/ploeg/docs/adrs/0134-ploeg-keeps-each-release-compatible-with-the-one-before-and-removes-only-after-a-deprecated-minor.md) has that rule for Ploeg.

What does Unfold promise about the configuration, values, routes, events and tools people build on, and what holds it to that?

## Decision Drivers

* Somebody who runs Unfold can upgrade one minor at a time without reading the diff.
* The same rule in Ploeg and Unfold: whoever runs both learns it once.
* A rule nobody checks drifts, and a second maintainer cannot know it by heart.
* 0.x must still be able to drop a mistake.

## Considered Options

* Ploeg's rule, with one check over everything covered
* Ploeg's rule, with [oasdiff](https://github.com/oasdiff/oasdiff) for the HTTP API and a check of our own for the rest
* Ploeg's rule, kept by reviewers
* No promise before 1.0

## Decision Outcome

Chosen option: "Ploeg's rule, with one check over everything covered", because one rule serves both projects and one script reads every contract Unfold already publishes.

1. **Warn first.** A stable minor marks what will go and names the replacement. The old form keeps working. The next minor may remove it, a patch never.
2. **Then refuse with a message.** A removed configuration key stops the start and names its replacement for one more minor.
3. **What is covered:** the configuration file, environment variables, Helm values, the HTTP API, webhook events, candidate provenance, Run card themes, MCP tool names, and the settings and commands of the VS Code extension. Error codes and going back one stable release are covered too, by review and by a gate of the release issue. [Compatibility](../operations/compatibility.md) has the full list and what is not covered.
4. **A break is recorded.** It needs a decision record and an entry in [`breaking-changes.yaml`](../../apps/unfold/docs/contracts/breaking-changes.yaml) that names the stable release which warned, or says why nobody could be warned. Before the first stable release there is nothing to name, so every entry says why.
5. **Unfold says it at startup.** For every deprecated key in the configuration file it logs `config.deprecated`, with what to set instead.

**How it differs from Ploeg's check.** An entry in Ploeg's register names the release it breaks against and lapses with the next one. Unfold cuts candidates every hour, so such an entry would often be out of date before its pull request merges. Here an entry counts until a release carries it. The check also opens the stable release named in the entry and looks for the mark, and it tells what people send from what they receive, so a new optional answer or a wider input is no break.

### Consequences

* Good, because somebody who runs Unfold finds out from the startup log or the notes, a whole stable release ahead.
* Good, because a pull request that drops something covered fails with its name and the way forward.
* Good, because the check needs no new tool: it runs on the Python and PyYAML the documentation build already has.
* Bad, because old forms stay longer. `crews` and `crewId` remain until one minor after the first stable release.
* Bad, because the check sees names, types, required fields, values and limits only. A changed default, pattern or meaning passes, and so does a new required argument of an MCP tool.
* Bad, because the check needs the release tags, so `mise run verify` fails in a shallow clone until somebody fetches them.
* Neutral, because the warning names only keys of the configuration file. A deprecated environment variable shows in the reference and the notes.

### Confirmation

* [`scripts/compatibility.py`](../../scripts/compatibility.py), run by `mise run verify`, compares the checkout with the newest release tag and fails on a break without an entry, on an entry whose stable release carries no mark, and on an entry that covers nothing.
* [`scripts/test_release_compatibility.py`](../../scripts/test_release_compatibility.py), run by the same command, breaks every covered surface once and expects one report, makes compatible changes and expects none, and fails when a contract file is neither covered nor listed as uncovered.
* [`apps/unfold/test/team-keys.test.ts`](https://github.com/unfold-hq/unfold/blob/3670ecc3d/apps/unfold/test/team-keys.test.ts) fails when a configuration with `crews` starts without the warning.
* On 2026-12-24 the check and oasdiff 1.46.0 found the same three breaks in the HTTP API between `rc.150` and `rc.214`. Oasdiff needed copies in which four malformed fields of `openapi.yaml` were repaired, as this change does.
* Not proven until the first removal after a stable release: that the warning reaches the people who need it.

## Pros and Cons of the Options

### Ploeg's rule, with oasdiff for the HTTP API and a check of our own for the rest

* Good, because oasdiff knows OpenAPI better than a script of ours will.
* Bad, because it does not count a dropped optional answer field as breaking, and almost every answer field in `openapi.yaml` is optional. Dropping `objective` from a session passed.
* Bad, because the other surfaces would still need a check of our own, with a second list of exceptions.

### Ploeg's rule, kept by reviewers

* Good, because it is no work.
* Bad, because both breaks above were merged without anyone marking them.

### No promise before 1.0

* Good, because anything can go at any time.
* Bad, because a stable release that may drop anything is a candidate with another name.

## Re-evaluation triggers

* Something breaks on an upgrade that the check let through.
* Five breaks without a warning in one minor: the rule or the check is wrong.
* Somebody who runs Unfold needs a longer warning than one stable release.
* Unfold declares 1.0.

## More Information

* Follows [Ploeg ADR 0134](../../apps/ploeg/docs/adrs/0134-ploeg-keeps-each-release-compatible-with-the-one-before-and-removes-only-after-a-deprecated-minor.md).
* Refines [ADR-0066](adr-0066-a-stable-unfold-release-is-a-candidate-that-ran-for-days-promoted-by-a-workflow.md), and sets the moment for the last step of [ADR-0036](adr-0036-ploeg-and-unfold-use-one-vocabulary-with-named-screen-words.md).
* 2026-12-24 — Accepted by the owner.
