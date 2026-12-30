---
type: how-to
audience: [developer]
owner: unfold
last_verified: 2026-12-30
verified_by: "Ran the plugin in the Orca 1.4.327 desktop app on Linux against the deterministic demo, directly and behind a stand-in sign-in: connecting, the board, answering, leaving a note, stopping, the start form, opening an agent's branch as a workspace, showing it again after a push, opening it again with commits of its own after its worktree was removed, starting Claude Code there, the external link, and Open in Orca sent to the routes the button uses. Ran apps/unfold/test/orca-plugin.test.ts, orca-connection.test.ts and orca-workspaces.test.ts (single sign-on and password sign-in against the real server, real Git) and the panel's own tests with orca plugin test. Not run: macOS and Windows, a remote Orca host, and a notification on a screen."
---

# Use Unfold in Orca

Use this when you work in [Orca](https://orca.dev) and hand work to Unfold's agents too. Result: Orca's status bar counts what waits for you, a panel beside your own agents lets you start, follow and steer that work, and an agent's branch opens as a workspace of your own.

Orca's plugins are in alpha and work in its desktop app, version 1.4.274 or newer.

## 1. Install the plugin

Turn on plugins under **Settings › Plugins** in Orca. Then open **⋯ › Catalog sources…**, enter these two and choose **Add source**:

| Field | Value |
| --- | --- |
| Git URL | `https://github.com/unfold-hq/unfold.git` |
| Git ref | `development` |

**Unfold** is now in the list. Choose **Install** and read what it may do. Or do both in a terminal; each command first prints what you agree to, with the same command to run again:

```sh
orca plugin catalog add https://github.com/unfold-hq/unfold.git --ref development
orca plugin install unfold-hq.unfold
```

On Linux the command is `orca-ide`. Orca installs new versions by itself, and asks again only when one wants more access.

## 2. Connect

Open the Unfold panel in the right sidebar, enter the address of your Unfold and choose **Connect**. If your Claude Code already reports to an Unfold, its address is filled in.

* **With single sign-on**, the panel shows a code and opens a page in your browser. Approve it only when the page says **Orca on <your computer>** with the same code.
* **Without single sign-on**, sign in with your name and password. Orca keeps the session, never the password.

You stay signed in for thirty days, and longer while you use it. **Sign out** at the bottom of the panel ends the sign-in at Unfold too.

## 3. See what waits for you

The status bar shows how much waits for you. Choose it to open the panel, which lists what needs you first, then reviews, proposals, what runs and what you started. The Work Item of the workspace you are looking at is on top.

Orca notifies you when something starts waiting. Turn that off under **Settings › Plugins › Unfold**.

## 4. Start and steer work

**Start work** asks for a title, a brief and where it belongs. The repository of the workspace you are in is filled in.

Open a Work Item to answer its question, approve or reject a proposal, leave a note, take control, hand it back, try again or stop it. You see only what you may do now. Every change shows its whole text first, with what it may cost, and happens after your yes. Unfold records that text, and that it came from Orca.

## 5. Work on it yourself

**Open as workspace** fetches the agent's branch and opens it in a worktree of its own, named after the work. When the work needs you and no agent pushed a branch, it starts a new one for you from the base branch. The repository must be a project in Orca.

**Open with my agent** starts your own agent there. You first read the message it starts with, because that holds text from the tracker and from other agents, and Orca lets agents run without asking unless you changed that. Set which agent under **Settings › Plugins › Unfold**.

You can also start in Unfold: **Open in…** on a Work Item has a button for every computer on which Orca is open and signed in. The work opens there with the panel beside it, and Unfold says how it went ([Open work in your own app](open-work-in-your-own-app.md)).

When the agents push more, **Show workspace** brings your copy along, but never over your own commits or edits.

An agent you start in that workspace knows its Work Item. With Unfold's plugin for [Claude Code](link-claude-code-sessions.md) or [OpenCode and Codex](link-opencode-and-codex-sessions.md), its session shows on that Work Item.

## 6. Ask Unfold in a chat

Claude Code in Orca uses the MCP servers you added to Claude Code itself, so [connect Unfold there](serve-unfold-mcp-over-https.md):

```sh
claude mcp add --scope user --transport http --client-id unfold-mcp unfold https://unfold.example.com/mcp
```

Do not add Unfold under Orca's own **Settings › MCP servers**. Orca signs in to those with a client of its own, which most identity providers refuse. Unfold's confirmations reach you as a form in the chat, also when Orca lets the agent run without asking.

In a version of Orca newer than 1.4.327 you can also [chat with Unfold itself](use-unfold-from-an-acp-editor.md#orca): start work with `/start`, follow it and decide about it, without a model in between.

## When it does not work

| You see | Do this |
| --- | --- |
| "Something in front of it sent the request to …" | Unfold is behind a VPN or an access gateway. Connect to it and choose **Refresh**. |
| "Unfold is unreachable" | Check the address, and whether this computer can open it in a browser. The panel keeps the last list and tries again by itself. |
| "It expired or was signed out" | Choose **Connect** again. |
| "Add owner/repository to Orca as a project" | Add your clone of that repository to Orca. The plugin compares its remote with the pull request. |
| "It holds commits of your own" or "edits you did not commit" | The agents pushed more than your copy has. Push or put away your own work, then choose **Show workspace**. |
| "Orca gave it a branch name of its own" | The branch is checked out in a folder Orca does not list. Close it there, or add that folder to Orca. |
| **Open in…** in Unfold has no button for Orca | Open Orca on that computer and look whether the panel is signed in. The button is there while Orca is open, and for a minute after. |
| "This confirmation is too old" | Look at the change again. A yes counts for ten minutes. |
| The panel or the status bar item is missing | Run `orca plugin list`, and `orca plugin logs unfold-hq.unfold` to see why it stopped. |

## Related

* [The plugin and what it can reach](../../apps/unfold/extensions/orca/README.md)
* [Unfold ADR 0101](../../apps/unfold/docs/adrs/0101-a-plugin-puts-unfold-beside-a-persons-own-agents-in-orca.md): why it is built this way
