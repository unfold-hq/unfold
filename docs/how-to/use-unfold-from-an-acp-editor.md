---
type: how-to
audience: [owner, integrator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Ran the agent in Orca, built from its main branch of 2026-12-29, on Linux in its web client, against the deterministic demo behind a stand-in that accepts a start: Test connection, /now, /work, /watch, /start in a clone and by form, declining, /approve up to its question, and opening a chat again after an interruption. Ran apps/unfold/test/acp-agent.test.ts (a fake ACP client against the deterministic demo and two fake Unfolds: listing, resuming, following Runs and spend, questions by form and by /answer, starting, deciding, hand-off), test/acp-own-work.test.ts (your own work, the same client against the real server with a stand-in Ploeg; not tried in an editor) and test/editor-sign-in.test.ts. Methods checked against the stable ACP schema v1.28.0; configuration read against the ACP protocol pages and registry schema, the JetBrains Air and AI Assistant ACP pages and the Zed agent settings on 2026-10-30. The sign-in was not run from Orca. No real PhpStorm, Air, Zed or Neovim was run, the npm package is not published and the registry entry is not submitted."
---

# Use Unfold from PhpStorm and other ACP editors

Use this when you work in PhpStorm, JetBrains Air, Zed, Neovim or another editor that speaks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), and want to start, follow and steer work without leaving it. Result: the editor lists **Unfold** as an agent. Its chat history lists your handed-off Work Items; in a chat you start work, follow it Run by Run with what it has spent, answer the question it waits on, see its pull request when it is ready, approve, stop or take over a Work Item, do one yourself, hand a tracker task to a Team, ask about a Work Item and steer its session. Every spend and every change waits for your yes in the editor's own dialog.

The agent is [`unfold-acp-agent`](../../apps/unfold/extensions/acp-agent/README.md). It needs Node.js 22 or later and has no dependencies. It is not on npm yet, so run it from a checkout of this repository (`npm install --global ./apps/unfold/extensions/acp-agent` puts `unfold-acp-agent` on your `PATH`). Once it is published, `npx @webgrip/unfold-acp-agent` does the same.

