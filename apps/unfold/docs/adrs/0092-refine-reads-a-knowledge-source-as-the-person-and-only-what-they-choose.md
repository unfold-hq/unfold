---
status: accepted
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
* A person looks and chooses, after linking an account of the source

## Decision Outcome

Chosen option: **a person looks and chooses; what they choose becomes material**, because the rights stay with the source and a person sees beforehand what the model gets.

* The source is an MCP server with four read-only tools: `clients`, `recent`, `search` and `item`. Its address is in the `knowledge` settings.
* Unfold exchanges the sign-in a person already has for a token of the source that lasts minutes (RFC 8693), as it does for Ploeg in [ADR 0055](0055-unfold-proves-the-person-to-ploeg-with-a-token-exchanged-from-their-sign-in.md). Every question to the source carries that token. Only a browser that signed in with single sign-on gets one; a client that acts for a person does not.
* The source may know the person under another subject than Unfold does, so Unfold does not compare the two. The exchange starts from the token of that person alone.
* Unfold fetches the chosen items again by their id when they are added. The browser sends ids, never text, so a file that names the source holds what the source said.
* An item becomes a file of the context with its source. Reading, quoting and **Where this comes from** work as for any other file.
* One Refinement holds knowledge about one client. An item that does not name that client is refused.
* `knowledge.readers` has to name the models that may read it. The check is where all model work of a Refinement starts, so another reading, a wish or a restart cannot pass it.
* A copy has an end date, `knowledge.keepDays` after it was taken. Then Unfold removes the text, the quotes from it and the points only it made. The Stories, the questions and what the client said about time and money stay, because the team decided on those.
* A text that leaves Unfold, such as a ticket or a download, names the source and never a title or quote from it. The page names the Stories that rest on the source before tickets are made, because the words of the Story itself do go along.

### Consequences

* Good, because a source with rights per client keeps them, and an answer can be checked where it was given.
* Good, because the prompts did not change, so what was measured of the models still holds.
* Bad, because everyone who reaches the Refinement can read what was added, also without rights in the source. The page says so before somebody adds it.
* Bad, because what was added does not follow the source. Somebody who wants the newest text adds it again, which replaces the file. A right that is taken away in the source ends the copies only on their end date.
* Bad, because a model may have put knowledge in the words of a Story. Only a person can see that, so the page asks them to read it and does not stop them.
* Bad, because each file is at least one more question to the model.

### Confirmation

`test/refine-knowledge.test.ts` runs the whole way against a stand-in source with two people and two clients.

## Pros and Cons of the Options

### The model gets the source as a tool

* Good, because it can look for what it misses.
* Bad, because nobody sees beforehand what goes to the model, and a text in the prototype could make it search for something else.

### Each person links an account of the source

This way of signing in was built first and replaced before release.

* Good, because the identity provider needs no exchange.
* Bad, because everyone has one more thing to link, and Unfold would keep a second long-lived sign-in for each of them.

### Unfold reads with a key of its own

* Good, because it works without single sign-on.
* Bad, because one key sees every client, and Unfold would have to copy the rights of the source.

## More Information

* [Turn a prototype into Stories](../operations/refine-a-prototype.md) describes the settings and the contract of the four tools.
