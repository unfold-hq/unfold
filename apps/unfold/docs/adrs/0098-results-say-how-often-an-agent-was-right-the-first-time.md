---
status: proposed
date: 2026-12-29
decision-makers: Ryan Grippeling
review-by: 2027-03-29
---

# Results say how often an agent was right the first time

## Context and Problem Statement

People choose an agent for each step of the work ([ADR 0097](0097-people-make-agents-from-a-harness-and-a-model-and-put-them-on-the-steps-of-the-work.md)), and each agent is a harness with a model. To choose well they need to see how each one does, on the step it does and in their own work. Public benchmarks say little about that: they measure other code, other tasks and no reviewer.

Which figure says how good an agent is on a step, and when is there enough work to say it?

## Decision Drivers

* The figure is about real work, and nobody has to fill anything in.
* It means the same for a builder, a tester and a reviewer.
* People see harness and model apart, so nobody takes the one for the other.
* A failure of a machine is not a failure of an agent.
* A few tasks never look like proof.

## Considered Options

* Right first time: did the next step, or on the last step a person, send the work back
* Merged or not
* A score a model gives to the work
* A score people give to the work

## Decision Outcome

Chosen option: **right first time**, because the steps after an agent already judge its work, and that judgement is in Ploeg's records.

* **What is judged.** For each task, step and agent the first Run counts. Later rounds on the same task are repairs of that Run, so they add to its time and cost and are not judged on their own.
* **By whom.** By the next step that gives a verdict, whether that is a test or a review. Asking for changes means that the work was not right. Nobody comes after the last step, so there people judge: when somebody asked for changes, pushed or started the work again before the merge, it was not right.
* **Not judged** is a step that reads the task before anything is built. What the later steps say is about the change, so its agent has time and cost and no figure for right first time.
* **What cannot be judged yet** waits: work before the next verdict, and a pull request nobody merged. A pull request closed without a merge says nothing about the last step.
* **What counts against an agent.** Getting stuck and failing. A node, model gateway or lease that failed does not, and neither do cancelled, yielded and shadow Runs.
* **Time and cost** are what one task typically took on the step, repairs included: the median, so that one long task does not change the picture. A cost that is not settled is left out and is never shown as zero.
* **Two tables.** Per version of an agent, and per harness with a model, whoever chose them. A changed agent starts again, because its results belong to the agent as it was.
* **Enough work.** Under five judged tasks the screen says **Too few** and marks nothing as best. It never says that a difference is proven.
* **How far back.** 30 days, because models and harnesses change quickly.
* **What people see.** Only work of their own Teams and Tenants. The figures are about agents and never about people.
* **The demo** shows example figures and says so. They have no cost, because the demo calls no model.

### Consequences

* Good, because the figure needs no extra model call and no extra click.
* Good, because the reviewer is measured too: one that lets through what people then change is seen.
* Bad, because a lenient next step makes the step before it look better. The table for the next step shows that step's own figure beside it.
* Bad, because tasks differ. An agent that only gets hard work looks worse, and the screen cannot correct for that.
* Neutral, because results per agent need a Ploeg that says which agent did a Run. With an older one the page says so, and harness and model count all the same.

### Confirmation

* `test/agent-results.test.ts` covers what is judged and by whom, what does not count, the median of time and cost, versions, and that a person only gets results of work they may see.
* `test/agent-results-view.test.mjs` covers both tables, the marks, too few tasks, missing costs and an older Ploeg.
* `test/openapi.test.ts` checks the route against its description.

## Pros and Cons of the Options

### Merged or not

* Good, because it is simple and final.
* Bad, because work that people repaired for an hour counts as good, and because it says nothing about one step.

### A score a model gives to the work

* Good, because every task gets a figure at once.
* Bad, because it costs money for each task, and because a model judges its own kind of work kindly.

### A score people give to the work

* Good, because it can say more than right or wrong.
* Bad, because few people keep doing it, and then the figure is about who bothered.

## More Information

* 2026-12-29: the owner approved the concept with agents, steps and results, and asked to build it. This record waits for the owner's acceptance.
* Re-evaluate when a Team has a step whose verdict people often overrule, or when 30 days hold too little work for most installations.
