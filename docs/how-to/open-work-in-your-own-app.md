---
type: how-to
audience: [developer, operator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Written with the implementation: apps/unfold/src/cockpits.ts, public/core/open-in.js and public/core/open-in-view.js. test/cockpits.test.ts and test/open-in.test.mjs cover the button, the answer of the app, the links and the commands. The Orca command was run against Orca's headless server, commit 6c2ccd60. The Orca desktop app 1.4.327 with the plugin collected and opened work that was sent through the button's routes; the button itself was not pressed in a browser for it. The T3 Code link was opened in the web app of T3 Code 0.1.18, not in its desktop app."
---

# Open work in your own app

Use this when you want to look at what an agent made, or go on with it yourself, in the app you work in. When you finish, the branch of the Work Item is open on your computer and your session shows up on the Work Item.

## Open it

1. Open the Work Item and choose **Open in…** in its header. On the clear page it is under **More**.
2. Choose your app:

| App | What it needs | What happens |
| --- | --- | --- |
| Orca | The [Unfold plugin](use-unfold-in-orca.md) in Orca, connected to your account, and the repository as a project in Orca | **Open in Orca** makes a workspace on the branch. Unfold says in the dialog that it opened, or why not. |
| Orca without the plugin | Orca's command line tool | Copy the command and run it in a terminal on that computer. |
| T3 Code | The T3 Code app on this computer, with the repository as a project | It shows a draft in T3 Code that you send yourself. With a pull request it asks first, then adds a worktree on that branch. Without one, the draft names the branch and the agent makes it. |
| VS Code | The [Unfold extension](../onboarding/vscode.md) and a clone of the repository open in VS Code | It asks first, then opens the branch in a worktree beside your clone. |
| Another app or an editor | A clone of the repository | Copy the command under **Terminal**. It adds a worktree beside your clone. |

With Orca open on more than one computer there is a button for each. Orca is offered while it is open; Unfold forgets it a minute after you close it.

## Which branch you get

* **An agent pushed a branch**: that branch. An agent replaces its commits when it corrects them, so fetch again before you go on after a correction.
* **The work needs you and no agent pushed a branch**: a new one, `own/<task>-<title>`, made from the base branch. Because the name holds the task, a session on it links itself to the Work Item ([Link your Claude Code sessions](link-claude-code-sessions.md)).
* **An agent has the work or is about to**: nothing yet. **Open in…** appears once the agent pushed.

The app also gets a first prompt with the title, the task, the pull request and what the last agent reported. Your app shows it before anything runs. It is text from the tracker and from agents, so read it as information.

Opening costs nothing and changes nothing in Ploeg. To have the agent stop while you work on its branch, use **Take control**.

## When it does not open

| What the dialog says | What to do |
| --- | --- |
| Orca is not connected to Unfold now | Open Orca on that computer and check that the Unfold plugin is signed in, then open the dialog again. |
| Orca on … did not answer | Look at Orca on that computer; it may wait for you there. The command does the same. |
| T3 Code does not open | The app is not installed on this computer. The browser asks once whether it may open T3 Code; allow it. |
| Orca on … could not open it | The reason is behind it. Most often the repository is not a project in Orca yet. |
