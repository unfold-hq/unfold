---
status: proposed
date: 2026-12-24
decision-makers: Ryan Grippeling
review-by: 2027-06-24
---

# One settings file becomes the Helm values of a fresh installation

## Context and Problem Statement

An Admin can only connect a forge and a tracker from the screen when about a dozen values of two charts agree with each other: a Team with a spend cap, four opt-ins on Unfold's consumer in Ploeg, connection flows, runtime registration and bindings, proven attribution with person tokens on both sides, a secret store and a feature flag ([section 1 of the design](../../../../openspec/changes/self-serve-onboarding/design.md)). Most of them are not reported by either application, so a missing one shows up as a refusal several screens later. Ask 4 of that design is one onboarding profile, so an installer sets a few names instead.

A Helm parent chart cannot compute values for its subchart, and Ploeg is in a scope freeze ([Ploeg ADR-0210](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0210-scope-is-frozen-until-an-outside-design-partner-runs-real-tickets.md)). Where does the profile live, and what does an installer write?

## Decision Drivers

* An installer writes only what differs between installations, once.
* A mistake is named in the installer's own words, with its line, before anything reaches a cluster. All of them at once.
* No secret in the file, on the command line or in the output.
* No change to Ploeg, and nothing new to download.
* A runtime dependency needs a decision ([ADR 0036](0036-the-agent-host-speaks-websocket-through-ws.md)).

## Considered Options

* A command in the workbench image that turns one settings file into the Helm values, read with `yaml`
* The same command with a JSON settings file, without a dependency
* A preset values file to copy and edit
* An umbrella chart, or templates in the Unfold chart that configure Ploeg
* An interactive installer

## Decision Outcome

Chosen option: "A command in the workbench image that turns one settings file into the Helm values, read with `yaml`", because it is the only one that removes the repetition, checks the settings together and leaves Helm in charge of the installation.

1. **The file.** [`installation.v1.schema.json`](../contracts/installation.v1.schema.json) defines it. Everything with a sensible default is optional. A setting that would hold a secret is refused, with the Secret that takes it.
2. **The command.** `scripts/install-values.ts` reads the file on standard input and writes values for the Unfold chart, Ploeg's under `ploeg:`, on standard output. It contacts nothing. What is wrong, or the Secrets, namespaces, routes and identity provider settings the values expect, goes to standard error.
3. **What it decides.** Changes are proven, only the administrators' group connects and registers, agents run under the named RuntimeClass, and a credential people connect goes to a namespace of its own or to OpenBao. An installer changes one of these in a second values file.
4. **Two kinds of identity provider.** RFC 8693 does not say which client a token exchange writes in `azp`: authentik writes the audience's own client, others, such as Keycloak, the client that asked. The values accept both. ZITADEL lets one confidential client sign people in and exchange their tokens; the same id for both clients says so.
5. **The dependency.** `yaml` moves from `devDependencies` to `dependencies`, pinned exactly. It is ISC-licensed JavaScript without dependencies or install scripts, 686 kB unpacked, and already read the OpenAPI document in the tests. Only `src/installation.ts` and `scripts/install-values.ts` import it; the server does not.
6. **The promise.** The settings file is covered by [the compatibility rule](../../../../docs/operations/compatibility.md).

GitLab, OpenBao and an installation without a sandbox are settings. Forgejo is refused with a pointer to the chart's own values, because Unfold cannot connect it from the screen.

### Consequences

* Good, because eleven related values become one file of about twenty lines, and a wrong one is reported before the installation.
* Good, because the values stay ordinary Helm values: GitOps, `helm diff` and a second values file work as before.
* Bad, because a new prerequisite in either chart also has to reach `src/installation-values.ts`. The tests render the chart with the generated values, so a value the chart refuses fails there; one that is only missing at runtime does not.
* Bad, because the image carries one more npm package.
* Neutral, because the command checks the file and not the cluster. Whether an IngressClass or a Secret exists is for [the chart's own check](../../ops/helm/unfold/README.md#check-the-cluster-first), which reads the values this command writes.

### Confirmation

* [`test/installation.test.ts`](../../test/installation.test.ts) names every mistake below with its line, renders the chart for GitHub, GitLab, OpenBao and no sandbox, and requires the Secrets the command lists to be exactly the ones the rendered objects refer to.
* `npm run config:check` fails when the [reference page](../operations/installation-file.md) drifts from the schema.
* On 2026-12-24 the generated values passed the chart's cluster check and were installed on a throwaway k3s cluster with NetworkPolicy enforcement, a stand-in identity provider and a stand-in ClickUp. An administrator signed in, started the GitHub App flow and connected ClickUp, and Ploeg wrote the token to the separate namespace. Registering a repository got as far as asking for a GitHub connection. A member of the operators' group was refused. This was not done with a real identity provider, GitHub or ClickUp, and no Run reached a model.

## Pros and Cons of the Options

### A JSON settings file

* Good, because it needs no dependency.
* Bad, because people who run Kubernetes write YAML, and JSON has no comments to keep a reason beside a setting.

### A preset values file

* Good, because it needs no code.
* Bad, because the same host, group, Team and gateway appear in it up to six times, and nothing notices when two of them differ. That is how an installation fails today.

### An umbrella chart, or templates that configure Ploeg

* Bad, because Helm resolves a subchart's values before any template runs, so a parent can pass on constants only.

### An interactive installer

* Bad, because its answers are not a file a team can review and keep in Git.

## More Information

Re-evaluate when Ploeg's chart gains an onboarding profile of its own, or when most installations need a second values file for the same setting.
