---
type: explanation
audience: [owner, integrator, contributor, agent]
owner: unfold
last_verified: 2026-12-25
verified_by: "source read of apps/ploeg on development, 2026-09-23; go test ./... in apps/ploeg. On 2026-12-25 the forge events were re-read against Ploeg pkg/httpapi/forge_followup.go, pkg/work/followup.go and pkg/provider/{github,gitlab,forgejo}"
---

# How work flows

A **Work Item** is a unit of work: something you have decided to do, or a problem described well enough that a solution can be formulated or at least conceived. A Work Item becomes a pull request in four steps:

1. You assign a Work Item to an agent team. Today Work Items arrive from your tracker or from Unfold.
2. Ploeg turns the assignment into a **Shift**: one team's attempt at that Work Item.
3. Short-lived worker pods run the Shift's agents, each within a budget and with a credential that expires.
4. The Shift ends with a pull request for you to review and merge.

This page explains that loop and who holds authority at each step. The [glossary](../reference/glossary.md) defines each **bold** term.

## The loop

```mermaid
sequenceDiagram
    actor You
    participant Tracker as Tracker (Vikunja or ClickUp)
    participant Ploeg as Ploeg controller
    participant Worker as ploeg-worker pod
    participant LiteLLM as LiteLLM gateway
    participant Forge as Forge (Forgejo)
    You->>Tracker: assign Work Item
    Tracker->>Ploeg: webhook (signed)
    Ploeg->>Ploeg: store Work Item, open Shift and Round, create pending Runs
    Note over Worker: KEDA starts a pod when a Run is pending
    Worker->>Ploeg: claim a Run
    Ploeg-->>Worker: Run, branch, control token
    Worker->>Ploeg: request model key
    Ploeg->>LiteLLM: mint key with the Run's budget
    Worker->>LiteLLM: agent works through the model
    Worker->>Forge: push branch, open or update PR
    Worker->>Ploeg: block key, report outcome
    Ploeg->>Ploeg: next Round (reviewers) or close the Shift
    Ploeg->>Forge: post reviewer findings on the PR
    Ploeg->>Tracker: comment and set status
    You->>Forge: review and merge
    Forge->>Ploeg: webhook (pull request merged or closed)
    Ploeg->>Ploeg: Work Item done or needs_human
    Ploeg->>Tracker: comment and set status
```

## Step by step

1. **Intake.** When a tracker item is assigned, the tracker calls Ploeg's webhook ([`server.go`](../../apps/ploeg/pkg/httpapi/server.go)). Ploeg checks the signature, reads the ticket, picks the **Team** and target repository, and stores a **Work Item**. Ploeg ignores events other than assignment today.
2. **Plan.** Ploeg opens a **Shift** for the Work Item, with its own branch and budget pool ([`shiftengine/engine.go`](../../apps/ploeg/pkg/shiftengine/engine.go)). A Shift proceeds in **Rounds**. A Round contains either one writer or several read-only reviewers, never both. Each **Role** in a Round gets one pending **Run**. A team without a plan gets one Round with one writer.
3. **Scale.** KEDA, the Kubernetes autoscaler, counts pending Runs in PostgreSQL and starts one `ploeg-worker` pod for each. Your cluster size limits how many run at once.
4. **Claim.** The worker claims a Run and receives a signed control token for that Run only. A writer also gets a **Lease**, the exclusive right to push to the Shift's branch until it expires. The worker renews the Lease while it works. If the worker dies, the Lease lapses and the sweep recovers the Run.
5. **Budget.** The worker asks Ploeg for a model key. Ploeg alone holds the LiteLLM master key, and mints a key for this Run with a spending limit ([`llm_control.go`](../../apps/ploeg/pkg/httpapi/llm_control.go)). The worker refuses to start if it can see the master key, the forge admin token or the database URL.
6. **Work.** The worker clones the repository and runs a **harness**, the agent program that loops between the model and tools. OpenHands is the default; Claude Code, any executable, or an ACP agent are alternatives. The writer pushes the branch and opens or updates the pull request.
7. **Outcome.** The worker blocks the key, checks the forge for the pull request and reports an **Outcome**, such as `pr_opened`, `stuck` or `failed`. A harness that runs too long or goes silent is stopped and reported as failed with reason `timeout`. Later, ploegd settles the Run's real cost from LiteLLM's spend logs into the Shift's budget.
8. **Review Rounds.** Reviewer Runs read the branch and return a verdict and findings. Ploeg posts the findings as pull request comments. When a reviewer asks for changes, Ploeg opens a fix Round, up to the plan's limit. A failed writer retries its Round.
9. **Close.** When the plan is done, Ploeg closes the Shift and comments on the tracker item. If a writer opened or updated the pull request, the Work Item moves to `awaiting_review`: ready for you. A `stuck` outcome or an exhausted fix loop moves it to `needs_human`.
10. **Merge.** You review the pull request on the forge and merge it. Ploeg never merges.
11. **Settle.** When the forge reports the pull request merged, the Work Item moves from `awaiting_review` to `done`, and the tracker item gets a comment and, where the tracker supports it, the done status. A pull request closed without merging moves the Work Item to `needs_human` instead ([`shiftengine/review.go`](../../apps/ploeg/pkg/shiftengine/review.go)). Ploeg acts on the forge's webhook, and also asks the forge directly on a slower schedule in case a webhook was missed.

