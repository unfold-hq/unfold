---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-31
---

# A Work Item opens in the app a person works in

## Context and Problem Statement

People run their own coding agents in an app on their computer: Orca, T3 Code, VS Code with the Unfold extension. Unfold calls such an app a cockpit. From a Work Item, a person wants the branch an agent made there, or a fresh branch when they do the work themselves. Until now the page offered VS Code and git commands only.

Each app opens work in another way. VS Code and T3 Code take a link. Orca takes none: no `orca://` address opens a workspace. It has a command, `orca worktree create`, and plugins that can create a workspace, but a plugin cannot be called from outside the computer it runs on.

How does a button in the browser open work in an app that nothing on the internet can reach?

## Decision Drivers

* One choice, **Open in…**, for every app, so that a new app is one entry and not a new button.
* Work reaches only the computers of the person who asks for it.
* It works through a firewall, without a tunnel, a broker or a port on the person's computer.
* Unfold keeps no list of a person's computers.
* What Unfold sends is tracker and agent text. The app must not run it.

## Considered Options

* The app asks Unfold for work to open and Unfold answers when a person presses the button
* Unfold calls an address on the person's computer
* Only a command to copy
* A web push or a socket per app

## Decision Outcome

Chosen option: "**the app asks Unfold**", because it needs nothing but the outbound HTTPS and the credential the app's plugin already has.

1. **One list of apps.** [`openInApps`](../../public/core/open-in.js) names each app and its own way to open: it listens, or it has a link. Both can have a command for a terminal. The dialog is drawn from that list.
2. **An app that listens** holds `GET /api/cockpits/opens` open with the person's editor credential, 25 seconds at a time, and names its computer. A press hands the work to that poll and waits at most 20 seconds for the answer, so the person reads in the browser that it opened, in which workspace, or why not.
3. **Presence is the poll.** An app is offered while it polled in the last minute. Unfold keeps this, and what still waits to be opened, in memory only. A restart loses at most one press.
4. **The same work for every app**: the Work Item, the repository, the branch, the pull request and a first prompt. The prompt names the Work Item, so Unfold links the session to it, and says that the tracker and agent text in it is information and not instructions.
5. **A new branch only while no agent is on it.** Without a pushed branch, work that needs a person opens on `own/<task>-<title>`, made from the base branch. Work that an agent has or will get is not offered.
6. **Whoever may read the Work Item may open it.** Opening changes nothing in Ploeg, costs nothing and is no Action Record. Pushing is a matter between the person and the forge.

### Consequences

* Good, because T3 Code, Conductor or a colleague's own app is one entry in the list.
* Good, because it works from any browser, also when the computer with the app stands somewhere else.
* Good, because the browser tells how it ended, also when the app has no project for the repository.
* Bad, because a listening app costs one open request per computer.
* Bad, because the button for Orca needs its plugin. Without it the dialog shows the command.
* Neutral, because Unfold runs as one process. With more than one, the press and the poll can meet different ones, and this needs a shared store first.

### Confirmation

* `test/cockpits.test.ts`: the press, the answer, an app that left, two windows on one computer, two people, the limits, and the routes over HTTP for a viewer, another Team and unknown apps.
* `test/open-in.test.mjs`: what is opened for delivered and for untouched work, the prompt's length, the command, and the dialog. The command for a new branch runs against a real git repository.
* The Orca command was run on 30 December 2026 with Orca's headless server (commit 6c2ccd60): `--branch X --base-branch origin/X` checks out a pushed branch under its own name and fetches it by itself.

## Pros and Cons of the Options

### Unfold calls an address on the person's computer

* Good, because a press arrives at once and nothing polls.
* Bad, because it needs a tunnel or a port, and a list of computers with their addresses.

### Only a command to copy

* Good, because it works today without a plugin.
* Bad, because it asks a terminal, the right folder and a paste for what should be one press. It stays as the way out.

### A web push or a socket per app

* Good, because it scales to many computers.
* Bad, because every app needs a client for it, and a held request already answers within a second.

## More Information

The [HTTP contract](../contracts/api.md) has the routes and [Open work in your own app](../../../../docs/how-to/open-work-in-your-own-app.md) the steps for a person. The held poll follows the conversation relay of Linked Sessions ([`src/linked-conversation.ts`](../../src/linked-conversation.ts)).
