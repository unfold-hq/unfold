---
type: how-to
audience: [owner, operator]
owner: unfold
last_verified: 2026-09-23
verified_by: "Read apps/ploeg pkg/config, pkg/httpapi/{server,withdraw,operator_activity}.go, pkg/store/withdraw.go, pkg/provider/{vikunja,clickup}, pkg/shiftengine, pkg/worker/worker.go, cmd/ploegd/main.go, ops/helm/ploeg/values.yaml and apps/unfold/src/ploeg.ts; go test ./pkg/httpapi -run Withdraw; apps/unfold npm test and npm run test:browser on feat/unfold-ploeg-activity. On 2026-09-30 the Unfold sections were re-read against apps/unfold at 68c90cf on feat/unfold-redesign, after the screen rebuild (public/shell.js, core/route.js, core/live.js, core/reasons.js, views/, now.js, ploeg.js, ploeg-activity.js; src/http.ts, src/ploeg.ts)"
---

# Assign work to an agent

Use this to hand a ticket in {{ tracker }} to agents. Result: Ploeg dispatches a [Run](../../apps/ploeg/docs/domain/glossary.md#run), the agent opens a {{ forge.change }} on branch {{ tracker.branch }}, and the ticket gets a comment with the link.

Terms: a **Work Item** is Ploeg's copy of your ticket. A **Team** is a named roster of agent **Roles**. A **Shift** is one Team's whole attempt at a Work Item, split into **Rounds**. A **Run** is one Role working once, and a **Lease** is the writer's exclusive right to push to the branch. See the [glossary](../reference/glossary.md).

**Before you start:** Ploeg runs with managed worker authentication ([managed workers](../../apps/ploeg/docs/ops/managed-workers.md)), the chart's `executor.enabled` is `true` (it defaults to `false` in [values.yaml](../../apps/ploeg/ops/helm/ploeg/values.yaml)), and the repository is [prepared](prepare-a-repository.md).

## Configure the board and team

1. To route a tracker project to a repository, add it to the file that `PLOEG_CONFIG` points at (the chart's `config:` value). The keys come from [config.go](../../apps/ploeg/pkg/config/config.go). Example:

   ```yaml
   trackers:
     vikunja:
       projects:
         - name: "Ploeg Test"   # resolved to an id when ploegd starts
           repo: acme/ploeg
           branch: development  # pin it; unset means the repo default
   teams:
     bronze:
       assignees: [jake]
   ```

   To let one board send tickets to several repositories, register the repositories under `targets:` and give the board a `default:` and an `allow:` list; a ticket then picks one with a `repo/<target>` label ([route a board that serves several repositories](../../apps/ploeg/docs/how-to/route-a-multi-repo-board.md)).

   ploegd refuses to start if a name matches no project ([resolve.go](../../apps/ploeg/pkg/config/resolve.go)). ClickUp entries need `id:` (the List id), because ClickUp name lookup is not implemented ([config.go](../../apps/ploeg/pkg/config/config.go)). A project's `team:` pin only applies to entries with an `id:` ([resolve.go](../../apps/ploeg/pkg/config/resolve.go)).
2. To choose the Team, list the tracker username under `teams.<name>.assignees`. One username belongs to one Team. An unlisted assignee goes to `PLOEG_DEFAULT_TEAM`, which defaults to `default` ([main.go](../../apps/ploeg/cmd/ploegd/main.go)).
3. To give the Team workers, add an `executor.teams` entry with the same name, a `model` and a `budget`. Write the Team's plan there too, and nowhere else: the chart renders one worker workload per Role of this plan and hands the same plan to ploegd. Leave `plan` out for one writer. With a plan, `budget` is the pool the whole Shift shares.

   ```yaml
   executor:
     teams:
       - name: bronze
         model: litellm_proxy/<a model your gateway serves>
         budget: "6"
         maxFixRounds: 2
         plan:
           - roles: [{name: builder, writes: true, cap: "3.00"}]
           - roles: [{name: reviewer, writes: false, cap: "0.75"}]
   ```

   A `teams.<name>.plan` in the `PLOEG_CONFIG` file wins over this one but renders no workers. A Role that stands only there never gets its Run claimed.

## Register the trigger

Assignment is the trigger and unassignment is the stop. **Labels trigger nothing:** ploegd keeps only assignment, unassignment and close events and drops the rest ([server.go](../../apps/ploeg/pkg/httpapi/server.go)).

| Tracker | Webhook URL | Event | Signature |
| --- | --- | --- | --- |
| Vikunja | `<ploegd>/webhooks/tracker/vikunja` | `task.assignee.created`, and `task.assignee.deleted` to stop | `X-Vikunja-Signature`, secret `PLOEG_VIKUNJA_SECRET` ([vikunja.go](../../apps/ploeg/pkg/provider/vikunja/vikunja.go)) |
| ClickUp | `<ploegd>/webhooks/tracker/clickup` | `taskAssigneeUpdated` (covers both directions) | `X-Signature`; ClickUp generates the secret, store it as `PLOEG_CLICKUP_SECRET` ([clickup.go](../../apps/ploeg/pkg/provider/clickup/clickup.go)) |

ClickUp is only registered when `PLOEG_CLICKUP_SECRET` or `PLOEG_CLICKUP_TOKEN` is set ([main.go](../../apps/ploeg/cmd/ploegd/main.go)). To let Ploeg comment on the ticket, set `PLOEG_VIKUNJA_URL` and `PLOEG_VIKUNJA_TOKEN` (chart `tracker.url`, `tracker.tokenSecret`).

## Assign the ticket

1. Write the ticket title and description as the full brief. They are the only ticket text the agent receives ([prompt.go](../../apps/ploeg/pkg/taskprompt/prompt.go)).
2. Assign it to a username from step 2. Ploeg stores the Work Item, opens a Shift and creates one pending Run per Role in the first Round ([engine.go](../../apps/ploeg/pkg/shiftengine/engine.go)). KEDA sees the pending Run and starts a worker pod.

## Hand it off from Now

With **Clear Now page** turned on under Settings › Labs, Now has a folded **Up next** list: the next five open tasks of the boards Ploeg runs that no Team holds yet, ones labelled `ready` first and epics left out, with a switch per board. Press `h` on one, or click it, to open the hand-off sheet. It shows what Unfold reads from the task (a ready or not-ready label, a brief, acceptance conditions), each Team you may use with its Roles, queue and last 7 days, and what handing it over does: Unfold assigns the Team's tracker user and leaves a comment, exactly as in step 2. The hand-off then shows under **Just handed over** with **Take back** until a worker starts it. When four agent pull requests already wait for you, the list says to decide first, but still lets you hand off.

## Start it without a ticket

When the work has no ticket, an operator or administrator can start it from Unfold.

1. On **Now** or **Work**, choose **Start work**, or search for it in the command palette.
2. Say what should be done and when it is done. This text and its title are all the agents read from you, next to the repository and the files you add.
3. Check the Team, the repository and what is left of the Team's spend cap, then choose **Start work**.

When the Team allows more than one coding agent, the sheet also has **Agent**. Leave it on the Team's own, or choose another one for this work alone, for example to compare Claude Code with OpenHands on the same kind of task. The budget and the rules stay the same. A Role that may not use the agent you chose keeps its own, and the sheet says which. An administrator decides what a Team offers with [`executor.teams[].harnesses`](../../apps/ploeg/docs/reference/configuration.md) in Ploeg's chart. The page of the Work Item and the **Runs** page show which agent, and which version of it, did each Run.

Ploeg queues a Work Item under your name; no task is made in the tracker. Unfold sends your files right after that. If a Run had already started, Unfold says which files it did not get; the next Run gets them.

### Write it once in a project

When you explain the same things with every task, put them in a project.

1. Open **Projects** and choose the project, or make one with **New project**.
2. Choose **Write the brief** and write what every agent should know. **Edit** also has a goal and a budget for one attempt. The budget can only lower what the Team may spend. When the Team allows more than one coding agent, **Agent** there sets which one does the work of this project, also the tasks of its Lists.
3. Add the files agents should have, such as a list of terms or a design.
4. Choose **Start work** there. The sheet shows the exact text the project adds before you start.

The project's text comes after yours, and tells the agent to follow your task where the two disagree. A ticket that starts in the tracker does not get it: put what holds for every Run in a repository in its `AGENTS.md`.

## Watch progress and spend

- **ploegd log:** `work item queued`, `target resolved`, `shift opened`, `round opened`, `shift closed`, `work item withdrawn`.
- **Unfold:** Unfold opens on **Now**, which lists what waits on you across your Teams (ready for your review, then needs you, then proposed), the Runs running now and the ones that finished recently. **Work** lists Work Items by lane: **Ready for review**, **Needs you**, **Running**, **Queued** and **All**, for one Team or all of them. The Team and lane are part of the address, for example `#work?lane=needs_human&team=bronze`, so you can share the link ([review an agent's pull request](review-an-agent-pr.md)). A Work Item's page, `#work/<id>`, leads with its state and, when it needs you, the reason, such as **Budget ran out** or **Reviewer still wants changes**. A box under the title explains why and lists what you can do. The page then shows the task brief, rendered from Markdown (a Vikunja brief's HTML is converted on the server), the Round ladder with each Run's Role, outcome or verdict and cost, the Shift's budget, each Run's stuck or failure reason and findings, and the audit events. [See what Ploeg has been doing](#see-what-ploeg-has-been-doing) covers the other pages, and the [browser UI reference](../../apps/unfold/docs/browser-ui.md#screens) describes each screen. Unfold needs a `ploeg` block with `url`, `tokenEnv` and team access in `userTeams` ([ploeg.ts](../../apps/unfold/src/ploeg.ts)).
- **Spend:** each Run shows its authorized spend and its observed model cost. Under managed auth, a Run's key budget is the smallest of the team's key policy, the Role cap and what is left of the Shift pool. ploegd settles each finished Run from LiteLLM's spend logs after `PLOEG_LLM_SETTLE_AFTER` (default 15 minutes); until then the amount counts as held. Settlement also fills the Run's input and output tokens from the same spend-log entries, and records the models they name in the Run's stored usage ([llm_control.go](../../apps/ploeg/pkg/httpapi/llm_control.go)).
- **Tracker:** when the Shift closes, the ticket gets a comment with the outcome and pull request link ([publish.go](../../apps/ploeg/pkg/shiftengine/publish.go)). A successful Shift moves the Work Item to `awaiting_review`, and merging the pull request moves it to `done`. Ploeg marks the tracker ticket done on merge only when `PLOEG_TRACKER_DONE_ON_MERGE=true` ([review an agent's pull request](review-an-agent-pr.md#after-you-merge-or-close)).
- **Budget exhausted:** when the Shift pool cannot fund another Round, the Shift closes, the Work Item moves to `needs_human`, and the ticket comment says **Budget exhausted** with the spent, held (printed as "reserved") and pool amounts in dollars to two decimals. If the Shift has a pull request, the same notice is posted there.

## See what Ploeg has been doing

These pages read Ploeg's operator activity API for the Teams your account may see ([the screens](../../apps/unfold/public/screens/runs/page.js), [ploeg.ts](../../apps/unfold/src/ploeg.ts)):

- **Insights:** choose **24 hours**, **7 days** or **30 days**. The first line says what was merged and what it cost. **Runs and spend** counts the Runs that finished (failed and stuck ones too), the failed and stuck Runs, and what was spent in the window. **Work in the same files** shows how often pull requests got in each other's way, once Ploeg has something to count. **Where the work stands now** counts what is in each state right now, whatever the window. The counts link to the matching Runs filter or Work lane. **For each Team** opens into the same figures per Team, with the spend held now and the last activity. Hover a time to see the exact moment. Money shows as US dollars to two decimals in Dutch notation, for example `US$ 0,98`, and an amount Ploeg did not report shows as **Not reported**, never as zero.
- **Activity:** what happened to the work, newest first and by day, with one line for each Work Item: the last thing that happened to it in plain words, the person who did it and the Team. The arrow opens every event of that day. Filter by Team or kind, and pick a time range at the right of the toolbar the way you would in Grafana: quick ranges such as **Last 24 hours**, typed times such as `now-6h` or `18-10-2026 09:00`, the arrows to move back and forward, and `t` then `←`, `→` or `z` from the keyboard. The feed checks for new events every 15 seconds while the tab is visible; they wait behind an **N new events** button, so the list never moves while you read. **Live** in the status strip pauses every automatic refresh.
- **Runs:** what works or waits now, one line for each Run, and then what finished, one line for each Work Item: what its latest Run came to, for a failure its cause and next step, and what its Runs spent. The arrow opens its Runs, each with its Role and Round, when it started and how long it took, its spend against the authorized amount, and its models and tokens. Filter by Team, state and outcome; Ploeg only accepts an outcome filter for finished Runs.
- **Proposed:** Work Items an agent created, across your Teams, held in state `proposed` until a person decides ([how work flows](../concepts/how-work-flows.md)). Each shows its kind, the Work Item it came from and whether it needs refinement first. The arrow opens the whole brief, the repository it would run in and whose budget it spends. Operators and administrators see **Approve**, which asks for confirmation and then queues it, and **Reject**, which asks for a reason; Ploeg then marks the proposal done without running it and keeps the reason. Viewers only read. Unfold sends the decision to Ploeg as you, through its own authenticated proxy.

A Ploeg without these routes shows "This Ploeg version has no activity data yet"; Work and the list of what waits on you on Now keep working. The demo (`mise run demo`) shows illustrative records, says so on every page, and makes no model calls, so it shows no spend.

## Tell your client or colleagues

Open the project under **Projects** and choose **Write an update**. Unfold gathers what was done in the last 7, 14 or 30 days, and what waits for an answer, stands still, is being checked or is in progress now. Each item has the ticket's title and the first part of the agent's own explanation. A change that was taken out again stands apart, so you don't tell a client that they have it. Prices, code and links stay out.

Read the text, change what your reader does not need and choose **Copy**. Unfold sends nothing itself. It covers the newest 60 Work Items of the project and says so when there is more, or when some belong to a Team you are not in.

## Stop it

To stop tracker work, do one of these:

- **Unassign the ticket.** Remove the assignee that routed it to the Team. The webhook needs `task.assignee.deleted` for Vikunja; ClickUp's `taskAssigneeUpdated` already covers it. Removing an assignee that maps to another Team changes nothing.
- **Close the ticket before work starts.** Marking a Vikunja task done withdraws its Work Item while no Run has started (the webhook needs `task.updated`). In ClickUp, moving the task to a status of type closed or done does the same: the webhook needs `taskStatusUpdated` and Ploeg needs the tracker token, because it reads the task to confirm the close. If that read fails, the change counts as an ordinary update and nothing is withdrawn. Once a Run has started, closing the ticket stops nothing: unassign or cancel instead.
- **Close the ticket after work stopped.** A Work Item that stopped at needs you or ready for review moves to `withdrawn` (reason `withdrawn_closed`) when its ticket is closed, unless a Run of it is running. Ploeg writes no comment on the ticket and leaves an open pull request alone. If the close webhook was missed, the Shift sweep finds it: it re-reads the ticket of each stopped Work Item at most once every 15 minutes and settles the ones the tracker reports done. Re-opening the ticket later does not bring the Work Item back; assign it again to start new work.
- **Cancel it in Unfold.** On the Work Item's page, operators and administrators have **Cancel Work Item**. It opens a confirmation that lists what Ploeg will stop and the spend so far; confirm with **Cancel Work Item**, or keep it. Unfold sends Ploeg's operator cancel as you, through `POST /api/ploeg/work-items/{id}/cancel` ([HTTP contract](../../apps/unfold/docs/contracts/api.md#cancel)), and then shows what Ploeg reports: the Runs it stopped, the Runs it cancelled before they started, and whether the model keys are blocked yet. The button is there only when Ploeg would stop something: the Work Item is received, queued or running, its latest Shift is still open, or one of its Runs has not finished. The demo shows the confirmation with its confirm button disabled, because nothing runs there.
- **Cancel it through the operator API.** Send `POST /api/v1/operator/work-items/{id}/cancel` with an operator bearer that has `execute` permission and an `X-Ploeg-Actor` header. The request has no body. The ticket gets a comment naming who cancelled it. The [operator contract](../../apps/ploeg/docs/contracts/README.md#operator-read-consumers) describes the request and response.

   ```sh
   curl -X POST -H "Authorization: Bearer $PLOEG_OPERATOR_TOKEN" -H "X-Ploeg-Actor: ryan" \
     https://<ploegd>/api/v1/operator/work-items/<id>/cancel
   ```

Each way, Ploeg withdraws the Work Item in one transaction ([withdraw.go](../../apps/ploeg/pkg/store/withdraw.go)):

1. The live Shift closes with reason `withdrawn_unassigned`, `withdrawn_closed` or `withdrawn_by_operator`.
2. Pending Runs are cancelled, so KEDA starts no new pods for them.
3. Running Runs are marked finished and their Lease is released. Ploeg blocks each Run's model key at once. If the block is not confirmed, the controller's block sweep retries it. A per-Run push credential is revoked.
4. The worker stops at its next renew, which Ploeg refuses. Under managed worker authentication the refusal counts as a failed renew, and the worker cancels after three of them, so it stops within about one `PLOEG_LEASE_TTL`.
5. The Work Item moves to `withdrawn`. No sweep retries it.

Check the result on the Work Item's page in Unfold, which then reads **Withdrawn** and says why, or with `GET /api/v1/operator/work-items/{id}`: the state is `withdrawn` and the latest Shift shows the close reason. To start again, assign the ticket again. The Work Item re-queues with its attempts reset and a new Shift opens.

A Work Item bound to an Unfold execution ignores unassignment, and the cancel route answers 409. Use that execution's own `cancel` command ([operator_execution.go](../../apps/ploeg/pkg/store/operator_execution.go)). Killing a worker pod does not stop the Shift: a killed writer's Round reopens and another pod claims it ([failedwriter.go](../../apps/ploeg/pkg/shiftengine/failedwriter.go)).

These limits also bound the exposure: the per-Run key budget, the harness timeouts (`PLOEG_HARNESS_TIMEOUT`, default 100 minutes, and `PLOEG_HARNESS_IDLE_TIMEOUT`, default 15 minutes, which end a hung agent with failure reason `timeout`), the key lifetime (`executor.litellm.keyDuration`, default `4h`), the pod deadline (`activeDeadlineSeconds`, default `7200`), the Shift `pool` and `maxFixRounds`. For an incident, follow [Reconcile uncertainty](../../apps/ploeg/docs/ops/managed-workers.md#reconcile-uncertainty).

## If it fails

| Symptom | Cause | Fix |
| --- | --- | --- |
| ploegd logs nothing after you assign | Webhook missing, wrong URL or wrong event | Register the webhook from the table above |
| Webhook returns 400 `webhook rejected` | Signature does not match | Set the same secret in the tracker and ploegd |
| Webhook returns 404 `unknown tracker provider` | ClickUp not registered, or wrong path | Set the ClickUp secret; check the provider name |
| ploegd exits with `no tracker project named` | Project name typo | Copy a name from the `available:` list in the error |
| Work Item lands on team `default` | Assignee is in no `assignees` list | Add the username to one Team |
| Queued, but no Run starts | No worker workload for the Team or Role | Add `executor.teams` entry; check KEDA |
| Run is `stuck`: `no repository for this work item` | No route and no fallback repository | Add the project route |
| No comment on the ticket | Tracker URL or token unset | Set `PLOEG_VIKUNJA_URL` and `PLOEG_VIKUNJA_TOKEN` |
| Unfold: `Your account has access to no Team in Ploeg` | No Team is shared with everyone, or `userTeams` gives you none | Add the Team to `ploeg.sharedTeams` in Unfold's config, or to your user in `ploeg.userTeams` |

Next: [review the agent's pull request](review-an-agent-pr.md). Background: [ADR-0002](../adr/adr-0002-ploeg-is-the-only-engine.md) and the [tracker execution contract](../../apps/ploeg/docs/contracts/tracker-execution.md).
