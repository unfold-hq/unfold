---
type: explanation
audience: [contributor, agent]
owner: unfold
last_verified: 2026-11-19
verified_by: "Board section read against the Ploeg routing for the board and apps/unfold/docs/operations/working-from-clickup.md. Flow and branch rules updated on 2026-11-16 for the move to GitHub against .github/workflows/on_pull_request.yml and docs/operations/ci.md. Rest read against AGENTS.md, apps/*/AGENTS.md, scripts/verify.mjs, scripts/stage-explicit-paths.py, apps/.releaserc.cjs, the last 50 closed pull requests on Forgejo and Ploeg's writer and reviewer prompts in pkg/taskprompt/prompt.go of the pinned Ploeg release. Step 8 gained the fast pull request and full merge queue split on 2026-11-19 against .github/workflows/on_pull_request.yml. Step 8 and the branch rules gained the merge queue on 2026-11-19 against .github/workflows/on_pull_request.yml and scripts/release_train_pin.py, and were checked again that day against the applied ruleset (gh api repos/unfold-hq/unfold/rulesets/27403078). The main sentence was checked that day against gh api repos/unfold-hq/unfold/rulesets/27403074. On 2026-11-19 pull requests #142, #143, #144, #146, #147, #148, #149 and #139 merged through the queue, and the queue removed #145 on a merge conflict with a pull request ahead of it, leaving development untouched (gh pr view <n> --json mergedAt, gh api repos/unfold-hq/unfold/issues/145/timeline)."
---

# How work on Unfold is done

This page is about changing Unfold itself. Preparing *your* repository for agents is [Prepare a repository](../how-to/prepare-a-repository.md).

Three kinds of contributor change this repository: the owner, interactive agent sessions (Claude Code, Codex, opencode) working next to the owner, and Ploeg's own Teams, which run Unfold's Work Items like any customer's. All three follow the same flow and the same gates.

## The flow

