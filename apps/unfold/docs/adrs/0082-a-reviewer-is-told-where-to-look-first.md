---
status: proposed
date: 2026-12-25
decision-makers: Ryan Grippeling
review-by: 2027-03-25
---

# A reviewer is told where to look first

## Context and Problem Statement

[ADR 0081](0081-a-running-agent-that-goes-off-course-calls-a-person.md) asks who looks at the work of an agent. The one person who always does is the reviewer: agents never merge. A reviewer gets a finished pull request, often on a phone, with the agent's own account of it and a verdict of another agent. In our own trial with a small open model that second agent approved a planted error in an amount.

The box **Ready for your review** listed what Unfold could not confirm: no verdict, no CI state, no tracker link. That is about the evidence, and it reads nearly the same for every pull request. It does not say which part of this change deserves the ten minutes a reviewer has.

How does Unfold say where to look, without another opinion a person has to check?

## Decision Drivers

* A reviewer reads two or three things, not ten, and stops reading a list that always says something.
* Everything in it can be checked in the diff within a minute.
* It works for every Team: no model, no key, nothing to switch on, and the same answer twice.
* Ploeg does not change (scope freeze).

## Considered Options

* Rules over the changed files, the task and what the agents did
* A model that reads the diff and writes a review guide
* A risk score per pull request
* Leave it to the agent reviewer

## Decision Outcome

Chosen option: **rules over the changed files, the task and what the agents did**, because each point is a fact with the file or the Run behind it.

1. **What is read.** The paths Ploeg reads from the forge for the newest commit of the open pull request, the title and description of the task, and the courses of the Runs ([ADR 0080](0080-the-plane-flies-as-high-as-a-run-is-on-course-and-the-flight-stays.md)). No diff and no file content.
2. **What is named**, in this order. [`look-first.ts`](../../src/review/look-first.ts) holds the rules:

    | Point | When |
    | --- | --- |
    | A crossed tripwire | A Run was at least 50 % off course for it |
    | Test files removed | Any |
    | Work outside the task, or a reviewer that changed files | A Run was at least 50 % off course for it, and no person said it is fine |
    | Other changes that went into the same branch after the agents finished | They touch the same code file, or the same kind of place: access, money or the database. Any other later change is left out: a busy repository always has one |
    | A place **the task does not mention**: files that can hold secrets, access, money, the database, the CI pipeline, what agents are told, deployment, dependencies, and the paths a repository calls sensitive | Any |
    | A push without a test run | Only when CI reported nothing |
    | Secrets, access, money or the database when the task does ask for it | Any |
    | A big change | From 600 lines or 25 files |
    | No test changed with it | Code changed and no test file did |

3. **The task decides what is unexpected.** A change to the pipeline is ordinary when the task is about the pipeline and worth a look when it is about a date. Words in English and Dutch, and a file the task names, count as mentioned.
4. **Silence is an answer.** With nothing to name, the page says how many files were looked at and that nothing stands out. Files Ploeg does not know yet are never guessed: the page says so and asks again after a minute.
5. **Later changes are named by their task**, because the person who asked for both knows whether "New prices" matters to "Invoice". One button sends the work back with those names filled in; the person reads the text before it goes.
6. **Where.** On top of the decision box of a Work Item that waits for a review or a merge, three points with the rest behind a fold. Each file links to its own place in the pull request's changes, and each Run to its log. The review notice opens with the first point, because on a phone or in chat a reviewer goes straight to the forge.
7. **It changes nothing.** It blocks no merge, sends nothing to the forge and stores nothing.

### Consequences

* Good, because a reviewer starts at the riskiest file with one tap.
* Good, because the rules can be read, tested and argued with.
* Bad, because rules see names, not meaning. A wrong amount in a file called `helpers.ts` gets no point.
* Bad, because a short task mentions little, so more is called unexpected than with a full description.
* Neutral, because on 212 merged pull requests of our own seven in ten gave no point ([record](../../../../docs/research/2026-12-25-where-to-look-first-on-real-pull-requests.md)). The point about later changes would have shown on 19 of 120, on a night with several agents at work at once.

### Confirmation

* `test/look-first.test.ts` pins every rule with a path that must match and one that must not, the order, the links of three forges, and what is said when nothing is known.
* `test/notify-handed-off.test.ts` pins that the review notice carries the first point and goes out without it when the look fails.
* Reconsider the rules when reviewers of outside Teams say that more than a third of the points were not worth the look, after fifty reviewed pull requests.

## Pros and Cons of the Options

### A model that reads the diff

* Good, because it understands what changed.
* Bad, because it is one more agent opinion to check, and the small model we tried missed exactly the error that mattered.
* Neutral, because it can be added later behind the same part, marked as a model's opinion.

### A risk score

* Good, because it sorts a list.
* Bad, because "72" does not say where to look. The [card](0041-the-work-item-page-shows-plain-figures-and-the-card-has-its-own-page.md) already has rarity for sorting.

### The agent reviewer

* Good, because it already reads the diff, and its findings stay on the page.
* Bad, because it does not say what a person should look at, and a Team can run without one.

## More Information

[Review an agent's pull request](../../../../docs/how-to/review-an-agent-pr.md) shows the part in use, the [HTTP contract](../contracts/api.md) has the answer, and [notifications](../operations/notifications.md) the notice. `cards.rules.repositories` sets the test, documentation and sensitive paths of a repository.