A sweep runs every 15 seconds. It expires dead Leases and Runs, blocks their keys, settles spend and repairs Shifts ([`cmd/ploegd/sweep.go`](../../apps/ploeg/cmd/ploegd/sweep.go)). A separate reconcile runs every 10 minutes by default (`PLOEG_REVIEW_RECONCILE_INTERVAL`) and reads the state of every `awaiting_review` pull request from the forge.

## Work that creates work

Not every unit of work is code. Deciding what to build, splitting a large Work Item into smaller ones, or turning a vague problem into one that is **Ready** is work too, and agents can do it under the same authority, budget and review as code ([Product R12](../domain/rules.md#r12)).

| Source of new work | State |
| --- | --- |
| You, through the tracker or Unfold | Implemented |
| A Run that splits a Work Item, makes it Ready or records work it discovered | Implemented, proposed in [Ploeg ADR-0031](../../apps/ploeg/docs/adrs/0031-runs-create-work-items-held-for-approval-within-limits.md). Created Work Items stay in Ploeg and wait for your approval |
| A failed check on a Ploeg pull request | Implemented, off by default. With `repairFailedChecks`, Ploeg queues a repair Follow-Up for the Team that owns the branch |
| A person's review requesting changes on a Ploeg pull request | Implemented, off by default. With `reworkOnChangesRequested`, the review goes back to the same Work Item: it creates no new Work Item |
| A merge conflict on a pull request that waits for review | Implemented, off by default. With `rebaseOnConflict`, Ploeg queues a Follow-Up that rebases the branch and resolves the conflict ([Ploeg ADR-0146](../../apps/ploeg/docs/adrs/0146-a-writing-run-rebases-onto-its-base-branch-and-passes-its-repositorys-fast-check-before-review.md)) |
| Other forge events, such as a review comment | Recorded only. On GitLab, the next writer on the pull request reads the comments of people who may push |

A Work Item created by work is a **Follow-Up**. It names its source. One that a Run creates names the source Work Item and Run, and states whether it is Ready. A Run returns the Work Items it wants in `createdWorkItems` on its outcome. A Role marked `planner` in a team's plan is told to do only that: split or clarify the Work Item instead of writing code.

Ploeg stores each created Work Item with the state **proposed**, where no agent can claim it. You approve it, which queues it, or reject it with a reason, through `POST /api/v1/operator/work-items/{id}/approve` or `/reject`. It is never written to the tracker. A team can set `createdWork.autoDispatch: true` to skip the approval step.

Work that is not Ready goes to the team's refinement team or planner Role, if one is configured. Otherwise it waits as proposed, even with `autoDispatch`.

Every team has limits on created work. Ploeg rejects each entry over a limit and records the reason in the audit log. Nothing is dropped without a record.

| Limit | Default |
| --- | --- |
| Work Items one Run may create (`maxCreatedPerRun`) | 5 |
| Depth below a Work Item from the tracker or Unfold (`maxDepth`) | 2 |
| Open created Work Items from one team's Runs (`maxOpen`) | 20 |
| Shift budget each created Work Item gets (`itemBudgetUsd`) | $2.00 |
| Budget all created Work Items under one original Work Item may share (`poolUsd`) | $10.00 |

Two questions are still open for the owner: whether created Work Items should also be written to the tracker, and whether a person must approve them before dispatch. Until they are answered, the defaults above are the cautious answer to both.

### Forge events that act

These switches are per Team, under `teams.<name>.forgeFollowUps` in the `PLOEG_CONFIG` file ([configuration reference](../../apps/ploeg/docs/reference/configuration.md)). A Team without them acts on no forge event, so deploying this changes nothing until you turn it on.

```yaml
teams:
  bronze:
    forgeFollowUps:
      repairFailedChecks: true
      maxRepairs: 2                  # per pull request; 0 or unset means 2
      reworkOnChangesRequested: true
      maxReworks: 3                  # per Work Item; 0 or unset means 3
      rebaseOnConflict: true
```

Ploeg only acts on a pull request branch that one of its Shifts worked, in the repository the Work Item targets ([`forge_followup.go`](../../apps/ploeg/pkg/httpapi/forge_followup.go), [`store/followup.go`](../../apps/ploeg/pkg/store/followup.go)).

* **Failed check.** When the source Work Item is `awaiting_review`, Ploeg creates a queued Follow-Up with origin `follow_up`. The Follow-Up names the source Work Item, the pull request and the branch. It carries the source's Work Target and Team, and its Shift pushes to the same branch, so the open pull request is updated. The failure text from the forge is quoted in the task as evidence. At most one repair Follow-Up per pull request is open at a time. After `maxRepairs` repairs, later failures are recorded with reason `capped` and nothing runs. A failure while the source is queued or has a live Shift is skipped, because that Shift is already working the branch.
* **A submitted review.** A review with comments, or one that requests changes, from someone who may push to the repository or a login in `reworkReviewers`, is stored against the Work Item. An approval and a review without new words send nothing back. What the person wrote reaches the next writer in its briefing, marked as evidence. If a Shift is still live, its plan continues and then runs a fix Round for the review, within the plan's `maxFixRounds` and budget. If the Work Item is `awaiting_review`, Ploeg queues it again and opens a new Shift on the same branch.

## Who holds authority

| Decision | Holder |
| --- | --- |
| What work exists and its priority | The tracker, through you |
| Whether a Run may execute, and with which budget | Ploeg |
| Who may push to the Shift's branch | The Lease holder |
| Which model a Run may use, and how much it may spend | Ploeg, through the key it minted |
| Whether the change is merged | You, on the forge |
| Whether a Work Item awaiting review is `done` | The forge's merge, which Ploeg observes |

Every agent run goes through Ploeg ([ADR-0002](../adr/adr-0002-ploeg-is-the-only-engine.md)).

## Where Unfold fits

Unfold is the front end. It is where you watch Shifts, steer work, read evidence and review results. Today Unfold can also execute an interactive Team itself. In that shared mode, Ploeg admits and budgets the session, but the agents run inside the Unfold application. ADR-0002 retires that path: Unfold will send work to Ploeg's workers instead. Until then, a session admitted by Ploeg never falls back to running without it.

## Limits today

* Your own tracker, forge, LiteLLM gateway and Kubernetes cluster are required. There is no hosted service.
* Ploeg records the pull request but does not merge or publish anything. Candidate delivery stores approvals without a publisher.
* An operator-owned Work Item ignores unassignment in the tracker. Cancel its execution instead.
* Runs cannot create Work Items yet; see below.
* Forge webhooks act on merged and closed pull requests. Failed checks, submitted reviews and merge conflicts act only for Teams that turned on `forgeFollowUps`. Other forge events start nothing. A comment outside a review starts an agent only when a line of it begins with `/ploeg` or it mentions the agent's account.
* A requested change that arrives after a live Shift's fix-round cap or budget has run out stays stored. The Work Item goes to `needs_human`, and a later assignment gives the review to the next Shift.
* Merge detection needs a Work Item whose target repository resolved. An item that ran on the worker's fallback repository stays `awaiting_review` after its merge.

Related: [Architecture](architecture.md), [Ploeg architecture](../../apps/ploeg/docs/architecture.md), [worker control contract](../../apps/ploeg/docs/contracts/worker-control.md).
