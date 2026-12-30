---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# The top of a Work Item holds the one thing it is about

## Context and Problem Statement

[ADR 0087](0087-the-work-item-page-answers-what-waits-for-you-and-whether-it-is-good.md) opens the Work Item page with one sentence that says where the work stands. That sentence named the reason Ploeg recorded. The owner opened a Work Item that asked a question and got an answer. The page said "Stopped: an answer, no change" with **Try again** beside it, then the steps, then what the agent is built from. The answer itself stood two screens further down.

The owner liked what the page shows and how it looks, and asked on 2026-12-30: what should I be looking at? They also asked for a button on the page that really opens the work in their own Claude Code, Unfold Desktop or Orca, and where to read the skills behind "14 more".

What does a person see first on a Work Item, and what can they press there?

## Decision Drivers

* One thing on the page is the reason somebody opened it. It has to be on the first screen, also on a phone.
* The sentence is for a person and not for the engine: it says what is asked, in words that make sense without knowing Ploeg.
* A press finishes what the page asks for. A person is not sent to another application to say that an answer was good.
* Everything else stays. The owner wants it there, only not in front.

## Considered Options

* The top of the page holds the words the work turns on, with the buttons for them
* A summary by a model at the top of every page
* Fewer parts on the page

## Decision Outcome

Chosen option: **the top of the page holds the words the work turns on, with the buttons for them**, because those words are already on record: the agent's question, its answer, or the change to look at.

| The Work Item | The sentence | What stands under it | The first button |
| --- | --- | --- | --- |
| An agent asks something | Who asks, such as "The builder asks you" | The question and the field for the answer | **Send answer** |
| An agent changed nothing and answered | "The agent has an answer for you" | The answer | **This answers it** |
| A change waits for a review | "Ready for your review" | Where to look and what to do there | **Open pull request** |
| The work stopped | What happened, such as "The reviewer still wants changes" | Why, in one sentence | What fixes it |
| Agents work | What they are at | Nothing is needed | none |

* **No reason codes in the sentence.** Every reason has a sentence that starts with who or what it is about. "Stopped:" is gone.
* **An answer ends the work.** **This answers it** finishes the Work Item in the name of the person. Where Ploeg finishes the task of merged work it finishes this one too, and otherwise the page says that the task is still open in its tracker ([Ploeg ADR-0236](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0236-a-person-takes-an-answer-and-that-finishes-the-work-item.md)). **Say what is missing** starts the agents again with what the person writes. The page says that these are the agent's words and that nobody checked them.
* **Go on yourself** stands beside the first button whenever the work waits for a person. Its dialog starts with Claude Code, which opens in the terminal or in the Claude app with the task and the last report as a prompt that is not sent yet. Unfold Desktop, Orca, T3 Code, VS Code and a terminal follow, and at the end **I'll do this myself** for the whole task. While agents work it stays under **More**.
* **What an agent opened.** The skills of an agent show which of them it opened, read from its transcript, with the ones it did not open one press away. A list too long to show at once opens in place.
* **The agent that worked last stays open** under the steps, except when a change waits to be judged. Then the change comes first.

### Consequences

* Good, because the question or the answer is on the first screen of a phone.
* Good, because work that asked a question ends in Unfold with one press.
* Good, because the way into a person's own app is a button they see and not a menu entry.
* Bad, because a Claude Code link cannot choose the branch. The prompt names it, and Claude Code switches to it after the person sends the prompt.
* Bad, because Claude Code finds the clone by itself only for a repository on GitHub. For another forge it opens in the home folder and the prompt names the repository.
* Neutral, because an older Ploeg cannot take an answer. The page then leads to the tracker, as before.

### Confirmation

* `test/ploeg-view.test.mjs` and `test/blackboard.test.mjs` cover the sentence, the words under it and the first button for each case.
* `test/answer-taken.test.ts` covers the route, its refusals and an older Ploeg.
* `test/open-in.test.mjs` covers every link, what each carries and the limit of a Claude Code link.
* `test/opened-skills.test.mjs` covers which skills count as opened.

## Pros and Cons of the Options

### A summary by a model at the top of every page

* Good, because it could weigh several facts against each other.
* Bad, because it costs money and time on every page, and it can be wrong about the one thing a person acts on.

### Fewer parts on the page

* Good, because less competes for attention.
* Bad, because the owner uses those parts and asked to keep them. Order was the problem, not the amount.

## More Information

* Changes the second and fourth point of ADR 0087 and the place of **Open in…** in [ADR 0099](0099-a-work-item-opens-in-the-app-a-person-works-in.md). The rest of both stays.
* Claude Code's links: [Launch sessions from links](https://code.claude.com/docs/en/deep-links), read on 2026-12-30.
* Re-evaluate when people take an answer and start the same question again soon after, or when Claude Code's links can name a branch.
