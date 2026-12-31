---
type: explanation
audience: [owner, contributor, agent]
owner: unfold
last_verified: 2026-11-26
verified_by: "Source read on 2026-10-19 of ploeg-hq/ploeg origin/development fc604d4 (pkg/config/config.go, pkg/config/resolve.go, pkg/target/resolver.go and readiness.go, pkg/worker/target.go, cmd/ploegd, docs/how-to/route-a-multi-repo-board.md and connect-github-as-a-forge.md), the operator's cluster repository main c6078236 (kubernetes/apps/ploeg/ploeg/app/helmrelease.yaml and tracker-wiring.cronjob.yaml, kubernetes/apps/ploeg/unfold/app/helmrelease.yaml, kubernetes/apps/forgejo/forgejo-actions-secrets/app/glide-forge-webhook.job.yaml) and apps/unfold/src/tasks.ts and task-handoff.ts. Prompted by Vikunja #2025, refused on 2026-10-13 because repo/ploeg names no target. Nothing was run. The owner agreed to the five directions on 2026-10-19; directions 1 and 2 were then built (Ploeg PR ploeg-hq #196, cluster repository PR #826 and the Unfold Connections page), checked with unit tests and the demo. The onboarding checklist section was checked on 2026-11-17 against apps/unfold/src/onboarding.ts and its tests, and the demo. The Who holds what section was written on 2026-11-18 from system ADR-0060 and checked against apps/unfold/src/task-providers, src/link-providers and src/tracker-connections.ts. On 2026-11-26 the Ploeg releases in the onboarding checklist were checked against apps/unfold/src/ploeg-steps.json, test/onboarding.test.ts and the ploeg-hq/ploeg release notes and operator schemas of v0.2.0-rc.110 to rc.134."
---

# Connect a repository

How a repository and a tracker board get connected to Ploeg and Unfold, so that handing a task to a Team ends in a pull request. This page details the "Sources, Teams, secrets" stage of journey 8 on [Users and their journeys](users-and-journeys.md), which says *partly: files only*. It describes what exists today, where the journey breaks, and the directions the owner has to choose between.

## The journey

| | |
|---|---|
| Name | connect a repository and its board so a Team can work on it |
| Actors | the operator of the installation (responsible); the person who hands work over (informed: they find out whether it worked) |
| Starts when | a repository should get agent work, or a board starts holding tasks for a repository Ploeg does not know |
| Done when | a task on that board, handed to a Team, becomes a pull request on that repository, and review comments come back as rework |
| How often | a few times a month while an installation grows; at onboarding for a new organisation |
| Success measure | time from "I want agents on this repository" to its first pull request opened by a Run; baseline: not instrumented, several hours of manual edits today |

