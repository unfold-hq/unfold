---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-06-30
---

# The browser app is built once for each language from its English source

## Context and Problem Statement

[ADR-0005](../../../../docs/adr/adr-0005-unfold-is-offered-to-agencies.md) says the product is in Dutch and English. On 2026-12-30 the browser app was in English only, and the owner asked for all of it in Dutch, with a choice in Settings.

The app then said about 9,000 different texts in 540 modules: whole sentences with values in them, sentences with a link inside, words that depend on a count. Several people and agents add texts every day. The first page may load 170 kB of script ([ADR 0113](0113-the-release-carries-the-browser-app-as-a-few-built-files.md)), and it had 3 kB left.

How does Unfold speak Dutch everywhere, and keep doing so while the app changes?

## Decision Drivers

* All of it, or it reads as unfinished: a Dutch page with English sentences is worse than an English page.
* Who adds a screen should not have to do more than write the sentence twice.
* A forgotten translation is found before the release, not by a customer.
* The first page does not get slower, in any language.
* A checkout still starts without a build.

## Considered Options

* Translate in the build, from English source
* Call a function with a key for each text, and load a table with the words when the app starts
* Translate the finished page in the browser
* A copy of the screens for each language

## Decision Outcome

Chosen option: **translate in the build**, because the code stays as readable as it is, no page carries two languages, and the same step that finds the texts can say which one has no translation.

* **The English sentence is the key.** [`scripts/languages/texts.mjs`](../../scripts/languages/texts.mjs) reads a module, finds what a person will read and asks a dictionary for the words. A value in a sentence becomes `{name}`, a choice between words `{is|are}`, and a link inside a sentence keeps its tags. The dictionaries are JSON files in `languages/nl/`, one for each folder of the app.
* **The build runs once for each language**, and writes `index.html` and `nl.html` with a script of their own.
* **The server picks the page** by the cookie `unfold_language`, which the browser sets when a person chooses in Preferences or on the sign-in page. English is the default. The cookie holds a language code and nothing about the person.
* **`npm run dutch` keeps the dictionaries in step** with the source, and `npm test` fails when a text has no words, when a translation does not fit its sentence or when a dictionary holds something the app no longer says.
* **What agents read stays English**, and so does what is kept for people who may read another language.
* **The words of a permission are kept as the person read them.** Unfold stores the exact text a person agreed to, so the server knows that text in both languages and compares it with both.

How to write a text, and how the Dutch reads, is in [Languages](../languages.md).

### Consequences

* Good, because every text of the app is in Dutch, and a new one cannot be forgotten.
* Good, because the first page in English did not grow. In Dutch it is 3% larger, since Dutch sentences are longer.
* Good, because the tests keep reading English.
* Bad, because the step has to tell a text from an id by how and where it is written. It errs on the side of asking: a dictionary says `null` for what turns out to be no text.
* Bad, because a module that compares with a word on the screen works in English and breaks in Dutch. Those found were changed to compare the state behind the word.
* Bad, because the build takes twice as long: 4 seconds more.
* Neutral, because choosing a language opens the page again.
* Neutral, because what the server says is not covered. That needs a step of its own.

### Confirmation

* [`test/dutch.test.mjs`](../../test/dutch.test.mjs) reads every module and fails on a text without words, a translation that does not fit and a dictionary that is out of step. It also holds the rules of the rewriting.
* [`test/browser-build.test.ts`](../../test/browser-build.test.ts) builds both languages, asks a server for the Dutch page and holds its size to a limit.

## Pros and Cons of the Options

### A function with a key for each text

* Good, because it is what most apps do and tools exist for it.
* Bad, because 9,000 places in the code would change at once, while others work in them, and every sentence would then be read in another file than the one that shows it.
* Bad, because the words of a language would come on top of the first page, or the page would wait for them.

### Translate the finished page in the browser

* Good, because no module changes.
* Bad, because a sentence with a name in it is no longer recognisable as that sentence, and what a person or an agent wrote is not to be told apart from what Unfold wrote.
* Bad, because each page would be drawn twice.

### A copy of the screens for each language

* Bad, because every change would be made twice, and the copies would grow apart.

## More Information

* [Browser UI](../browser-ui.md) describes the choice in Preferences and on the sign-in page.
* Look again when a third language is asked for, or when somebody outside the project wants to translate: they will want a tool that shows the sentence on its page.
