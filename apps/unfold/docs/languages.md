---
type: how-to
audience: [contributor, agent]
owner: unfold
last_verified: 2026-12-30
verified_by: "On 2026-12-30 every rule on this page was used to translate the whole browser app into Dutch, and `test/dutch.test.mjs` and `test/browser-build.test.ts` checked the result."
---

# Languages

Unfold is in English and Dutch. This page says how the browser app gets its Dutch, what to do when you add or change a text, and how to add a language. [ADR 0116](adrs/0116-the-browser-app-is-built-once-for-each-language-from-its-english-source.md) records why it works this way.

## How it works

* **You write English.** A text stands in the code as the English sentence a person reads. There is no function around it and no key to think of.
* **The build says it in Dutch.** `npm run browser:build` builds the app once for each language. For Dutch, [`scripts/languages/texts.mjs`](../scripts/languages/texts.mjs) finds the texts in each module and puts the words from [`languages/nl/`](../languages/nl/) in their place. The result is `dist/index.html` in English and `dist/nl.html` in Dutch, each with a script of its own, so nobody downloads two languages.
* **A person chooses once.** The choice stands in Preferences and on the sign-in page. The browser keeps it in the cookie `unfold_language`, and the server answers with the page in that language. English is what everyone starts with.
* **A checkout serves the source**, which is English, and offers no choice. To see Dutch, build and serve the build:

```bash
npm run browser:build
UNFOLD_BROWSER_DIR=dist node src/main.ts --demo
```

## When you add or change a text

1. Write the English sentence in the code.
2. Run `npm run dutch`. It adds the new texts to `languages/nl/` with empty words, takes out what the app no longer says and lists what is left to do.
3. Fill in the words and run it again. It checks that each translation fits its sentence.

`npm test` fails while a text has no words, so an untranslated text never reaches a release.

A dictionary holds the English on the left and the Dutch on the right:

```json
{
  "{name} works on {title}": "{name} werkt aan {title}",
  "{tasks} {is|are} waiting": "{tasks} {wacht|wachten}",
  "task|tasks": "taak|taken",
  "Open <a>the task</a> to go on.": "Open <a>de taak</a> om verder te gaan.",
  "work-item": null
}
```

| In the key | What it is | In the translation |
| --- | --- | --- |
| `{name}` | A value the code fills in | Every one comes back, in any order. A second value of the same name is `{name#2}` |
| `{is\|are}` | Words the code chooses between | As many words in the same order. It may be left out, or used twice |
| `task\|tasks` | One and several of a counted thing | Both forms |
| `<a>…</a>` | A link or an emphasis inside the sentence | The same tags, around the words they belong to |
| `null` as the value | Not a text for a person: an id, a word the code compares with | |

The words of a module come from the dictionary of its folder, and else from `shared.json`. When one module needs other words for the same English, give it a dictionary with its own name, such as `languages/nl/screens/work/log.json`. `npm run dutch` keeps every text in its place.

## Write code that can be said in another language

* **Whole sentences.** Write `` `${name} works on ${title}` ``, not three pieces that are glued together. Another language has another order.
* **Compare ids, not words.** `if (label === 'In review')` stops working in Dutch. Compare the state behind the label. The same goes for a word used as a key of an object.
* **Single words in a table.** A single lowercase word looks like an id, so the build leaves it alone. Put such words in an object whose name ends in `Words`, `Labels`, `Names`, `Nouns` or `Titles`: `const stateWords = { done: 'done' }`.
* **Counted things through `plural`.** It asks for one and several.
* **Names of days and months** use `wordLocale` from [`core/language.js`](../public/core/language.js). Amounts and dates in digits follow the format in Preferences.
* **What everybody reads is English.** Text that is sent to an agent or a model, or that is kept where people with another language read it, stays English. Write `null` for it. A draft that a person sees and changes first is translated.

Some modules are left out altogether, because their words are examples or hold both languages themselves. The list is `inEnglish` in [`scripts/languages/dictionary.mjs`](../scripts/languages/dictionary.mjs).

## How the Dutch reads

As a colleague says it: `je`, short sentences, sentence case and no dashes between sentences. The words of the trade stay as Dutch developers use them: Work Item, Run, agent, pull request, review, merge, branch, budget, token. Everything else is Dutch. These come back often:

| English | Dutch | | English | Dutch |
| --- | --- | --- | --- | --- |
| Now | Nu | | Needs you | Heeft jou nodig |
| Take on | Oppakken | | hand back | teruggeven |
| Take control | Overnemen | | brief | opdracht |
| Done when | Klaar als | | attempt, round | poging, ronde |
| spend | kosten | | held, settled | gereserveerd, definitief |
| findings | punten | | off course | afgedwaald |
| snooze | uitstellen | | connect, disconnect | koppelen, loskoppelen |
| Could not load X | X kon niet worden geladen | | Try again | Opnieuw proberen |

## Still in English

* What the server says itself: error messages, the checklist on Connections, the names of webhook events and the sentences on Status. They are next.
* The hosted demo on the public site, the editor extensions and Unfold Desktop.
* What people, agents, trackers and forges wrote. Unfold never translates that.

## Add a language

1. Add its code to `languages` in [`scripts/languages/dictionary.mjs`](../scripts/languages/dictionary.mjs).
2. Make an empty folder `languages/<code>/` and run `npm run dutch`. It writes every text with empty words.
3. Fill them in. The page, the choice in Preferences and the tests follow from the list.
