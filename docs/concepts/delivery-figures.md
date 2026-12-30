---
type: explanation
audience: [owner, operator, contributor, agent]
owner: unfold
last_verified: 2026-12-30
verified_by: "Source read and tests run on 2026-12-30: apps/unfold/src/cards/{assemble,flow,timeline,settings}.ts, apps/unfold/public/core/delivery-figures.js and apps/unfold/public/screens/work/figures.js; the flow calculation gave the same result as the code it replaced on 4,318 recorded cases"
---

# Delivery figures

Every Work Item has figures about its delivery: what the Runs cost, how long the work took, how long people waited for each other and since when the change is live. You find them on the Work Item's page under **All figures**. This page says where each figure comes from and where it misleads.

## Where the figures come from

Ploeg records the facts: Runs and their usage, pull requests with reviews and checks, deploys, and every status the ticket passed on its board ([Ploeg ADR-0079](../../apps/ploeg/docs/adrs/0079-run-cards-belong-to-the-consumer-and-ploeg-supplies-delivery-facts.md)). Unfold puts the facts of one Work Item together each time somebody reads them (`apps/unfold/src/cards/`) and stores nothing. The API and the VS Code extension read the same answer, which the API calls `card` ([Unfold ADR 0115](../../apps/unfold/docs/adrs/0115-the-collectible-cards-leave-unfold-and-the-delivery-facts-stay.md)).

A figure that nobody reported reads "Not reported" or is left out. It is never shown as zero.

## What each figure means

| Figure | What it says | Where it misleads |
| --- | --- | --- |
| Cost and tokens | What the Runs reported. While a Run is running: what finished Runs reported plus the model gateway's running total. | A harness that does not report usage leaves the total too low, and the figure says so. |
| Run time | The time the Runs took, added up. | Runs that work side by side both count. |
| Change | Added and removed lines and files, over all pull requests of the Work Item. | Generated files and lockfiles count. |
| Lead time | From the ticket's creation in the tracker to the release. | A ticket that waited a year in the backlog has a lead time of a year. |
| Cycle time | From the first status that means work, or the first Run, to the release, or to the merge when the repository reports no deploys. | It depends on people moving the ticket. |
| Time to start | From the ticket's creation to the first work, shown while nobody started. | |
| Blocked | Time the ticket stood in a status that means blocked. | A board without such a status has no blocked time. |
| First feedback | From ready for review to the first review or comment by a person other than the author. | It measures how fast the team answered, not how good the change was. |
| Open to merge | From opening the pull request to the merge. | A change that waits for a release window looks slow. |
| To production | From the merge to the first deploy that carried it. | It needs [deploys sent to Ploeg](../../apps/ploeg/docs/how-to/send-deploys-from-a-pipeline.md). |
| Estimate | The tracker's estimate beside the working time of the cycle. | Not every tracker has one. |

Durations also count working time, under the Team's calendar: Monday to Friday, 09:00 to 17:00 in Europe/Amsterdam, unless the Team sets its own hours and holidays.

A column on a board counts as `active`, `waiting`, `blocked` or `done` by its name. A board can set each column's kind.

## A record of a change, not a score of a person

A figure describes a change. The person appears in one role, the **Steward**: whoever merged the latest pull request, otherwise the last person who approved one. A bot or an agent is never the Steward.

* The figures never change what Ploeg authorizes, budgets or merges.
* No page adds them up per person or ranks people by them.
* Waiting and blocked time say how work moves through a team, not how fast a person works.

In a company with a works council, a system that names people beside the record of their work can still need its consent. The [works council and DPIA pack](../reference/works-council-pack.md) helps to ask for it.

## Settings

`cards.rules` in Unfold's [configuration](../../apps/unfold/docs/operations/configuration.md) holds the working hours of a Team, the kinds and Gates of a board's columns, extra bot logins and the environment that counts as release. `cards.rules.flow: false` turns off the figures that come from the ticket's statuses.
