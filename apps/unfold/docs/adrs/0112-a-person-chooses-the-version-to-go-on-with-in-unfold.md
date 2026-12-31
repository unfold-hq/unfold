---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# A person chooses the version to go on with in Unfold

## Context and Problem Statement

Several agents can build one task, and the page of the work puts their versions side by side ([ADR 0093](0093-a-project-lets-several-agents-build-one-task-and-compares-them.md)). Choosing one of them meant merging it on the forge. The owner compared the versions of five tasks and asked for something else on 2026-12-30: choose which of the three becomes the pull request, and then go on with that one.

Between comparing and merging there is work: a colleague reviews, an agent handles a comment, somebody checks a test environment. How does a person say which version all of that is about?

## Decision Drivers

* The choice stands where the person compares, so nobody has to remember a number between two applications.
* After it, the person is on the page of the one version that counts, and that page works as for any other work.
* A wrong choice must be easy to change, because people choose before they know everything.
* Unfold does not merge. Merging stays on the forge.

## Considered Options

* A button per version in the comparison, which asks once and leads to the page of the chosen version
* A choice on a page or sheet of its own
* Choosing on the forge, with a label or a comment on the pull request

## Decision Outcome

Chosen option: **a button per version in the comparison**, because the person already has everything in view there that the choice depends on.

* **The button.** The last row of the comparison has **Go on with this one** for each version with a pull request. It asks once, because the choice reaches others: the other pull requests are closed, agents that still work stop, and the tracker task gets a comment. The question says exactly that, with the names of the agents and the number of the pull request.
* **Afterwards.** The person lands on the page of the chosen version. Its pull request is ready for review, and it is the version the task goes on with, so notes, corrections and sending back work as always. The comparison says who chose it and when.
* **Another choice.** Every other version keeps its button until one is merged. Ploeg opens its pull request again.
* **Before the choice.** The pull requests are drafts. The page of each version says **Choose the version to go on with** in place of **Ready for your review**, and its first button leads to the comparison. The lists and notifications say it too.
* **Unfold gives no advice.** It shows the facts of each version and names no winner, as in ADR 0093.
* **Who may.** Whoever may change the work. A viewer reads who chose.
* **An older Ploeg.** `awaitsChoice` on a Work Item says that Ploeg takes a choice ([Ploeg ADR-0233](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0233-a-person-chooses-which-version-of-a-task-to-go-on-with-and-the-others-stop.md)). Without it the row is absent and the page says to merge the version you want, as before.

### Consequences

* Good, because the team sees one ready pull request per task, from the moment somebody chose.
* Good, because the person who compares can finish the choice there.
* Good, because merging without choosing still works and means the same as before.
* Bad, because the page of a version that was not chosen stays, as withdrawn work, in the lists of finished work.
* Neutral, because an AI client cannot choose. It has the facts, but the choice is the person's, and nobody asked for it yet.

### Confirmation

* `test/work-versions.test.ts` covers which versions can be chosen, for whom and with which Ploeg.
* `test/version-choice.test.ts` covers the command, every refusal in words and the route.
* `test/work-versions-view.test.mjs` covers the row, the question, the words on the page of a version and what an older Ploeg shows.

## Pros and Cons of the Options

### A choice on a page or sheet of its own

* Good, because it could hold more, such as the changes next to each other.
* Bad, because it repeats the comparison one click further away.

### Choosing on the forge, with a label or a comment on the pull request

* Good, because reviewers are already there.
* Bad, because each forge needs its own way, and the forge shows one version at a time.

## More Information

* Adds to [ADR 0093](0093-a-project-lets-several-agents-build-one-task-and-compares-them.md), of which the rest stays.
* The demo has no versions, for the reason given there.
* Re-evaluate when people often choose a second time for one task, or ask to see the changes themselves side by side.
