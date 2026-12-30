---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# A plugin puts Unfold beside a person's own agents in Orca

## Context and Problem Statement

[Orca](https://orca.dev) is an open source desktop app in which people run their own coding agents, each in a Git worktree of its own. Someone who works there all day still has to leave it to see what Unfold's agents ask, to approve or stop work, and to look at a branch an agent made. How do people who use Orca as their cockpit do all of that from inside it?

## Decision Drivers

* Every change is agreed to by a person who read its whole text, as in `unfold-mcp` (system ADR-0037), and Orca starts agents with permission prompts off by default.
* The person signs in as themselves, with a credential they can end ([ADR 0037](0037-an-editor-signs-in-only-after-its-person-approves-it-and-gets-its-own-credential.md)).
* Unfold keeps one set of words and rules for its states, reasons and confirmations.
* Orca checks every installed plugin against a commit and a hash, and installs only the plugin's own directory.

## Considered Options

* **An Orca plugin with a worker and a panel, in this repository**
* Unfold as a chat agent in Orca, through `unfold-acp-agent`
* Unfold's web pages inside Orca's browser

## Decision Outcome

Chosen option: "**an Orca plugin with a worker and a panel**", because it is the only one that can count what waits in the status bar, open an agent's branch as a workspace and ask for a yes that no agent can give.

1. **The worker acts, the panel shows.** The worker keeps the sign-in, reads Unfold every 30 seconds and makes changes. The panel only draws what the worker sends and never sees the credential.
2. **One yes, one change.** A preview makes the worker keep the exact change and hand the panel its text and a token. Only that token makes the change, once, within ten minutes. The action record holds the hash of the text, as with `unfold-mcp`, and names `orca` as the client.
3. **The same rules, copied.** `scripts/shared-modules.mjs` copies the modules the plugin uses into `extensions/orca/shared`, because Orca installs only the plugin's directory. A test fails when a copy differs.
4. **Sign-in.** The editor sign-in as `Orca on <host>`, kept in Orca's encrypted store, or in a file only the person can read where the computer has no key store. An Unfold without single sign-on takes a name and password and keeps only the session.
5. **Branches.** Unfold says what to open, as for every app ([ADR 0099](0099-a-work-item-opens-in-the-app-a-person-works-in.md)): the panel asks for one Work Item, and **Open in Orca** in Unfold hands the same to the worker's poll. The worker fetches the branch, makes a worktree through Orca's own command line and names it after the work. A branch that is already open moves along with the agents, and never over the person's own commits or edits. An agent started there in a terminal gets `UNFOLD_WORK_ITEM`, so its session lands on that Work Item. Orca asks no plugin before it starts a chat, so Unfold links a chat by the branch it is on.
6. **No agent starts unread.** The first message for the person's own agent holds tracker and agent text, and Orca starts agents with permission prompts off by default. So the panel shows that message and waits for a yes, also when the work came from Unfold's button.
7. **A step of the person's own.** When a step waits for a person's own computer ([ADR 0102](0102-a-person-can-be-the-agent-of-the-step-that-changes-code.md)), **Take it** in the panel claims it, because only then does Ploeg give the task, and shows that task before the person's agent starts on it. The same yes covers handing the step in. The worker does that by itself when the agent wrote its report and the branch on the forge holds every commit of the worktree, and tells the person. Without that yes nothing is handed in but by **Hand in**.
8. **A whole task of the person's own.** **I’ll do this myself** and **I do** in the start form record own work ([ADR 0106](0106-a-person-does-a-work-item-themselves-and-it-counts-as-any-other.md)) with the texts `unfold-mcp` shows, and the same yes opens its branch as a workspace. When Orca cannot open it the work stays the person's, and the panel says why. No agent of theirs starts by that yes: point 6 holds.
9. **Distribution.** `orca-catalog.json` at the root of this repository lists each release of the plugin with its commit and hash.

### Consequences

* Good, because Unfold's API gets nothing for Orca alone: the plugin uses the routes the browser, `unfold-mcp` and other apps use.
* Good, because Orca keeps the plugin up to date by itself and asks again only when it wants more access.
* Bad, because a change to a shared module needs `npm run shared:sync`, and people get it only with the next release of the plugin.
* Bad, because the plugin's worker runs outside Orca's sandbox, with the person's own rights.
* Bad, because Orca's plugins are in alpha and work in the desktop app only, not on its headless server.

### Confirmation

`apps/unfold/test/orca-plugin.test.ts`, `orca-connection.test.ts`, `orca-workspaces.test.ts`, `orca-own-steps.test.ts` and `orca-own-work.test.ts` run the worker with a stand-in Orca against the real server and real Git. `extensions/orca/src/panel.test.tsx` runs the panel on Orca's own test runner, which needs an installed Orca and so does not run in CI.

## Pros and Cons of the Options

### Unfold as a chat agent

* Good, because `unfold-acp-agent` exists and works in other editors too. It stays available beside the plugin.
* Bad, because a chat shows nothing until someone asks, and Orca itself answers an agent's permission requests when a person gives agents full access.

### Unfold's pages in Orca's browser

* Good, because nothing has to be built.
* Bad, because a page cannot open a worktree, count in the status bar or tell an agent which Work Item it works on.

## More Information

The how-to is [Use Unfold in Orca](../../../../docs/how-to/use-unfold-in-orca.md).

* 2026-12-30: Proposed with its implementation.
* 2026-12-30: Point 7 added, with version 0.2.0 of the plugin.
* 2026-12-30: Point 8 added, with version 0.3.0 of the plugin.
