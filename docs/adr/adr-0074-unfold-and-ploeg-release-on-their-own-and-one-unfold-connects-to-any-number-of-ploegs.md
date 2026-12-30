---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
---

# Unfold and Ploeg release on their own, and one Unfold connects to any number of Ploegs

## Context and Problem Statement

On 2026-12-30 the owner asked for two things. Unfold and Ploeg must stand apart: a Ploeg release may not have to come before an Unfold release, and may not cause one. And one Unfold must connect to none, one or several Ploegs without knowing beforehand which: perhaps nothing is connected yet, perhaps one cannot be reached, and each may run its own version.

Unfold is tied to one exact Ploeg today:

* [ADR-0039](adr-0039-unfold-depends-on-a-released-ploeg-through-its-contract-bundle-and-go-module.md) pins one release, and moving the pin is a `fix(ploeg)` commit that cuts an Unfold candidate. Of the 130 candidates from rc.300 to rc.429, 15 moved the pin and 7 held nothing else.
* [ADR-0041](adr-0041-a-ploeg-release-opens-unfolds-pin-pull-request-by-running-unfolds-recipe.md) lets every Ploeg release open that pull request, and a nightly check was red while the pin was behind.
* Unfold only ever tested against the pinned Ploeg. Whether it works with the one before it, or the one after it, nobody knew. It compared a feature's first release with the pin, not with the Ploeg it was talking to, so an older Ploeg was offered steps it does not have.
* The configuration holds one `ploeg`, and Unfold does not start without it.

[ADR-0044](adr-0044-unfold-refuses-a-ploeg-that-does-not-serve-the-contract-majors-it-requires.md) already makes Unfold ask a Ploeg at run time which contract majors it serves, and Ploeg ADR 0147 already allows only additions inside a major. What is missing is a tested range, an answer for what an older Ploeg lacks, releases that do not follow each other, and more than one connection.

How do the two release on their own, and how does one Unfold work with any number of Ploegs of different versions?

## Decision Drivers

* Neither product waits for the other to release.
* What Unfold promises about other versions of Ploeg is tested, not assumed.
* A person reads in one sentence what their Ploeg cannot do yet and which release adds it, before anything is sent.
* A Ploeg that is missing, unreachable or incompatible costs only what it would have served.
* The default installation stays one chart that works together.
* An installation with one Ploeg notices nothing: the same configuration, ids and links.

## Considered Options

* A. Keep the pin as a test input, support a tested range of Ploegs, and connect to a list of them
* B. Keep the pair, and automate it further so a Ploeg release reaches Unfold faster
* C. Put a registry between them, where each Ploeg announces itself and its features
* D. Run one Unfold for each Ploeg, with a page above them

## Decision Outcome

Chosen option: "A. Keep the pin as a test input, support a tested range of Ploegs, and connect to a list of them", because the contract both sides already keep makes a range possible, and only the checks and the second connection were missing.

### Releases

1. **A new Ploeg release never releases Unfold.** A commit scoped `ploeg` cuts no candidate, as `site` does not. The pin says which Ploeg Unfold's own tests, documentation and bundled chart use. It moves when its pull request is green, and travels with the next Unfold release that has a reason of its own. A pin that is behind is not an error any more, so the nightly check for that is gone.
2. **A change in Unfold that needs a new Ploeg does not wait for it on every installation.** The change lands with its feature in the list below, and an older Ploeg gets the sentence of point 5.
3. **The Unfold chart keeps carrying a Ploeg**, because a new installation needs one that is known to work. An installation that moves Ploeg on its own sets `ploeg.enabled: false` and installs Ploeg's chart, which has always been published separately.

### Versions

4. **The oldest supported Ploeg is one line in [scripts/ploeg-range/go.mod](../../scripts/ploeg-range/go.mod)**, now 0.2.0-rc.134 of 19 November 2026. [scripts/ploeg-range.mjs](../../scripts/ploeg-range.mjs) checks Unfold's expectation set against a Ploeg by linking that release's own Go packages: every route is served, every body Unfold sends is accepted, every field it reads is there. `mise run verify` runs it for the oldest and the pinned Ploeg. Every night it also runs for the newest published one, and for both sides of every release that brought a feature. Raising the oldest release is a reviewed change with a release note.
5. **[apps/unfold/src/ploeg-features.json](../../apps/unfold/src/ploeg-features.json) lists what an older Ploeg lacks**: the feature in a person's words, the first release that has it, and the calls it needs. The check fails when a release before that one already serves it, or a later one does not. Unfold refuses a request that uses such a feature before sending it, with `ploeg_feature_missing` and the release that adds it. Steps with their own first release, such as connecting GitHub, compare it with the connected Ploeg.
6. **A newer Ploeg is allowed to know more.** Unfold ignores fields it does not know. A Run, cost or account state it does not know reads as unknown. A Work Item in a state it does not know is left out of a list, and opening it answers `ploeg_state_unknown`.
7. The contract majors of ADR-0044 still decide whether Unfold talks to a Ploeg at all.

### Connections

