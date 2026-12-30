---
type: reference
audience: [operator, integrator, contributor]
owner: unfold
last_verified: 2026-12-30
verified_by: "Read scripts/compatibility.py and apps/unfold/src/config-schema.ts; ran the check against unfold-v0.4.0-rc.214 and ten older candidates; ran test_release_compatibility.py. No stable release exists yet, so no deprecation has run its course. The part about Ploeg was checked on 2026-12-30 by running scripts/ploeg-range.mjs --published."
---

# Compatibility

What keeps working when you upgrade Unfold, how something you use may disappear, and which Ploegs Unfold works with. The rule is Ploeg's ([Ploeg's policy](../../apps/ploeg/docs/ops/compatibility.md)); the decision for Unfold is [ADR-0067](../adr/adr-0067-unfold-warns-in-a-stable-release-before-something-people-build-on-disappears.md).

## The promise

Something you build on disappears only after a stable release warned about it:

1. A stable minor, such as `0.5.0`, marks it deprecated and names what replaces it. The old form keeps working and does the same as the new one.
2. The next minor, such as `0.6.0`, may remove it, never a patch. The release notes say so.
3. A removed configuration key then stops the start with a message that names the replacement, for one more minor. It is never silently ignored.

So upgrade one minor at a time and act on the warnings, and no upgrade takes you by surprise. A release may break this only for a recorded reason, such as a security fix that cannot wait. Its notes then open with the break.

No stable release exists yet. Until `0.4.0`, a candidate can change anything below, but only with a record that says why.

## What is covered

