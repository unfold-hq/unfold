---
status: proposed
date: 2026-12-29
decision-makers: Ryan Grippeling
review-by: 2027-03-29
---

# A person speaks their words and the installation's own model writes them down

## Context and Problem Statement

An agent goes on with what a person writes under **Send back** or **Correct it**. People judge a change on a phone, beside the running application or between two meetings, and there a sentence is quickly said and slowly typed. What is typed there gets short, and an agent with half a sentence does half the work.

How does a person say what is not right, without their voice going somewhere they did not choose?

## Decision Drivers

* The agent gets the person's words, not what a model made of them. The person sees the text before it goes.
* A voice is personal data, and people talk about clients. The installation decides where it goes and says so.
* It works in the browsers people have, on a phone too.
* An installation without a speech model loses nothing.

## Considered Options

* Record in the browser, write it down with a model the installation names, show the text
* The browser's own speech recognition
* A spoken conversation with a model
* Leave it to the keyboard of the phone or computer

## Decision Outcome

Chosen option: **record in the browser and write it down with a model the installation names**, because only then does the installation decide where the voice goes, and the result is text the person can check.

1. **What the person does.** Under the text field of **Send back** and **Correct it** stands **Speak**. One press starts, the next one stops, and the words appear in the field below what already stood there. The person reads them, changes them and sends them as always. Nothing goes to an agent by itself: the send button is off while a recording runs or is written down.
2. **What Unfold does.** The browser sends the recording to `POST /api/dictation`. [`dictation.ts`](../../src/dictation.ts) passes it to `/audio/transcriptions` of the configured address, which is what LiteLLM, vLLM and the usual Whisper servers offer, and answers with the text. Unfold stores and logs neither the recording nor the text. Closing the dialog throws a recording away. The Action Record says that a person had spoken words written down, never which words.
3. **Whose model.** `dictation` in the configuration names the address, the model and a key of Unfold's own. `goesTo` says in words where the voice goes, and stands beside the button. Without `dictation` there is no button, and the same holds for a browser that cannot record and for the demo, which calls no model.
4. **Limits.** One recording lasts at most five minutes and is at most 10 MiB. It counts against the person's `ask` limit, because it costs time of a model. The gateway holds the budget of the key.

### Consequences

* Good, because a phone is enough to say in a minute what would take five to type.
* Good, because the same field, the same limits and the same Ploeg command stay in use. Nothing new can start an agent.
* Bad, because an installation has to run or buy a speech model first.
* Bad, because the text comes after the person stops, not while they speak. A streaming model needs another connection for a few seconds of gain.
* Bad, because such a model can invent a sentence when nobody speaks. The person reads the text before it goes.

### Confirmation

* `test/dictation.test.ts` covers what the model gets, every way it can fail, the setting, who may use it and what is kept from the answer.
* `test/dictation-view.test.mjs` covers when the button is there and what it says.
* The `dictation` flow of `scripts/browser-check.mjs` records in Chromium with a made-up microphone and a stand-in for the model.
* Reconsider when people turn out not to use it, or when a browser can recognise speech on the device itself in the languages people speak.

## Pros and Cons of the Options

### The browser's own speech recognition

* Good, because it needs no model and shows words while a person speaks.
* Bad, because by default [the browser chooses](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/processLocally) whether the voice stays on the device or goes to a server of its maker. Which browser recognises which language on the device differs, so an installation could not say where a voice goes.

### A spoken conversation with a model

* Good, because a model can ask what the person means.
* Bad, because the agent then gets what the model understood. It costs more, and asking is what the agent already does with a question on the Work Item.

### Leave it to the keyboard

* Good, because there is nothing to build, and people who like it keep using it.
* Bad, because it differs per device, and the voice goes where the maker of the keyboard decides.

## More Information

* [Speaking instead of typing](../operations/live.md#speaking-instead-of-typing) says how an installation turns it on.
* A comment on the pull request itself is another way to say what is not right. That belongs to Ploeg, which records it in its own ADR-0218.
