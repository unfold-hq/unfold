---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# The steps of a Work Item show their agents and what each was given

## Context and Problem Statement

The Work Item page opens with one row of timed steps ([ADR 0078](0078-the-work-item-page-opens-with-one-row-of-timed-steps.md)). Under it stood a second list, **Who did the work**: a wide row per combination of harness, model and machine. The owner found the row of steps very good and the list under it no use: it repeats the same three names over the full width, it stands apart from the steps it is about, and it does not say what an agent had to work with. People make agents from a harness and a model with skills and tools ([ADR 0097](0097-people-make-agents-from-a-harness-and-a-model-and-put-them-on-the-steps-of-the-work.md)), and on the finished work they could not see them back.

How does the page show which agent did a step, what it is built from and what it was given?

## Decision Drivers

* One look at the row says who worked, with what, and what each agent did.
* The build of an agent looks the same here as where people make agents.
* A year later the page still says which skills, tools and rules a Run had.
* What Ploeg does not record is not guessed.

## Considered Options

* The agents in the steps, and the build of one agent under the row
* A card per agent under the row, next to each other
* A panel beside the page for the agent that is chosen
* The list as it was, with skills and tools added

## Decision Outcome

Chosen option: **the agents in the steps, and the build of one agent under the row**, because the step and its agent are one thing, and one build at a time leaves the page calm however many agents worked. The owner chose the drawing of the build from four designs on 2026-12-30 and asked for it as one whole with the steps.

1. The row stands on the page itself, without a panel around it, and its boxes are larger. An agent's box has its harness and its model, each with its mark, and what the agent does or did.
2. Choosing a box opens the build of that agent under the row: the harness that holds its skills and tools, LiteLLM as the line to the model, and the model on the machine it runs on. Its time, tokens and cost stand under it, then everything it was given with where it came from, and the button to its Run. The agent that works or waits now is open from the start, otherwise the last one.
3. What an agent was given comes from Ploeg's record of the Run (Ploeg ADR-0225), and the page calls it given, never used. A Run without that record says so.
4. An agent that waits shows what a person chose for its Role, and otherwise what its Team gives that Role, because that is what Ploeg starts it with.
5. The state in the header and the headline say what happens now: **At work** or **Waiting**, and "The builder is at work" in place of "Running".
6. The clear Work Item page ([ADR 0087](0087-the-work-item-page-answers-what-waits-for-you-and-whether-it-is-good.md)) shows the same build under its own row.

This amends point 1 of ADR 0078, which put the row in a panel and let a box open its Run.

### Consequences

* Good, because the names of harness, model and machine stand once, at the step they belong to.
* Good, because a reviewer sees which skills and rules an agent had before judging what it made.
* Bad, because opening a Run from the row takes one more click.
* Bad, because the page compares two agents only one after the other. Results compares them over all work ([ADR 0098](0098-results-say-how-often-an-agent-was-right-the-first-time.md)).
* Neutral, because Runs from before Ploeg kept the record stay without skills and tools.

### Confirmation

* `test/work-agents.test.mjs` covers what a box and a build show, which agent is open, an agent that waits, a Run without a record, the demo and escaped names.
* `test/ploeg-equipment.test.ts` covers reading Ploeg's record, an older Ploeg and entries that are not understood.
* `scripts/browser/work.mjs` opens and closes the build of an agent in a browser.

## More Information

* 2026-12-30: the page of ADR 0087 became the only Work Item page, so point 6 holds for every Work Item. The build is drawn by [`components/agent-build.js`](../../public/components/agent-build.js).
* 2026-12-30: the owner chose the drawing of an agent from four designs, asked for it as one whole with the steps, without a panel around the row, and asked to build it. This record waits for the owner's acceptance.
* Re-evaluate when most Work Items have more than eight agent steps, or when people keep opening Results to compare two agents of one Work Item.
