---
type: how-to
audience: [owner]
owner: unfold
last_verified: 2026-12-30
verified_by: "Read apps/unfold/src/mcp.ts, apps/unfold/scripts/mcp.ts and apps/unfold/src/auth.ts against the MCP 2026-07-28 versioning, stdio and MRTR pages; ran apps/unfold/test/mcp.test.ts and apps/unfold/test/mcp-actions.test.ts. The Ploeg section was read against apps/ploeg cmd/ploeg-mcp on 2026-10-17. The action tools were not checked against a real client or the staging cluster. The MCP Apps section was read against apps/unfold/src/mcp-apps.ts and the MCP Apps 2026-01-26 specification, the client table against each linked page on 2026-10-30, and the card was rendered in headless Chromium through a test host; no real client was tried. The hand-off task section was read against apps/unfold/src/mcp.ts and Claude Code's MCP tasks pages on 2026-10-30, and apps/unfold/test/mcp-tasks.test.ts passed; Claude Code itself was not tried. The prompts section was read against apps/unfold/src/mcp-prompts.ts on 2026-11-19, and apps/unfold/test/mcp-prompts.test.ts passed; VS Code itself was not tried. The paragraph on following a hand-off from VS Code's chat was read against apps/unfold/src/mcp.ts and VS Code 1.147.0's MCP task client on 2026-11-19, and apps/unfold/test/mcp-tasks.test.ts passed; VS Code itself was not tried. The confirmation was answered on 2026-12-30 with Approve and with Decline in a Claude Code thread of T3 Code 0.1.18 and with Approve in Claude Code 2.1.358's terminal, against the demo with a scripted model; in a Codex 0.180.0 thread of T3 Code it changed nothing and gave the link. Orca was checked with its form code alone."
---

# Ask Unfold and Ploeg from an AI client

Use this when you want Claude Code, Codex, Cursor or another MCP client to answer "what waits for me, why, and what do I do?". Result: your client can call two MCP servers that read first ([ADR-0032](../adr/adr-0032-unfold-also-serves-its-own-read-only-mcp-tools-next-to-ploeg-mcp.md)), and act on work through `unfold` after you confirm each action ([ADR-0037](../adr/adr-0037-people-act-on-work-through-either-mcp-server-and-every-action-names-its-person-channel-and-confirmation.md)).

| Server | Answers | Signs in as |
| --- | --- | --- |
| `unfold` | What waits for you, with the reason and fix the Unfold page shows; one Work Item in depth; your sessions | You, with an editor credential |
| `ploeg` | Ploeg's counts, spend, Runs and audit events for every Team its consumer may read | A read-only Operator Consumer |

Start with `unfold`. Add `ploeg` when you want spend and Run history across Teams.

