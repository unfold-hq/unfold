---
type: how-to
audience: [developer, owner]
owner: unfold
last_verified: 2026-12-30
verified_by: "Run on 2026-12-30 with T3 Code 0.1.18 (the t3 server and its web app on Linux) beside the Unfold demo: Claude Code 2.1.358, Codex 0.180.0 and OpenCode reported their threads and linked them to a Work Item the prompt named; Unfold's MCP server was added under Settings › Tools and a note was approved in a Claude thread, refused in a Codex and an OpenCode thread; unfold-acp-agent ran as a provider and in Full access asked before a note and before /start, /approve, /reject, /retry and /stop, and /start alone showed its form (/takeover answered that nothing ran, because the demo runs nothing); /unfold:work started a thread from inside another one and from a terminal, against a stand-in for Ploeg's answers; both kinds of draft link opened a draft in the web app. The models were stand-ins that follow a script. Not tried: the desktop and mobile apps, so also the t3code:// address and the link back to a thread, a real Ploeg, and Unfold's MCP server by URL with a browser sign-in. The permission modes and the settings were read in T3 Code's own documentation and source of 2026-12-30."
---

# Use Unfold in T3 Code

Use this when [T3 Code](https://t3.codes) is where you run your own agents. When you finish, a thread shows up on the Work Item it is about, your agent can read and act on work in Unfold, a Work Item opens in T3 Code as a draft, Unfold itself is one of the agents you can talk to, and a task's building step can be yours to do there. Each step works without the others.

T3 Code starts the Claude Code, Codex and OpenCode you already have, with the settings they already have. So you connect Unfold to those agents once, and it works in T3 Code, in a terminal and in any other app that starts them.

## 1. See your threads on the Work Item

| You use | Set up once | Then in T3 Code |
| --- | --- | --- |
| Claude Code | [The Unfold plugin](link-claude-code-sessions.md#1-install-the-plugin-with-your-unfold-address) | Nothing |
| Codex | [The hooks](link-opencode-and-codex-sessions.md#2b-codex-cli) | Nothing, but first open Codex once in a terminal and trust the hooks under `/hooks`. T3 Code has no screen for that, and Codex skips hooks nobody trusted |
| OpenCode | [The plugin](link-opencode-and-codex-sessions.md#2a-opencode) | Turn OpenCode on under **Settings › Providers**; it is off by default |

Name the work in your prompt or in the branch, such as `Work Item 105` or `VIK-123`, and the thread links itself to it. In Unfold the session says **Runs in T3 Code**. For a Claude Code thread there is also **Open in T3 Code**, which leads back to the thread. Codex and OpenCode do not tell their hooks which thread they are in, so Unfold cannot link to it, and an OpenCode session does not name T3 Code at all.

## 2. Give your agents Unfold's tools

Add the server under **Settings › Tools** in T3 Code and every agent gets it, or add it to one agent as [Ask Unfold and Ploeg from an AI client](ask-from-an-ai-client.md#unfold) describes. In T3 Code's `settings.json` it is:

```json
{
  "mcpServers": {
    "unfold": {
      "command": "node",
      "args": ["/path/to/unfold/apps/unfold/scripts/mcp.ts"],
      "env": { "UNFOLD_URL": "https://unfold.example.org", "UNFOLD_TOKEN": "${UNFOLD_TOKEN}" }
    }
  }
}
```

`${UNFOLD_TOKEN}` comes from your shell profile, so the credential is not in the file. The server needs Node.js 26.

Reading works the same with every agent. For something that changes work or spends, Unfold asks you first, and where you answer depends on the agent:

| Agent | What happens |
| --- | --- |
| Claude Code | T3 Code shows the question with **Approve** and **Decline**, in every permission mode |
| Codex | Nothing changes, and the agent gives you the link to do it in Unfold. T3 Code would answer for you in **Full access**, so Unfold does not accept that answer |
| OpenCode | Nothing changes, and the agent gives you the link. OpenCode cannot show the question |

## 3. Open a Work Item in T3 Code

Choose **Open in…** on the Work Item, then **Open in T3 Code**. T3 Code opens with a draft that says what the work is and where it stands; you read it and send it yourself. With a pull request it offers a worktree on that branch. [Open work in your own app](open-work-in-your-own-app.md) says which branch you get.

## 4. Talk to Unfold itself

[`unfold-acp-agent`](use-unfold-from-an-acp-editor.md) is Unfold as an agent in T3 Code's list: it lists what waits for you, starts and follows work, answers its questions, approves or stops it and hands tasks to a Team.

1. Sign in once: `UNFOLD_URL=https://unfold.example.org unfold-acp-agent login`.
2. In T3 Code, choose **Settings › Providers › Add provider › Set up manually › Run a local command**. The command is `unfold-acp-agent`, or `node` with the path to `bin/unfold-acp-agent.mjs` as its argument.
3. Add `UNFOLD_URL` under the provider's **Environment variables**.
4. Start a thread with it and type `/now`, or `/start` with one line that says what should change. `/start` alone gives you a form to fill in. To do the work yourself, type [`/myself`](use-unfold-from-an-acp-editor.md#do-work-yourself).

It asks before everything that spends or changes work, in **Full access** too.

## 5. Do a task's building step here

When a step waits for [your own computer](do-a-task-on-your-own-computer.md), type `/unfold:work <work item>` in a Claude Code thread of that repository's project. A new thread with a worktree of its own starts on the task, with the model of the thread you typed it in, and hands the result in. The next round, after a review, comes back to the same thread.

It needs T3 Code's command line, `t3`, on this computer.

## Before you use it for a client's code

T3 Code asks for less than you may expect, and none of this is Unfold's to set:

* A new thread starts in **Full access**: the agent runs commands and changes files without asking. Choose **Supervised** in the thread, or set another default. The default also holds for the thread that `/unfold:work` starts.
* It works in your current checkout unless you pick a worktree.
* It has no spending limit. Work that Ploeg runs does; a thread of your own does not.
* It sends usage data until you turn that off under **Settings › General › Privacy & telemetry**, or with `T3CODE_TELEMETRY_ENABLED=false`. Its documentation says prompts, answers and file contents are not in it.

## When it does not work

| What you see | What to do |
| --- | --- |
| No session in Unfold | Start the same agent in a terminal. If it does not show up from there either, use the table in the agent's own guide. |
| A Codex thread stays away | Trust the hooks again under `/hooks` in a terminal; Codex asks again when the hooks change. |
| **Open in T3 Code** does nothing | The app is not installed on this computer. With only T3 Code's web page, copy the prompt from the Work Item. |
| The draft opens without a project | T3 Code has no project for that repository. Add it, or choose the project in the draft. |
| The Unfold tools are missing | T3 Code leaves a server out when a variable it names is not set. Check that `UNFOLD_TOKEN` is exported in your shell profile. |
