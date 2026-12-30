---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-31
---

# A person has the open tasks of a List compared and sets their order in the tracker

## Context and Problem Statement

Two tasks that change the same part of a product each get an agent, and the second pull request conflicts with the first. Ploeg can let an agent fit its work beside the pull requests that are open (Ploeg ADR-0226), and a reviewer reads which one goes in first ([ADR 0103](0103-a-reviewer-sees-whether-a-change-fits-and-which-one-goes-in-first.md)). Both act once the work is done twice.

Before an agent starts it is cheaper: Ploeg holds a task whose tracker says that it waits on another (Ploeg ADR-0123). But somebody has to see that two tasks belong after each other. In a List of forty tasks written by several people, nobody reads them side by side.

Who finds the tasks that change the same part before agents start, and who decides their order?

## Decision Drivers

* A person decides the order, with one click and not by typing it over in the tracker.
* The order is where everybody already looks, and works when Unfold is away.
* Most tasks do not touch each other. A proposal that is wrong half the time is not read the third time.
* What one person may see in the tracker does not reach another through Unfold.
* Nothing is sent to a model that nobody asked for.

## Considered Options

* A person has a List compared, and a click sets the waits in the tracker
* Unfold compares every new task by itself and sets the waits
* Tasks claim the files they expect to change
* The person who refines the work writes the order down

## Decision Outcome

Chosen option: "**a person has a List compared, and a click sets the waits in the tracker**".

1. **When.** Only when a person presses the button on the page of the project. Nothing runs by itself.
2. **What is read.** At most 60 open tasks of the List, the ones that changed last: title and the first 1,500 characters of the description. They are read with the person's own linked account and go to the model that [Refine](0085-unfold-refines-a-prototype-with-its-own-model-key.md) uses, with its checker when one is set. The page names the model and where the text goes. Work that is finished is left out.
3. **What counts.** The model names the part that tasks change together and copies from each task the words that show it. A task whose words do not stand in it is dropped, and a group with one task left is no group. The words are on the page, so a person can judge without opening the tracker.
4. **The order.** The model proposes it. Unfold corrects it where it cannot be: a task an agent already works on goes first because it cannot wait any more, and waits that are in the tracker are kept, so that tasks never wait on each other in a circle.
5. **One task instead of two.** When tasks ask the same, or one has no use without the other, the advice is to make them one task. Unfold does not merge them: that changes what somebody asked for. The person does it in the tracker, or lets them wait on each other after all.
6. **The click.** It sets what each task waits on in the tracker, with the person's own account, so the tracker says who did it. Before each one Unfold reads again whether an agent has started and whether the tracker holds the other order by now, and stops when so.
7. **What is kept.** A check stays in memory for a day, for the person who asked. It holds the words of a client's tasks and was read with one person's rights. What lasts is in the tracker.
8. **Where.** On Lists of trackers that Unfold can tell what a task waits on, today ClickUp. It shows nothing without a model, and nothing until an administrator switches on the flag `projects.task-order`.

### Consequences

* Good, because two tasks that would conflict are never worked on at once, and no agent does the work twice.
* Good, because the order holds without Unfold: it is the tracker's own, and anyone can take it away there.
* Bad, because tasks that wait take longer. Only a person can weigh that, so it is never set by itself.
* Bad, because a model can miss two tasks that change the same part, and name two that do not. What it misses is met later, by Ploeg and at the review.
* Bad, because a restart of Unfold forgets a check that nobody acted on. Another one costs a minute.
* Neutral, because Unfold compares what tasks say and not the code. A task of one line says little about what it will change.

### Confirmation

* `test/task-order.test.ts`: words that do not stand in the task, a task that started, finished work, waits that are there already, a circle, a turn made in the tracker since, a second click, another person, a day later, and a model and a tracker that refuse. Unfold talks to a real HTTP server in place of ClickUp there.
* The browser flow `task-order` shows a proposal and sets it at 1440 and 390 pixels.
* Not done yet: a real List of at least thirty tasks with a real model. Count how many groups a person agrees with. Under three out of four, it stays off.

## Pros and Cons of the Options

### Unfold compares every new task by itself and sets the waits

* Good, because nobody has to think of it.
* Bad, because a wrong wait holds up work without anyone having chosen it, and a tracker full of waits nobody set is one nobody believes.

### Tasks claim the files they expect to change

* Good, because it needs no model.
* Bad, because nobody knows the files before the work starts. Ploeg's record of December has the numbers: 358 of 613 pull requests shared a file with another open one, and 83 had a conflict.

### The person who refines the work writes the order down

* Good, because it is the best moment, and Unfold already does so for Stories that come from one prototype.
* Bad, because it does not see the tasks that others put in the same List.

## More Information

* Routes: [The order of tasks](../contracts/api.md#the-order-of-tasks).
* This adds to ADR 0085 and ADR 0103 and replaces nothing in them.
