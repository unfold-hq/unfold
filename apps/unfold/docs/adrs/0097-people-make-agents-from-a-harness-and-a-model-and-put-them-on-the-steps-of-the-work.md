---
status: proposed
date: 2026-12-29
decision-makers: Ryan Grippeling
review-by: 2027-03-29
---

# People make agents from a harness and a model, and put them on the steps of the work

## Context and Problem Statement

A Team works in steps: one agent builds, another tests, another reviews. Which program and which model do a step is a setting of the installation. A person can choose another harness for a whole task ([ADR 0093](0093-a-project-lets-several-agents-build-one-task-and-compares-them.md)), but not for one step, and the model is nowhere to be seen. People also mix up the two: they read "Claude Code" and think that a Claude model does the thinking, while it may run on any model the gateway offers.

How does a person decide who does which step, and see what that agent is made of?

## Decision Drivers

* Every step can have another agent, and the agents are interchangeable.
* The harness and the model are two choices, and the screen always shows both.
* An agent has more than those two: instructions, skills, tools and limits.
* Results belong to the agent as it was when it did the work.
* A Team keeps deciding what a step may reach and spend.

## Considered Options

* An agent is something people make and keep in Unfold, and put on steps
* A harness and a model as two loose fields for each step
* Agents live in Ploeg, and Unfold shows them

## Decision Outcome

Chosen option: **an agent is something people make and keep in Unfold, and put on steps**, because then it has a name to talk about, it can be used again, and its results can be counted.

* **What an agent is.** A harness that does the work and a model that does the thinking, with instructions, the skills and tools it keeps, the most a step may cost and the longest it may take. It does one step of one task. An empty model leaves the model to the step. An agent belongs to a Tenant.
* **Versions.** Every change to the settings makes a new version, and Unfold keeps the old ones. Another name does not make one. Removing an agent takes it out of the lists and keeps its versions.
* **Putting it on a step.** A step is a Role in the plan of a Team. Whether a step may change code is a fact of the step and not of the agent. A step only takes a harness and a model its Team offers it; Unfold says which of the two is missing. What the agent keeps of skills and tools never adds to what the step has, and its limits only lower those of the step.
* **Standing on a step.** An agent stands on a step of a Team's work, in every project or in one, and a person can choose another for one task. The nearest choice counts: the task, then the project, then every project, then the Team. A project can also leave a step to its Team.
* **Work without a person in front of it.** Tasks of a List and work an AI client starts get the agents that stand on the steps. Ploeg keeps them on the binding of the List, so Unfold changes the bindings when an agent or a placement changes, as the person who made the change. A List they may not change keeps the agents it had, and Unfold says so until somebody who may sends the Lists along.
* **Other agents for some work.** A person writes lines below the steps: a label, and who does which step of the tickets that carry it. The first line that fits decides, and a step it does not name keeps who stands there. The lines of a project go before those of every project, which still hold for the labels the project has no line for. Only tickets of a List carry labels, so a start by a person or an AI client does not look at the lines: whoever starts it can choose there. Ploeg decides when it takes the ticket on ([Ploeg ADR-0223](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0223-a-tracker-binding-may-choose-other-agents-for-the-items-that-carry-a-label.md)), so Unfold does not read labels itself.
* **Trying an agent.** Somebody who doubts between two agents puts the second one on trial: it does the step too, for the next five tasks. A step that only reads gets a second verdict that is kept and does not count, so nothing changes for the work. A step that changes code gets a second version of the task, because two agents cannot write on one branch. The trial of a project goes before the one of every project, which does not hold where the project chose somebody itself. Ploeg takes the agent along and counts the tasks ([Ploeg ADR-0224](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0224-an-agent-is-tried-next-to-the-one-that-stands-on-a-role-for-a-number-of-tasks.md)), because work from a List starts without Unfold. An AI client's start takes no trial along: what it costs then is not what the person agreed to. A trial never puts an agent on a step by itself; a person does.
* **An agent that no longer fits** its step, because the Team stopped offering its harness or model, is left out. The step stays with the Team instead of stopping the work.
* **When it gets stuck.** An agent names who goes on: a person, or one other agent of its Tenant. That agent goes on once, on the same branch, and when it gets stuck too a person is asked; its own choice for that does not count then. Where it cannot do the step, a person is asked at once. The choice says nothing about how the agent itself works, so it makes no new version and its results keep counting. Ploeg hands the step over ([Ploeg ADR-0222](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0222-a-role-whose-run-ends-stuck-goes-on-once-with-the-agent-a-person-chose-for-that.md)).
* **What Ploeg gets.** Unfold sends everything the agent brings along with the Work Item, with `<id>@<version>` as its reference ([Ploeg ADR-0218](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0218-a-choice-for-a-role-also-carries-the-instructions-skills-tools-and-limits-of-the-consumers-agent.md)). A later change therefore never alters work that was started.
* **Who.** Whoever may change projects may make agents, and only in the browser, because agents do what the settings say. While tenancy is enforced an agent works only in the repositories of its own Tenant.
* **Several agents on one task.** Each version of a task has its own builder, so a step that changes code cannot have one agent of its own then. The steps that only read can. A harness somebody chooses for the whole task goes before the agent that stands on a step that changes code.
* **An older Ploeg.** Without `skills` on the Roles of the Teams read Unfold offers no steps and says that Ploeg needs an update. Agents can be made all the same.

