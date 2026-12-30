---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# The collectible cards leave Unfold, and the delivery facts stay

## Context and Problem Statement

Unfold drew every Work Item as a collectible card ([system ADR-0030](../../../../docs/adr/adr-0030-run-cards-are-an-unfold-domain-on-top-of-ploegs-delivery-facts.md)): seven skins with a 3D one on three.js, themes with a designer and generated art, grades, cracks and mends, finishes, sets, binders, packs and season pages. Measured on 30 December 2026, that was 3.3 MB of the 7.3 MB in `public/`, 6.3 MB of test fixtures, 21 API paths and 18 tables. None of it helps a person decide about a change, and [ADR 0041](0041-the-work-item-page-shows-plain-figures-and-the-card-has-its-own-page.md) had already moved the card off the Work Item page.

The same code also held something people use every day: it put Ploeg's delivery facts together into the figures, the deploys and the live usage that the Work Item page shows, and that the VS Code extension reads.

On 30 December 2026 the owner asked for the cards to leave Unfold completely, after an export with everything learned from them, so that they can come back as a project of their own.

What leaves, what stays, and what happens to an installation that used them?

## Decision Drivers

* Unfold holds what people use to hand over, follow and review work.
* The Work Item page and the VS Code extension keep their figures.
* An installation that set something up learns at the upgrade that it no longer does anything.
* Nobody loses data at an upgrade.

## Considered Options

* Remove the cards and everything that existed for them, and keep one answer with the delivery facts
* Hide the cards and keep their code
* Move the cards to a package that Unfold loads when an installation asks for it

## Decision Outcome

Chosen option: **remove the cards and everything that existed for them, and keep one answer with the delivery facts**, because the owner decided it, and because a card needs nothing from Unfold that the facts do not already give.

| Leaves | Stays |
| --- | --- |
| The card with its skins, effects and page, the designer, themes and generated art | The figures under **All figures** on the Work Item page |
| Grade, condition, finish, sets, roster and events | State, Steward, pull requests, reviews, checks, Runs, cost, deploys, release and live usage |
| Binders, packs, season pages and card logins | The figures of each Team under Insights |
| "Trace this bug", with cracks, mends, disputes and referees | A person files a bug as a task and links the change that caused it |
| The card comment on the pull request | What Ploeg and the agent write on the pull request |
| Approval times, review rounds, comment counts, CI minutes, reruns, complexity and test ratio, which only the card showed | Lead time, cycle time, time to first feedback, blocked time, open to merge and merge to production |

[`assembleCard`](../../src/cards/assemble.ts) builds the answer from Ploeg's facts on every read and stores nothing. The figures and their limits are explained in [Delivery figures](../../../../docs/concepts/delivery-figures.md).

* **The names stay.** `GET /api/ploeg/work-items/:id/card`, its `card` field and the `cards.rules` setting keep their names, because the VS Code extension and existing configuration files use them. In the API, `card` means the delivery facts of one Work Item in one answer. A new name would break both and change nothing for a person.
* **A removed setting is refused with the reason**, as [ADR 0090](0090-an-unfinished-part-leaves-unfold-with-its-code.md) does: `cardThemes`, `ploeg.forgeLogins`, `cards.backfillPeriods`, `cards.teams`, `cards.publishPullRequestComment`, and under `cards.rules` a repository's `style` and `rarity.sizeExclude` and a Team's `referees`, `hotfixLabels` and `pullRequestComment`.
* **Nothing deletes stored data.** A new database gets no card tables. In an older one they stay, unread, and the [export](../operations/leaving-unfold.md) of a Tenant or a person still holds them.
* **The demo** has the same Work Items, with figures built by the same code as real ones.

### Consequences

* Good, because the browser part is 45% smaller, a page no longer carries a 3D engine, and three.js leaves the vendored code.
* Good, because no background job reads every Work Item to keep cards up to date.
* Good, because Unfold no longer stores a judgement about who caused a bug.
* Bad, because an installation that used binders, packs, themes or bug tracing loses them at the upgrade.
* Bad, because the word `card` stays in the API and the configuration for something that is no longer a card.

### Confirmation

* [`test/cards-assembly.test.ts`](../../test/cards-assembly.test.ts), [`test/cards-flow.test.ts`](../../test/cards-flow.test.ts), [`test/cards-rules.test.ts`](../../test/cards-rules.test.ts) and [`test/delivery-figures.test.mjs`](../../test/delivery-figures.test.mjs) pin the answer and the figures.
* Before the old code left, the new flow calculation gave the same result on 4,318 cases from the old golden files, and the new answer matched 90 recorded cards apart from empty values that used to be absent.
* `test/config-schema.test.ts` refuses each removed setting. `test/tenant-export.test.ts` exports the old tables from a database that has them.

## Pros and Cons of the Options

### Hide the cards and keep their code

* Good, because they return in a minute.
* Bad, because every change keeps paying for them, which is why ADR 0090 removes unfinished parts.

### Move the cards to a package that Unfold loads

* Good, because Unfold would show them again without its own code.
* Bad, because it needs a plugin boundary for one consumer that does not exist yet. The card project can read the same API.

## More Information

* Retires, once accepted: [ADR 0026](0026-run-cards-render-in-a-card-runtime-with-skin-packs-and-themes.md), [0028](0028-the-forge-skin-renders-run-cards-in-3d-with-vendored-three-js.md), [0029](0029-binders-packs-and-pulls-collect-run-cards-privately-and-fairly.md), [0030](0030-unfold-traces-bugs-under-an-administrator-mapped-forge-login.md), [0031](0031-card-themes-a-card-designer-and-generated-art.md), [0032](0032-an-effects-director-plays-run-card-moments-once-by-tier-within-accessibility-rules.md), [0033](0033-a-forge-card-s-art-window-is-an-inner-world-its-holder-may-decorate-privately.md), [0034](0034-run-cards-show-rarity-as-frame-metal-and-a-set-symbol-and-reveal-it-once-at-release.md), [0035](0035-run-cards-lead-with-three-or-four-kpis-for-their-state-and-keep-the-rest-on-the-back.md) and [0045](0045-unfold-records-the-run-card-rules-it-computes.md), and the card page of [0041](0041-the-work-item-page-shows-plain-figures-and-the-card-has-its-own-page.md). System ADR-0030 keeps its core: Ploeg supplies facts, and Unfold decides what to make of them.
* The last commit that holds the cards is `827a26653` on `development`.
* The research behind the cards stays in `docs/research/`.
