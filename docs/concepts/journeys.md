---
type: explanation
audience: [owner, contributor, operator, agent]
owner: unfold
last_verified: 2026-09-29
verified_by: "source read of apps/ploeg (pkg/httpapi, pkg/shiftengine, pkg/store, cmd/ploegd), apps/unfold/src and .forgejo/workflows at 050fa3b; cluster repository main at 432fc0d4; read-only kubectl in namespace ploeg on 2026-09-29. On 2026-09-30 the Unfold navigation and Cancel Work Item were re-read in apps/unfold/public/shell.js, public/ploeg.js, public/views/work.js, src/http.ts and src/ploeg.ts at 68c90cf on feat/unfold-redesign"
---

# Journeys

Five end-to-end paths through Unfold, each from the point of view of the person who starts it. These are the technical paths a Work Item takes; who uses Unfold and the journeys they need are on [Users and their journeys](users-and-journeys.md). [Inside a Run](inside-a-run.md) zooms into the Run box that appears in several of them. The [glossary](../reference/glossary.md) defines Work Item, Shift, Round, Role, Run, Team and Lease.

| Journey | Starts with | Ends with |
| --- | --- | --- |
| [A. Ticket to merged pull request](#a-ticket-to-merged-pull-request) | You assign a Vikunja ticket to a Team | You merge the pull request |
| [B. Merge to production](#b-merge-to-production) | A commit lands on Unfold's `development` | Flux runs the new release |
| [C. Starting work from Unfold](#c-starting-work-from-unfold) | You press Start in Unfold | The session completes or is cancelled |
| [D. Stopping work](#d-stopping-work) | You change your mind | Runs stop and credentials die |
| [E. When infrastructure fails](#e-when-infrastructure-fails) | A pod never starts or dies | A retry, or `needs_human` |

## A. Ticket to merged pull request

You assign a ticket on a routed Vikunja board to a Team user such as `bronze`. The Team's plan in production is a builder Round, then a reviewer Round, with fix Rounds when the reviewer asks for changes.

```mermaid
sequenceDiagram
    actor You
    participant V as Vikunja
    participant P as ploegd
    participant R as Runs (worker pods)
    participant F as Forgejo
    You->>V: assign ticket to bronze
    V->>P: POST /webhooks/tracker/vikunja
    P->>P: store Work Item (queued), open Shift, Round 1: builder Run pending
    R->>P: builder claims, works, pushes
    R->>F: open pull request
    R->>P: outcome pr_opened
    P->>P: Round 2: reviewer Run pending
    R->>P: reviewer outcome: verdict + findings
    P->>F: comment findings on the pull request
    alt verdict request_changes (within maxFixRounds)
        P->>P: fix Round: builder again, then reviewer
    end
    P->>P: close Shift, Work Item awaiting_review
    P->>V: comment with the pull request link
    You->>F: review
    alt your review has comments and does not approve (forgeFollowUps on)
        F->>P: review webhook
        P->>P: queue the same Work Item, new Shift on the same branch
    end
    You->>F: merge
    F->>P: pull request merged webhook
    P->>P: Work Item done
    P->>V: comment and done status
```

1. **Intake.** Vikunja calls `POST /webhooks/tracker/vikunja`. ploegd checks the signature, reads the ticket, picks the Team from the assignee and the repository from the board, and stores a queued Work Item. It opens the Shift at once ([`server.go`](../../apps/ploeg/pkg/httpapi/server.go), [`shiftengine/engine.go`](../../apps/ploeg/pkg/shiftengine/engine.go)). If that fails, the sweep, which runs every 15 seconds, repairs it.
2. **Builder Run.** KEDA starts a pod for the pending Run, which claims it, clones, runs the harness and pushes. The harness opens the pull request. The worker confirms it on the forge and reports `pr_opened` ([Inside a Run](inside-a-run.md)).
3. **Reviewer Run.** The next Round's reviewer checks out the branch with a read-only token and returns a verdict and findings. ploegd posts one comment per reviewer on the pull request ([`publish.go`](../../apps/ploeg/pkg/shiftengine/publish.go)). A `request_changes` verdict opens a fix Round, up to the Team's `maxFixRounds` (bronze 2, silver 1) and within the Shift's budget ([ADR-0017](../../apps/ploeg/docs/adrs/0017-the-review-loop-is-verdict-driven-and-capped.md)).
4. **Ready for you.** When the plan is done, ploegd closes the Shift. A Work Item whose writer opened or updated a pull request becomes `awaiting_review`; otherwise it becomes `needs_human`. ploegd comments on the ticket.
5. **Your review.** You review on Forgejo. If you submit a review with comments, with any end but approving, and the Team sets `forgeFollowUps.reworkOnChangesRequested` (bronze and silver do in production), ploegd stores the review, queues the same Work Item and opens a new Shift on the same branch. The ticket moves to its started status and back to its review status after it. What you wrote reaches the next builder as evidence ([`forge_followup.go`](../../apps/ploeg/pkg/httpapi/forge_followup.go)). A failed check can queue a repair Follow-Up the same way, but Forgejo does not deliver check events to Ploeg yet, so that path is configured and unproven.
6. **Merge.** Ploeg never merges. When Forgejo reports the merge, the Work Item moves to `done` and the ticket gets a comment and the done status. A pull request closed without merging moves it to `needs_human`. A reconcile loop also asks Forgejo every 10 minutes in case a webhook was missed ([`review.go`](../../apps/ploeg/pkg/shiftengine/review.go)).

[Assign work to an agent](../how-to/assign-work-to-an-agent.md) and [Review an agent pull request](../how-to/review-an-agent-pr.md) are the practical guides.

## B. Merge to production

A change to Unfold itself becomes a signed release in CI. It reaches the cluster only when a commit in the operator's cluster repository pins it. Unfold never changes production itself. Since [ADR-0019](../adr/adr-0019-unfold-pins-ploeg-from-its-own-repository-and-releases-only-its-application.md) an Unfold release carries only the Unfold application; Ploeg releases from [github.com/ploeg-hq/ploeg](https://github.com/ploeg-hq/ploeg) and reaches the cluster through its own pin.

```mermaid
sequenceDiagram
    actor Dev as You or an agent
    participant GH as GitHub (unfold-hq/unfold)
    participant CI as GitHub Actions
    participant R as GHCR and Open VSX
    participant HC as cluster repository
    participant Flux
    Dev->>GH: merge to development
    GH->>CI: on_source_change.yml
    CI->>CI: verify
    GH->>CI: on_release_train.yml, hourly
    CI->>CI: verify the development head, release policy
    CI->>GH: semantic-release: tag unfold-v0.x.y-rc.N, draft release
    CI->>CI: dispatch on_release_published.yml at the tag
    CI->>R: build images, CVE gate (grype + VEX), keyless cosign, chart, extension
    CI->>GH: verify every artifact, attach evidence, publish the release
    Dev->>HC: pin chart tag+digest and image digest (Renovate PR or by hand)
    HC->>Flux: main changes
    Flux->>Flux: OCIRepository + HelmRelease upgrade in namespace ploeg
```

1. **Validate.** A push to `development` runs [`on_source_change.yml`](../../.github/workflows/on_source_change.yml): Unfold's gates, the contract tests and managed qualification against the pinned Ploeg release, the check that the pin is a published Ploeg release, and the release policy.
2. **Version.** When `UNFOLD_RELEASES_ENABLED` is `true`, the hourly [release train](../operations/ci.md#the-release-train) runs the same checks on the development head and, if `development` has not moved since, semantic-release reads the commits under `apps/`, tags `unfold-v0.x.y-rc.N` and files a draft GitHub release. `fix:` and `feat:` commits cut a release; `docs:` and `chore:` do not. Only zero-major release candidates are allowed ([ADR-0028](../../apps/ploeg/docs/adrs/0028-automatic-releases-stay-zero-major-candidates.md)).
3. **Build, gate, sign.** The release job dispatches [`on_release_published.yml`](../../.github/workflows/on_release_published.yml) at the tag. Each image is built once, straight into `ghcr.io/unfold-hq`, held to its application's CVE budget with grype and OpenVEX statements, then signed keyless and attested with cosign. Unfold's Helm chart is published to `oci://ghcr.io/unfold-hq/charts/unfold` and the extension to Open VSX.
4. **Distribute.** [`publish_release.py`](../../scripts/publish_release.py) verifies every artifact anonymously, attaches the evidence to the draft GitHub release and then publishes it without marking it latest ([Source and artifacts](../operations/artifacts.md)).
5. **Pin.** Production state lives in the operator's cluster repository. Ploeg runs inside the Unfold release: the Unfold chart is pinned by tag and digest in its OCIRepository, and its HelmRelease takes `ploegd` from Ploeg's own `ghcr.io/ploeg-hq` images through Harbor. Renovate opens one pull request per Unfold release in the cluster repository, which merges it when its checks pass. The pins from `0.4.0-rc.2` to `0.4.0-rc.11` were committed by hand, and releases up to `0.4.0-rc.35` also carried Ploeg.
6. **Apply.** Flux reconciles the change and Helm upgrades the release. On 2026-09-29 the cluster ran `0.4.0-rc.11`.

[CI and releases](../operations/ci.md) covers the workflows and gates in detail.

## C. Starting work from Unfold

Unfold is the front end. [ADR-0002](../adr/adr-0002-ploeg-is-the-only-engine.md) decides that Ploeg executes every Run and that Unfold without Ploeg runs only its deterministic demo, which makes no model calls. That decision is accepted but not implemented yet. Today Unfold's shared execution works like this:

```mermaid
sequenceDiagram
    actor You
    participant VS as Unfold server
    participant P as ploegd
    participant LL as LiteLLM
    You->>VS: new session: repository, Team, objective, budget
    You->>VS: Start
    VS->>P: POST /api/v1/operator/executions (admit)
    P->>P: operator-owned Work Item, Shift, operator Run, Lease
    VS->>P: POST /operator/executions/{id}/credential
    P->>LL: mint key within the consumer's budget
    P-->>VS: key
    VS->>LL: Unfold's own engine runs the Team
    VS->>P: commands: heartbeat, report
    You->>VS: Cancel
    VS->>P: command cancel
    VS->>P: POST /operator/executions/{id}/block
```

* **Admission.** Unfold asks Ploeg to admit an Operator Execution with its operator token ([`execution-authority.ts`](../../apps/unfold/src/execution-authority.ts)). Ploeg records a Work Item marked operator-owned, a Shift, an `operator` Run and a Lease, so its budget and audit cover the session. In production Unfold executes for the `unfold` Team, the `unfold` consumer's budget ceiling is US$0.25, and the `unfold`/`operator` key policy allows `deepseek-chat` for 10 minutes.
* **Execution.** The Team then runs inside the Unfold application, not in a Ploeg worker. Moving it to `ploeg-worker` is the [proposed front-end migration](../../apps/unfold/docs/ploeg-front-end.md).
* **No fallback.** A session Ploeg was asked to manage never runs standalone. If Ploeg is unreachable, Unfold interrupts it and tries to block the key ([`engine.ts`](../../apps/unfold/src/engine.ts)). A live Unfold without Ploeg execution refuses to start; the standalone broker code stays, unreachable from start-up, until ADR-0002 lands.
* **Watching tracker work.** Unfold opens on **Now**, which lists what waits on you across your Teams. **Work**, **Proposed**, **Runs**, **Activity** and **Insights** read Teams, Work Items, Runs and events through the operator API ([`ploeg.ts`](../../apps/unfold/src/ploeg.ts)). On a Work Item's page, operators and administrators have **Cancel this work**. After a confirmation it calls journey D's operator cancel through Unfold's `POST /api/ploeg/work-items/{id}/cancel` and shows what Ploeg reports it stopped. The demo cancels nothing and says so ([HTTP contract](../../apps/unfold/docs/contracts/api.md#cancel)).

The [managed execution guide](../workflows/managed-execution.md) sets this up, and the [local demo](../workflows/local-demo.md) runs it without spending anything.

## D. Stopping work

There are three ways to take work back. All three go through one store function that closes the live Shift, cancels pending Runs, finishes running Runs, releases Leases and marks the Work Item `withdrawn`. ploegd then blocks the stopped Runs' model keys and revokes their push tokens ([`withdraw.go`](../../apps/ploeg/pkg/httpapi/withdraw.go), [`store/withdraw.go`](../../apps/ploeg/pkg/store/withdraw.go)).

```mermaid
sequenceDiagram
    actor You
    participant V as Vikunja
    participant VL as Unfold
    participant P as ploegd
    participant W as ploeg-worker
    alt unassign the Team
        You->>V: remove bronze from the ticket
        V->>P: webhook: unassigned
        P->>P: withdraw (withdrawn_unassigned)
    else close the ticket before any Run started
        You->>V: mark done
        V->>P: webhook: closed
        P->>P: withdraw (withdrawn_closed)
    else Cancel this work in Unfold, or the operator API directly
        You->>VL: Cancel this work
        VL->>P: POST /api/v1/operator/work-items/{id}/cancel
        P->>P: withdraw (withdrawn_by_operator)
        P->>V: comment: stopped, assign again to retry
    end
    P->>P: block model keys, revoke push tokens
    W->>P: renew
    P-->>W: 404, Lease gone
    W->>W: stop the harness, report
```

| Way | When it acts | Close reason |
| --- | --- | --- |
| Unassign the Team on the ticket | Any time, if the removed assignee is the Work Item's Team | `withdrawn_unassigned` |
| Close the ticket | While the Work Item is queued and no Run has started or been authorized to spend, or while it has stopped at needs you or ready for review with no Run running. A stopped item settles without a comment on the ticket, and an open pull request stays open. The sweep re-reads stopped tickets, so a missed close webhook settles too. Otherwise the close is ignored and the work finishes | `withdrawn_closed` |
| Operator cancel, from Unfold's **Cancel this work** or `POST /api/v1/operator/work-items/{id}/cancel` | Any time, within the consumer's Teams. Posts a comment on the ticket | `withdrawn_by_operator` |

An operator-owned Work Item (journey C) ignores all three. Cancel its execution instead. Assigning the ticket again starts a new attempt.

## E. When infrastructure fails

A pod the cluster kills says nothing about the work, so Ploeg counts it apart from agent failures ([ADR-0021](../../apps/ploeg/docs/adrs/0021-infra-failures-and-agent-failures-get-separate-retry-budgets.md)). The reasons `infra_node`, `infra_llm` and `lease_lost` are infrastructure. `agent_error`, `budget` and an unset reason are the agent's.

```mermaid
sequenceDiagram
    participant L as Launcher
    participant W as ploeg-worker
    participant P as ploegd
    participant S as Sweep (every 15 s)
    alt sandbox never becomes Ready (600 s)
        L->>L: delete claim
        L->>P: claim a pending Run, outcome failed (infra_node)
    else worker dies mid-Run
        W--xP: renewals stop
        S->>P: Lease or Run deadline expired: failed (lease_lost)
        S->>P: block key, revoke push token
    end
    P->>P: writer failed: count infra and agent attempts
    alt infra attempts < 10 and agent attempts < 3
        P->>P: reopen the Round: new pending Run
    else infra attempts reach 10
        P->>P: close Shift (writing_run_killed_repeatedly), needs_human
    else agent attempts reach 3
        P->>P: close Shift (writing_run_failed_repeatedly), needs_human
    end
```

* **Sandbox never starts.** The launcher gives up after `executor.sandbox.startTimeoutSeconds` and reports one Run of its Team and Role as `infra_node` ([`sandbox.go`](../../apps/ploeg/cmd/ploeg-worker/sandbox.go)). If that report fails, the sweep or the next launcher finds the Run.
* **Lease lost.** A worker that stops renewing loses its Lease. The sweep marks the Run `failed` with `lease_lost`, blocks its model key and revokes its push token, because a partitioned pod may still be alive ([`sweep.go`](../../apps/ploeg/cmd/ploegd/sweep.go)).
* **Retry.** For a failed writer, the Shift engine reopens the Round with a new pending Run until the infrastructure budget (10, `store.MaxInfraFailures`) or the agent budget (3, `store.MaxRunAttempts`) runs out. Then it closes the Shift and the Work Item becomes `needs_human`, with a message that says whether to look at the cluster or at the ticket ([`failedwriter.go`](../../apps/ploeg/pkg/shiftengine/failedwriter.go)). A failed reviewer does not stall the Shift; its findings are missing from that Round.

The `infra_node` path from the launcher was added in `0.4.0-rc.10`. On 2026-09-29 production had failed bronze launchers under Kata, but this page has not traced one through to a reopened Round. [Recover a stuck Lease or Run](../../apps/ploeg/docs/how-to/recover-a-stuck-lease-or-run.md) is the runbook.

Related: [How work flows](how-work-flows.md), [Inside a Run](inside-a-run.md), [Architecture](architecture.md).
