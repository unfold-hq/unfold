---
status: proposed
date: 2026-12-26
decision-makers: Ryan Grippeling
review-by: 2027-03-26
---

# Unfold refines a prototype with its own model key

## Context and Problem Statement

A client sees a clickable prototype and asks what it costs. Between the prototype and the answer somebody reads the code, the notes and the mails, finds out what is really asked, cuts that into work and estimates it. It takes days, and what the prototype hides (a link to the bookkeeping, rights, messages) is where the estimate goes wrong.

Reading a prototype is a job for a model. How does Unfold do it, when Ploeg executes every agent Run ([system ADR 0002](../../../../docs/adr/adr-0002-ploeg-is-the-only-engine.md)) and takes only fixes for now?

## Decision Drivers

* A person has to be able to check every claim, and to change every sentence.
* No repository exists yet, so there is nothing for a Run to work in.
* No sum of money may come from a model.
* A restart never repeats paid work silently.
* It has to work with a model an agency hosts, which can be small, slow and without support for documents.

## Considered Options

* Unfold calls a model itself, with its own key
* A Ploeg Run with a refinement Role
* An AI client the person already has, over MCP

## Decision Outcome

Chosen option: **Unfold calls a model itself**, as it does for the [tripwire](../../../../docs/adr/adr-0042-a-self-hosted-decider-reads-what-agents-do-and-starts-as-a-shadow-tripwire.md). The calls read text and return text. They use no tools, touch no repository and start no work, so nothing a Run guards against applies.

