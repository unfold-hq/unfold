---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-06-30
---

# The server writes English and says it again for the browser that asks

## Context and Problem Statement

[ADR 0116](0116-the-browser-app-is-built-once-for-each-language-from-its-english-source.md) put every text of the browser app in Dutch. What the server says was left out: error messages, the checklist on Connections, the sentences on Status, the updates of a session. A person who chose Dutch still met about 3,200 different English sentences, most of them when something went wrong.

Those sentences are written in some 170 modules, close to the check that needs them. Many are stored before anybody reads them, such as the updates of a session. One answer goes to a browser, the next one to an editor, a script or an AI client. And the browser finds out why work stopped from some of the sentences Ploeg wrote.

How does the server speak the language of the person who reads, without asking every module who that is?

## Decision Drivers

* Everybody else keeps getting English: agents, editors, scripts, webhooks and logs.
* What is stored is read later by somebody with another language, so it is stored once, in English.
* The code that raises an error stays as it is.
* What people and agents wrote is never changed, also when it looks like a sentence of Unfold.
* An answer does not get noticeably slower, and nobody can make it slow on purpose.

## Considered Options

* Read the sentences back at the edge of the server
* Pass the language to every module that writes a sentence
* Send a code and the values, and let the browser make the sentence
* Send English and let the browser translate the finished text

## Decision Outcome

Chosen option: **read the sentences back at the edge**, because the server then has one place that knows about languages, and the dictionaries, the finder and the check of ADR 0116 work for it as they are.

* **The server writes English everywhere.** Just before an answer leaves for a browser that carries the cookie `unfold_language`, [`src/spoken.ts`](../../src/spoken.ts) looks each text up and puts the Dutch in its place. A request without that cookie is not touched.
* **The build makes the list.** `npm run browser:build` writes `nl.server.json` beside the Dutch page: the sentences that stand as they are, and the ones with values as their parts. The server reads it on the first Dutch request and never sends it. A checkout without a build answers in English.
* **A sentence is recognised by its own words.** The values are what stands between them, and a value that is a sentence too is said as well. A sentence with few words of its own, such as `{a} for {b}`, also fits what somebody else wrote, so it only counts with values the list knows.
* **The name of a field says whose words it holds.** Ids, codes and names stay. So do the fields that hold what people and agents write, such as a brief, a comment or an acceptance criterion.
* **What the browser reads for its meaning arrives in English**, and the browser says it itself: the sentences Ploeg recorded about a Work Item ([`ploeg-sentences.js`](../../public/core/ploeg-sentences.js)) and the reason a session stopped (`tellsWhyItStopped` in [`progress.js`](https://github.com/unfold-hq/unfold/blob/c8a9de5f3/apps/unfold/public/core/progress.js), which left with the sessions in [ADR 0118](0118-the-session-engine-leaves-unfold.md)).
* **The work for one answer has a limit.** Past it the rest of that answer stays in English.

### Consequences

* Good, because an error, a check and a live update are in Dutch without a change in the module that writes them.
* Good, because `npm test` fails on a new sentence of the server without Dutch, as it does for the app.
* Good, because the API did not change. Its messages were always for people, and its codes for programs.
* Bad, because a text can be missed or mistaken: a sentence that is put together in an unusual way stays in English, and what somebody wrote in a field with a general name could be taken for a sentence of Unfold when it uses the same words.
* Bad, because the first Dutch request of a server reads 0.5 MB, and a text it did not meet before costs time. The recorded answers of the demo took 5 to 16 ms the first time and under 4 ms after that.
* Neutral, because notifications to a phone, a mail or a chat stay in English. They leave without a browser, so the server does not know the language.

### Confirmation

* [`test/spoken.test.ts`](../../test/spoken.test.ts) checks that every sentence with enough words of its own is found with values in it, and that names, codes, other people's words and Ploeg's sentences stay.
* [`test/spoken-answers.test.ts`](../../test/spoken-answers.test.ts) asks a running server the same things with and without the cookie: an answer, an error and a page.
* [`test/dutch.test.mjs`](../../test/dutch.test.mjs) reads the modules of the server too.

## Pros and Cons of the Options

### Pass the language to every module that writes a sentence

* Good, because nothing has to be recognised.
* Bad, because some 170 modules would carry a language they do not use, and a job that runs at night has no reader to ask.
* Bad, because what is stored would be in the language of whoever happened to cause it.

### Send a code and the values

* Good, because it is exact.
* Bad, because every one of 3,200 sentences would need a code and a contract, and every other client would have to make the sentences too.

### Let the browser translate the finished text

* Good, because the server does not change.
* Bad, because the list would come on top of what the browser downloads.

## More Information

* [Languages](../languages.md) says how to write a text the server can say again.
* Look again when notifications should follow the language of the person, or when a second language is added: the server then needs to know the language of an account.