8. **Unfold keeps a list of Ploegs, and it may be empty.** The settings name them under `ploegs`, each with an id, a name, an address and the name of the variable with its token; `ploeg` keeps working and means a list of one. An administrator connects, changes and disconnects others on the screen while Unfold runs, and Unfold keeps their token encrypted. A Ploeg from the settings changes only there. Without any Ploeg, Unfold starts, and says on the screens that need one that none is connected. This replaces the update of 2026-10-14 in [ADR-0002](adr-0002-ploeg-is-the-only-engine.md), which refused that start. Ploeg stays the only engine: without one, no work starts.
9. **Each connection stands on its own**: its own version, its own check every minute, and its own state of not checked yet, working, incompatible or unreachable. A list that spans Ploegs shows what the others answered, and the top of every page names the one that did not. Unfold's readiness depends on none of them.
10. **A Team belongs to one Ploeg.** Unfold sends a request to the Ploeg that has the Team, so a person chooses a Team and never a Ploeg. When two Ploegs have a Team of the same name, the Ploegs page says so, and the one that was connected first keeps it.
11. **The first Ploeg keeps its ids.** Work Items, Shifts, Runs and Cards of another Ploeg get an id that starts with its place, `place × 10^12 + id`. The place is stored when a Ploeg is first connected and is never given to another, so a link stays valid when the list changes. People read and type such a number as `2-109`: number 109 in the second Ploeg.
12. **A new tracker or forge connection goes to the Ploeg that was connected first.** Unfold shows the connections of all of them. Choosing a Ploeg while connecting waits until somebody needs it.

### What is built

Points 1 to 7 came with this record, and points 8 to 12 with the change after it. [Connect one or more Ploegs](../how-to/connect-one-or-more-ploegs.md) is the guide.

### Consequences

* Good, because a Ploeg release costs Unfold nothing, and an Unfold release waits for nothing.
* Good, because an installation can upgrade either one first, and reads what it misses.
* Good, because "works with" is a check with two ends instead of a belief about a pair.
* Good, because one Unfold can follow a team's own Ploeg beside the company's, or an old and a new one during a move.
* Bad, because a feature that needs a new Ploeg takes one more entry, in the features list. The check fails when it is forgotten: the oldest Ploeg then refuses a request that Unfold records.
* Bad, because a fix that is only in Ploeg reaches an installation with the bundled chart a little later: with the next Unfold candidate. Trunk cuts several a day. Who cannot wait runs Ploeg's own chart.
* Bad, because every place that assumed one Ploeg has to name which one.
* Neutral, because the range covers contracts, not behaviour. A Ploeg that answers in the right form with the wrong content is found by the tests with a real `ploegd`, which run on the pinned release.

### Confirmation

* [scripts/release-isolation.test.cjs](../../scripts/release-isolation.test.cjs) fails when a commit scoped `ploeg` releases Unfold, breaking or not.
* `node scripts/ploeg-range.mjs` runs in the Ploeg group of `mise run verify`; the nightly `ploeg-range` job runs it with `--published`, and a red run opens the workflow's issue.
* `scripts/ploeg-range/main_test.go` fails when a feature is listed too early or too late, when an older Ploeg refuses a request that no feature explains, and when a route is missing.
* `apps/unfold/test/ploeg-fleet.test.ts` runs Unfold against two Ploegs of their own release that stop answering, refuse, come back and share a Team name; it fails when a new question to Ploeg says nowhere which Ploeg it goes to. `ploeg-connections.test.ts` connects, changes and disconnects them while Unfold runs, and `live-without-ploeg.test.ts` starts Unfold without one.
* `apps/unfold/test/ploeg-features.test.ts` sends a request with a newer field to an older Ploeg and requires that nothing arrives there; it also reads a list with an unknown state.
* On 2026-12-30 the check passed on 0.2.0-rc.134, without 13 features, on 0.2.0-rc.308 with every feature, and on both sides of every release that brought one.

## Pros and Cons of the Options

### B. Keep the pair, and automate it further

* Good, because every installation runs exactly what was tested together.
* Bad, because it is what the owner asked to end: one product still releases for the other.
* Bad, because it does not help an installation whose Ploeg somebody else runs.

### C. Put a registry between them

* Good, because a new Ploeg would show up by itself.
* Bad, because it is a third thing to run and secure, for a list of a few entries that an administrator knows.

### D. One Unfold for each Ploeg

* Good, because nothing in Unfold changes.
* Bad, because a person's work, projects and reviews are split by where it happens to run.

## More Information

* This record is proposed until the owner accepts it.
* Changes [ADR-0039](adr-0039-unfold-depends-on-a-released-ploeg-through-its-contract-bundle-and-go-module.md) (a pin move releases nothing), [ADR-0041](adr-0041-a-ploeg-release-opens-unfolds-pin-pull-request-by-running-unfolds-recipe.md) (its pull request still opens, and cuts no candidate), [ADR-0043](adr-0043-an-unfold-release-is-one-chart-that-carries-the-ploeg-it-was-tested-with.md) (the pair is the default, not the only combination) and the skew window of [ADR-0044](adr-0044-unfold-refuses-a-ploeg-that-does-not-serve-the-contract-majors-it-requires.md) (a tested range instead of the minor before).
* Answers [ADR-0018](adr-0018-ploeg-releases-on-its-own-schedule-behind-a-tested-contract-version.md), which proposed separate schedules behind a tested contract version.
* Look at it again when Ploeg has its first stable release, because the oldest supported release then becomes a stable one.