1. **Its own setting.** `refiner` names an OpenAI-compatible address, a model and the environment variable with Unfold's own key. Without it people can collect material and nothing is read.
2. **In steps that each stay small.** Every long piece is read by itself into facts, then the essence and the questions are made, then the work is divided, then each Epic is written on its own. A small model manages each step, an Epic shows as soon as it is ready, and one that fails keeps the rest.
3. **Everything points at its source.** The model gives the words it leans on. Unfold looks them up in the material and drops what is not there, so a link on a Story always opens real text. A value counts as said by the client only with such words.
4. **A question carries a proposal.** Nobody has to think of an answer to go on. What only the client can say stays open, and the Stories that lean on it say so.
5. **A person approves a version.** A change makes a new version that nobody has approved yet. A different answer marks the Stories that lean on it, and does not rewrite them.
6. **No money in a prompt.** The model names a kind and a size next to the other Stories, never hours, a rate or a budget. The amount is [computed](../operations/estimates.md) from the agency's finished work.
7. **A restart does not end the work.** Reading and writing that a restart cut off go on by themselves at the next start, and the page says so while it happens. What the model found in each part is kept until the reading is finished, and every written Epic is kept, so only the questions that were under way are asked again. After three restarts in one piece of work it ends with a message and a button, so a crash that the work itself causes cannot repeat for ever. Changing Stories, and anything a person stopped, waits for a person.
8. **A PDF the model refuses becomes text.** Many models an agency hosts take no PDF. Unfold then reads the selectable text itself with [`unpdf`](https://github.com/unjs/unpdf), pinned as a runtime dependency under the policy of [ADR 0036](0036-the-agent-host-speaks-websocket-through-ws.md). It is MIT-licensed, has no dependencies and carries a build of Mozilla's PDF.js. A parser of our own would fail on the fonts real documents use, and a program such as `pdftotext` is not in the image. Only `src/refinement/pdf-worker.ts` imports it, in a thread without the environment, with 256 MiB and 30 seconds, because clients send the files. A scan has no text and is listed as unread.
9. **What a small model repeats is put together.** Questions that say almost the same, with almost the same proposal, become one. At most four are heavy, because every heavy question keeps Stories outside the expected amount. A point the model lists as hidden work and as set aside stays set aside, where a person can put it back.
10. **Nothing goes missing in the division.** Every screen, every hidden point and everything a person put back belongs in a Story. The model gets the points that are in none once more, and the page lists what still has no place. A Story about something that was set aside is left out in sight, outside the amount, until a person brings it back. A Story that delivers a needed point is left out only when its title says almost exactly what was set aside: a Story too many is easy to strike, and a missing one makes the amount too low. The match is on words, so it can be wrong either way.
11. **An answer wins over the prototype.** The model gets the answers again right before the Stories it writes.
12. **A long page is read in parts.** A prototype is often one page of a few megabytes. Unfold takes out its styling, its embedded files and the rest of its longest lines, which hold libraries, and names what it took out. What still does not fit in one question is read in parts of at most 100,000 characters, and the essence rests on what was found in them. A Story is written from the pieces of the page around the words it rests on.
13. **Several models, one per Refinement.** `refiner.others` adds models with a name, limits and usually a key of their own, and with a line that says where the material goes. A person chooses one before the first reading, and every later question about that Refinement goes to the same model. Another model reads a copy of the files in a Refinement of its own, so no outcome mixes two models and nothing a person decided is overwritten. Unfold never sends material to a model nobody chose.
14. **Stories are read once more together.** Each Epic is written on its own, so a Story can count on data that no Story lets anybody fill in. One more question asks for that. Unfold keeps an answer only when the words it names stand in the Story that counts on the data, and shows what it added. A point that is still needed, but only stood in a Story left out for being about something set aside, is given another place.
15. **Small Stories are joined before anybody writes them.** The first full run cut 49 Stories where a person made 27 tickets, which nobody reads and which makes the amount too high. One more question names the Stories a developer builds in one go. Unfold keeps work on another system apart whatever the model says, and the joined Story delivers everything its parts did.
16. **A failure that passes is asked again.** Failing and unreachable models get the same question up to five times more within a little over two minutes, because an outage at a provider often lasts that long, and the page says what it waits for. A model that breaks with 500 or 501 on a question with a file gets it twice more, so that a file it cannot take is soon read as text; a gateway that says the model is down is no sign of that. One that took too long gets it once more. A refusal does not. Nothing was answered yet, so no finished work is paid twice.
17. **Each kind of question asks for the room it needs.** A gateway reserves the largest possible cost of every running answer, so asking for the full output limit each time makes a budget look used up while most of it is free. Reading a piece, placing, merging, checking and rewriting start with 16,000 tokens and writing an Epic with 24,000; the essence and the division get the full limit. A cut-off answer is asked for once more with the full limit. A refusal for money is final only when no answer runs and the gateway refuses twice.
18. **Tickets are made by the person, once.** Approved Stories go to a List as tickets with the linked account of who presses the button, so Unfold reaches nothing that person cannot. The browser asks for a few tickets at a time and repeats until none are left, so there is no background work to resume. Before each create Unfold writes down that it asks; an answer that never came is settled by looking for the link back to the Story in the List. Nobody is assigned and no field is ticked on somebody's behalf. A ticket is not rewritten when its Story changes, because people work in it by then.

19. **Letters that do not belong are written again.** Some open models slip a word in another script into a text. When an answer holds letters of a script that the question does not, Unfold asks the same model to write only those texts again. Quotes are left alone, since they must match the material. A text that still holds such letters stays as it was. An answer without them costs nothing extra.
20. **Dutch words that do not exist are written again.** Smaller models make up Dutch words, which a client sees at once. A word list picks out the texts, and one question lets the same model write them again. A new text is used only when no unknown word is left in it and its figures are the same. Words from the client's material and compounds count as right. So do words that people who make software use as they are: a model made a member of staff out of a service worker. A word the model stands by is not asked about again in that piece of work. Two known words written as one are not a compound by that alone, since a word that lost a letter or a space often looks like that: the last part has to be a noun, a word such as "vrij", or a verb after a small word such as "door". The list marks what kind of word each one is. The list is [`dictionary-nl`](https://github.com/wooorm/dictionaries) from OpenTaal, read by [`nspell`](https://github.com/wooorm/nspell), both pinned as runtime dependencies under the policy of [ADR 0036](0036-the-agent-host-speaks-websocket-through-ws.md). They are under the BSD 3-Clause and MIT licences, and `nspell` brings `is-buffer` along. `nspell` had its last release in 2022; it only reads our own list, never input that could harm it. Only `src/refinement/words-worker.ts` imports them, in a thread that closes after each look, because the open list takes about 100 MB. Asking a model to find the wrong words itself was slower and is not repeatable, and of the words that look like a compound it changed more right ones than wrong ones. Other languages have no list yet.
21. **What an answer leaves out stands apart.** A question can decide whether a part is in the first version at all. While dividing, the model names that question on each Story it leaves out. Such a Story is not written and not in the amount or the tickets, and the page shows it under its question. A Story that finishes a core point is never left out this way. When the answer changes nothing moves by itself, because code cannot tell whether the new words mean yes or no: the page asks a person. Circles in what Stories wait on are cut in code, where the Story that stands later keeps waiting on the earlier one.
22. **The model names the screen it sets aside.** Comparing words decided wrongly when a name was short or a part of a screen carried the name of the whole. The model now says which screen goes, and an empty answer means that only a part does. The name counts only when what is set aside is about that screen. Hidden work that rests on the same words as something set aside, and is about the same thing, goes along, and so does a Story that names nothing but what was set aside.
23. **What nobody said becomes a question, not a check.** While writing a Story the model can add one question with a proposal, and writes the Story by it. Two Stories with the same question share it. At most one question per Epic comes up this way, and it is a small one, since the Story already goes by its proposal.
24. **A Story holds one to two days of work, in both directions.** Joining is only asked for when there are over a tenth more Stories than screens and hidden points; a model that divides coarsely has nothing to join. A Story that delivers three or more of those points is offered for a split, because one estimate for so much comes out too low. A split that loses a point is not taken, and what was just joined is not split again.
25. **Leaving out is asked twice.** Smaller models read “which question leaves this out” as “which question is this about”. So each Story that is left out is asked about once more, next to the answer the team goes by, and only a plain no keeps it out. The question or its answer also has to name what the Story is about: in a trial an answer about other work took a whole screen out of the first version. Setup, sign-in and hosting are never left out, and when more than half of the work would go, all of it stays in.
26. **Time and money are asked for on their own.** An offer starts with what the client wants to spend and when it has to work, and people say it in passing. A list of points often lost it, or took the price of the present package for a budget. One question now reads the conversations, notes, chats and mail themselves for this alone, and only what stands there in the client's words is kept.
27. **Sampling is a setting per model.** In trials an open model found more in conversations with its own sampling, and divided and wrote better with a cooler one. `temperature` and `topP` therefore go along with every question except those that list the points of a whole piece at once. Leave both out for a model that refuses them.
28. **A conversation is read sentence by sentence.** Asked for a list of points, an open model wrote down how things are now and passed over wishes and rules, and reading again found few of them. Numbered sentences leave no room for that: every number needs an entry, so a sentence that was passed over shows and is asked about once more. The sentence is the quote, so nothing has to be copied. In a trial with one invented client the same model went from 25 to 49 of 50 points in the same time. This question does use the sampling that is set.
29. **Another model may check.** Finding a mistake in what was written takes more thought than writing it, and thinking makes everything else slower. So `checker` names a second model for the questions that look over what was written: every Story against the words of the client, and all Stories together for data that nobody fills in. It shares the endpoint and the key, so the material goes nowhere a person did not choose and one budget holds for both. Only that last question is asked without a checker. In a trial an open model that did not think named mistakes that were not there; the same model with room to think found a wrong rule, a sum that did not come out and a sentence that did not run, and mended about seven sentences for each one it spoiled. It does not judge what the essence and the questions say, because it does not see the prototype they are about as well: asked to, it called things wrong that a screen shows, and spoiled as many texts as it mended. A correction is only taken when it is about the text it names: more than half of the words are the same. One that says that something is not there yet is refused, because a Story says how it works once it is built. A Story that fills a gap is about what nobody spoke of, so the checker hears what it is there for.
30. **A Story is written as the sentence it is read as.** A model that fills in “want” writes “to see the visits”, and in Dutch that does not run on after “I want”. So the parts are named by the words in front of them, and the model writes on from there. What it repeats of the next part is cut off in code.
31. **Language is read over apart from what a text says.** A small model makes about one mistake of grammar in fifteen Dutch sentences: a wrong article, a verb in the wrong form, a word too many. Asked to list the mistakes, it misses most and names some that are none. So with a checker set, the model that writes gives every sentence of the essence, the questions and the Stories once more in correct language, at a low temperature. A new version has to keep the figures, the names and all but a few words, and may not hold more words that do not exist. Then the model sees both versions without knowing which is new and says which one is correct. In a trial this mended 20 of 401 texts and spoiled two. A lower temperature for writing itself did not make fewer mistakes.
32. **The order is asked for over all Stories at once.** A Story is written with only the titles of the other Epics in sight, so it could not name what it needs from them, and many were missing what comes first. When all are written, one question goes through them together and asks for each thing a Story uses which Story makes it. What a Story named itself stays. Only Stories nobody approved change, and a circle is cut as before. An answer nobody can use changes nothing, because the Stories are worth more than their order.
33. **Size is looked at again once a Story is written.** Before the writing only the number of points tells how large a Story is, and one point can turn out to hold twenty checks. So a written Story with more than ten checks is offered for a split, also when it was joined before. The model only says which check goes to which part, by number, so no check is written again or lost. A Story that the model calls one piece stays whole.
34. **A clash between Stories is shown, not settled.** Each Epic is written and checked on its own, so two Stories in different Epics can build the same thing or say the opposite. The checker reads all Stories next to each other and names such pairs. Unfold keeps a pair only when the words it quotes stand in both Stories, and a person decides, because only a person knows which of the two is right. Without a checker nothing is compared: a model that does not think named clashes that were none.

### Consequences

* Good: a product owner goes from a zip to Stories without a repository, a Team or a Ploeg.
* Good: the material stays in the store of Unfold and goes only to the model the administrator chose.
* Bad: the spend is on Unfold's own key and not in Ploeg's Budgets. The key's own limit at the gateway bounds it, and the page shows the tokens used.
* Bad: material can hold text that is written to steer the model. The worst it can do is a wrong sentence in a proposal a person reads; the model has no tools.

### Confirmation

`test/refinement.test.ts` runs the whole way against an endpoint that answers as a gateway does: made-up quotes are dropped, versions and approval, rights between Tenants, a failing Epic, a restart, an endpoint that refuses a JSON schema, and one that refuses a PDF.

## Pros and Cons of the Options

### A Ploeg Run with a refinement Role

* Good: Budgets, evidence and keys are there already.
* Bad: a Run needs a Work Target, and a prototype from a client has none.
* Bad: it needs a change in Ploeg.

### An AI client over MCP

* Good: no key in Unfold.
* Bad: each person gets another result in another place, and nobody can approve a version of it.

## More Information

* [Turn a prototype into Stories](../operations/refine-a-prototype.md)
* [Estimate what approved Stories cost](../operations/estimates.md)