The steps below run `unfold` over stdio from a checkout. When your Unfold serves it over HTTPS, connect by URL and sign in in the browser instead: [Serve Unfold's MCP tools over HTTPS](serve-unfold-mcp-over-https.md#3-connect-a-client).

## Unfold

1. From a checkout of this repository, sign in once. Your Unfold must have single sign-on configured.

   ```sh
   cd apps/unfold
   UNFOLD_URL=https://unfold.example.org mise exec -- npm run -s mcp -- login
   ```

   Open the link it prints, check the code, and approve. It prints a `vle_…` credential that lasts 30 days. Revoke it from Unfold in your browser when you stop using it.

2. Register the server. Claude Code:

   ```sh
   claude mcp add unfold --env UNFOLD_URL=https://unfold.example.org --env UNFOLD_TOKEN=vle_… -- node /path/to/apps/unfold/scripts/mcp.ts
   ```

3. Ask "what waits for me in Unfold?". The client calls `unfold_now`, then `unfold_get_work` for one item. Give it an id or an Unfold link such as `…/#work/184`.

| Tool | Answers |
| --- | --- |
| `unfold_now` | Everything waiting for you, each with its reason, fix and Unfold link; running Runs; tracker tasks Ploeg refused to route; your own agent sessions that wait for you; your Teams |
| `unfold_my_work` | Everything you handed to agents from any app: work you started, tasks you handed to a Team and sessions you handed to Ploeg, with where each stands, why it waits, its pull request and its spend, what needs you first. It names what you handed over last. Pass `project` for the work started in one project. Work that waits for you to start it stands first. `revision` changes only when the answer does |
| `unfold_find_work` | One Team's Work Items, by state, paged |
| `unfold_get_work` | Why one Work Item waits, Ploeg's own words, the Run that explains it, budget and spend per Shift, its Runs. It takes the Work Item id, an Unfold link to it, or the link you started prepared work from |
| `unfold_run_steps` | What went wrong in one Run: each tool call that failed or missed a program, with the reason, what was run and what came back. `show: skills` gives the skills the agent opened, `show: all` every tool call. Without `run` it takes the Work Item's latest Run that failed or got stuck |
| `unfold_sessions` | Your workbench sessions |
| `unfold_linked_sessions` | Agent sessions people run outside Unfold that report to it, for one Work Item or your own: state, owner, Work Items, commits with AI-written lines, and the command that resumes them ([Link your Claude Code sessions](link-claude-code-sessions.md)) |
| `unfold_link_session` | Links your own agent session to a Work Item, or unlinks it with `unlink: true`. Changes nothing in Ploeg and spends nothing |
| `unfold_spend` | Spend settled and held per Team for 24h, 7d or 30d, and the finished Runs whose budget hold Ploeg has not released, each with its Work Item |
| `unfold_my_usage` | What your own Asks, workbench sessions, Agents-window chat messages and Linked Claude Code sessions cost this UTC month or in the last 30 days, by source; the Claude Code figure is its own estimate at API prices. Only your own usage, whatever your role |
| `unfold_agents` | How each agent did over 24h, 7d or 30d, per version and model: Runs that failed or got stuck, tool calls that failed and why, programs its image lacks, time in tools, and the skills it opened or never opened. Pass `team` for one Team; you need it when you may read some Teams but not all |
| `unfold_digest` | What changed since your previous digest (or since a time or span such as `8h`): what started needing you with the reason and fix, pull requests ready for review, proposals, finished Runs with outcome and cost, changed sessions, refused tasks, spend and stuck holds. It remembers when you last asked in `~/.local/state/unfold-mcp/digest.json`; pass `remember: false` to peek without moving that mark. A separate `ownSessions` section counts your own agent sessions over the last 7 or 30 days: sessions, Work Items, commits, AI-written lines and Claude Code's API-price estimate |
| `unfold_ask` | One question about a Work Item. A standing question ("why did it stop?", "what did it cost so far?") is answered from the record, free. Any other question needs `use_model: true`; your client then asks you to confirm, and one model call spends up to the per-Ask Budget from the Team's Ask Allowance. A client that cannot ask you is refused and gets a link to the Work Item instead. An Ask without an answer returns `failureCode` (such as `allowance_used_up`, `timeout` or `cut_off`) and `retryable`, which says whether asking again may help |
| `unfold_projects` | The projects you can start work in: their ready repositories, their Team, the agents you can choose between, the budget of one attempt, what every agent there gets, and what you let your AI clients start there without asking; plus the Teams and repositories you may use outside a project |
| `unfold_get_report` | One of your own problem reports: what you saw, what you expect there, the page, what your marks point at, what was written about it since, the work it became, and the screenshot with your marks as a picture. Without an `id` it is your newest report. An administrator can also read the reports of others; the words of the person who made it are then marked as untrusted |

## Have your AI client do what you marked on a screen

1. In Unfold, choose **Report** at the top right or press `!`. Draw round the spot, choose **Missing**, write what you expect there and send it.
2. Choose **Copy for Claude Code**. Earlier reports have it too, under **Your reports**, and so has the page of a report, which the **Reports** page and the ticket of a filed report lead to.
3. Paste it in Claude Code, in the repository where the change belongs. It calls `unfold_get_report`, sees your screenshot with the marks, and works from there.

This is your own session: Ploeg starts nothing and spends nothing. To have a Team do it instead, choose **Start work on this** in the report.

## Act on work

`unfold` also changes work, as you, through the same Unfold API routes the browser uses, so your role and Teams decide what you may do. Each action tool first asks you to confirm in your client: the message names the Work Item, task or session with its id and title, says exactly what will happen, and says what it may spend. The question has one field. Claude Code gets a choice, and only **Approve** acts: its terminal opens the field with the right arrow, and a Claude Code thread in T3 Code shows T3 Code's own Approve button. Every other client gets a box to tick, and only accepting with the box ticked acts. The difference is for your safety: in a Codex thread with full access T3 Code presses Approve by itself, without showing you the question, and it cannot tick a box. **Decline**, closing the question or not answering changes nothing; when the question was closed without an answer, the result also gives the link to the Unfold page, in case your client never showed it to you. A client that cannot ask you (no form elicitation) is refused with that link; `unfold_start_work` instead [keeps the start ready for you in Unfold](serve-unfold-mcp-over-https.md#start-work-from-a-client-that-cannot-ask-you) and gives the link to press **Start work** there. A viewer is refused before anything is asked.

How your client asks depends on the MCP revision it speaks; `unfold-mcp` serves every client on one stdio process:

* **2026-07-28.** No `initialize`; each request names its revision and capabilities in `_meta`. The first call returns `input_required` with the question, and your client calls the tool again with your answer and the `requestState` it received. That state works once, for you, for that exact action, for 10 minutes. A retry without an answer is asked again.
* **2025-11-25, 2025-06-18 and 2025-03-26.** After `initialize`, `unfold-mcp` sends your client an `elicitation/create` request on stdio and waits up to five minutes for the answer.

| Tool | Does | Unfold route |
| --- | --- | --- |
| `unfold_hand_off` | Hands an open tracker task to a Team: assigns the Team's tracker user and comments on the task. Takes `source`, `task` and `team` as the Tasks page names them. The confirmation names the Team's spend cap and what is left of it when Ploeg reports one, and otherwise says the limit is not known until Ploeg picks the task up ([what it says](../../apps/unfold/docs/contracts/api.md#what-a-hand-off-confirmation-says-it-spends)) | `POST /api/task-sources/:source/tasks/:id/handoff` |
| `unfold_start_work` | Starts a Work Item from a `title` and a `brief`, with no tracker task. Name the `project`, by name or id, and its goal, brief, files and budget go along; `repository` and `team` are needed only when the project leaves a choice. Say which `agent` should do it, such as Claude Code, when the Team offers more than one. The confirmation names the repository, the Team, the most one attempt may spend when the project sets it, and what the agents get besides your brief. The project's page in Unfold shows the work as started by you, through that client. Over HTTPS it asks nothing for a start you [allowed there beforehand](serve-unfold-mcp-over-https.md#let-your-ai-clients-start-work-without-asking) | `POST /api/ploeg/work-items` |
| `unfold_approve_work` | Approves a proposed Work Item, so Ploeg queues it | `POST /api/ploeg/work-items/:id/approve` |
| `unfold_reject_work` | Rejects a proposed Work Item with your `reason` | `POST /api/ploeg/work-items/:id/reject` |
| `unfold_stop_work` | Stops a Work Item: Ploeg withdraws it, stops its Runs and blocks their keys | `POST /api/ploeg/work-items/:id/cancel` |
| `unfold_retry_work` | Restarts a Work Item that needs you or went stale from Round 1, with an optional `note` | `POST /api/ploeg/work-items/:id/requeue` |
| `unfold_add_note` | Leaves a note for a queued or running Work Item's next Run | `POST /api/ploeg/work-items/:id/notes` |
| `unfold_take_over` | Takes control of a running Work Item: Ploeg asks its Run to stop at the next safe point, pushes what the agent left to the Work Item's branch and parks it for you. Only Runs of an ACP harness can stop between steps; see [take a Run over](link-claude-code-sessions.md#take-a-run-over-and-hand-it-back) | `POST /api/ploeg/work-items/:id/take-over` |
| `unfold_hand_back` | Hands a Work Item you took over back to Ploeg with an optional `note`: it resumes the Round on the same branch from its head on the forge | `POST /api/ploeg/work-items/:id/hand-back` |
| `unfold_do_myself` | Records that you [do a Work Item yourself](do-a-work-item-yourself.md) and answers with your branch: a Work Item agents stopped on (`id`), a tracker task (`source` and `task`) or new work (`title` and `brief`). No agent starts | `POST /api/ploeg/own-work` |
| `unfold_own_work` | The next step of work you do yourself: `review` has an agent read your pull request, `hand_over` gives the work to the Team's agents, `finish` ends work that needed no pull request | `POST /api/ploeg/work-items/:id/own-work/review`, `/hand-over`, `/finish` |
| `unfold_steer_session` | Sends a `message` to one of your sessions, or pauses, resumes or cancels it | `POST /api/sessions/:id/messages`, `/pause`, `/resume`, `/cancel` |
| `unfold_message_session` | Sends a message to one of your linked sessions, such as Claude Code on your machine; the Unfold plugin hands it to the session | `POST /api/linked-sessions/:id/messages` |
| `unfold_answer_permission` | Allows or denies one tool prompt waiting in your own Claude Code session that turned on [remote approval](link-claude-code-sessions.md#approve-a-tool-from-unfold). The question names the tool and the summary the agent wrote. `unfold_permission_requests` lists the waiting prompts. Called by another agent, this is an agent approving a tool for an agent, so read the question before you accept | `POST /api/linked-sessions/:id/permissions/:requestId/answer` |

### Follow a hand-off as a task

When you hand a task off from Claude Code (terminal sessions, version 2.1.304 or later) connected to Unfold over HTTPS, and the `mcp.tasks` flag is on for you, the hand-off becomes an MCP task. The footer shows `1 MCP task`, and `/tasks` follows it:

* Until Ploeg picks the task up, it says so. Then it shows why the Work Item waits and the fix, as `unfold_now` does, with the Unfold link.
* When an agent asks you a question, Claude Code opens a form with the question, quoted as the agent's text, and what answering does and may spend. Submitting answers it as `unfold_answer_question` would. Declining or pressing `Esc` leaves the question open in Unfold; answer it there or with `unfold_answer_question`. Close `/tasks` to see the form.
* Once a pull request waits for review, or the Work Item ends, Claude gets the result: the pull request, what was spent and the link. A withdrawn or stale Work Item is reported as a failure.
* Stopping the task in `/tasks` only stops following it. The Work Item keeps running; stop it with `unfold_stop_work`.

Work you start with `unfold_start_work` becomes a task the same way, for a client that speaks MCP 2026-07-28. It has a Work Item from the first moment, so there is no waiting for Ploeg to read a tracker.

The VS Code extension, the desktop app, subagents and a one-shot `claude -p` get the hand-off's summary as before. To set up the terminal side, including from VS Code's integrated terminal, see [Follow hand-offs as tasks in a terminal](follow-hand-offs-as-tasks-in-a-terminal.md). How the server side works is in [Serve Unfold's MCP tools over HTTPS](serve-unfold-mcp-over-https.md#follow-a-hand-off-as-a-task). This has been run against a test client only, not Claude Code itself.

VS Code's own chat (1.147 or later), connected to Unfold over HTTPS with the same flag on, follows a hand-off as a task too, until Ploeg has picked the task up: then the chat gets the Work Item's id, state and link. If the task is taken back first, it gets the reason. Cancelling it stops only the following; the hand-off stays. VS Code shows no status line while it waits, because it shows one only from a stream Unfold does not send ([the server side](serve-unfold-mcp-over-https.md#a-2025-11-25-client-such-as-vs-code)). This has been read against VS Code 1.147's source and run against a test client, not in a running VS Code.

### Slash commands from prompts

`unfold-mcp` also offers three MCP prompts, over stdio and over HTTPS. VS Code chat shows each as a slash command named after the server you registered, such as `/mcp.unfold.now`:

| Prompt | Arguments | Asks the model to |
| --- | --- | --- |
| `now` | none | Call `unfold_now` and say what waits, reading only |
| `handoff` | `source`, `task`, `team` | Call `unfold_hand_off` for that tracker task and Team |
| `takeover` | `work_item` | Call `unfold_take_over` for that Work Item |

Choosing a prompt only fills in the chat. Nothing is handed off or taken over until the tool runs and you confirm, as for every action above. While you type `work_item`, the client completes the ids and titles of the Work Items Unfold's Now page shows you, running ones first; `team` completes your Teams, or, once `source` and `task` are filled in, only the Teams Unfold offers for that task. A viewer gets no Teams. Completion shows at most 20 values, and when Unfold cannot be read it shows none while the prompt still works. Only the id of a completed Work Item reaches the prompt; its title stays out of it. A client that never asks for prompts gets the same tools and answers as before. The prompts are tested against a test client only, not in a running VS Code.

Every action leaves an Action Record with you, the channel (your credential's name and the client, such as `unfold-mcp on ryan-pc-mint (Claude Code 2.1.296)`, or `mcp:<client>` over HTTPS) and the confirmation: an id and the SHA-256 of the exact text you agreed to. Ploeg receives the same channel and confirmation. You find them under **Who did what** on the Work Item and on your Activity page. In the demo, the confirmation and the result both say it is the demo, and nothing real changes.

## See a Work Item as a card

Some AI clients can draw interactive panels inside the chat. The open standard for this is [MCP Apps](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx), stable since 26 January 2026. When your client supports it, `unfold_get_work` shows a card instead of only text. The card holds:

- the state and why the Work Item waits, with the fix;
- the question the agent asked;
- links to the pull request and to Unfold;
- the last five Runs;
- spend against the latest Shift's budget, in `US$ 1.234,50` form.

`unfold_now` shows the list of what waits for you, and clicking an item opens its card. Clients without MCP Apps get the same text and structured answers as before.

The card stays current while you can see it. Every 20 seconds it asks `unfold-mcp` whether the Work Item changed, through a tool only the card can call; your model never sees that tool. It redraws only when something changed, and keeps what you typed. It pauses while the card is scrolled away or the window is hidden, waits longer after errors, and stops once the Work Item is done or withdrawn. A screen reader announces a new state, for example "Work Item 7 is now Ready for review". Claude Code shows no cards, so there you ask again with `unfold_get_work`.

From the card you can:

- **Ask** a question. It is answered free from the record when the record answers it. Otherwise the card offers **Ask a model…**.
- **Answer** the question the Work Item waits on.
- **Leave a note** for the next Run.
- **Approve** a proposal.

These buttons call the same tools the model calls, and each tool asks you to confirm in your client as described in [Act on work](#act-on-work). The card never confirms for you. If your client runs the card's call without showing you the question, the card says nothing changed and gives the Unfold link. The card loads nothing from the network: its HTML, styles and script are all inline, its Content Security Policy blocks every connection, and even its update checks go through your client ([contract](../../apps/unfold/docs/contracts/api.md#mcp-apps)).

Which clients render it, as of 30 October 2026. "Verified" means the client's own documentation says it supports MCP Apps. No client has been tried against a real Unfold yet. The card itself was only rendered in a test host in headless Chromium, and its update checks were tested with a simulated clock, not in a browser.

| Client | Renders MCP Apps | Reaches `unfold-mcp` | Source |
| --- | --- | --- | --- |
| Claude (claude.ai, Desktop, iOS, Android) | Yes, verified | Over HTTPS as a connector. claude.ai cannot reach `localhost`. Whether Claude Desktop renders apps from a local stdio server is not confirmed | [Claude blog, 26 January 2026](https://claude.com/blog/interactive-tools-in-claude), [Help Center](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude) |
| ChatGPT | Yes, verified: it implements MCP Apps and also reads `openai/outputTemplate` | Over HTTPS, or through its Secure MCP Tunnel | [MCP Apps in ChatGPT](https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt), [Connect from ChatGPT](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt) |
| VS Code (GitHub Copilot Chat) | Yes, verified, since 1.109 | Over HTTPS. Over stdio is not confirmed | [VS Code blog, 26 January 2026](https://code.visualstudio.com/blogs/2026/01/26/mcp-apps-support), [1.109 release notes](https://code.visualstudio.com/updates/v1_109) |
| Claude Code | No, per the MCP client matrix | Text answers as before | [MCP client matrix](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/extensions/client-matrix.mdx) |
| Goose, Cursor, Microsoft 365 Copilot, Postman, MCPJam | Listed in the MCP client matrix; not confirmed in each client's own documentation | Not confirmed | [MCP client matrix](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/extensions/client-matrix.mdx) |

Over HTTPS, a client that speaks a 2025 revision gets the card only when it declared MCP Apps in `initialize` within the last 24 hours. The same Unfold process must also have seen that `initialize`. Reconnecting the client brings the card back after a restart.

## Ploeg

Follow Ploeg's [Ask Ploeg from an AI client over MCP](../../apps/ploeg/docs/how-to/ask-ploeg-from-an-ai-client.md). It needs a read-only Operator Consumer in the Ploeg chart, and a route to ploegd, for now a port-forward.

Where Ploeg serves `ploeg-mcp` over HTTPS ([Serve Ploeg's MCP tools over HTTPS](../../apps/ploeg/docs/how-to/serve-ploeg-mcp-over-https.md)), connect to its URL and sign in through the browser instead; no token sits on your machine. In VS Code, the Unfold extension provides that server once the Unfold you sign in to names it ([extension README](../../apps/unfold/extensions/vscode/README.md#use-ploegs-tools-in-vs-code-chat)).

## When it does not work

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Unfold refused UNFOLD_TOKEN" | The credential expired after 30 days or was revoked | Run `npm run mcp -- login` again |
| `login` says Unfold answered 404 | Single sign-on is not configured on this Unfold | Configure OIDC, or use the demo, which needs no token |
| "Not found, or outside the Teams…" | Your Unfold user is not mapped to that Work Item's Team | Ask an admin to add the Team to your user |
| An action tool says the client cannot confirm | Your client declares no form elicitation, or speaks 2025 over HTTPS to an Unfold process that did not see its `initialize`, such as after a restart; reconnect it | Use the link it gives and act in Unfold, or use a client that supports elicitation |
| An action says "the confirmation was closed without an answer", and you never saw a question | Your client declares elicitation but cancels it unseen. Claude Code's VS Code extension runs in print mode and cancels within about 50 ms | Open the link it gives and act in Unfold, or use the terminal `claude` |
| The client lists no `unfold` tools | It speaks a revision `unfold-mcp` does not list | `unfold-mcp` answers `initialize` for 2025-11-25, 2025-06-18 and 2025-03-26, and per-request `_meta` for 2026-07-28, where `server/discover` lists them; update the client |