| What you use | How you see that it will go | What the check compares |
| --- | --- | --- |
| Configuration file ([keys](../../apps/unfold/docs/operations/configuration.md)) | Unfold logs `config.deprecated` at startup, with the key and what to set instead | [config.v1.schema.json](../../apps/unfold/docs/contracts/config.v1.schema.json) |
| Environment variables of the server | The [configuration reference](../../apps/unfold/docs/operations/configuration.md#environment-variables) and the release notes | [config.v1.environment.json](../../apps/unfold/docs/contracts/config.v1.environment.json), names |
| Settings file of a fresh installation ([settings](../../apps/unfold/docs/operations/installation-file.md)) | The release notes | [installation.v1.schema.json](../../apps/unfold/docs/contracts/installation.v1.schema.json) |
| Helm values | [values.yaml](../../apps/unfold/ops/helm/unfold/values.yaml), the release notes, and the startup log for everything under `config` | `values.schema.json`, and the names in `values.yaml` it does not list |
| HTTP API under `/api/` ([contract](../../apps/unfold/docs/contracts/api.md)) | `deprecated: true` in [openapi.yaml](../../apps/unfold/docs/contracts/openapi.yaml) | Routes, parameters, request and response fields |
| Webhook events ([guide](../../apps/unfold/docs/operations/outbound-events.md)) | The event's title starts with `Deprecated` in the file on the right | [events.asyncapi.yaml](../../apps/unfold/docs/contracts/events.asyncapi.yaml) |
| Tools of the MCP server | The tool's title starts with `Deprecated` | Tool names |
| Settings and commands of the VS Code extension | VS Code shows the setting's deprecation message; a command's title starts with `Deprecated` | Names |

Two more promises have no automatic check:

- **Going back.** The stable release before the newest one starts on the database the newest one upgraded. Somebody tries this before every stable release, as a gate of [its release issue](stable-releases.md#2-let-it-soak). Going back further needs the backup from before the upgrade.
- **Codes.** An [error code](../../apps/unfold/docs/contracts/error-codes.md) keeps its meaning and follows the same rule. Reviewers check it.

A field added to an answer, a new event type and a new value in a list are not breaks: ignore what you do not know.

**Not covered:** log lines other than the names above, metric names, the HTML and CSS of any page, feature flags, the TypeScript modules, the database tables themselves, and everything a schema or page calls proposed. What the bundled Ploeg offers follows [Ploeg's own policy](../../apps/ploeg/docs/ops/compatibility.md).

## Which Ploegs Unfold works with

Upgrade Unfold and Ploeg in any order, each when it suits you ([ADR-0074](../adr/adr-0074-unfold-and-ploeg-release-on-their-own-and-one-unfold-connects-to-any-number-of-ploegs.md)).

| The Ploeg you connect | What happens |
| --- | --- |
| Older than 0.2.0-rc.134 (19 November 2026) | Not tested. Unfold still tries, as long as Ploeg serves the same contract version. |
| From 0.2.0-rc.134 up to the one in Unfold's chart | Works. What that Ploeg cannot do yet is refused before anything is sent, and the message names the release that adds it. |
| Newer than the one in Unfold's chart | Works. Every night a check runs against Ploeg's newest release. Unfold ignores what it does not know. |
| Serves another major version of the contract | Unfold sends it nothing and says so on every page, with both versions. Everything Unfold itself keeps stays readable. |

One Unfold can use several Ploegs, each of its own release, or none yet: see [Connect one or more Ploegs](../how-to/connect-one-or-more-ploegs.md). The table then holds for each of them apart.

The chart of Unfold installs a Ploeg by default. To upgrade Ploeg on its own, set `ploeg.enabled: false`, install [Ploeg's own chart](../../apps/ploeg/docs/index.md) and point `config.ploeg.url` at it.

### Use something only a newer Ploeg has

Do this when a change in Unfold sends a field, or calls a route, that the oldest supported Ploeg does not know.

1. Record the request in [ploeg-expectations.json](../../apps/unfold/src/ploeg-expectations.json), with what Unfold reads from the answer.
2. Add the feature to [ploeg-features.json](../../apps/unfold/src/ploeg-features.json): what it is in a person's words, the first Ploeg release that has it, and the calls it needs. Give `sends` when an older Ploeg has the route but refuses the field.
3. Run `node scripts/ploeg-range.mjs --published`. It fails when the release you named is too early or too late.

`PloegClient` then refuses the request when the connected Ploeg is older, with `ploeg_feature_missing`. A screen can ask `featuresAfter` what to leave out.

### Raise the oldest supported Ploeg

Run `go get github.com/ploeg-hq/ploeg@v<release> && go mod tidy` in `scripts/ploeg-range`, remove the features every supported Ploeg now has, change the table above and add a [release note](../../apps/unfold/docs/operations/release-notes.md) of type `removed`.

## Deprecate something

1. Keep the old form working beside the new one, with the same effect, and test that.
2. Mark it, as the second column above says, and name the replacement in its description: "Retired name of teams. Set teams instead."
3. Add a [release note](../../apps/unfold/docs/operations/release-notes.md) of type `deprecated`.
4. Wait for a stable release that carries the mark, and then for the next minor.

The settings of the agent engine that left Unfold ([ADR 0118](../../apps/unfold/docs/adrs/0118-the-session-engine-leaves-unfold.md)) are the first in line: `runtime`, `crews`, `teams`, `kubernetes` and the others the [configuration reference](../../apps/unfold/docs/operations/configuration.md) marks as without effect. Unfold can refuse them one minor after the first stable release.

## Remove it, or break something on purpose

`scripts/compatibility.py` compares the checkout with the newest release tag and fails when something covered broke. It runs in `mise run verify`, so in every pull request. Removing something needs a decision record and an entry in [breaking-changes.yaml](../../apps/unfold/docs/contracts/breaking-changes.yaml), in the same pull request:

```yaml
breaks:
  - surface: apps/unfold/docs/contracts/config.v1.schema.json
    pointer: /properties/crews
    adr: docs/adr/adr-0036-ploeg-and-unfold-use-one-vocabulary-with-named-screen-words.md
    warned_in: unfold-v0.4.0
```

- `surface` and `pointer` are what the check printed. A pointer covers everything under it.
- `warned_in` is the stable release that marked it. The check opens that release and refuses the entry when the mark is not there.
- `without_warning` takes its place when nobody could be warned, with the reason as its value. Before the first stable release every break needs it.

An entry excuses a break until a release carries it. After that it stays as history and excuses nothing new.

A configuration key that goes keeps a stub for one more minor, so that the start names the replacement: `"crews": { "not": {}, "description": "Removed in 0.5. Set teams instead." }`. The check treats the stub as the removal, and lets the stub itself go without an entry.

Mark the commit as breaking (`feat!:` with a `BREAKING CHANGE:` footer) and add a release note of type `removed`.

## Run the check

```sh
git fetch origin --tags
uv run --frozen python scripts/compatibility.py
```

Name a tag to compare with another release. Before a stable release, `scripts/compatibility.py unfold-v0.4.0` lists every recorded break since `0.4.0`, for the notes.

The check compares names, types, required fields, allowed values and limits. It does not see a changed pattern, default or meaning, nor a new required argument of an MCP tool. Reviewers do.
