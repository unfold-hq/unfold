# Reading words and amounts from real changes

Date: 25 December 2026. This is a record: it says what the rules of [Unfold ADR 0084](../../apps/unfold/docs/adrs/0084-a-reviewer-reads-the-words-and-amounts-that-change-next-to-the-task.md) read from changes that were really merged, and what was changed because of it.

> **Method.** Three sets. (1) 76 merged merge requests of five public projects on gitlab.com: an Android app, a server panel, a mailing list manager, a website and GitLab itself, read through GitLab's API with their diffs. (2) 40 merged pull requests of `unfold-hq/unfold`, with the diffs made by git. (3) 13 merge requests that agents made in our simulated shop. Each diff went through the rules with the title and description as the task, because the ticket behind a public change is not known.

## How much there is to read

| | Public projects | Unfold | Simulated shop |
| --- | --- | --- | --- |
| Changes | 76 | 40 | 13 |
| With at least one text, amount or day | 32 | 33 | 7 |
| More than the six that show at once | 13 | 23 | 0 |
| More than 200, where the list is cut | 5 | 1 | 0 |
| Longest reading | 180 ms | 76 ms | 7 ms |

The five long ones are translations: one batch from a translation service holds up to 1,201 texts. The changes without anything to read were upgrades, pipelines, tests and refactorings.

## Whether it is right

* **What it lists.** Read by hand against the diffs, the lists hold the texts people see, with few that they do not. What remained was mostly a key or a technical word of two parts.
* **What it compares.** With the first rules a single common word in the task matched a label with the same word. After asking for two words, or for quotes, six texts and amounts in 116 real changes read "In the task" and none was called different.
* **What it finds.** Five tickets went through the simulated shop, where a person plays the agents by hand. Three errors were planted in two of the changes. The account of the change that a reviewer reads described each as correct, as a real agent does when it does not know. The rules named all three:

| The task | The change | What the page said |
| --- | --- | --- |
| Apple pie € 15,95 | `cents: 1559` | Not in the task, which names € 15,95 |
| From 1 February 2027 | `new Date(2027, 2, 1)` | 1 Mar 2027. Not in the task, which names 1 February 2027 and 31 January |
| "… vers voor je." | "… vers voor jou." | The task says "… vers voor je." |

A discount of 15 % that the task asked for read "In the task", and the removal of a product from a list read "No text, amount or date changes".

## What changed because of it

* A day the day after the last one in the task is not called different: code often says "until" where a person says "up to and including".
* A month in JavaScript counts from zero, so the page shows the day a visitor gets, not the numbers in the code.
* A text that only moved is left out. In a large refactoring it was most of the list.
* Lines without a word or an amount are counted and said, because the rules cannot judge them.

## Laravel, which the first three sets did not hold

The first real use on Laravel code showed code in the list on three of five tickets: lists of CSS classes, the line that names a PHP class, and function calls. The first three sets held no Laravel, so a fourth one was read the same day: 81 merged merge requests of public Laravel projects on gitlab.com.

| Laravel, 81 changes | First rules | Now |
| --- | --- | --- |
| Texts listed | 8,032 | 7,577 |
| Lines that name a class, enum, trait or interface | 124 | 0 |

Four fifths of these texts come from one change that adds a library with its translations. The texts that went away were read through, and all of them were code. The public projects of the first set give the same lists as before. In Unfold's own changes four lines went away: a selector, a header and two sentences that compare amounts with `>=`.

* A PHP file is read as a page only when its name or the diff shows markup. In a class, only what stands between quotes can be a text.
* A list of CSS classes is recognised by its words, because in Laravel it often stands in an enum or a condition and not in `class="…"`.
* A tag is read past the arrow of a PHP call, so `->` no longer ends it halfway.

Still listed: comments inside a style sheet that PHP writes out as a string.

## What it does not show

Whether the calculation around an amount is right, whether a text shows at the right moment, and whether something is missing that the task asked for. The task was a title and a description here; how often a real ticket has quotes, amounts or days in it was not measured.
