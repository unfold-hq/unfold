---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# Every action of an agent is one quiet line

## Context and Problem Statement

A person who opens the log of a Run wants to know what the agent did and where it went wrong. The log gave each tool call a clock time, an icon, a title and often a path or a command, and it showed the title as the harness sent it: "bash", "Read", a whole shell line, or a sentence the agent wrote. Reading it meant translating every line, and eight files read after each other took eight lines.

Claude shows the same information as a list that reads at a glance: a dim verb, a bright object, one line each, an arrow only where something opens, and one line for a group of alike actions. Which parts of that list fit work that runs for an hour on a cluster, where failures and changes matter most?

## Decision Drivers

* A person understands a line without knowing the tool or the harness behind it.
* What went wrong and what changed stand out, and nothing else does.
* Every harness gives the same list, because Ploeg records them in one format (Ploeg ADR-0090).
* Unfold never claims more than the transcript says.

## Considered Options

* One line per action in Unfold's words, from the recorded call, with groups
* The title each harness sends, in a quieter style
* A sentence per action written by a model

## Decision Outcome

Chosen option: **one line per action in Unfold's words**, because the call itself holds what is needed. The titles of a harness differ per harness and are often only the name of a tool. A model costs money for every action, takes time and can be wrong about what happened.

* **A verb and an object.** "Read `cart/total.js`", "Ran tests `npm test`", "Searched for roundHalf". The verb is dim and the object bright. While the agent works, the last line is in the present tense.
* **The agent's own label leads** where it wrote one for a command or a search. A file is named by its path. A label that starts with a verb which claims a result, such as "Fix" or "Verify", stays as the agent wrote it.
* **The most telling command leads** when one call holds several, and the others are counted: "Committed fix: round up and 2 more".
* **An arrow only where something opens.** The whole command, the output, the clock time and how long it took are inside.
* **Failures stand open** and say Failed. A failed line never disappears in a group, and folded earlier lines say how many errors they hold.
* **Groups.** Three or more calls after each other that only read or search are one line. Calls that say the same are one line with their number.
* **At the right** stands only what a person compares: the lines an edit added and removed, whether tests passed, and a duration of a minute or more.
* **What the agent says** stands in the same list, between what it did.

Left out on purpose: an icon and a clock time on every line, and small pictures beside an action, because a transcript holds only text. A film of the result is with the change, not with the action.

### Consequences

* Good, because every harness reads the same, and the line on the Work Item that says what an agent is at uses the same words as its list.
* Good, because a Run of thirty calls fits on one screen, with its one failure open.
* Bad, because the words come from rules about programs and tools. A command Unfold does not know reads "Ran" with the command itself.
* Bad, because a clock time is one press or a hover away. The stages of a Run keep theirs.

### Confirmation

`test/action-words.test.mjs` covers the words, `test/action-lines.test.mjs` the groups and what counts as trouble, and `test/action-list.test.mjs` what the list shows and escapes. The workbench stories under Components / Action list are checked at every width in both themes.

## More Information

* The list is [`components/action-list.js`](../../public/components/action-list.js), its words [`core/action-words.js`](../../public/core/action-words.js) and its lines [`core/action-lines.js`](../../public/core/action-lines.js).
* What a command does comes from the same rules as the [Activity of a Run](../../public/core/activity.js).