If you want your editor to report sessions you run with *another* agent, such as Claude Code or Gemini, use the relay instead: [Link your Claude Code sessions](link-claude-code-sessions.md#editors-that-speak-the-agent-client-protocol).

## 1. Sign in once

```sh
UNFOLD_URL=https://unfold.example.org unfold-acp-agent login
```

It prints a link and a code such as `BCDF-GHJK`. Open the link, sign in, and approve only if the page shows **unfold-acp-agent on <your machine>** and the same code; deny it otherwise ([Unfold ADR 0037](../../apps/unfold/docs/adrs/0037-an-editor-signs-in-only-after-its-person-approves-it-and-gets-its-own-credential.md)). The editor credential lasts thirty days and is kept in `~/.config/unfold/acp-agent.json`, readable by you only. Sign it out under **Settings › Signed-in editors**, and run `unfold-acp-agent logout` to forget it on the machine. `UNFOLD_TOKEN` overrides the kept credential, for example in CI.

An editor that offers ACP's terminal sign-in runs this same command for you the first time you pick Unfold.

## 2. Add the agent to your editor

Every editor below starts the agent itself. Give it your Unfold's address with `UNFOLD_URL` or `--url`.

### PhpStorm and other JetBrains IDEs (AI Assistant)

In the AI Chat, open **⋯ › Add Custom Agent**. It opens `~/.jetbrains/acp.json`. JetBrains wants full paths:

```json
{
  "agent_servers": {
    "Unfold": {
      "command": "/usr/bin/node",
      "args": ["/home/you/src/unfold/apps/unfold/extensions/acp-agent/bin/unfold-acp-agent.mjs", "--url", "https://unfold.example.org"]
    }
  }
}
```

Restart the IDE after changing the file. On Windows the command is the full path to `node.exe`; Windows is not tested.

### JetBrains Air

Air reads the same `~/.jetbrains/acp.json`. Unfold needs neither the IDE's MCP server nor yours:

```json
{
  "agent_servers": {
    "Unfold": {
      "command": "/usr/bin/node",
      "args": ["/home/you/src/unfold/apps/unfold/extensions/acp-agent/bin/unfold-acp-agent.mjs", "--url", "https://unfold.example.org"],
      "use_idea_mcp": false,
      "use_custom_mcp": false
    }
  }
}
```

### Zed

In `settings.json` (**Agent Settings › External Agents › Add Custom Agent**):

```json
{
  "agent_servers": {
    "Unfold": {
      "type": "custom",
      "command": "unfold-acp-agent",
      "args": [],
      "env": { "UNFOLD_URL": "https://unfold.example.org" }
    }
  }
}
```

This assumes the global install, so `unfold-acp-agent` is on the `PATH` Zed starts agents with.

### Orca

The plugin puts Unfold in a panel beside your own agents ([Use Unfold in Orca](use-unfold-in-orca.md)). In a version newer than 1.4.327, Unfold can also be one of the agents you chat with. Under **Settings › Agents › Add agent › Custom agent**, enter:

| Field | Value |
| --- | --- |
| Name | `Unfold` |
| Command | `unfold-acp-agent` |
| Environment variables | `UNFOLD_URL` with the address of your Unfold |

Choose **Test connection** and save. **Unfold** is then in the **+** menu of every workspace.

### Neovim and other clients

For T3 Code, see [Use Unfold in T3 Code](use-unfold-in-t3-code.md#4-talk-to-unfold-itself). Any ACP client that starts an agent from a command line works: the command is `unfold-acp-agent` (or `node` and the path to `bin/unfold-acp-agent.mjs`) with `--url https://unfold.example.org`.

### Pin a Work Item

Set `UNFOLD_WORK_ITEM` (for example `105`) in the agent's environment to bind every new chat to that Work Item. A client that sends `_meta` on `session/new` can bind one per chat with `{"unfold": {"workItem": "105"}}`.

## 3. Work with it

### Pick up work you handed off

An editor that shows an agent's past chats (ACP `session/list`) lists one entry per Work Item you handed off, from any channel (Unfold's **Tasks** page, `unfold-mcp`, an editor or a linked Claude Code session) or approved, per Work Item that waits for you, and per Work Item you do yourself, newest first. Each entry shows its number, its state and its title. Opening one (ACP `session/resume`) makes the chat follow that Work Item; type `/watch` to follow it live. A Work Item belongs to no folder, so every project shows the same list.

A new chat follows nothing yet; its first message lists what waits for you. Pick a Work Item with the **Work Item** option in the chat's settings, or with a command:

| You type | What happens |
| --- | --- |
| `/now` | The Work Items that wait for you and those you do yourself, with their state and Team |
| `/work 105`, `/work <session id>` or an Unfold link | The chat follows that Work Item, or your workbench session and its Work Item |
| a message, in **Ask** mode, or `/ask …` | An Unfold Ask about the Work Item. The team never reads it. From the record it is free; when the record does not answer, the editor asks you to allow a model call, naming the most it spends and what is left of the Team's Ask Allowance |
| a message, in **Steer** mode, or `/steer …` | After you allow it: a message to your own workbench session for this Work Item, which may spend from its budget, or, when Ploeg runs it without one, a note for its next Run, which costs nothing |
| `/watch` | Follows the work live. For a Work Item Ploeg runs: its Runs as the chat's plan, and each running Run's messages and tool calls, until it waits for you, its pull request is ready or it stops. For your workbench session: its feed |
| `/answer …` | Answers the question the Work Item waits on, after you allow what restarting it spends |
| `/handoff board/42 to shop`, or "hand off board/42 to shop" | Hands tracker task 42 of the `board` source to Team `shop`, after you allow it, as Unfold's **Tasks** page does. With one task source, `/handoff 42 shop` is enough. `/watch` then waits for Ploeg to pick it up and follows the Work Item it makes |
| `/start …` | Starts new work, after you allow the whole of it, and follows it (see below) |
| `/approve`, `/reject …` | Decides about a proposed Work Item, a rejection with your reason |
| `/retry`, `/retry …` | Starts a Work Item over that stopped, with a note for the agents if you write one |
| `/takeover`, then `/handback …` | Stops the agent at a safe point so that its branch is yours, and gives the work back after you pushed yours |
| `/myself`, `/myself …` | You do the work yourself: the Work Item the chat follows, a tracker task or something new (see below) |
| `/stop` | Stops the Work Item for good, so nothing more is spent |

While you watch, a tool permission the Run's harness asks for appears as a question with **Allow once** and **Deny**, and goes to Unfold as your answer. The request text is written by the agent, not checked by Unfold, so read it. Only the person who runs the session is asked; there is no "always allow". If you close the dialog without choosing, the request keeps waiting in Unfold.

An editor that shows ACP forms gets every question as a form, because some answer a permission request without asking you: T3 Code and Orca do in full access. Any other editor shows its permission dialog.

When the work waits on a question for you, an editor that shows ACP forms asks it in a form too. The form quotes the question (the agent's own words) and says what happens after your answer: whether Ploeg resumes the Round that asked or starts over, and the most that spends from the Team's budget. Submitting the form sends the answer and agrees to that; then the chat keeps following. Declining or closing the form answers nothing, and the question stays open in Unfold. In an editor without forms, the chat shows the question and you answer with `/answer`, which asks for your yes first.

When the pull request is ready, the chat says so with its link and what the work spent. Review it in the forge, then merge it or submit a review with your comments there; Unfold has no accept or request-changes action, so the chat offers none.

### What it spent

The chat reports what the Work Item spent so far, over all its Shifts, as ACP's session cost (`usage_update`, in US dollars), and again whenever it grows; an editor that shows an agent's cost shows it next to the chat. A chat that follows your workbench session without a Work Item reports that session's spend. The chat itself holds no model context, so its context counts are 0. The demo reports no cost.

Stopping a prompt in the editor (ACP `session/cancel`) only stops the chat from following. It never pauses, cancels or restarts the work; `/stop` does. When you go on with a chat after your editor stopped the agent, it still follows the same work.

### Start new work

Work that is already a task in your tracker is handed off with `/handoff` (above): Unfold assigns the Team's tracker user and comments on the task, after you allow it, and Ploeg picks it up as it does any hand-off.

Anything else you start with `/start`. The first line is the title and the lines below it are the brief; one line is both:

```text
/start Show VAT per line on the invoice
Every line shows its rate and amount. Keep the total as it is.
```

It starts in the repository of the folder your chat is in, with the project that repository belongs to. Name another place first: `/start in acme/web: …`, or the name of a project. You then read the whole start: the repository, the Team, the brief and what it may spend. Nothing starts before your yes, and then the chat follows the work until it needs you or its pull request is ready.

When the place is unclear, or you type only `/start`, an editor that shows ACP forms asks for the title, the brief, the place and the agent.

### Do work yourself

`/myself` makes the Work Item this chat follows [your own work](do-a-work-item-yourself.md): no agent starts, nothing is spent, and you get a branch with the Git command that puts your clone on it. Use it on work that agents stopped on. For a tracker task type `/myself board/42`, and for something nobody wrote a ticket for `/myself Round half cents`, with a brief on the lines below it if you like. The repository is the one of the folder your chat is in; `/myself in acme/web: …` names another. `/myself` in a chat that follows nothing gives you a form, in an editor that shows ACP forms.

Push the branch and open a pull request. Then, in the same chat:

| You type | What happens |
| --- | --- |
| `/watch` | Where your work stands and what comes next. While an agent reads your pull request, you follow it live |
| `/pr 57`, or the link of the pull request | Names your pull request, when it comes from another branch |
| `/review` | An agent of your Team reads your pull request, which spends from the Team's budget. Its findings come as a comment there |
| `/handback` | Gives the work to the agents of the Team. With a pull request they go on from your branch, so push first |
| `/done` | Finishes work that needed no pull request |

Each asks for your yes first. Merging the pull request finishes the work by itself.

## What leaves your machine

Your questions, steer messages, notes, answers, briefs and hand-offs, and only after you confirm the ones that act. The agent reads no files in your project and ignores the MCP servers the editor offers it. For `/start` and `/myself` it asks Git which remotes your folder has, and sends none of that. On your machine it keeps the number of the Work Item each chat follows, in `~/.local/state/unfold/acp-agent`, and forgets it after ninety days.

## Against the demo

`mise run demo` starts the deterministic demo; point `UNFOLD_URL` at it, no sign-in needed. The chat says it is the demo, and every answer says no model was called and nothing was spent.

## The ACP registry

The [ACP registry](https://agentclientprotocol.com/get-started/registry) lists agents editors can install with one click. The entry for Unfold is kept in [`extensions/acp-agent/registry/unfold/`](../../apps/unfold/extensions/acp-agent/registry/unfold/agent.json), with its 16 × 16 monochrome icon. It points at `@webgrip/unfold-acp-agent` on npm, so it is submitted only after that package is published. Neither has happened.
