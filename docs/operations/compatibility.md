---
type: reference
audience: [operator, integrator, contributor]
owner: unfold
last_verified: 2026-12-24
verified_by: "Read scripts/compatibility.py and apps/unfold/src/config-schema.ts; ran the check against unfold-v0.4.0-rc.214 and ten older candidates; ran test_release_compatibility.py. No stable release exists yet, so no deprecation has run its course."
---

# Compatibility

What keeps working when you upgrade Unfold, and how something you use may disappear. The rule is Ploeg's ([Ploeg's policy](../../apps/ploeg/docs/ops/compatibility.md)); the decision for Unfold is [ADR-0067](../adr/adr-0067-unfold-warns-in-a-stable-release-before-something-people-build-on-disappears.md).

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
| Environment variables of the server and of agent workspaces | The [configuration reference](../../apps/unfold/docs/operations/configuration.md#environment-variables) and the release notes | [config.v1.environment.json](../../apps/unfold/docs/contracts/config.v1.environment.json), names |
| Settings file of a fresh installation ([settings](../../apps/unfold/docs/operations/installation-file.md)) | The release notes | [installation.v1.schema.json](../../apps/unfold/docs/contracts/installation.v1.schema.json) |
| Helm values | [values.yaml](../../apps/unfold/ops/helm/unfold/values.yaml), the release notes, and the startup log for everything under `config` | `values.schema.json`, and the names in `values.yaml` it does not list |
| HTTP API under `/api/` ([contract](../../apps/unfold/docs/contracts/api.md)) | `deprecated: true` in [openapi.yaml](../../apps/unfold/docs/contracts/openapi.yaml) | Routes, parameters, request and response fields |
| Webhook events ([guide](../../apps/unfold/docs/operations/outbound-events.md)) | The event's title starts with `Deprecated` in the file on the right | [events.asyncapi.yaml](../../apps/unfold/docs/contracts/events.asyncapi.yaml) |
| Signed candidate provenance and Run card themes | `"deprecated": true` in the schema | [agent-candidate.v2.schema.json](../../apps/unfold/docs/contracts/agent-candidate.v2.schema.json), [card-theme.v1.schema.json](../../apps/unfold/docs/contracts/card-theme.v1.schema.json) |
| Tools of the MCP server | The tool's title starts with `Deprecated` | Tool names |
| Settings and commands of the VS Code extension | VS Code shows the setting's deprecation message; a command's title starts with `Deprecated` | Names |

Two more promises have no automatic check:

- **Going back.** The stable release before the newest one starts on the database the newest one upgraded. Somebody tries this before every stable release, as a gate of [its release issue](stable-releases.md#2-let-it-soak). Going back further needs the backup from before the upgrade.
- **Codes.** An [error code](../../apps/unfold/docs/contracts/error-codes.md) keeps its meaning and follows the same rule. Reviewers check it.

A field added to an answer, a new event type and a new value in a list are not breaks: ignore what you do not know.

**Not covered:** log lines other than the names above, metric names, the HTML and CSS of any page, feature flags, the TypeScript modules, the database tables themselves, and everything a schema or page calls proposed. What the bundled Ploeg offers follows [Ploeg's own policy](../../apps/ploeg/docs/ops/compatibility.md).

## Deprecate something

1. Keep the old form working beside the new one, with the same effect, and test that.
2. Mark it, as the second column above says, and name the replacement in its description: "Retired name of teams. Set teams instead."
3. Add a [release note](../../apps/unfold/docs/operations/release-notes.md) of type `deprecated`.
4. Wait for a stable release that carries the mark, and then for the next minor.

`crews`, `crewId` and `crew`, the [retired names of a Team](../../apps/unfold/docs/contracts/api.md#team-keys), are the first in line. They can go one minor after the first stable release.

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
