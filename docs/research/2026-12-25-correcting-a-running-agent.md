# Correcting a running agent, against a real Ploeg

Date: 25 December 2026. This is a record: it says what happened when a person corrected a running agent the way [Unfold ADR 0083](../../apps/unfold/docs/adrs/0083-a-person-corrects-a-running-agent-with-one-sentence.md) describes.

## Setup

Real: ploegd and three workers built from Ploeg's `development`, their Postgres, Unfold with this change, and a browser that pressed the buttons at 390 by 844 pixels. Stand-ins: the tracker, the forge and the model gateway are small servers from Ploeg's own tests, and the agent is a script behind the Agent Client Protocol that edits, runs commands and stops when it is cancelled. So this proves the path of the sentence and of the work, and says nothing about how well a model follows it.

## What happened

| | First task: the invoice total leaves out delivery | Second task: show the VAT on the invoice |
| --- | --- | --- |
| What the agent did wrong | Fixed the total, then started to rewrite the login page | Added VAT on top of the price, then ran the same command over and over |
| How the person found out | Looked at the Work Item | The alert: off course after 40 seconds, called three minutes and 52 seconds later |
| The sentence | "Leave the login page alone. Only fix the total on the invoice and test it." | "The VAT is inside the prices: take 9/109 of the total, do not add it on top." |
| From the sentence to a fresh agent | 19 seconds | 5 seconds |
| What the fresh agent found | The branch with a commit that held both the good and the unwanted change; the sentence as an operator note, "what they want now" | The same |
| The end | A pull request with the total and its test, the login page as it was | A pull request with the right VAT and its test |
| The alert | None | Ended by the person, counted as right |

The browser was closed after the sentence in both cases; the server did the rest.

## What it changed

* The first unwanted change was already on the branch when the fresh agent started, because Ploeg commits what an agent leaves behind. "Leave the login page alone" does not say that the change must go. Unfold now adds one sentence that does.
* The Work Item in the tracker reads **blocked** from the stop until the pull request is there, and carries two comments of Ploeg about a take-over. Ploeg sets a status when work needs a person and when it is ready for review, and none when it starts again. That is Ploeg's to change.
