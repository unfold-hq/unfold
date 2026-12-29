---
status: proposed
date: 2026-12-29
decision-makers: Ryan Grippeling
review-by: 2027-03-29
---

# A project lets several agents build one task and compares them

## Context and Problem Statement

A Team can offer several coding agents, such as OpenHands, OpenCode and Claude Code. Until now a project had one of them, and one start could pick one other. Whoever wants to know which agent does their work best has to start the same task by hand for each, and then put the pull requests, the times and the costs next to each other themselves.

How does a person let several agents do the same work, and see which did it best?

## Decision Drivers

* The choice belongs on the project, because it holds for all its work, also for tasks from a List.
* The comparison has to be fair: the same text, the same start and no agent that sees what another one does.
* Every agent costs money, so the cost is visible before the start and has a limit.
* One task stays one task for the person, however many agents build it.

## Considered Options

* Several agents on the project, each making a version of the task as a Work Item of its own
* One Work Item with several branches, judged by an agent
* Several projects or copied Lists, one for each agent

## Decision Outcome

Chosen option: **several agents on the project, each making a version as a Work Item of its own**, because everything Ploeg and Unfold already do for a Work Item, such as review, checks, budget and taking over, then works for each version without a change.

* **Choosing.** A project and the Start work sheet have a box for each agent the Team offers. The first ticked one is `agent`, the others are `versions`. The Team's own agent comes first when it is ticked. A start takes over what the project says, and the person can change it.
* **Cost.** The project's budget holds for each version. The sheet says how many times one attempt costs, with the amount when there is a limit. An AI client says the same in its confirmation, and a start permission counts each version as one job.
* **Versions.** Unfold asks Ploeg for the first Work Item and then for each other version with `versionOf` ([Ploeg ADR-0215](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0215-each-agent-that-builds-a-task-gets-a-work-item-of-its-own-and-they-are-versions-of-one-task.md)). For a task from a List, Ploeg makes them. A version that Ploeg refuses leaves the others running.
* **Independence.** The versions do not hear about each other. A coordinator passes nothing between them.
* **Comparing.** The page of each version shows all of them side by side: outcome, pull request, checks, size, agent time, Rounds, agent runs, cost and the Roles that kept another agent. Unfold gives no score and names no winner.
* **Choosing one.** The person merges one pull request. Ploeg then withdraws the others and closes their pull requests.
* **An older Ploeg.** `maxVersions` on the Team says how many versions Ploeg takes. Without it Unfold shows the list to pick one agent from, as before.

### Consequences

* Good, because comparing agents on real work takes a tick on the project instead of a day of copying.
* Good, because each version can be steered, sent back, taken over or cancelled like any other Work Item.
* Bad, because two agents cost up to twice as much, and most of that work is thrown away.
* Bad, because the lists of work show each version as a row of its own. The row names its agent.
* Bad, because versions compete for the same workers, so agent time compares better than the time from start to end.

### Confirmation

* `test/start-work.test.ts`, `test/start-permissions.test.ts`, `test/prepared-starts.test.ts` and `test/mcp-start-work.test.ts` cover starting with several agents, one that is refused, the cost in the confirmation and the count of a permission.
* `test/client-projects.test.ts`, `test/project-setup.test.ts` and `test/list-work.test.ts` cover the choice on the project and its Lists.
* `test/work-versions.test.ts` covers the comparison, and `test/work-versions-view.test.mjs`, `test/projects-view.test.mjs` and `test/start-work-view.test.mjs` what people see.
* `test/coordination.test.ts` covers that a coordinator keeps the versions apart.

## Pros and Cons of the Options

### One Work Item with several branches, judged by an agent

* Good, because the lists of work show one row.
* Bad, because a Shift, its budget, its Rounds and its pull request are one each per Work Item in Ploeg, and all of them would have to become several.
* Bad, because an agent that judges its own kind adds cost and doubt, while a person has to merge anyway.

### Several projects or copied Lists, one for each agent

* Good, because it needs no change.
* Bad, because a tracker task becomes one Work Item only, so the tasks have to be copied, and nothing puts the results together.

## More Information

* The hosted demo and the local demo keep one agent for each task, because their work is illustrative and a comparison of agents that never ran would invent results.
* Re-evaluate when people compare agents often enough to want numbers over many tasks, such as how often each agent's version is merged.
