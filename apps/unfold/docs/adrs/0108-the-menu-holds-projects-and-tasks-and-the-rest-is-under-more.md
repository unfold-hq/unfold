---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# The menu holds projects and tasks, and the rest is under More

## Context and Problem Statement

The sidebar had fifteen entries. Seven of them are lists of the same work cut in another way: Work, Take on, Proposed, Runs, Activity, Insights and Sessions. A person who opens Unfold wants to know what waits, go on in a project, or take the next task. The projects themselves were not in the menu, although work is now asked for and followed there ([ADR 0107](0107-a-project-is-a-conversation-that-puts-work-ready.md)).

What belongs in a menu that people use all day?

## Decision Drivers

* Fewer things to read before the one a person needs.
* What waits is visible from every page, per project.
* Nobody loses a page or an address they use.
* No warning gets hidden.

## Considered Options

* Projects in the menu, and the pages people seldom open under **More**
* Remove pages that show the same work in another way
* Let every person arrange their own menu

## Decision Outcome

Chosen option: **projects in the menu, and the pages people seldom open under More**, because it makes the menu short today without taking a page away that somebody may use.

* **The menu.** Now, Projects with the projects at hand under it, Tasks, Refine, and Reports for whoever answers those. Then More and Settings.
* **A project shows how much waits on the person there.** The count follows the rules of Now, so what a person set aside leaves both.
* **More** holds Work, Take on, Proposed, Runs, Agents, Activity, Insights, Status and Sessions. It stays as the person left it, and opens by itself on a page it holds. Closed, it carries a dot while a session needs the person or new work cannot start.
* **On a phone** the bottom bar holds Now, Projects, Tasks, Take on and More.

Every address stays, and the command palette still lists every page.

### Consequences

* Good, because five entries are left to read, and the projects a person works in.
* Bad, because Runs and Insights are one press further away until More has been opened once.
* Neutral, because seven lists of the same work still exist. Which of them can go is a decision for later, on how often they are opened.

### Confirmation

`test/client-projects.test.ts` covers which projects Now names, `test/counts.test.mjs` the counts, and `scripts/browser/shell.mjs` the menu on a phone and the pages under More.

## More Information

This replaces the navigation list of [ADR 0038](0038-the-application-shows-unfold-and-is-organised-around-work.md). Look at it again when most people keep More open, or when a page under it is hardly opened at all.
