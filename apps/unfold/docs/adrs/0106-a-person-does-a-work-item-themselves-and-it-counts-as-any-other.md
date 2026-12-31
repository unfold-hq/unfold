---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# A person does a Work Item themselves, and it counts as any other

## Context and Problem Statement

People who use an app for their own agents, such as Orca or T3 Code, as their cockpit do much of the work themselves. Unfold did not know that work. A ticket Ploeg never got had no Work Item, so a session on it had nothing to link to. A person's pull request got no review, no film and no place on Now. A Work Item agents had stopped on kept saying that it needed somebody while somebody was on it.

[ADR 0102](0102-a-person-can-be-the-agent-of-the-step-that-changes-code.md) lets a person do the building step of a plan that Ploeg drives. That does not fit work a person does from start to end, with their own pull request.

How does work of a person get the same place as work of agents, without pretending that an agent did it?

## Decision Drivers

* One Work Item per task, whoever does it.
* Taking work on costs one press and no money.
* Now asks a person only for what that person can do something about.
* The figures judge agents, never people ([ADR 0098](0098-results-say-how-often-an-agent-was-right-the-first-time.md)).
* Any app works, also one nobody built a connection for.

## Considered Options

* A person takes on the Work Item, and Ploeg keeps that
* Unfold keeps a list of what people do, beside Ploeg
* A linked session is the work: Unfold makes a Work Item for each

## Decision Outcome

Chosen option: **a person takes on the Work Item, and Ploeg keeps that** (Ploeg ADR-0227), because then the task, its pull request, its review and its end are where those of agents are, and two consumers never disagree on who is on it.

* **Where a person says it.** **I’ll do this myself** stands on a ticket, in Start work and on a Work Item that agents stopped on. All three open the same dialog: where, which branch, and whether Ploeg reads the pull request once it is open. That last one is off, because it spends.
* **What the page says.** One card with whose turn it is, the branch, the pull request and what the person can ask for. It has four stages: working, pull request open, being read, and your turn. Everybody else reads who is on it, and gets no buttons.
* **What Now shows.** The reader's own work has a card of its own, **You’re on it**. An open pull request waits for everybody who may merge it, as an agent's does. Work a review sent back waits for its person only. Work of somebody else without a pull request is on nobody's Now.
* **Notices.** When a review ends, its person hears what came of it. Colleagues hear only that a pull request is ready.
* **Figures.** Insights counts what people finished and what they work on, for everybody together. There is no figure per person, and none per Team, because a Team can have one person in it. Cost per merged Work Item, clean merges, time and the results of agents leave this work out. When a person takes over what an agent stopped on, the agent's work was not right the first time. A step a person did on their own computer ([0102](0102-a-person-can-be-the-agent-of-the-step-that-changes-code.md)) is their time, and no result of an agent.
* **Money.** A Work Item a person did is no Delivery: no billing line and no `delivery.accepted`. What Ploeg spent on reading it stays in the cost export and in the list of Deliveries, marked as done by a person.
* **For an AI app.** `unfold_do_myself` and `unfold_own_work` do the same from the person's own agent, each after a yes.
* **The routes** are `POST /api/ploeg/own-work`, `GET /api/ploeg/own-work/options` and `POST /api/ploeg/work-items/:id/own-work/{pull-request,review,hand-over,finish}`. Unfold passes them on as the person, keeps nothing, and says each refusal in plain words. A plugin for a cockpit uses the same routes.

### Consequences

* Good, because a session in any app has a Work Item to link to before the first commit.
* Good, because the reader who judges agents also judges a person's change, when that person asks.
* Good, because agents can go on with what a person started, and the other way round, on the same page.
* Bad, because Unfold cannot see whether somebody really works on it. Work that was taken on and forgotten stays with its person until somebody assigns or cancels it.
* Bad, because the count of what needs a person in Ploeg's own summary includes this work. Insights takes it off again.
* Neutral, because there are now two ways to work on your own computer. The names say the difference: do the building step, or do all of it.

### Confirmation

* `test/own-work.test.ts` covers the routes, who may use them, each refusal, what Now shows to whom and the notices.
* `test/own-work-view.test.mjs` covers the dialogs and the card in each stage, for its person and for others.
* `test/mcp-own-work.test.ts` covers the two tools.
* `test/delivery-economics.test.ts`, `test/delivery-ledger.test.ts`, `test/agent-results.test.ts` and `test/billing.test.ts` cover that the figures and the billing lines leave this work out.
* `test/openapi.test.ts` checks the routes against their description.

## Pros and Cons of the Options

### Unfold keeps a list of what people do, beside Ploeg

* Good, because Ploeg does not change.
* Bad, because an assignment on the board would start agents on work somebody does, and because the review and the film are made by Ploeg.

### A linked session is the work: Unfold makes a Work Item for each

* Good, because nobody has to press anything.
* Bad, because most sessions are a question or a look around, and because work by hand has no session.

## More Information

* Ploeg's side is [Ploeg ADR-0227](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0227-a-person-does-a-work-item-themselves-and-ploeg-reads-their-pull-request-on-it.md). What a person sees is in [Do a Work Item yourself](../../../../docs/how-to/do-a-work-item-yourself.md).
* The whole course was walked on 2026-12-30 with a real Ploeg, Gitea 1.25 and Vikunja.
* The glossary has a term **Own work** already, for the Client Project without a Client. This record and the screens therefore speak of work a person does themselves; only the routes and the code say `own-work`.
* Look at this again when more than a few Work Items stay with a person who stopped, or when people ask to give work to a colleague instead of to agents.
