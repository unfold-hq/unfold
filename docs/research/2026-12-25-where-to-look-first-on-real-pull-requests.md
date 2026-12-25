# Where to look first, checked on real pull requests

Date: 25 December 2026. This is a record: it says what the rules of [Unfold ADR 0082](../../apps/unfold/docs/adrs/0082-a-reviewer-is-told-where-to-look-first.md) name on pull requests that were really reviewed and merged, and what was changed because of it.

> **Method.** The newest merged pull requests of the two public repositories, 93 of `unfold-hq/unfold` and 119 of `ploeg-hq/ploeg`, read through GitHub's API: title, description, changed files with their status, and lines. Agents wrote nearly all of them. Each was put through the rules twice, once with only the title as the task and once with the title and the first 900 characters of the description. CI counted as passed and the Runs' own remarks were left out, because these pull requests did not come from Ploeg Runs. One person's reading, by Claude, decided whether a point was right.

## How often it speaks

| | Unfold, title only | Unfold, with text | Ploeg, title only | Ploeg, with text |
| --- | --- | --- | --- | --- |
| Pull requests | 93 | 93 | 119 | 119 |
| No point | 65 | 69 | 76 | 77 |
| One point | 16 | 16 | 31 | 36 |
| Two or three points | 12 | 8 | 12 | 6 |

With the text of the task, 146 of 212 (69 %) give no point and none gives more than two.

## What it names

| Point, with the text of the task | Unfold | Ploeg | Right? |
| --- | --- | --- | --- |
| A big change | 14 | 25 | Yes: 600 lines or 25 files and more. It says how big, not that something is wrong |
| No test changed with it | 5 | 13 | Yes, and mostly fine: a script, a style or a chart value |
| Access, not mentioned | 3 | 2 | Yes in 4 of 5: the file that decides who may call a route or how a worker signs in. One was a chart test value about a password |
| Deployment, not mentioned | 4 | 2 | Yes, and small: a chart's version, lock file or schema, and one worker image |
| Database, not mentioned | 0 | 2 | Yes: a migration behind a title about webhooks or pausing |
| Dependencies, not mentioned | 2 | 0 | Yes |
| Access or secrets, mentioned | 4 | 4 | Yes |

## What changed

* **"Checkout" is no longer about money.** In these repositories, and in most that use Git, it is a Git checkout.
* **A network policy is no longer about access of people.** The word "policy" matched it.
* **A test or a document about money or access is not a point.** Only the code is.

## What this does not show

* No pull request here had an error planted in it, so this measures noise, not what is missed.
* Both repositories are ours and keep good titles. A task of one line in an outside team's tracker mentions less, and the two title-only columns are the better guess for it.
* The remarks of the Runs are pinned by tests and were not seen on these pull requests.
