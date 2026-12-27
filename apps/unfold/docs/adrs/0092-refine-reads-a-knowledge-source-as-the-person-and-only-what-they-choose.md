---
status: proposed
date: 2026-12-27
decision-makers: Ryan Grippeling
review-by: 2027-03-27
---

# Refine reads a knowledge source as the person, and only what they choose

## Context and Problem Statement

[ADR 0085](0085-unfold-refines-a-prototype-with-its-own-model-key.md) lets a model turn a prototype and what was said about it into Stories. What was said is what somebody hands in. Decisions and agreements with a client often stand elsewhere: in meeting notes, a tracker or a repository, gathered in a knowledge source with rights per client. Without them the model asks what was settled long ago, or writes a Story against an agreement.

How does that knowledge reach Refine, without showing anybody a client they may not see and without sending it to a model nobody chose for it?

## Decision Drivers

* Nobody sees through Unfold what the source itself does not show them.
* Every point in a Story still leads to where it came from.
* Knowledge about one client never ends up in work for another.
* It works with any source, and an installation without one notices nothing.

## Considered Options

* A person looks in the source and chooses; what they choose becomes material
* The model gets the source as a tool and searches while it reads
* Unfold reads the source with a key of its own and adds what fits

## Decision Outcome

Chosen option: **a person looks and chooses; what they choose becomes material**, because the rights stay with the source and a person sees beforehand what the model gets.

* The source is an MCP server with four read-only tools: `clients`, `recent`, `search` and `item`. Its address and identity provider are in the `knowledge` settings. Unfold holds no key for it.
* Each person links their own account with OAuth and PKCE, as they do for a tracker. Every question to the source carries their token.
* Unfold fetches the chosen items again by their id when they are added. The browser sends ids, never text, so a file that names the source holds what the source said.
* An item becomes a file of the context with its source. Reading, quoting and **Where this comes from** work as for any other file.
* One Refinement holds knowledge about one client. An item that does not name that client is refused.
* `knowledge.readers` has to name the models that may read it. The check is where all model work of a Refinement starts, so another reading, a wish or a restart cannot pass it.

### Consequences

* Good, because a source with rights per client keeps them, and an answer can be checked where it was given.
* Good, because the prompts did not change, so what was measured of the models still holds.
* Bad, because everyone who reaches the Refinement can read what was added, also without rights in the source. The page says so before somebody adds it.
* Bad, because what was added does not follow the source. Somebody who wants the newest text adds it again, which replaces the file.
* Bad, because each file is at least one more question to the model.

### Confirmation

`test/refine-knowledge.test.ts` runs the whole way against a stand-in source with two people and two clients.

## Pros and Cons of the Options

### The model gets the source as a tool

* Good, because it can look for what it misses.
* Bad, because nobody sees beforehand what goes to the model, and a text in the prototype could make it search for something else.

### Unfold reads with a key of its own

* Good, because nobody has to link an account.
* Bad, because one key sees every client, and Unfold would have to copy the rights of the source.

## More Information

* [Turn a prototype into Stories](../operations/refine-a-prototype.md) describes the settings and the contract of the four tools.
