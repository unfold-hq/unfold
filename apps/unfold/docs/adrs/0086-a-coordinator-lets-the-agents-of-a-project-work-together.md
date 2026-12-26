---
status: proposed
date: 2026-12-26
decision-makers: Ryan Grippeling
review-by: 2027-03-26
---

# A coordinator lets the agents of a project work together

## Context and Problem Statement

A project is often many tasks that belong together: a prototype that was written out as Stories, or an application built from nothing. Ploeg runs each task on its own. The agent of the exam form does not know that another agent just named the table, asks a person what was answered an hour ago for another task, or guesses.

How do agents that work on one project reach each other, without losing what makes a Run safe and without a person as the messenger?

## Decision Drivers

* Ploeg does not change (scope freeze). Its [ADR-0124](../../../ploeg/docs/adrs/0124-agents-communicate-through-a-blackboard-of-four-owned-sources-that-ploeg-reads-at-a-version-vector.md) lets agents share what is written down, not talk to one another.
* A channel alone helps little. In a [benchmark with two agents in one codebase](https://arxiv.org/html/2611.00314) the agents chose the right subjects and then read messages late or never. In [another](https://arxiv.org/html/2607.28430), messages that arrived while an agent worked raised the share of solved tasks from 51.6% to 62.1%.
* Repetition does harm. [Groups of agents get worse](https://arxiv.org/pdf/2612.24280) when each repeats what all of them know.
* A coordinator contains mistakes: agents without one [amplified errors 17.2 times, with one 4.4 times](https://research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/).
* What an agent says is not what a person decided, however it is worded.
* A person can read back everything that was said.

## Considered Options

* A coordinator in Unfold that carries messages over Ploeg's own notes, answers and resumes
* A mailbox or chat between agents
* One agent that plans and gives work to others
* A person as the messenger

## Decision Outcome

Chosen option: **a coordinator in Unfold**, because every road it needs exists in Ploeg, each with its checks, budget and audit.

1. **A person switches it on** for one Client Project, for 30 days. It acts as that person with their rights and ends with their access, when they become a viewer, or when they or a colleague who may change the project stop it.
2. **Who is who.** Each task that can start gets one note: the other tasks that are not finished, how to reach them, and what is settled. After that it gets only what is new.
3. **Agents address each other** with what they have: the questions in the report of a Run (Ploeg ADR-0121). A text that starts with `To #<work item id>:` is for that task. To `next_run` it is a message and the sender goes on. To `person` it is a question and the sender waits. The other agent answers the same way.
4. **What is settled reaches all.** A person's answer to a question, something a person tells every agent, and what a merged task delivered go to every other task, also to one that starts later. Notes reach a running agent within minutes.
5. **It answers what is settled already.** The sources are those decisions, the goal and brief of the project, approved Stories, answered questions of a Refinement, the text of the other tasks and what their agents reported. A model looks for the answer through an Ask on the Work Item, so the allowance of the Team pays and caps it. Every quote has to stand word for word in the source it names, which code checks. A second call sees only the question, the answer and the quotes and has to agree. Otherwise the question stays with a person.
6. **Shown first, or sent.** The person who switches it on chooses. Sent answers stop at two for one task: a task that keeps asking is not clear.
7. **It says who speaks.** Every text starts with "From the project coordinator in Unfold. No person typed this.", and names and quotes the agent whose words it carries. Unfold leaves such texts out of what it reads as a person's wishes, and an answer from an agent never becomes a decision.
8. **It survives.** Messages are in `project_messages` before Ploeg is asked anything, and every command has an id derived from the message, so a restart repeats nothing.

It never merges, starts a task, changes what a task asks for or raises a budget.

### Consequences

* Good, because agents hear about each other while they work, and a person answers a question once.
* Good, because nothing new can reach an agent: the roads and their limits are Ploeg's.
* Good, because the page of the project shows every message with who said it.
* Bad, because an agent speaks only at the end of a Run. A message goes in within minutes and comes out when the Run ends.
* Bad, because Ploeg records and shows every note and answer as one of the person it acts for. The text says otherwise; the record can only once Ploeg knows a coordinator as a sender.
* Bad, because a question the coordinator can answer still calls a person first: Ploeg parks the task and Unfold sends the notice before the answer is found.
* Bad, because a person who sees only some Teams of a project is told on the page how many messages are hidden from them, while the agents of those Teams read what is settled in the whole project.
* Neutral, because a small model finds fewer answers. It leaves a question to a person rather than guess.

### Confirmation

* `test/coordination.test.ts` drives the loop against a stand-in for Ploeg: introductions, messages, questions between tasks, decisions, merged work, both modes, the limit of two, a restart, Ploeg out of reach and the end of an account.
* On 26 December 2026 the loop ran against a real Ploeg (its HTTP server, engine and PostgreSQL) with a script in place of the agents. A message reached a Run that was working, a question between two tasks was answered and the task went on with that answer in its briefing, and what a person decided reached the others. This proves the roads, not how well a model uses them.
* The same day Qwen3.5 9B looked for answers to seven questions with three sources. Three were settled: it answered two, with the right quotes, and missed one. It left the four that nothing settled to a person.
* The browser flow `coordination` covers the page at 1440 and 390 pixels.
* Reconsider when Ploeg has its own sender for a coordinator or lets a Run speak while it works, or when more than one in ten answers it sent is corrected by a person.

## Pros and Cons of the Options

### A mailbox or chat between agents

* Good, because it is direct, and coding assistants on one machine work this way.
* Bad, because messages grow with the square of the number of agents, and each has to decide to read them.
* Bad, because Ploeg's worker and every harness would need it.

### One agent that plans and gives work to others

* Good, because it suits work nobody has cut into tasks yet.
* Bad, because the tasks here come from a person or approved Stories, and their order from the tracker. A second planner would be a second truth.

### A person as the messenger

* Good, because nothing can go wrong unseen.
* Bad, because it is the work people hand off agents to avoid.

## More Information

The [HTTP contract](../contracts/api.md#agents-that-work-together) has the routes. Related: [ADR 0083](0083-a-person-corrects-a-running-agent-with-one-sentence.md), [ADR 0085](0085-unfold-refines-a-prototype-with-its-own-model-key.md).
