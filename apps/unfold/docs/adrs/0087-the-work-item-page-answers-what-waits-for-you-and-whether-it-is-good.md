---
status: proposed
date: 2026-12-26
decision-makers: Ryan Grippeling
review-by: 2027-03-26
---

# The Work Item page answers what waits for you and whether it is good

## Context and Problem Statement

The Work Item page grew one part at a time. The one-page version (`work.unified`) shows a flight, a course in percentages, four instruments, a time axis for agents and people, a review ring, answers from the record, a cost card and three views. Each part is correct. Together they leave the reader to work out what matters, and several say the same thing in another form.

A person opens a Work Item with one of two questions: does something wait for me, and is this change good? A build page of a hosting provider shows how little that needs: one row of steps with their time, and one log that ends at the error.

How does the Work Item page answer those two questions at a glance?

## Decision Drivers

* The first thing on the page says whether you are needed, with the button that fits.
* Every fact stands on the page once, in words a person who does not write code can read.
* What nobody reported is never shown as good, bad or zero.
* The page people use now stays as it is until this one has been judged.

## Considered Options

* Build the page again around the two questions, behind a flag
* Improve the parts of the one page one by one
* Copy the build page as it is

## Decision Outcome

Chosen option: **build the page again around the two questions, behind a flag**, because the trouble is the number of parts and not one of them.

| Before | Now |
| --- | --- |
| Flight, stages and review ring | One row of steps per attempt, each as wide as its time |
| Course in percentages | **Kept to the task**: yes, or what went wrong and when |
| Spend, time, tokens and files as instruments | Three figures, each with a sentence that says what it means |
| Ploeg and people on a time axis | People and agents as lines of one log |
| Answered from the record | The sentence at the top |
| Log, Result and Trace | One log, and **Is it good?** with what was asked next to what was delivered |
| Your Claude Code with two amounts | A folded card. The list price of linked sessions stands apart and says that nobody on a plan pays it |

The page uses the same records, buttons and boxes as the other two. Ploeg and the HTTP contract do not change. The flag is `work.clear-page`, off by default, and excludes `work.live-view` and `work.unified`.

### Consequences

* Good, because the answer and its button are the first thing on the page.
* Good, because an error stands open in the log at the moment it happened.
* Bad, because three versions of one page exist until the experiment ends. The flag expires on 2027-03-26; then one stays.
* Bad, because the flight, which people recognise, is not on this page.
* Neutral, because a film of the change has a natural place under **Is it good?**, and Ploeg does not report one yet.

### Confirmation

* `test/work-page.test.mjs` pins the sentence at the top, the four answers, the cost in words and the log.
* The `work` browser flow opens the page in the demo at desktop and phone width.
* `npm run test:workbench` checks the page in every state, width and theme.

## Pros and Cons of the Options

### Improve the parts one by one

* Good, because each step is small.
* Bad, because no part goes away, so the page keeps saying things twice.

### Copy the build page as it is

* Good, because developers know it.
* Bad, because a build has no reviewer, no task and no cost, and a review needs all three.

## More Information

**Update, 2026-12-30.** This is now the only Work Item page. The owner asked for a complete front-end in one design, so the page moved to the shared components ([ADR 0109](0109-screens-arrange-shared-components-and-have-no-look-of-their-own.md)), the page beside it left Unfold and the flag `work.clear-page` is gone. What changed on the way:

* The sentence at the top replaces every box that said where the work stands: why it waits, an agent off course, taking control, work a person does themselves. The page has one primary button.
* The row of steps has the agents in it and stays in its place at the top ([ADR 0100](0100-the-steps-of-a-work-item-show-their-agents-and-what-each-was-given.md)).
* The film, **Look here first**, the words that change and the reviewer's findings stand together under **Is it good?**
* **Tell or ask** is one field that says who reads the words and what that costs.
* What only the other page showed is folded at the end, under **On record**: every figure, the Value stream, delivery, sessions of people, who did what, activity and execution details.
* The bar that kept the button at the bottom of a phone is gone, because the button now stands on the first screen.

**Update, 2026-12-26.** `work.live-view` and `work.unified` left Unfold ([ADR 0090](0090-an-unfinished-part-leaves-unfold-with-its-code.md)), so this flag excludes nothing any more.

[ADR 0080](0080-the-plane-flies-as-high-as-a-run-is-on-course-and-the-flight-stays.md) describes the flight, which stays on the other two pages.
