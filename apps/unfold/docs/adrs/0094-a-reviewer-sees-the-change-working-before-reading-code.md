---
status: proposed
date: 2026-12-29
decision-makers: Ryan Grippeling
review-by: 2027-03-31
---

# A reviewer sees the change working before reading code

## Context and Problem Statement

A person who is asked to review an agent's pull request reads an account the agent wrote about itself, and then has to find a place where the change runs, sign in there and look for it. Most of a review goes into that. [ADR 0087](0087-the-work-item-page-answers-what-waits-for-you-and-whether-it-is-good.md) left a place under **Is it good?** for a film of the change, because Ploeg had none to give.

Ploeg now has the change shown after CI passed and before it asks a person ([Ploeg ADR-0217](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0217-ploeg-has-the-change-shown-after-ci-passed-and-before-a-person-is-asked-to-review.md)). It hands on what the pull request says about each acceptance criterion, whether a browser saw it work, and the film and pictures a job of the repository's own CI made.

How does Unfold show that, so that a person judges the change in pieces they can take in?

## Decision Drivers

* The person looks at one acceptance criterion at a time, with the moment in the film where it happens.
* What a browser saw and what an agent only says look different.
* A film shows a screen of the client's application. Only who may read the Work Item gets it.
* A missing film never holds up a review, and the page says why there is none.
* It works with a Ploeg that knows no film, by showing nothing.

## Considered Options

* Unfold shows the film and the result per criterion on the Work Item page, and hands the files on
* A link to the film on the forge
* Unfold makes the film itself

## Decision Outcome

Chosen option: **Unfold shows the film and the result per criterion on the Work Item page, and hands the files on**, because the page is where the person decides, and the forge asks for a sign-in many of them do not have.

1. **See it working** stands above **Look here first**: first whether it works, then where the risk is, then the words that change.
2. **Per criterion** the page says **Seen working**, **Not seen working** with what the browser found, **Not tried**, or **Said by the agent, not shown**. A button starts the film at that moment. The steps to see it yourself and the test that covers it stand below.
3. **Before and after** are two pictures of the same screen. What did not change, and which data was made up for the film, is said in the agent's words.
4. **Not seen working** is a reason to send back. **Send back and name them** opens the Send back dialog with each criterion and what the browser found. The person reads and changes it first.
5. **Older than the pull request.** When the pull request got a newer commit than the one that was filmed, the page says so.
6. **Still being made.** Between the last agent and the review the page says that the film is being made, so nobody wonders what it waits for.
7. **The conditions of the task** that the pull request names in the same words move out of **Done when** and are only in this part. What stays there was not named, and the page says that too.
8. **The files** go through Unfold. It checks for every request that the person may read the Work Item, asks Ploeg for the file by its name and never by an address, passes on video and pictures only, at most 50 MiB each, and keeps the last ones in memory for ten minutes because a browser asks for a film in pieces. Nothing is stored.

### Consequences

* Good, because a product owner can judge a change without a laptop, an account on the forge or a preview.
* Good, because a claim of an agent that nobody checked is visible as one.
* Bad, because the first request for a film waits until Unfold read it whole.
* Bad, because an installation without a film job shows only the agent's own steps, and one whose agents write no table shows nothing.
* Neutral, because [ADR 0054](0054-a-work-item-shows-its-walkthrough-and-approve-only-nudges-when-steps-are-unticked.md) stays: the walkthrough and its screenshots come from the agent, the film from the repository's CI.

### Confirmation

* `test/change-proof.test.ts` covers reading the facts, a Ploeg without them, who gets a file, the kinds and sizes that are refused, the answer in pieces and what stays in memory.
* `test/change-proof-part.test.mjs` covers what the page says in each state, what it escapes, the jump, and a film that goes on when the page is drawn again.
* Reconsider when people open the pull request more often than they start the film, or when films grow past what fits in memory.

## Pros and Cons of the Options

### A link to the film on the forge

* Good, because Unfold does not change.
* Bad, because artifacts on a forge need an account there and expire, and a film cannot start at a criterion.

### Unfold makes the film itself

* Good, because it works without a job in the repository.
* Bad, because Unfold executes no work, and it would need the application running, its data and a sign-in.

## More Information

[Review an agent's pull request](../../../../docs/how-to/review-an-agent-pr.md) shows the part in use, and the [HTTP contract](../contracts/api.md) has the answers. How a repository gets a film is in Ploeg's guide [Show a change before review](https://github.com/ploeg-hq/ploeg/blob/development/docs/how-to/show-a-change-before-review.md).

Added on 2026-12-30, in the same proposal: a criterion that no page shows says what the test it names did in the pipeline. Before that, an API or a background job could only be **Not tried**, also when each of its criteria had a test that passed. A test that passed counts as proof and is never called seen: the count names the browser and the tests apart.
