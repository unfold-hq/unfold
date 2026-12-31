---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# A project is a conversation that puts work ready

## Context and Problem Statement

The page of a project listed settings: repositories, Lists, a Team, a brief, files, who may start work and how agents work together. The work stood under them. Starting something meant opening a form and writing one brief for one task. A person who wanted three things wrote three briefs, and then looked in several places to see what became of them.

Claude has projects in which a person talks to one coordinator, which hands the work to threads that each open a pull request of their own ([documentation](https://code.claude.com/docs/en/claude-projects.md), read on 2026-12-30). People who use them name the same three gains: they say what they want once, context stays, and one place shows what waits. They also name what is missing: a view of all work with what is stuck, an approval in the place where the question is asked, colleagues in one project, and a grip on cost.

Unfold already has the parts. A Work Item is such a thread, Ploeg is what runs and pays for it, and the project holds what every agent should know. How do these parts become one place to work in?

## Decision Drivers

* A person says what they want in their own words and does nothing twice.
* Nothing starts, stops or gets kept by a model alone. Text of trackers and agents reaches that model.
* One place shows what waits for a person.
* It works without a model, because an installation need not have one for chat.
* Fewer things on the page than before.

## Considered Options

* A conversation on the project page that puts work ready, with the settings on a page of their own
* The Agents window, where the chat of [ADR 0049](0049-the-agents-window-has-an-unfold-chat-that-reads-and-acts-on-confirm.md) is, with projects added to it
* One long-running agent per project in Ploeg, which starts the others

## Decision Outcome

Chosen option: **a conversation on the project page that puts work ready**, because that is where the project, its work and its people already are. The Agents window is a protocol for editors and has no work beside it. An agent that runs all the time costs money while nobody asks for anything, and would give Ploeg a second way to start work.

* **The page.** Left the conversation. Right the work, by what it needs: waiting on you, ready for review, working, done. Below that what every agent knows. On a phone these are two tabs. Everything else moved to `#projects/<id>/settings`.
* **A change is an offer.** The model reads by itself. Whatever changes something, a start, an answer, a stop or a note, becomes a card with the whole text and one button. The model does not wait for the person, and several pieces of work can start with one press. Unfold plans the change again on the press, and shows the card again when it would now do something else. A [start permission](../../../../docs/adr/adr-0070-a-person-lets-the-ai-clients-they-connected-start-work-in-one-project-within-limits-they-set.md) still starts at once.
* **News without a model.** When work the person started here waits, is ready or ends, Unfold writes that in the conversation by itself, once per change. It costs nothing and cannot be wrong about a state.
* **What was decided stays.** A project keeps up to 50 notes of one sentence. Every Work Item started there gets them, after the brief. A person sees all of them, and takes one off with a press. The model only offers a note.
* **One conversation per person.** The project, its notes and its work are shared. The conversation is not, as in ADR 0049: it is what somebody typed on the way to a task, and the task holds what counts.
* **Who pays.** One message is one admission of Ploeg's chat authority, on the allowance of the project's Team, or of a Team of the person when they are not in that one. Every start says the most one attempt may cost.
* **Without a model** Unfold offers the person's own words as one piece of work. So the page works the same where there is no chat model, where the allowance is used up and in the demo, which says so and calls no model.

What Claude's projects have and this leaves out: scheduled work, a coordinator that reads every step of every thread, and suggestions nobody asked for.

### Consequences

* Good, because a person types one message for several tasks, and sees in one place what became of them.
* Good, because the page lost six sections.
* Good, because no text from a tracker or an agent can start, stop or teach anything by itself.
* Bad, because the settings of a project are one press further away.
* Bad, because a colleague cannot read why somebody asked for a piece of work unless its brief says so.
* Neutral, because the conversation is kept in the tables of the chat, so export, deletion of a person's data and usage already cover it.

### Confirmation

`test/project-conversation.test.ts` covers the offers, the press that would do something else, news once per change, a restart, a missing model and who may talk. `test/project-talk.test.mjs` covers the page. `test/openapi.test.ts` compares the routes with the contract.

## More Information

Look at this again when:

* People keep asking a colleague what was said in a conversation.
* Offers are pressed without change so often that asking adds nothing, for one kind of change.
* Ploeg gets work on a schedule.

How Claude's projects work was read on 2026-12-30 in [its documentation](https://code.claude.com/docs/en/claude-projects) and [the announcement](https://claude.com/resources/articles/projects-redesigned). What people miss in them comes from [a discussion of about a hundred comments](https://news.ycombinator.com/item?id=50492141): it is hard to see which thread is stuck, a coordinator that only passes messages on adds nothing, approvals get lost between the two, and one long chat becomes a mess. That is why the work stands beside the conversation instead of in it, the question of an agent is answered in place, and every approval is a button on the thing itself.

How to use it is in [Work with a project](../../../../docs/how-to/work-with-a-project.md).
