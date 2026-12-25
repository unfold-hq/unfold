---
status: proposed
date: 2026-12-25
decision-makers: Ryan Grippeling
review-by: 2027-03-25
---

# A reviewer reads the words and amounts that change next to the task

## Context and Problem Statement

The person who asked for a change is often not the person who can read its code. A product owner of a shop knows that the apple pie costs € 15.95 from 1 February, and cannot see that the pull request says `appleCents: 1559` and `new Date(2027, 2, 1)`, which is 1 March.

[ADR 0082](0082-a-reviewer-is-told-where-to-look-first.md) names the files to look at first, and says itself what it misses: "rules see names, not meaning". The agent's own account describes what it meant to do, not what it typed. The agent reviewer is one more model: in our trials with a small open model it approved a planted error in an amount. Screenshots depend on the agent taking them ([ADR 0054](0054-a-work-item-shows-its-walkthrough-and-approve-only-nudges-when-steps-are-unticked.md)).

How does someone who does not read code check a change against what they asked for?

## Decision Drivers

* What a person needs to judge is on the page, in words: texts, prices, percentages and days.
* Nothing on it is an opinion. A text either stands in the change or it does not.
* Nobody sees code through Unfold that the forge would not show them.
* It works for every Team without a model or a key, and Ploeg does not change (scope freeze).
* It says what it cannot see, so silence is never read as approval.

## Considered Options

* Read the texts, amounts and days out of the diff, and compare them with the task
* A model that explains the diff in plain language
* Ploeg sends the diff to Unfold with the rest of the Work Item
* Only screenshots and previews

## Decision Outcome

Chosen option: **read the texts, amounts and days out of the diff, and compare them with the task**, because it answers the question a product owner has, and every line of it can be checked against the change itself.

1. **Whose eyes.** Unfold reads the open pull request with the reader's own linked GitLab account (`links.gitlab`, scope `read_api`), at the moment they open the page. The forge decides what they may see. Nothing is stored and nothing passes between two people. Someone without a link reads what linking gives them, with a button that brings them back to this Work Item. Someone the forge refuses is told so. Viewers get nothing, because a viewer can be a client.
2. **What counts.** [`readable-text.ts`](../../src/review/readable-text.ts) takes from each changed line the text a person can read, amounts with the name of what they belong to, and days. It knows markup and components, translation files, data files and ordinary code. It leaves out tests, documentation, generated files, logs, comments, imports, SQL, class names and everything else only a machine reads.
3. **Before and after.** [`wording.ts`](../../src/review/wording.ts) pairs what a change takes away with what it puts in place, by the line around it, by name and by likeness. A text that only moved is no change.
4. **Next to the task.** The task's own words decide:

    | In the change | In the task | The page says |
    | --- | --- | --- |
    | A text | The same words between quotes | **In the task** |
    | A text | Nearly the same words between quotes | **The task says "…"** |
    | An amount or day | The same amount or day | **In the task** |
    | An amount or day | Others of its kind, but not this one | **Not in the task, which names …** |
    | Anything else | Nothing to compare with | Nothing |

    A difference comes first in the list. It is a question, not a verdict: a repair may need an amount the task never named.
5. **One button sends the differences back.** It opens the Send back dialog with a text that names each one. The person reads and changes it before it goes.
6. **It says what it did not read**: how many lines changed without a word or an amount in them, how many files the forge found too large, and that the list is cut at 200.
7. **GitLab first.** A link provider offers this through `changes` in [the registry](../../src/link-providers/registry.ts). GitHub and Forgejo have no personal link in Unfold yet, so the part does not show there.

ADR 0082 keeps its own rule, "no diff and no file content". Those points go into notices and are the same for everyone, so they stay on names. This part shows content, so it asks the forge as the person who reads.

### Consequences

* Good, because a wrong price, a wrong month and a text that is almost right are visible to the one person who knows.
* Good, because it needs no agent, no model and no setting on the repository.
* Bad, because a change in how something is calculated has no words in it. The page counts those lines and cannot judge them.
* Bad, because a task that names no text, amount or day gives nothing to compare with.
* Bad, because every opened review costs one to five reads of GitLab as that person.
* Neutral, because on public projects of others it found something to read in 32 of 76 merge requests, and in 33 of 40 of our own ([record](../../../../docs/research/2026-12-25-reading-words-and-amounts-from-real-changes.md)).

### Confirmation

* `test/wording.test.ts` pins what is read from each kind of file, what is left out, how before and after are paired, and every row of the table above.
* `test/wording-part.test.mjs` pins what the page says, what it escapes, and that only someone who may send work back gets that button.
* `test/links.test.ts` pins that every read is made with the person's own token and that no other host is asked.
* Reconsider when GitLab renames the merge request diffs, or when people who use it say that more than one in five differences is wrong.

## Pros and Cons of the Options

### A model that explains the diff

* Good, because it can explain a calculation.
* Bad, because the reader cannot check it, and a model that misses `1559` also leaves it out of its explanation.
* Neutral, because it can be added behind the same part later, marked as a model's opinion.

### Ploeg sends the diff

* Good, because it works for every forge at once and needs no linked account.
* Bad, because everybody who sees the Work Item would then see its code, whatever the forge allows them.
* Bad, because it changes Ploeg's contract during the scope freeze.

### Only screenshots and previews

* Good, because a picture is the most direct answer.
* Bad, because a picture shows one screen in one state, and nobody sees `1559` on a page about 1 February before that day.
* Neutral, because ADR 0054 stays as decided: screenshots for now, no preview per pull request. This part does not replace them.

## More Information

[Review an agent's pull request](../../../../docs/how-to/review-an-agent-pr.md) shows the part in use, and the [HTTP contract](../contracts/api.md) has the answer. The personal GitLab link and its scope come from [ADR 0016](0016-sign-in-and-link-your-own-accounts.md).
