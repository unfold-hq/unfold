---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# The session engine leaves Unfold, and Ploeg runs every agent

## Context and Problem Statement

[System ADR-0002](../../../../docs/adr/adr-0002-ploeg-is-the-only-engine.md) made Ploeg the only engine. Until 30 December 2026 Unfold still held its own: under **Sessions** a person started a crew that Unfold cloned a repository for, placed in a Docker container, a pod or a sandbox, connected through a relay, supervised, exported a candidate from, verified and published. Ploeg only authorized and budgeted that work, through a second set of contracts beside the one for Work Items.

So there were two ways to start the same work, two pages to follow it, two ways to answer an agent and two ways to publish. The second way cost a second image of 163 MB, a Docker socket or rights to make pods, Secrets and volumes in a cluster, git in the server's image, and about 15,000 lines in the application with 14,000 lines of tests. People who work with Unfold today start work through Ploeg.

On 30 December 2026 the owner chose to remove it now.

What leaves, what stays, and what happens to an installation that still sets it up?

## Decision Drivers

* One way to start, follow and answer agent work, so that a person learns it once.
* Unfold holds no right to run code, so that taking it over runs nothing.
* A live installation had to set the engine up even when nobody used it. Such a setting must not stop its upgrade.
* Nobody loses data at an upgrade.

## Considered Options

* Remove the engine with everything that existed for it, and accept its settings without effect
* Remove the engine, and refuse its settings
* Keep the engine until Ploeg can also pause a Run and ask for permission per action

## Decision Outcome

Chosen option: **remove the engine with everything that existed for it, and accept its settings without effect**, because the owner decided it, and because an operator who never used a session should not have to rewrite a configuration to upgrade.

| Leaves | Stays |
| --- | --- |
| The page **Sessions**, a session's own page, comparing two sessions, and importing a tracker task into a session | **Start work**, the Work Item page, assigning a tracker task to a Team |
| Pausing an agent and going on later, and permission per action in the browser | Steering a Run, answering an agent's question, Cancel, and taking the work over in your own app |
| Docker, Kubernetes and sandbox workspaces, the relay, reattaching after a restart, the per-session model keys | The Runs of Ploeg, wherever its workers run |
| The candidate: export, signature, verification and publication by Unfold | The pull request that the agent opens through Ploeg, with its checks and the person's review |
| The `unfold-agent` image, and git in the `unfold` image | One `unfold` image, which serves the application |
| The rights on the cluster, the Docker socket, the workspace namespace and its network rules in the chart | A chart that asks for one deployment, its data volume and its network rules |
| Making sessions from an Agent Host Protocol client | Reading Work Items in that client, chatting with Unfold, and the VS Code extension |

* **A setting of the engine is accepted, ignored and named.** The server logs `config.deprecated` once at its start with the names, the configuration reference says that they have no effect, and the chart lists the values it no longer reads after an install. This differs from [ADR 0090](0090-an-unfinished-part-leaves-unfold-with-its-code.md) and [0115](0115-the-collectible-cards-leave-unfold-and-the-delivery-facts-stay.md), which refuse a removed setting: nobody had to set those, and every live installation had to set some of these.
* **`GET /api/sessions` answers an empty list**, so that a job that reads it to clean up finds nothing left. Every other path under `/api/sessions` and `/api/task-imports` answers 410 with the code `sessions_removed`. An old address of a session in the browser opens **Work**.
* **Nothing deletes stored data.** A new database gets no session tables. In an older one they stay, unread, and the [export](../operations/leaving-unfold.md) of a Tenant or a person still holds them.
* **Unfold removes nothing from a cluster or a host.** It no longer has the rights. [What an upgrade asks of you](../operations/upgrades.md) says what to finish before the upgrade, and what is left to delete.
* **Work that Ploeg still counts as run by Unfold** gets the reason `session_ended` and can be cancelled. Unfold does not start it again.
* **Unfold asks GitLab for less.** Cloning was the only use of `read_repository` and `write_repository`, so the default is `read_api`.
* **Linked sessions stay.** They are the sessions people run themselves in Claude Code, Codex or OpenCode, and the only thing Unfold calls a session.

### Consequences

* Good, because every agent gets its budget, its Lease and its limits from one place.
* Good, because Unfold needs no rights on the cluster and no Docker socket, and a release builds, scans and signs one image.
* Good, because more than 40,000 lines leave the repository, documents and tests included.
* Bad, because an agent can no longer be paused and continued, and no longer asks per action in the browser. A Team's rules in Ploeg decide what an agent may do.
* Bad, because Unfold can no longer run an agent for someone who installs it without Ploeg.
* Neutral, because Ploeg's contracts for a delegated execution, a candidate and its approval have no caller in Unfold any more. They can leave Ploeg in their own time.

### Confirmation

* `scripts/unified-demo.ts --smoke` starts a real `ploegd` with a database, starts work through Unfold and follows it to the end. It is the integration group of `mise run verify`.
* [`test/sdk-e2e`](../../test/sdk-e2e/ahp-e2e.mjs) drives Work Items with Microsoft's own client SDK against a stand-in Ploeg.
* [`test/removed-sessions.test.ts`](../../test/removed-sessions.test.ts) pins the empty list and the 410, and [`test/config.test.ts`](../../test/config.test.ts) that an old configuration starts and is named in the log. [`test/chart-self-host-defaults.test.ts`](../../test/chart-self-host-defaults.test.ts) pins that a live installation asks for no rights on the cluster and that old values change nothing it installs.

## Pros and Cons of the Options

### Remove the engine, and refuse its settings

* Good, because a configuration then says only what is true.
* Bad, because every live installation would fail to start at the upgrade until someone rewrites its configuration.

### Keep the engine until Ploeg can pause and ask per action

* Good, because nobody would lose those two.
* Bad, because every change keeps paying for two ways, and no installation that starts work through Ploeg uses them.

## More Information

* Finishes [system ADR-0002](../../../../docs/adr/adr-0002-ploeg-is-the-only-engine.md), and does what [ADR 0023](0023-unfold-submits-work-to-ploeg-and-never-executes-it.md) decided.
* Retires: [ADR 0005](0005-one-work-authority.md), [0009](0009-workspace-placement-is-a-session-choice.md), [0011](0011-sandboxes-dial-out-through-a-relay.md), [0013](0013-sandbox-crd-placement-with-warm-kata-pools.md), [0014](0014-signed-candidates.md), [0017](0017-delegate-interactive-execution-to-ploeg.md), [0018](0018-bind-tracker-imports-to-existing-ploeg-work.md), [0019](0019-verify-canonical-candidates-outside-agent-workspaces.md), [0040](0040-accept-opens-a-pull-request-through-the-trusted-publisher-in-the-unfold-control-service.md), [0044](0044-sessions-run-in-ploeg-with-a-harness-chosen-per-session-and-interaction-kept.md), [0051](0051-a-running-session-survives-a-workbench-restart.md) and [0052](0052-agent-workspaces-reach-the-forge-in-cluster-never-through-a-gateway.md); of [0003](0003-runtime-workspace-and-credential-seams.md) the harness and workspace seams, of [0006](0006-trusted-verifier-and-publisher.md) the verifier and publisher in Unfold, of [0008](0008-task-connections-and-candidate-handoff.md) the candidate, and of [0053](0053-a-work-item-and-the-session-that-started-it-are-one-page.md) the session half.
* The last commit on `development` that holds the engine is `c8a9de5f3`.
