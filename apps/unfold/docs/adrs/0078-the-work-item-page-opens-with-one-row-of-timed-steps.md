---
status: accepted
date: 2026-12-24
decision-makers: Ryan Grippeling
review-by: 2027-03-24
---

# The Work Item page opens with one row of timed steps

## Context and Problem Statement

A person opens a Work Item to see how far it is and whether something is asked of them. The page answered with a strip of four stages ([ADR 0038](0038-the-application-shows-unfold-and-is-organised-around-work.md)) and ten stat tiles in three groups ([ADR 0041](0041-the-work-item-page-shows-plain-figures-and-the-card-has-its-own-page.md)). On 2026-12-24 one ticket was followed from hand-over to pull request against a real Ploeg. The strip stood on "Execute" for all 72 seconds, up to four of the ten tiles read "Not reported", the same time appeared as 25, 26, 27 and 28 seconds under four names, and nothing said how long each agent took.

The owner had just used the build page of Cloudflare Workers and named what worked: every step with its own time, exactly the right information, not too much and not too little. That page shows one row of boxes, as wide as each step took, with the time and a check mark in it.

## Decision Drivers

* One look says what happened, what happens now and how long each part took.
* Only measured times. No percentage and no end time for work of unknown length.
* An unknown figure is no news and takes no space.
* The figures of ADR 0041 stay within reach.
* No change to Ploeg.

## Considered Options

* One row of timed steps in the status panel, with the figures folded under it
* Keep the four stages and add times to them
* Make the live view or the unified page the default
* The value stream chart at the top of the page

## Decision Outcome

Chosen option: **one row of timed steps in the status panel, with the figures folded under it**, because it answers the three questions in one place with data Ploeg already records.

1. The row shows the latest attempt: the wait for a worker, every agent in the order it worked, your review, and the merge. It takes the place of the stage strip of ADR 0038 on this page. The [stages](../../public/core/stages.js) stay the source of what comes after the agents, and the live view keeps showing them.
2. A box is as wide as its step took, with a smallest width. The time a person takes does not count for the widths.
3. The headline carries one total: from the hand-over to the last result of an agent.
4. One line under the headline names what is known: cost, checks, size of the change, approval. The three groups of tiles of ADR 0041 open under **All figures**.
5. A time under an hour shows its seconds, everywhere.
6. Below the decision, the delivery and the brief, every section is one row with its title and one line until someone opens it: the value stream, who did what, the audit log and the technical details. A section with nothing in it yet is a row with its button. What a person opens stays open on every Work Item in that browser.

### Consequences

* Good, because the first screen holds the state, the time per step and the next action, on a phone too.
* Good, because a slow step is visible without opening anything.
* Bad, because someone who used a tile daily, such as tokens, needs one more click, once: the browser remembers what a person opened.
* Good, because the page of a finished Work Item went from 3,974 to 2,041 pixels at 1,280 wide, measured on the same Work Item.
* Neutral, because the row cannot name an agent that has not been asked yet: Ploeg reports a Run when its Round opens, not the plan of the attempt.

### Confirmation

* [`test/work-steps.test.mjs`](../../test/work-steps.test.mjs) pins the steps, their times and widths for running, waiting, failed, stopped, repeated, merged and proposed work.
* On 2026-12-24 a ticket was followed again with the row in place, against the same Ploeg, at desktop and phone width.
* Reconsider when people open **All figures** on most visits, or when Ploeg reports the plan of an attempt.

## Pros and Cons of the Options

### Times in the four stages

* Good, because it is the smallest change.
* Bad, because one box still holds every agent, and that is where all the time goes.

### The live view or the unified page

* Good, because both exist behind a flag.
* Bad, because both draw more on the page, not less: a flight path, a dial and folds that need explaining.

### The value stream chart on top

* Good, because it is exact and shows every attempt.
* Bad, because a chart with an axis is read, not seen, and it does not fit a phone.

## More Information

[Browser UI](../browser-ui.md) describes the row as built. ADR 0038 and ADR 0041 stand: the stages still name where a Work Item is on lists, and the figures of ADR 0041 are the ones under **All figures**.

**Update, 2026-12-30.** There is no panel around the row any more ([ADR 0087](0087-the-work-item-page-answers-what-waits-for-you-and-whether-it-is-good.md)): it stands under the sentence at the top of the page, and **All figures** is folded at the end, under **On record**.
