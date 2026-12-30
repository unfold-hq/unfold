---
status: proposed
date: 2026-12-29
decision-makers: Ryan Grippeling
review-by: 2027-03-31
---

# Agents reach each other while they work, first within their Epic

## Context and Problem Statement

[ADR 0086](0086-a-coordinator-lets-the-agents-of-a-project-work-together.md) gives a project a coordinator. An agent speaks only at the end of a Run there, so what it decides in its first ten minutes reaches the others after an hour. Ploeg's ADR-0220 changes that: a working agent says something at once, and is told something between two of its steps. Ploeg passes no message on by itself. It lists what agents say in the Work Item's detail and leaves it to a consumer who gets it.

Who gets what an agent says while it works?

## Decision Drivers

* A message reaches the agents it concerns while it can still change what they build.
* Every message costs each reader part of its context, and [groups of agents get worse](https://arxiv.org/pdf/2612.24280) when each repeats what all of them know.
* What an agent says is not what a person decided.
* Nothing of one client reaches the work of another, and between two projects of one client a person decides.
* An Unfold with an older Ploeg, or with this switched off there, works as before.

## Considered Options

* Circles: the task an agent names, else its Epic, else the project
* Everything an agent says goes to the whole project
* Only messages that name a task are passed on

## Decision Outcome

Chosen option: "**circles**", because an Epic is the group of tasks a person already said belong together.

1. **One task.** A message that names a Work Item goes to that one: by the id it was shown, or by the id or title in the tracker. When that task waits for an answer from the one that speaks, the message is the answer and the task goes on.
2. **The Epic.** A message without a name goes to the tasks of the same Epic, also to one that starts later. A task without an Epic has no nearer circle than the project, so its message goes to the whole project. The Epic is the tracker's, read from Ploeg's delivery facts and kept for ten minutes.
3. **The project.** What a person decided and what a merged task delivered goes to every task, as before. An agent's words never become that.
4. **The client.** A person who tells every agent something can tick that the other projects of the same client hear it too. Only projects with a coordinator get it. Nothing an agent says crosses a project.
5. **Never.** Another client gets nothing. The versions of one task ([ADR 0093](0093-a-project-lets-several-agents-build-one-task-and-compares-them.md)) never hear each other, also after one of them stopped.
6. **At most twelve things for one task.** What comes after that, and a message for a task that is not there, stays on the page of the project with the reason.
7. **The introduction changes with it.** It names the tasks of the same Epic first and tells an agent to say it at once. With a Ploeg that does not let agents talk while they work it reads as before, and the page says so.

The coordinator still looks every 20 seconds and Ploeg's worker asks every ten, so a message is there within about half a minute.

### Consequences

* Good, because a name, a format or a fault reaches the agents that build on it while they build.
* Good, because a question between two tasks can be answered without either Run ending.
* Good, because every message, also one that was not passed on, is on the page of the project.
* Bad, because an agent can act on a message it misread. It is marked as a colleague's words, and the review of its pull request is still what decides.
* Bad, because one more read per task is needed for its Epic.
* Neutral, because a project without Epics works as one circle.

### Confirmation

* `test/coordination.test.ts`: a question and its answer while both tasks work, a waiting task that goes on, a message that stays in its Epic, a task that starts later, versions, a name nobody has, the limit of twelve, an older Ploeg, and two projects of one client beside one of another.
* The browser flow `coordination` shows the messages at 1440 and 390 pixels and ticks the other project.
* Not done yet: one Epic with real agents, once with this and once without. Compare the questions people got, the merge conflicts, the spend and how often a review sent nothing back. Without a difference in the first two, take it out.

## Pros and Cons of the Options

### Everything an agent says goes to the whole project

* Good, because nobody misses anything.
* Bad, because in a project of forty tasks each message is read forty times.

### Only messages that name a task are passed on

* Good, because it costs the least.
* Bad, because an agent often does not know who needs what it found.

## More Information

The [HTTP contract](../contracts/api.md#agents-that-work-together) has the routes. This adds to ADR 0086 and replaces nothing in it but the moment at which an agent can speak.