| Stage | Where | Today |
|---|---|---|
| 1. Make the repository ready | the repository | works: Ploeg checks for `AGENTS.md` on the base branch, not archived, not a mirror (`target_not_ready` otherwise) |
| 2. Give the bots access | the forge | works on Forgejo inside one Forgejo organisation (org teams include every repository); missing for any other org and for GitHub |
| 3. Tell Ploeg about the repository and the board | Ploeg's configuration file in the cluster repository | partly: a `targets` entry and a `trackers.vikunja.projects` entry, read once at boot; a typo in a board name stops Ploeg from starting |
| 4. Tell Unfold about the repository and the board | Unfold's configuration file in the cluster repository | partly: a second `repositories` and `taskSources` entry for the same pair, keyed by board id where Ploeg keys by name; nothing compares the two lists |
| 5. Let the Team see the board | the tracker | partly: a job shares Team users and registers the tracker webhook every 15 minutes, but only after a person shares the Ploeg bot into the board by hand |
| 6. Hear about reviews | the forge | missing outside the Unfold repository itself: the review webhook is registered on that one repository, so request-changes rework does not reach Ploeg for any other repository. The fix, one job over every routed repository, is a pull request in the owner\'s cluster repository |
| 7. Check it works | Unfold | partly: the page of a [project](../../apps/unfold/docs/browser-ui.md#projects) names its next step, and **Settings → Connections** shows what is broken and every board and repository with each check and its fix under **All checks**. It needs a Ploeg release with the connections read ([ploeg-hq #196](https://github.com/ploeg-hq/ploeg/pull/196), Ploeg ADR-0129); until then it says the release does not report them |

Every stage leaves Unfold. Stages 3 and 4 are the same fact written twice in two files.

## States

- **First time.** The checklist on Settings → Connections names every stage, but the steps that connect and register still live in Ploeg's how-to pages and the cluster's Helm values until Ploeg serves them.
- **Label names no target.** Ploeg refuses the task (`label_unregistered`) and comments on it. Unfold lists it under *Could not start*. This is what happened to Vikunja #2025.
- **Board without a rule.** Ploeg runs the task against the Team's fallback repository. Nothing warns.
- **Board unknown to Ploeg but listed in Unfold.** The hand-off assigns the Team user and nothing happens. Today the Dark Factory board is in this state.
- **Bot not shared, webhook missing.** Only a job log line or a `/readyz` count. The person who handed the task over sees nothing.
- **Repository on a second forge.** Ploeg can route and inspect a GitHub repository, but its workers push to one forge per release (`pkg/worker/target.go`: "forge is global today"). A GitHub target on the Forgejo installation would be accepted and then fail at push.

## The onboarding checklist

[ADR-0059](../adr/adr-0059-an-organisation-connects-its-forge-and-tracker-from-unfold-and-ploeg-learns-its-repositories-and-boards-at-runtime.md) turns this journey into one checklist on **Settings → Connections**, under **All checks**. A person does not follow it line by line: they make a [project](../adr/adr-0069-a-project-is-the-one-thing-a-person-makes-to-set-unfold-up.md), which goes through these stages and names the next one. It is designed in the OpenSpec change `self-serve-onboarding`. Slice S1 is built: the lines, their states and the refusals. Slices S4 and S5, connecting GitHub, registering repositories, connecting ClickUp and binding Lists, are built and turn on by themselves once Ploeg serves their routes. Preparing a repository from the screen (slice S7) is built and turns on from Ploeg 0.2.0-rc.113. Until Ploeg serves a step, its line says so and shows the configuration entry instead. Nothing on the checklist is green unless a live read says so.

| # | Stage | Green when | Built |
|---|---|---|---|
| 0 | Sign in | the checklist is shown | yes; an Admin of a Tenant with no source and no repository lands here, and `onboarding.started` is recorded once per Tenant |
| 1 | Installation | every install value Unfold can read is set: a Team, its spend cap, webhooks reaching Ploeg; red as well when Unfold cannot prove to Ploeg who you are, and when Ploeg refuses a step because the installation has not opted in | yes, with **Show the install values** |
| 2 | Connect GitHub, or Connect GitLab | Ploeg reports a GitHub forge that reaches a repository, or holds a GitLab connection made from the screen | yes (slice S4), turned on when Ploeg serves its connection routes (Ploeg ADR-0195): create or install the GitHub App through Ploeg, which keeps every key; on an installation on another forge it waits for Ploeg ADR-0192. **Connect GitLab** opens GitLab, where an Owner approves Unfold once; Ploeg then creates a service account in every top-level group they own, with its `gitlab_service_account` method, released in Ploeg 0.2.0-rc.131 (ploeg-hq/ploeg#464). A pasted Owner or service-account token still works. From that release GitLab also connects next to another forge |
| 3 | Register repositories | each repository is registered | yes (slice S4), turned on when Ploeg serves runtime registration (Ploeg ADR-0193): a dry run, then registration under an explicit lower-case key, stored in Unfold and granted to Own work. A GitLab project is refused with `capability_missing`, shown with its reason, when Ploeg cannot mint a Run's GitLab credential through its connection: before Ploeg 0.2.0-rc.131, or for a token without the `api` scope or Maintainer reach |
| 4 | Connect ClickUp | Ploeg reports a ClickUp connection as the Unfold member | built (slice S5) on **Settings → Connect ClickUp**: the member guide, the token or OAuth code relayed to Ploeg's connection flow once, no token kept in Unfold; refused with the reason until Ploeg serves Ploeg ADR-0195 |
| 5 | Pick Lists | each List is saved | yes, through **Connect a tracker**; for a connection Ploeg holds, the picker browses Ploeg's Scope read (Ploeg ADR-0196, from 0.2.0-rc.111) and takes the List's id on an older Ploeg or when the read fails |
| 6 | Budget | an Admin confirmed a Team whose spend cap is not null | yes (slice S6): each Team's cap in USD per period as Ploeg reports it, **Confirm** records who and when; a Team without a cap is refused for readiness work and onboarding bindings with `409 budget_missing`, hand-off from configured sources never is |
| 7 | Prepare | the readiness pull request is open | built (slice S7), on from Ploeg 0.2.0-rc.113, the first release with Ploeg ADR-0194: **Prepare this repository** only where Ploeg reports `prepareAvailable: true`, with the cap that bounds the Run; not available yet on an older Ploeg |
| 8 | Review and merge | the repository is ready | the readiness pull request's link until a person merges it, then Level 2 and the next Level 3 check (slice S7); before Ploeg ADR-0194, shown from the connections read |
| 9 | Add your Lists | the binding is `active` | built (slice S5): ready repositories only, dry run first, `awaiting_webhook` amber with **Check again**, `conflicts_with_static` shown as configured; refused with the reason until Ploeg serves Ploeg ADR-0186 |
| 10 | Connect Claude | the person connected their own Claude routine for a Team | yes, for Teams whose Runs start through the person's own routine (Ploeg ADR-0197 section 7): each person pastes the routine's fire URL and token once on the page of their own Claude account, under **Settings → Connections**; Ploeg keeps the token, Unfold none; not available before Ploeg 0.2.0-rc.128 |
| 10 | First task | a Work Item exists for it | built (slice S8): names the List, the member to assign and the repository, shows Ploeg's reason when it refused the task, and turns green once Ploeg took one in |
| 11 | First pull request | a Run opened it | built (slice S8): read from Ploeg, with the link; it stops the second clock |

How each line is read, and how a step Ploeg does not serve is refused, is in [Diagnose a connection](../../apps/unfold/docs/operations/task-connections.md#diagnose-a-connection).

## Who holds what

[ADR-0060](../adr/adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md) gives every tracker and forge one owner: Ploeg. It holds the credentials in its secret store, runs the OAuth, App manifest and pasted-token flows, receives the webhooks, takes in work, writes back, mints each Run's forge credential and handles CI and pull request events. Unfold holds no tracker or forge credential; its only outside credential is sign-in. A **Connect** button in Unfold calls Ploeg's connection API and relays what the vendor hands back, and Unfold shows a connection's Lists and tasks by reading them through Ploeg. People do not link their own tracker or forge accounts for work. Their GitLab link only shows Unfold which repositories they maintain, so they connect those without an administrator ([ADR-0071](../adr/adr-0071-whoever-maintains-a-repository-connects-it-to-a-project.md)).

| What | Owner, decided | Today |
|---|---|---|
| GitHub App key, webhook secret, installation tokens | Ploeg | Ploeg for its own work; Unfold also reads GitHub sources as an App from its own key ([github-app.ts](../../apps/unfold/src/task-providers/github-app.ts)) |
| ClickUp member token | Ploeg, relayed once from Unfold | Unfold keeps a sealed copy for connections saved on the screen ([application ADR-0064](../../apps/unfold/docs/adrs/0064-people-add-tracker-connections-from-the-screen-and-unfold-keeps-them-with-an-encrypted-service-account-token.md)) |
| Reading Lists and tasks for the Tasks page | Ploeg, through a Scope read Ploeg does not serve yet | Unfold's own tracker adapters ([task-providers](../../apps/unfold/src/task-providers/)) |
| Handing a task over | Ploeg, as an operator action | Unfold assigns the Team's tracker user with the source's token |
| People's own forge and tracker accounts | none: not offered | Unfold stores GitLab and ClickUp links ([link-providers](../../apps/unfold/src/link-providers/)) |

The "Today" column is legacy and goes in slice S10 of the OpenSpec change `self-serve-onboarding`, once the pinned Ploeg serves the reads. The deterministic demo answers from its fixtures and holds no credential.

## Why Vikunja #2025 cannot run today

The task asks for work in `ploeg-hq/ploeg`, which lives on GitHub. Three things are missing, in this order:

1. Ploeg workers that reach a second forge in the same release (a Ploeg change).
2. A GitHub App for Ploeg, installed on `ploeg-hq/ploeg`, its key in OpenBao, worker egress to GitHub, and a reachable webhook endpoint (cluster changes).
3. A `ploeg` target with `forge: github`, allowed on the Unfold board (a cluster change).

Relabelling the task to `repo/unfold` would route it to the wrong repository. Until the three exist, such work runs from a linked Claude Code session.

## Directions

Proposed, for the owner to decide. They build on the tracker-port RFC in the cluster repository (accepted in part on 2026-10-17), which keeps boards, repositories and identities as cluster configuration and has Unfold read them through Ploeg.

1. **A wiring check before anything else.** *Built: Ploeg's connections read and the Connections page.* A *Connections* view in Unfold, fed by Ploeg, that lists every board and repository with each check green or red: board resolved, tracker webhook present, Team users shared, bot shared, bot can push, `AGENTS.md` present, review webhook present. It reads only. It turns every silent failure above into a visible line with its fix.
2. **Review webhooks for every target.** *In review: cluster repository PR #826.* The job that wires tracker webhooks also registers the forge review webhook on every repository in `targets`, replacing the one-repository job.
3. **One entry per connection.** One declaration per repository and board pair that renders both Ploeg's and Unfold's configuration, so stage 3 and 4 become one edit and cannot drift.
4. **Workers on more than one forge.** The worker takes the forge URL from the target instead of from the release, so one installation serves Forgejo and GitHub. This unblocks Ploeg working on its own repository.
5. **Connect from Unfold.** A form in Unfold that writes the declaration from direction 3 as a pull request on the cluster repository, which the operator merges. It respects "configuration stays in the cluster repository" and gives the journey a start inside the product.

## What an installation asks for today

A second installation, a staging cluster of Unfold, was set up on 2026-10-28 and 2026-10-29. Every credential it needed came from outside the product:

| Credential | How it got there | What a person did |
|---|---|---|
| Forgejo tokens for the builder and reviewer bots | a person creates each token in Forgejo's settings and types it into OpenBao with `just secret-set` | two tokens, two commands; ploegd does not start without them, even with its executor off |
| Vikunja bot token | a copy of the staging cluster bot's token, pushed by a staging job, because Vikunja 2.6 creates bot tokens only in its web UI | none, but the copy can write every board that bot is on |
| Vikunja board share and webhook | a staging CronJob shares the board with the bot and registers the webhook with a secret it generates | none |
| Model provider keys | a person creates each key on the provider's site and types it into OpenBao | two keys, two commands |
| Public hostname and login | an OpenTofu apply, from a plan a person reviews | one workflow run and a digest |

None of these steps happens in Unfold, and none is visible in it until something fails. The owner's verdict on 2026-10-29 was that this is not how connecting should feel.

## Direction 6: connect credentials from Unfold

Proposed. It extends direction 5 from configuration to credentials. Under **Settings → Connections** an operator connects each outside system once, the way a hosted product connects to GitHub or Linear:

1. **Connect Forgejo.** Unfold sends the operator to Forgejo's OAuth consent as themselves, lists the repositories they may administer, and for each chosen repository adds the builder and reviewer bots with the least permission and registers the review webhook. The bots' own tokens are minted by Unfold through Forgejo's API with that consent, never pasted.
2. **Connect a board.** The operator picks a Vikunja board from the boards they can see; Unfold shares it with the Team's bot and registers the tracker webhook with a secret it generates, replacing the staging cluster CronJob.
3. **Add a model key.** One field per provider; Unfold tests the key with a free call before it saves it, shows the provider's spend cap if the provider reports one, and never shows the key again.
4. **See every connection.** The checks from direction 1 stay the single view, each line green or red with the button that fixes it.

Superseded: [ADR-0059](../adr/adr-0059-an-organisation-connects-its-forge-and-tracker-from-unfold-and-ploeg-learns-its-repositories-and-boards-at-runtime.md) put connection secrets in Ploeg's own store, and [ADR-0060](../adr/adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md) gives Ploeg every tracker and forge connection; Unfold holds none, not even while it writes one. The proposal as first written follows. Where the credentials live is the decision this direction needs: ADR-0055 in the staging cluster keeps OpenBao as the only original of every secret. The proposal is that Unfold writes each credential to OpenBao under its installation's path through a role that may write there and nowhere else, and ploegd and the workers keep reading them through External Secrets. Unfold holds a credential only while it writes it.

Not in scope: the OpenTofu apply that gives an installation its hostname. That is the operator setting up the installation, done once, and stays in the cluster repository.

## Open questions

Each is the owner's to decide.

1. ~~Which directions to take, and in what order.~~ The owner agreed on 2026-10-19 to take all five in the order 1, 2, 4, 3, 5: visibility first, then the bug, then the blocker for Ploeg's own work, then the bigger reshaping.
2. Should Ploeg's own repository be worked on by the staging cluster installation at all, or stay with linked sessions?
3. Where the single declaration of direction 3 lives: in the cluster repository next to the Helm values, or in Ploeg's Team manifest (Ploeg ADR-0110, proposed).
4. Whether a board that Unfold lists but Ploeg does not route should be hidden in Unfold, or shown with "not connected".
5. ~~Direction 6: whether Unfold writes credentials to OpenBao through a scoped role, or keeps them in its own encrypted store and hands them to ploegd another way.~~ Neither: Ploeg receives and stores every tracker and forge credential itself ([ADR-0060](../adr/adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md), 2026-11-18).
6. Direction 6: whether Vikunja's missing bot-token API is worked around by connecting as the operator and minting a token for the bot user, or fixed upstream in Vikunja.
