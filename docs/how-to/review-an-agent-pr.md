---
type: how-to
audience: [owner]
owner: unfold
last_verified: 2026-12-25
verified_by: "Read apps/ploeg pkg/worker/{task,worker}.go, pkg/shiftengine/{engine,reviewloop,publish,review}.go, pkg/store/{store,review}.go, pkg/httpapi/server.go, cmd/ploegd/{main,sweep}.go and apps/unfold/public/ploeg.js on 2026-09-23. On 2026-09-30 the Unfold sections were re-read against apps/unfold at 68c90cf on feat/unfold-redesign, after the screen rebuild (public/shell.js, core/route.js, core/counts.js, now.js, ploeg.js, views/now.js, views/work.js; src/ploeg.ts) Read apps/ploeg pkg/shiftengine/{usage,publish,engine}.go, pkg/store/{usage,llm_settlement}.go, pkg/provider/provider.go, cmd/ploegd/{main,sweep}.go and ops/helm/ploeg/values.yaml on 2026-09-29. On 2026-12-25 how a person hears about a pull request, how a review sends it back and how GitLab asks for a new review were walked on a GitLab CE 19.7 with a mailbox, Ploeg and Unfold"
---

# Review an agent's pull request

Use this when an agent's pull request waits for you. Result: you merge it, or you send it back, based on evidence rather than the agent's own summary.

Terms: a **Shift** is one Team's whole attempt at a Work Item. It runs in **Rounds**; each **Run** is one **Role** (for example `builder` or `reviewer`) working once. A *writer* Role pushes code; a *reader* Role only reviews. See the [Ploeg glossary](../../apps/ploeg/docs/domain/glossary.md) and the [product glossary](../domain/glossary.md#review).

## What "ready for review" means today

A pull request is ready for you when its Work Item is in the `awaiting_review` state: the Shift closed successfully and a writer opened or updated the pull request. The ticket also receives Ploeg's comment ending in "Please review and merge". Ploeg never marks a pull request as a draft ([publish.go](../../apps/ploeg/pkg/shiftengine/publish.go)).

The Shift's close reason tells you why it stopped ([reviewloop.go](../../apps/ploeg/pkg/shiftengine/reviewloop.go)):

| Close reason | Meaning |
| --- | --- |
| `review_approved` | An agent reviewer returned an explicit approval. This is not a human review. |
| `plan_exhausted` | Every planned Round ran and no fix loop was configured, or the last reviewer gave no verdict. |
| `review_failed` | No agent reviewed the pull request. A reviewer Run failed, was retried under the writer's attempt budgets, and failed every time ([failedreader.go](../../apps/ploeg/pkg/shiftengine/failedreader.go), [ADR-0043](../../apps/ploeg/docs/adrs/0043-a-failed-reading-run-is-retried-and-a-missing-review-closes-review-failed.md)). Review it yourself. |
| `request_for_changes_withdrawn` | A person asked for changes and then approved before an agent started on them, so no agent changed the code. The pull request waits for a merge again. |
| `fix_round_cap_reached` | The reviewer still requested changes when `maxFixRounds` ran out. |
| `budget_exhausted_before_fix_round` | The Shift pool could not pay for another fix round. |
| `budget exhausted: pool …, spent …, reserved …` | The Shift pool could not pay for the next planned Round. |
| `writing_run_failed_repeatedly`, `writing_run_killed_repeatedly` | The writer never finished ([failedwriter.go](../../apps/ploeg/pkg/shiftengine/failedwriter.go)). |
| `credential_leak` | A Run leaked one of its credentials. Ploeg never retries it and tries to close the pull request. Rotate the credential and read the pushed commits first ([credentialleak.go](../../apps/ploeg/pkg/shiftengine/credentialleak.go), [ADR-0105](../../apps/ploeg/docs/adrs/0105-a-credential-leak-parks-the-work-item-and-closes-its-pull-request.md)). |
| `shared_budget_spent` | A LiteLLM budget wider than the Run's own key is spent. Raise or reset it in LiteLLM, then restart the Work Item, or all of them at once with **Try all again** on Now ([budgetspent.go](../../apps/ploeg/pkg/shiftengine/budgetspent.go), [ADR-0111](../../apps/ploeg/docs/adrs/0111-a-spent-litellm-budget-wider-than-the-runs-key-parks-the-work-item.md)). |

