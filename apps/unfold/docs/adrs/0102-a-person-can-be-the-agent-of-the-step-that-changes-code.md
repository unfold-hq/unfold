---
status: superseded by ADR-0109
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# A person can be the agent of the step that changes code

## Context and Problem Statement

People work with agents in an app of their own, such as Orca or T3 Code, on their own computer and subscription. Unfold can follow such a session ([linked sessions](../../../../docs/how-to/link-claude-code-sessions.md)), but the work stays outside the Team: no test, no review and no pull request by Ploeg. Ploeg now lets a person do a Run that writes on their own computer (Ploeg ADR-0230).

Where does a person choose that, and how does the work get to their app and back?

## Decision Drivers

* Choosing yourself is as easy as choosing an agent.
* It works with any app, also one nobody built a connection for.
* Unfold never holds a login of the person's agent, and starts nothing on a computer.
* The person always sees whose turn it is.

## Considered Options

* The person is one of the agents of a step, and their computer fetches the work
* A button on every waiting task that moves it to a computer
* Unfold connects to the app and starts the agent there

## Decision Outcome

Chosen option: **the person is one of the agents of a step**, because people already choose there who does the work.

* **Where it is offered.** Where the agent is chosen, and in the list of a step that changes code, as **You, on your own computer**. Only when Ploeg offers it to the Team. It is never the default, and nobody can make a saved agent of it.
* **On the page of the task.** While it waits: **Take it** and **Give it to the agent**. After taking it: the branch, the task to paste, **Hand in**. Others read who has it.
* **The routes.** `POST /api/ploeg/work-items/:id/take`, `/hand-in` and `/give-back`. The last one is not called hand-back, because that is the end of a take-over ([Ploeg ADR-0142](../../../ploeg/docs/adrs/0142-a-person-takes-over-a-running-run-at-its-next-safe-point-and-hands-it-back-on-the-same-branch.md)). Unfold passes them on as the person, keeps nothing and shows Ploeg's refusals in plain words.
* **The computer fetches.** `/unfold:work` in the Claude Code plugin takes the step and starts an agent through the app's own command line. Each app is one small driver with two functions: find the clone, start the task. Orca is the first and the default, T3 Code the second, and the current checkout works without any app.
* **What counts as delivered** is what Ploeg finds on the forge. The report of the agent explains it and never proves it.

### Consequences

* Good, because testing, review, the pull request and the merge stay the same whoever built the change.
* Good, because a person without the plugin can do all of it on the page.
* Bad, because Ploeg cannot see or limit what the person's subscription spends. The screen says so where they choose it, and the figures of the task leave it out.
* Bad, because the person's agent has everything that person can reach on that computer. Only the person can start it, and only for work that waits for them.
* Neutral, because Unfold warns nobody about a collision between a person's session and a Run on their own computer: that session is the Run.

### Confirmation

* `test/own-computer.test.ts` covers the routes, who may use them and each refusal.
* `test/own-computer-view.test.mjs` covers the choice, the page in every state and what others see.
* `test/claude-code-work.test.ts` covers the script with Orca, T3 Code and the current checkout.
* `test/openapi.test.ts` checks the routes against their description.

## Pros and Cons of the Options

### A button on every waiting task that moves it to a computer

* Good, because it works after the start.
* Bad, because the task first has to stop for something, and because it is a second way to say who does a step.

### Unfold connects to the app and starts the agent there

* Good, because nothing has to run on the computer beside the app.
* Bad, because Unfold would hold a key to a person's computer, and because Orca's own remote start goes through its cloud service.

## More Information

* Ploeg's side is Ploeg ADR-0230. What a person sees and types is in [Do a task on your own computer](../../../../docs/how-to/do-a-task-on-your-own-computer.md).
* The command lines were tried on 2026-12-30 with Orca 1.4.327 and T3 Code 0.1.18. Orca adds a suffix to a branch that is in use, and T3 Code refuses a branch that exists, so both drivers first look for a worktree that already has it.
* Look at this again when Ploeg can limit what a person's subscription spends, or when an app offers a safe way to start work from outside the computer.