1. **A ticket.** Work starts as a task on the owner's board in ClickUp, or as an issue on the repository, and moves across [the board](#the-board). A ticket is ready when it states the problem with evidence, acceptance conditions someone can verify, and the gate commands that prove it. The ticket links to the pull request; the repository, its commits and its pull requests never name a ticket id or URL. Older commits and records cite tickets of an earlier board as `VIK-<id>`.
2. **A design, when the change is not trivial.** A decision that outlives the change is an ADR ([System decisions](../adr/index.md), or the application's own ledger). A change with requirements is an OpenSpec change under `openspec/changes/`, whose `adr` artifact becomes the ADR. A question still open is an RFC in `docs/design/`. A trivial fix needs none of these.
3. **A branch in its own worktree.** Branch from `development`, named `<type>/<short-slug>` (`fix/now-newest-first`). Ploeg names its own branches after the task; that naming is configured in Ploeg, outside this repository. Several sessions share one checkout, so each session works in its own worktree: [Set up a worktree](set-up-a-worktree.md).
4. **Small commits.** Conventional commits (`fix(unfold): …`). A commit under `apps/site` is scoped `site` and never releases Unfold; a commit that moves the Ploeg release is a `fix(ploeg)` and does not either. A change in Unfold that comes with it is a commit of its own, scoped `unfold`. Stage only the paths you wrote: [`scripts/stage-explicit-paths.py`](../../scripts/stage-explicit-paths.py) refuses `git add -A`, `git add .` and `git commit -a` in Claude Code, Codex, OpenHands and opencode, and the same rule binds every other tool. `apps/ploeg` is the unpacked contract bundle of the pinned Ploeg release, not a checkout; Ploeg work happens in a clone of `ploeg-hq/ploeg`.
5. **The gates.** `mise run verify` from the repository root before every push, `mise run docs-check` after a docs or `AGENTS.md` change. CI runs the same gates.
6. **A pull request** into `development`: [Open a pull request](open-a-pull-request.md). One whole change per pull request ([ADR-0010](../adr/adr-0010-pull-requests-are-small-whole-and-explained.md) sets the size limits Unfold applies to agent work; its checks are not built yet, so here they are guidance).
7. **Review** against the [review guide](review.md). Tools decide format, types, tests and policy; review covers intent, risk and what no test sees.
8. **Merge** with **Merge when ready**, which adds the pull request to the [merge queue](https://github.com/unfold-hq/unfold/queue/development) of [ADR-0061](../adr/adr-0061-development-merges-through-a-merge-queue-with-no-bypass.md): the pull request itself runs only the fast checks, and the queue runs the full suite and `gate` on the pull request combined with the current `development` and every pull request ahead of it, and merges it when that passes ([the pull request gate](../operations/ci.md#the-pull-request-gate)). Add the `full-ci` label to get the full suite on the pull request before queueing it. The queue removes a pull request whose full run fails, and the ruleset refuses any merge that skips the queue, an administrator's included ([branch rules](#branch-rules)). The hourly release train, not the merge, ships the change, and it releases only a head its own checks passed ([the release train](../operations/ci.md#the-release-train)).
9. **Release.** Every push to `development` that touches an application cuts a release candidate ([CI and releases](../operations/ci.md)).

## The board

The board is the Board view of each List in the owner's ClickUp Space for Unfold. Every List has the same six columns, and a task moves left to right:

| Column | A task is here when | Who moves it in |
| --- | --- | --- |
| **Backlog** | it is written down, not yet ready | anyone |
| **Ready** | it meets the ready rule in [the flow](#the-flow), step 1 | the owner, after refining it |
| **In progress** | someone, a person or a Team, works on it | Ploeg when a Shift opens; a person moves their own |
| **In review** | its pull request waits for review | Ploeg when the pull request opens; a person moves their own |
| **Needs you** | the agents stopped and wait for a person | Ploeg, with its question or reason as a comment on the task |
| **Done** | its pull request merged | Ploeg when the Work Item finishes; a person moves their own |

Work is pulled, not pushed. Take the top task of **Ready**, never one from Backlog: a Team gets nothing but the task's title and description, so a task that is not ready wastes a Run. Keep **In review** to three tasks at most. Review time is the scarce resource, so a full In review column means review first and start nothing new.

To give a task to agents, assign the ClickUp member **Unfold**, the user Unfold hands tasks off as, or choose **Hand to** on Unfold's Now page, which does the same. Ploeg's Team silver picks it up, works on a branch named after the task, and moves the card. Unassigning **Unfold** before a worker starts takes it back. Only that member starts work: assigning yourself or a colleague starts nothing. [Working with Unfold from ClickUp](../../apps/unfold/docs/operations/working-from-clickup.md) covers following, reviewing and stopping the work.

Follow [How the backlog is structured](backlog-structure.md) for classification. Use ClickUp priority for order. **Ready** is the column for independently actionable work. An unresolved prerequisite, a stale premise or an open design decision sends the task back to **Backlog**.

Reserve `agent-ready` for a Ready task that fits a day, has at most medium effort and uncertainty, and names its approach, runnable checks, protected areas and stop conditions. Keep sensitive changes and cross-repository decisions with a person. Remove the qualification when a prerequisite opens or the task leaves Ready. For connections that still depend on labels, mirror the column with `ready` and clear it on exit. Verify the deployed reader supports the native column before retiring that mirror.

When the agents need a person, Ploeg moves the card to **Needs you** and comments the question or reason; Unfold's Now page lists it under **Needs you** too. A premise question is answered by editing the description. Then unassign **Unfold** and assign it again: a new assignment starts the task over.

Check the target repository and Team before handoff. An active List binding or the board's routing rule determines the destination. On a multi-repository board that rule may use a default or an allowed `repo/<key>` label. A descriptive `repo:…` tag does not select a target. Stop on a mismatch. The Ploeg Space uses **To Do** and **Complete** for human work in `ploeg-hq/ploeg`. It has no agent pickup queue.

## Branch rules

On GitHub, the ruleset "Protect development" lets a pull request merge only through the merge queue, and only when [the pull request gate](../operations/ci.md#the-pull-request-gate) passed, with no required approvals ([ADR-0061](../adr/adr-0061-development-merges-through-a-merge-queue-with-no-bypass.md), amending [ADR-0055](../adr/adr-0055-github-unfold-hq-is-the-project-home.md)). It requires one check, `gate`, which waits for every pull request job except the advisory `agent-trace` and `warnings`. Releases push only a tag, so no CI job pushes to `development`. A direct push does not run through the checks, so nobody pushes there. `main`, which receives only promotion pull requests, has its own ruleset, "Protect main", which requires `gate` without a merge queue and keeps the administrator bypass. Before the move, a rule that required the gate, without a queue, held on Forgejo from 2026-10-11.

Since 2026-11-19 ([ADR-0061](../adr/adr-0061-development-merges-through-a-merge-queue-with-no-bypass.md)), `development` merges only through the [merge queue](https://github.com/unfold-hq/unfold/queue/development), which runs `gate` again on the `merge_group` event against the pull request combined with the current `development`, so two pull requests that pass alone cannot break the trunk together. The ruleset grants no bypass, administrators included, so the owner merges through the queue like everyone else, and the plain merge of ADR-0055 no longer reaches `development`. The workflow side is in place: [on_pull_request.yml](../../.github/workflows/on_pull_request.yml) runs on `merge_group`, and the Ploeg pin joins the queue ([the Ploeg pin pull request](../operations/ci.md#the-ploeg-pin-pull-request)).

## Where things are written down

Each kind of knowledge has one home; [Agent instructions](agent-instructions.md) lists them and what each agent reads.