### Consequences

* Good, because people talk about "Careful builder" and not about a harness key and an alias.
* Good, because every result names the version of the agent it is about.
* Bad, because an agent that changes does not change work that waits in the queue. The person sees which version works on it.
* Neutral, because what ADR 0093 called agents on the screens is now called harnesses. The word agent means what a person made.
* Neutral, because a Team still decides what can be chosen. Adding a harness, a model, a skill or a tool to a step stays with whoever runs the installation.

### Confirmation

* `test/agents.test.ts` covers making, changing and removing agents, versions, who may do it, the steps of a Team, and what Ploeg gets when work starts with agents on its steps.
* `test/agents-view.test.mjs` covers the screen that makes an agent, the explanation of each harness, and the choice for each step of a start.
* `test/hand-over.test.mjs` covers which Run went on where an agent got stuck.
* `test/agent-team-view.test.mjs` covers the screen that puts agents on the steps, and what it says when an agent or a List does not follow.
* `test/agent-placements.test.ts` covers which agent stands where, who may change it, and the Lists that follow; `test/project-setup.test.ts` follows a List from the placement to its binding in Ploeg.
* `test/agent-placements.test.ts` and `test/agent-lines-view.test.mjs` cover the lines for tickets with a label: which one a List gets first, what a person can write and what the screen says.
* `test/agent-trials.test.ts` and `test/agent-trials-view.test.mjs` cover which trial holds where, starting, stopping and going on with one, what came of it, and what the screens say.
* `test/openapi.test.ts` checks the routes against their description.

## Pros and Cons of the Options

### A harness and a model as two loose fields for each step

* Good, because there is nothing to make first.
* Bad, because every start and every project repeats the same choices, and instructions, skills, tools and limits have no place.
* Bad, because a result is about a combination nobody gave a name.

### Agents live in Ploeg

* Good, because every consumer of Ploeg would see the same agents.
* Bad, because Ploeg would get a second thing that decides what a Run reaches, beside the Team, with rights and screens of its own.

## More Information

* 2026-12-29: the owner approved the concept with agents, steps and results, and asked to build it. This record waits for the owner's acceptance.
* Built: agents with their versions, the screen that makes them, the choice for each step of a start, the names of the chosen agents on the page of a task, and agents that stand on the steps of a project or of every project, with their screen. [ADR 0098](0098-results-say-how-often-an-agent-was-right-the-first-time.md) says how the results of each agent, and of each harness with a model, are measured.
* 2026-12-29: the choice who goes on when an agent gets stuck is built, as the approved concept has it.
* 2026-12-29: other agents for the tickets with a label are built, from the same concept.
* 2026-12-29: trying an agent next to the one that stands on a step is built, from the same concept.
* Re-evaluate when people want more than one agent in line after a stuck one, or when people want an agent to use something its step does not have.