A Shift that closes with `review_approved`, `plan_exhausted` or `review_failed` after a writer opened or updated the pull request settles the Work Item as `awaiting_review`. A `plan_exhausted` or `review_failed` close whose last review after that writer asked for changes settles as `needs_human` instead. `request_for_changes_withdrawn` always settles as `awaiting_review`. Every other close reason, and a `stuck` Run, settles it as `needs_human` ([engine.go](../../apps/ploeg/pkg/shiftengine/engine.go)). No agent merges. The ticket stays open until you merge or close the pull request; see [After you merge or close](#after-you-merge-or-close).

## Find what waits for you

Unfold opens on **Now**, which lists what waits on you across your Teams. **Ready for your review** comes first: the Work Items in `awaiting_review` whose CI passed, is still running (**CI running**) or was not reported, each with a **Pull request** button when Unfold found the link, and the agent reviewer's verdict when a recently finished Run reported one. **Needs you** and **Proposed** follow. A pull request that agents repaired or rebased is listed once, as its newest work, with the numbers of the earlier Work Items. A pull request whose CI did not pass on its head commit is not ready for review: it is listed under **Needs you** as **CI did not pass**, and its Work Item page leads with the checks that did not pass instead of the review. The count on **Now** in the sidebar and in the browser tab is the number of items in that list ([now.js](../../apps/unfold/public/now.js)). For one Team, open **Work** and choose the **Ready for review** lane; each row reads, for example, "PR #5 · Agent approved". Select a Work Item to open its page, `#work/<id>`. Under the title, **Problem and solution** gives the writing agent's own account of what was wrong and what its pull request changes. Read it first, then check it against the diff. For a Work Item in `awaiting_review`, the box **Ready for your review** follows, above the full history ([ploeg.js](../../apps/unfold/public/ploeg.js)). For the Shift that settled the Work Item it shows:

- **Open pull request #N**, a link to the pull request on the forge. Unfold takes it from the newest checkpoint, or else from the Runs' links. If Ploeg recorded neither, the box says so and you find the pull request by its branch.
- A receipt: the agent reviewer's verdict (never presented as a human review), the number of findings, the Rounds, the time the Shift took, the branch, and the spend against the Shift's budget. **Read the findings** jumps to the reviewer's Run.
- **See it working**, when your repository has a film job and Ploeg waits for it: a film of the change, the screen before and after, and each acceptance criterion with **Seen working**, **Not seen working** and what the browser found, or **Said by the agent, not shown**. The time next to a criterion starts the film there. **Send back and name them** writes down for the agents what did not work. Without a film it is called **How to check it** and gives the steps to see each criterion yourself, or it says why there is no film. The film uses made-up data, and it shows that something works on the screen, not that the code is right ([change-proof-service.ts](../../apps/unfold/src/review/change-proof-service.ts)). Ploeg's guide [Show a change before review](https://github.com/ploeg-hq/ploeg/blob/development/docs/how-to/show-a-change-before-review.md) says how a repository gets one.
- **Look here first**, what to look at before the rest of the change: a pull request that changes no file, removed tests, changes in a place the task does not mention, such as access, money, the database or the CI pipeline, what an agent did outside its task, a failing test that the agent changed instead of the code, and a change that is big or has no test. Each file opens at its own place in the pull request. The points come from the names of the changed files, the words of the task and the steps of the agent, not from reading the code, so "nothing stands out" is no approval ([look-first.ts](../../apps/unfold/src/review/look-first.ts)).
- **Words and amounts that change**, for a merge request on GitLab: every text, price, percentage and day that people will see differently, before and after, so you can check it without reading code. **In the task** means the task has the same one, or what a person asked for later has it. **The task says "…"** or **Not in the task, which names € 15,95.** is a difference to look at first, and **Send back and name them** writes it down for the agents. Put exact texts between quotes in the task, and write out amounts and dates, and there is more to compare. Unfold reads the merge request with your own GitLab account; the first time, **Link GitLab** links it and brings you back. How something is calculated has no words in it: the line below the list says how many such lines changed ([wording.ts](../../apps/unfold/src/review/wording.ts)).
- **Before you merge**, a checklist that only turns green on data Unfold has. CI is green only when the forge reported that it passed on the head commit; without a result it reads **No CI result**. Spend is green only when Ploeg settled it within the budget; an amount Ploeg did not report reads **Not reported**, never `US$ 0,00`. It also names **instruction files** a reviewer's findings mention: `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.agents/`, `.openhands/`, `.mcp.json` or `.cursorrules`. Ploeg has no structured flag for this. Unfold matches the findings text, so check those files in the diff yourself.
- **On the forge**, what merging, a review with comments and closing without merging will do. Its line for a review holds only when the Team sets `forgeFollowUps.reworkOnChangesRequested`; see [Send it back](#send-it-back).

Further down the page are the brief, the Round ladder with each Run's Role, outcome, verdict and findings, the Shift's spend, and the audit events.

Unfold does not merge. You merge or send the work back on the forge and in the tracker. To withdraw the Work Item instead, operators and administrators have **Cancel Work Item** at the top of the page; it leaves the pull request on the forge ([stop it](assign-work-to-an-agent.md#stop-it)).

## Hear about it

No forge mails anybody when an agent opens a pull request, because nobody is assigned to it. Choose one of these:

- **Unfold tells you when it is ready.** In **Settings › Notifications**, tick **A pull request is ready for review**. The notice comes after the agent's own review, so there is something to decide ([get notified on your phone](follow-handed-off-work.md#get-notified-on-your-phone)).
- **GitLab tells you when it is opened.** On the project's page in GitLab, open the bell, choose **Custom** and tick **Merge request is created**. This mail comes before the agent's own review, so CI and that review may still say no.

Once you comment on a merge request, GitLab counts you as a participant and mails you every comment and push on it, also those between two agents. The mail that asks something of you is **Ploeg requested a new review**: the correction you asked for is finished ([Send it back](#send-it-back)).

## Check the evidence

1. **Branch.** To confirm the pull request came from Ploeg, check that its head branch is {{ tracker.branch }} ([branch.go](../../apps/ploeg/pkg/work/branch.go)). The base must be the branch routed for the project. The prompt also asks the writer to end each commit with a tracker reference ({{ tracker.reference }}) and an `Agent-Trace-Id: <alias>` trailer, and to put the reference in the pull request body ([prompt.go](../../apps/ploeg/pkg/taskprompt/prompt.go)). Those are instructions, not enforced checks, so a missing trailer is a signal to look closer.
2. **Run outcomes.** On the Work Item's page in Unfold, the Round ladder and the Runs list show each Run's Role, Round, state, outcome and verdict. Ploeg sets `pr_opened` only when it finds a *new* open pull request on the branch after the Run, not because the agent said so ([worker.go](../../apps/ploeg/pkg/worker/worker.go), [resolveOutcome](../../apps/ploeg/pkg/worker/worker.go)). A `stuck` Run carries its stuck reason.
3. **Reviewer verdicts and findings.** Ploeg posts each reader's findings on the pull request as a comment headed `### <role> — round <n>` ([publish.go](../../apps/ploeg/pkg/shiftengine/publish.go)). The verdict is `approve` or `request_changes`; a reader that is unsure leaves it empty ([prompt.go](../../apps/ploeg/pkg/taskprompt/prompt.go)). Among agents, only a reader's `request_changes` reopens the writer; a person's review can too, see [Send it back](#send-it-back) ([reviewloop.go](../../apps/ploeg/pkg/shiftengine/reviewloop.go)). Readers in a Round before the pull request exists leave no comment; their findings reach the writer in its prompt and stay in the Run record.
4. **Spend.** Compare each Run's observed model cost with its authorized spend. Under managed auth, ploegd settles each finished Run from LiteLLM's spend logs once its key has been blocked for `PLOEG_LLM_SETTLE_AFTER` (default 15 minutes), and adds it to the Shift's recorded spend. Until then the amount counts as held and the observed cost is provisional ([managed workers](../../apps/ploeg/docs/ops/managed-workers.md#reconcile-uncertainty)). Settlement also fills the Run's input and output tokens from the same spend-log entries. If the Shift stopped for lack of budget, the pull request has a `### Budget exhausted` comment, and the ticket comment has a **Budget exhausted** line. Both give the spent, held (printed as "reserved") and pool amounts.
5. **CI.** Check the pipeline status on the forge yourself. The prompt tells the writer to run the repository's gates in Docker before opening the pull request, but nothing verifies it did. If the Team sets `forgeFollowUps.repairFailedChecks`, a failed check on this branch queues a repair Follow-Up that pushes to the same pull request, up to `maxRepairs` times ([how work flows](../concepts/how-work-flows.md#forge-events-that-act)). Wait for that repair before you review. Without the switch, Ploeg only records the failure in the audit log ([forge_followup.go](../../apps/ploeg/pkg/httpapi/forge_followup.go), [forgejo.go](../../apps/ploeg/pkg/provider/forgejo/forgejo.go)).
6. **Diff.** Read the change against the ticket's acceptance conditions. The pull request description is the agent's claim, not evidence.

## Read the usage and evidence report

Every agent pull request carries one comment by Ploeg headed `### Ploeg report` (older versions of Ploeg say `### Ploeg usage report` and start with the table of Runs), marked with a hidden `<!-- ploeg:usage-report -->` line. Ploeg creates it when a writing Run opens or updates the pull request and edits that same comment on every later Round and again when the settlement sweep reconciles a Run's account. There is only ever one, so read the comment rather than scrolling the thread ([usage.go](../../apps/ploeg/pkg/shiftengine/usage.go), [publish.go](../../apps/ploeg/pkg/shiftengine/publish.go)).

It opens with what you need to judge the change:

- **Does it add what does not belong in a repository.** The report names files that look like they hold a password or key, and directories of installed packages such as `node_modules`. A key that was pushed stays in the history of the branch, so replace it where it was issued. Older versions of Ploeg leave this out.
- **Did the change touch its own checks.** When the pull request changes the CI configuration, or deletes tests, switches them off or changes what existing tests expect, the report names those files first. Read them before you trust a green result.
- **What the forge's checks said** on the head commit when the report was last updated.
- **Did Ploeg check the work.** The verification result of the writing Run (`passed`, `failed (<command>)` or `incomplete (<reason>)`) and the commit it verified. The full output is in the writing Run's findings comment. When Ploeg recorded no verification — a reading Role, no configured checks, or checks skipped because the Run was cancelled or opened no pull request — it says **Verification: not recorded**; it never leaves a blank that could read as a pass. The result and commit come only from the worker's own check record: text in the agent's summary or findings that looks like Ploeg's verification never counts. Only a Run stored before Ploeg kept that distinction shows the verification prose of its time, labelled **historical prose, not a worker record** and **unverified**.

Open the line **What ran and what it cost** for the rest. The line itself gives the number of Runs and the amount spent:

- **What ran.** A table of each finished Run with its Role, Round, whether it wrote, its Outcome and its verdict, the models the gateway billed it against, and prompt/completion tokens. The Shift's totals follow: authorized, spent, held (printed as "reserved") and remaining pool, the Rounds used and the close reason, and the writing Run's trace alias `ploeg-<12hex>`.
- **What it cost.** Each Run's settled cost in US dollars to two decimals (`US$ 0,06`). A Run whose account has not been reconciled yet is marked **(provisional)**; the line above the table says so too. A Run whose gateway spend Ploeg could not read shows **unavailable** rather than a guess — Ploeg never prints the authorization as if it were the cost.

When the deployment sets Ploeg's report link templates, a **Where to dig deeper** section links them: `PLOEG_REPORT_TEAM_DASHBOARD_URL` (the Team's dashboard), `PLOEG_REPORT_RUN_DASHBOARD_URL` (this Run's usage, by its trace alias), `PLOEG_REPORT_SPEND_DASHBOARD_URL` and `PLOEG_REPORT_WORK_ITEM_URL` (point it at `https://<unfold>/#work/{id}` for the Work Item's page in Unfold). An unset template omits its link ([values.yaml](../../apps/ploeg/ops/helm/ploeg/values.yaml)).

The report is accounting Ploeg reads from what it already stored; it makes no gateway call and is not a billing statement. Turn it off with `PLOEG_USAGE_REPORT=false` if a deployment finds it noisy.

## After you merge or close

Ploeg notices what you did on the forge and moves the Work Item out of `awaiting_review` ([review.go](../../apps/ploeg/pkg/shiftengine/review.go)):

| You | Work Item | Ticket |
| --- | --- | --- |
| Merge the pull request | `done` | A comment saying the pull request was merged. The ticket stays open by default, because Ploeg's policy treats a ticket as done only once the change runs in production. With `PLOEG_TRACKER_DONE_ON_MERGE=true` Ploeg also marks it done where the tracker supports it: Vikunja when write-backs are configured, ClickUp when `PLOEG_CLICKUP_DONE_STATUS` is set. |
| Close it without merging | `needs_human` | A comment saying the pull request was closed. The ticket stays open. |

Ploeg learns this in two ways:

1. **Webhook.** A Forgejo `pull_request` event with action `closed`, or a GitLab merge request event with action `merge` or `close`, settles the Work Item at once ([forgejo.go](../../apps/ploeg/pkg/provider/forgejo/forgejo.go), [gitlab.go](../../apps/ploeg/pkg/provider/gitlab/gitlab.go)). Subscribe the forge webhook to pull request events for this. The webhook needs Ploeg's webhook secret for that forge, or ploegd rejects it ([forge webhooks](../../apps/ploeg/docs/ops/ci-and-infra.md#forge-webhooks)).
2. **Reconcile.** Every `PLOEG_REVIEW_RECONCILE_INTERVAL` (default 10 minutes, `0` turns it off), ploegd asks the forge for the state of each `awaiting_review` pull request ([sweep.go](../../apps/ploeg/cmd/ploegd/sweep.go)). A missed webhook therefore delays the move by at most one interval.

Both paths need a forge provider (`PLOEG_FORGEJO_URL` or `PLOEG_GITLAB_URL`) and a Work Item whose target repository resolved. An item that ran on the worker's fallback repository stays `awaiting_review` until its ticket is assigned again, and you update the ticket yourself.

## Send it back

From Unfold: open the Work Item, press **Send back** in **Ready for your review**, or in **Why this needs you** when the agents approved it and it waits for your merge, and say what is not right yet. With **Speak** you can say it aloud and read the text before you send it, where your administrator [set up a model for that](../../apps/unfold/docs/operations/live.md#speaking-instead-of-typing). Ploeg starts a new attempt from Round 1, its Runs read what you wrote, and the writer continues on the same pull request. The attempt spends from the Team's budget. The button is there for an operator or administrator while a pull request waits for review or for the merge.

On the forge: if the Team sets `forgeFollowUps.reworkOnChangesRequested`, review the pull request as you always do and submit the review, with **Comment** or **Request changes**. You need no command: Ploeg queues the Work Item again by itself, moves the ticket to its started status, and an agent works on the same branch with everything you wrote, each comment with its file and line ([forge_followup.go](../../apps/ploeg/pkg/httpapi/forge_followup.go)). If a Shift is still running, its plan finishes first and then runs a fix Round for your review. This works on GitLab, GitHub and Forgejo, for people who may push to the repository, and at most `maxReworks` times (default 3) per Work Item ([Ploeg ADR-0151](../../apps/ploeg/docs/adrs/0151-a-request-for-changes-sends-work-back-only-from-a-named-or-writing-reviewer-and-only-up-to-a-cap.md)). Forgejo shows who may push only to an administrator, so list the reviewers there in `reworkReviewers`. On GitLab, write your comments with **Start a review**, choose **Your review** and submit it.

An approval and a review without words send nothing back. A comment outside a review starts an agent only when a line of it begins with `/ploeg` or it mentions the agent's account; otherwise the next writer gets it. On GitHub and Forgejo a single comment on a line is a review of its own, so it starts an agent; to give several at once, use **Start a review**. Ploeg's report on the pull request says what starts an agent when the Team acts on reviews; when it does not, use one of the other two ways.

When the correction is finished, the ticket is back on its review status and the forge asks you to look again: the pull request stands in your list of reviews, and GitLab also sends one mail and a to-do.

Before Ploeg 0.2.0-rc.285, only a review that **requests changes** or a comment with `/ploeg` starts an agent, and only GitLab asks you to look again.

In the tracker, ask for another attempt this way:

1. Put the requested changes in the ticket description. The writer sees only the title, description and findings from earlier Rounds of the current Shift ([prompt.go](../../apps/ploeg/pkg/taskprompt/prompt.go)).
2. Remove the assignee and assign it again. A new assignment of a `done`, `awaiting_review`, `needs_human` or `stale` Work Item re-queues it with its attempts reset ([store.go](../../apps/ploeg/pkg/store/store.go)). The new Shift reuses the branch, and the writer is told to push to the open pull request instead of opening a second one ([prompt.go](../../apps/ploeg/pkg/taskprompt/prompt.go)).

## Undo it after the merge

Someone finds out a day later that a merged change was wrong. There are two ways to take it out again:

* **You may merge in the repository, and nothing touched the same lines since.** Press **Revert** on the merged pull request on GitHub or GitLab, and merge what it opens. This is the quickest way.
* **You may not, or other work was merged over it.** Open the Work Item in Unfold and press **Undo this change** in the **Done** box. Say on the first line why it has to go, and press **Start work**. The rest is filled in: the pull request, that everything merged later stays, and when it is done. Agents make the revert and you review it like any other change. It is a new Work Item with its own cost, for the same Team and repository.

Once the revert is merged, the first Work Item reads **Reverted** and links the pull request that did it. Ploeg recognises a revert by its title, which begins with "Revert" and names the number, or by GitLab's and Git's own sentence "This reverts merge request !4" or "This reverts commit …". To have the change made again in another way, see [Send it back](#send-it-back): a new assignment tells the agents that it was reverted.

## If it fails

| Symptom | Cause | Fix |
| --- | --- | --- |
| No findings comment on the pull request | Readers ran before a pull request existed, the Work Item has no resolved target, or no forge provider is configured | Open the reviewer's Run on the Work Item's page in Unfold and read its **Findings**; check ploegd's `findings not published` log line |
| No usage report comment, or its costs say unavailable | The report is switched off, there is no pull request yet, or a Run's gateway spend could not be read | Check `PLOEG_USAGE_REPORT` and the two base URLs; check ploegd's `usage report` log lines. A Run marked **unavailable** had no readable spend log |
| Closed `review_approved` but the diff is wrong | An agent reviewer approved | Review the diff yourself; the verdict is not a human approval |
| Re-assigning does nothing | The Work Item is still `queued` or `leased` | Wait for the Shift to close, then re-assign |
| Work Item still `awaiting_review` after a merge | The webhook did not arrive and the reconcile has not run yet, the target never resolved, or the forge read failed | Wait one `PLOEG_REVIEW_RECONCILE_INTERVAL`; check ploegd's `review reconcile` log lines |
| Pull request on another branch name | Not opened by a Ploeg writer, or the agent ignored the contract | Treat the pull request as unverified |

Background: [assign work to an agent](assign-work-to-an-agent.md), [ADR-0002](../adr/adr-0002-ploeg-is-the-only-engine.md) and [Ploeg ADR-0017](../../apps/ploeg/docs/adrs/0017-the-review-loop-is-verdict-driven-and-capped.md).
