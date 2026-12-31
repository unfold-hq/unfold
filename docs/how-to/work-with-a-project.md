---
type: how-to
audience: [developer, operator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Walked on 2026-12-30 in Chromium at desktop and phone width on the demo, which calls no model. apps/unfold/test/project-conversation.test.ts and apps/unfold/test/project-talk.test.mjs cover the offers, the notes, the news and the page."
---

# Work with a project

Use this to get work done in a project by saying what should change. Unfold turns it into pieces of work. Each one gets agents, a branch and a pull request of its own.

You need a project with a repository that is ready for agents ([prepare a repository](prepare-a-repository.md)) and a Developer or Admin account.

## Say what should change

Choose the project in the menu, where a number says how much waits for you there. Older ones are under **Projects**. Type it, or say it when your installation can write down speech.

> People can wrap a gift. They can also add a message, and support must see that message on the order.

Unfold answers with a row for each piece of work: a title, what the agents read, where it happens and the most one attempt may cost. Press **Start** on a row, or **Start all**. Nothing runs before you press.

Is it not what you meant? Say what is different. The new piece of work takes the place of the old one.

## See what waits for you

All work of the project stands beside the conversation:

| Group | What you do there |
| --- | --- |
| **Waiting on you** | Answer the agent's question or decide how it goes on. The question stands under the title |
| **Ready for review** | Read the pull request and merge it at your forge |
| **Working** | Nothing |
| **Done** | Nothing |

What became of the work you started also appears in the conversation. You can answer there: *Use a box, not paper.* Unfold puts the answer ready for the right piece of work.

You can also ask: *What is left before we can show this?*

## Tell every agent something once

Say it in the conversation: *From now on every price shows VAT.* Press **Keep this**. It then stands under **What every agent knows**, and all work that starts here from then on gets it. Take it off with the cross.

A longer explanation belongs in the brief (**Edit**), and a document in the files (**Settings**).

Choose **Add files on request** to keep a document available to people with access to this project. Download it and attach it to the task where it is needed. **Attach to every start** sends a file with each new Work Item. Existing files keep their previous behaviour. Both lists share the limit of 10 files, 5 MiB each and 20 MiB in total. Remove a reference before reusing its name.

## Work with colleagues

The project, its work and what every agent knows are shared. Your conversation is yours: nobody else reads it. Put what a colleague has to know in the piece of work itself.

## What it costs

One message costs a little of the chat allowance of the project's Team, or of a Team of yours when you are not in that one. An administrator sets that allowance in Ploeg. The work itself comes out of the budget on its row.

Without a model for chat, or with the allowance used up, your message becomes one piece of work, word for word. Everything else on the page works the same.

## Related

* [Assign work to an agent](assign-work-to-an-agent.md): start from a ticket instead
* [Follow handed-off work](follow-handed-off-work.md)
* [Use Unfold in Orca](use-unfold-in-orca.md)
* [ADR 0107](../../apps/unfold/docs/adrs/0107-a-project-is-a-conversation-that-puts-work-ready.md): why it works this way
