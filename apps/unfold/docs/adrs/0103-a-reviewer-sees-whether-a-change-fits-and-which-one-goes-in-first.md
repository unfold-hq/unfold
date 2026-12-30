---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# A reviewer sees whether a change fits, and which one goes in first

## Context and Problem Statement

Agents that work at the same time change the same files. Unfold already said so at the review ([ADR 0082](0082-a-reviewer-is-told-where-to-look-first.md)): "2 other changes wait for review in the same file. Decide which goes in first." That is a warning with homework. Most changes that share a file go in without a problem, and nothing on the page helps the reviewer choose for the ones that do not.

Ploeg can merge a pull request on trial with the other open ones before it hands the work over (Ploeg ADR-0226, proposed, off by default). It gives the result with the Work Item. What does Unfold do with it?

## Decision Drivers

* A reviewer needs one of three answers: it fits, that one goes first, or nobody knows.
* An answer about an older commit is worse than none.
* A colleague's pull request counts as much as an agent's.
* Without that Ploeg, or for a Team that has it off, the page stays as it is.

## Considered Options

* Show the order Ploeg found, as long as it is about the newest commits
* Let Unfold merge on trial itself
* Hold back the merge button until the first one is in
* Keep naming the shared files only

## Decision Outcome

Chosen option: **show the order Ploeg found, as long as it is about the newest commits**.

1. **A pair, read from both sides.** Ploeg records a trial on the pull request that was delivered last. [`merge-order.ts`](../../src/review/merge-order.ts) therefore looks at both Work Items and takes the newest trial of exactly these two commits.
2. **Four words.** `fits`, `after`, `before` and `unknown`. A moved commit, a pull request nobody tried and a Ploeg without trials are all `unknown`, which reads as before: the shared files and "decide which goes in first".
3. **A conflict counts in any file.** Without a trial a shared test or document says nothing, so Unfold leaves it out. A conflict in one is still a conflict, so with a trial it is named.
4. **Where.** The other change that goes first is the first thing under **Look here first** that is about other work, and it asks for attention. That this one goes before another does not: there is nothing to do but merge it. A change that fits beside every open one gets a line under **Before you merge**. A row of Now says the most important of these.
5. **It holds nothing back.** A person may merge in another order. Then the other one has to be brought up to date, which Ploeg can have an agent do.

### Consequences

* Good, because the reviewer no longer has to find out the order.
* Good, because "fits" is a result with two commits behind it.
* Bad, because two changes can go in cleanly and still be wrong together. The page asks the reviewer to check that, and the checks of a merge queue or train find what tests can find.
* Bad, because a colleague's pull request that was opened after the last delivery is unknown until the next one.

### Confirmation

* `test/merge-order.test.ts` pins the order from both sides, that an older commit never reads as "fits", conflicts in any file, a pull request without a Work Item and the texts.
* `test/ploeg-merge-state.test.ts` pins that the order reaches Now and the Work Item from what Ploeg sends.
* Reconsider when reviewers merge in another order than shown in more than one in five cases.

## Pros and Cons of the Options

### Let Unfold merge on trial itself

* Good, because it would work for every Team at once.
* Bad, because Unfold has no clone and no forge credential of its own, and the agent that could still repair it has left.

### Hold back the merge button

* Bad, because the merge happens on the forge, and because a person can have a reason for another order.

## More Information

The [HTTP contract](../contracts/api.md) has `order` and `fits`.
