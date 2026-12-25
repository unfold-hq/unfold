---
status: proposed
date: 2026-12-25
decision-makers: Ryan Grippeling
review-by: 2027-03-25
---

# A person corrects a running agent with one sentence

## Context and Problem Statement

[ADR 0081](0081-a-running-agent-that-goes-off-course-calls-a-person.md) calls the person who handed work off when the agent goes wrong. The person reads "the agent works on something your task does not ask for", often on a phone, and knows what they would say: leave the login page alone, only fix the total.

There was no way to say it. The ways to act were:

| Way | What happens to the sentence and the work |
| --- | --- |
| Leave a note | The next Run reads it. This one goes on with the wrong thing until it is done or its budget is |
| Take control | Stops the agent and keeps its work, then waits up to two minutes for a second visit in which the person hands it back with a note |
| Cancel and start again | Throws the work of the Run away |
| Stop, change the task in the tracker, assign again | The same, in another program |

An alert that a person can do nothing with is noise. How does the sentence reach the agent, now, without losing what it did right?

## Decision Drivers

* One step for the person, and the page can be closed after it.
* What the agent made so far is kept: most of it is usually good.
* Ploeg does not change (scope freeze), and stays the only one that stops and starts a Run.
* The person sees whether the words arrived. Words that vanish are worse than no button.

## Considered Options

* Take over and hand back in one go, with the sentence as the note
* Speak into the running session of the agent
* A note, and a cancel
* Leave it to Take control

## Decision Outcome

Chosen option: **take over and hand back in one go**, because Ploeg already does both halves, at a safe point and on the same branch, and only the waiting in between needed a person.

1. **What the person does.** **Correct it** is the first button of the off-course box, and sits next to **Take control** for whoever sees something the rules did not. It asks one question: what should it do instead?
2. **What Unfold does.** [`corrections/service.ts`](../../src/corrections/service.ts) writes the sentence down and asks Ploeg to take the Run over for that person (Ploeg ADR-0142). The agent finishes the tool call it is on, its work goes to the branch, and the Shift closes `taken_over`. A loop on the server looks every five seconds and then hands the work back with the sentence as the note. Ploeg starts a fresh Run on the same branch, whose prompt carries the note and what the Run before it left. Unfold adds one sentence to the person's words: the work they object to is on the branch, so keep what fits and undo what goes against them. Without it an agent told to leave the login page alone can leave the changed login page as it is.
3. **As the person.** Both commands carry the person who typed the sentence, with their rights. Whoever could not take the Run over cannot correct it.
4. **It survives.** The sentence is in `run_corrections` before Ploeg is asked anything, and both commands have an id derived from it. After a restart of Unfold the loop goes on, and Ploeg does neither command twice.
5. **It ends in words.** The page says that the agent stops, then that a fresh one went on with the sentence, or that it did not arrive and why. When it did not, the person gets a notice, and the sentence is in the box to send again. Ploeg out of reach is tried again for half an hour; six refusals in a row, or an agent that has not stopped after half an hour, end it.
6. **Quiet for everybody else.** Between the two commands Ploeg calls the Work Item one that needs a person. Unfold sends no notice for that moment and leaves it out of **Waiting for you**.
7. **It answers the alert.** A person who corrects an agent says that the alert was right, so the alerts on that Run end with that answer and count in how often the rules are right.
8. **Only where an agent can stop.** That is every ACP harness. For another harness the button is not there and the box keeps **Leave a note**, which says that the next Run reads it.

### Consequences

* Good, because the alert now ends in something a person can do from a phone in one sentence.
* Good, because nothing new can stop or start a Run: it is Ploeg's own take-over, with its checks, its audit and its budget.
* Good, because money that was not spent stays with the work.
* Bad, because the fresh agent does not remember the conversation of the one before. It has the branch, the task, the sentence and the summary of the Run before it, and reads the code again.
* Bad, because Ploeg tells the tracker task that a person took over and handed back, two comments for one sentence. Leaving them out needs a change in Ploeg.
* Bad, because the task in the tracker reads as needing a person from the stop until the pull request is there: Ploeg sets no status when work starts again.
* Neutral, because an agent in a long tool call takes up to two minutes to stop. The page says so.

### Confirmation

* `test/corrections.test.ts` drives the loop: the happy path with nobody watching, a restart at both places, a refusal, Ploeg out of reach, an attempt that ended another way, an agent that never stops and the demo.
* `test/correction-view.test.mjs` pins who sees the button and what the page says in each state.
* `test/off-course-notices.test.ts` pins that the stop in between calls nobody and that a lost correction calls the person who typed it.
* The [record](../../../../docs/research/2026-12-25-correcting-a-running-agent.md) has the measured walk against a real Ploeg.
* Reconsider when Ploeg can speak into a running session, or when more than one in ten corrections ends as not arrived.

## Pros and Cons of the Options

### Speak into the running session

* Good, because the agent keeps its memory and it is instant.
* Bad, because the worker, its protocol and every harness adapter need it, which is a change to Ploeg.
* Bad, because an agent that is set on the wrong idea often stays with it; a fresh one starts from the sentence.

### A note, and a cancel

* Good, because both exist.
* Bad, because a cancel throws away what was not pushed, and it is two decisions for one thought.

### Leave it to Take control

* Good, because there is nothing to build.
* Bad, because the person has to come back within minutes for the second half, and until then no agent works.

## More Information

The [HTTP contract](../contracts/api.md) has the route, [live operation](../operations/live.md#correcting-a-running-agent) the loop and [the Work Item page](../browser-ui.md#going-off-course) what a person sees.
