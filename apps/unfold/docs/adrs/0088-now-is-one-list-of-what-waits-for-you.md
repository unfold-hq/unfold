---
status: proposed
date: 2026-12-26
decision-makers: Ryan Grippeling
review-by: 2027-03-26
---

# Now is one list of what waits for you

## Context and Problem Statement

Now is the first page a person sees. It grew one section at a time: what they handed off, what to decide, what is stuck, what could start next, what runs, what ended, and a line that counts it all. Each section answers a fair question. Together, with a dozen pieces of work, they fill more than three screens.

The sections overlap. A pull request somebody handed off stands under **Handed off by you**, under **Decide** and, a moment later, under **Recently ended**, with a different state in each. Every row repeats its Team, tracker number, repository, Round and spend, also when the spend is zero. The page offers more work to start while it says that there is no room for more reviews.

How does Now tell a person at a glance what they have to do?

## Decision Drivers

* The first line says whether something waits, and how much.
* Each piece of work stands on the page once.
* Every row reads the same way: what it is, what is needed, one button.
* What needs nobody asks for no attention.
* The layouts people use now stay as they are until this one has been judged.

## Considered Options

* One list of what waits, with the rest folded, behind a flag
* Shorten the sections of the loop one by one
* Let each person choose which sections they see

## Decision Outcome

Chosen option: **one list of what waits, with the rest folded, behind a flag**, because the trouble is the number of sections and the overlap between them, not the length of one.

| Before | Now |
| --- | --- |
| Day line, digest and stat row | One sentence with the number of the Now badge, and one line on what agents do |
| **Handed off by you**, **Decide** and **Unstick** | One list. What you handed off comes first within its kind |
| Three to six chips and facts per row | One sentence. The facts are behind the arrow of the row |
| Two to four buttons per row | One button. The others are behind the arrow |
| Every Work Item a spent shared budget stopped | One row, with **Try all again** |
| **Up next** with five tasks | A fold that says how many tasks agents can take |
| **In flight** with a budget meter | **At work**: a title and who works on it |
| **Recently ended** | A fold, without work that is already on the page |

The order of the list is the order in which a person unblocks the most: an agent off course, a question, a review, stopped work, a proposal, a task that could not start. Five rows stand open; the button under them counts the rest by kind.

The page uses the same records, buttons and counts as the other layouts. Ploeg and the HTTP contract do not change. The flag is `now.clear-page`, off by default, and excludes `now.loop` and `now.fleet`.

### Consequences

* Good, because a full day fits on about one screen.
* Good, because no two rows disagree about the same work.
* Bad, because spend is no longer on the first page. It stays on the Work Item and on Insights.
* Bad, because the questions a person asked before are only on their Work Items.
* Bad, because Now has four layouts until the experiment ends. The flag expires on 2027-03-26; then one stays.

### Confirmation

* `test/now-page.test.mjs` pins the count, the order, one row per Work Item, one primary button and a page without money.
* The `now` browser flow checks the page in the demo at desktop and phone width.

## Pros and Cons of the Options

### Shorten the sections one by one

* Good, because each step is small.
* Bad, because the same work keeps standing in several sections.

### Let each person choose their sections

* Good, because nobody loses anything.
* Bad, because everybody starts with too much and has to work to make it less.

## More Information

**Update, 2026-12-30.** This is now the only Now page. The owner asked for a complete front-end in one design, so the page moved to the shared components ([ADR 0109](0109-screens-arrange-shared-components-and-have-no-look-of-their-own.md)), the page beside it left Unfold and the flag `now.clear-page` is gone. What changed on the way:

* The first row that waits has the primary button of the page. **Start work** is a secondary button while something waits.
* Snooze is a small menu in the opened row. **Dismiss** is gone, because putting a row off does the same and brings it back.
* Rows somebody put off and refusals older than a week are folds at the end.
* Somebody whose agents did nothing yet reads the one step to take, and one row to practise.

**Update, 2026-12-26.** `now.loop` and `now.fleet` left Unfold ([ADR 0090](0090-an-unfinished-part-leaves-unfold-with-its-code.md)), so this flag excludes nothing any more. Up next and the hand-off sheet of the loop are on this page.

[ADR 0087](0087-the-work-item-page-answers-what-waits-for-you-and-whether-it-is-good.md) did the same for the Work Item page. [ADR 0056](0056-a-person-snoozes-rows-on-their-own-now-and-nothing-shared-changes.md) describes Snooze, which works here too.
