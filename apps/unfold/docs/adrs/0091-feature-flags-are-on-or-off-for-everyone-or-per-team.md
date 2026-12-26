---
status: proposed
date: 2026-12-26
decision-makers: Ryan Grippeling
review-by: 2027-03-26
---

# Feature flags are on or off, for everyone or per Team

## Context and Problem Statement

[ADR 0043](0043-feature-flags-are-flagd-rules-evaluated-in-process-behind-openfeature-s-interface.md) gave Unfold everything a flag platform offers: percentages, ramps, schedules, segments, prerequisites, experiments, other flag services as a source, and an endpoint for other clients. Since then [ADR 0089](0089-a-feature-flag-exists-only-while-somebody-still-has-to-choose.md) and [ADR 0090](0090-an-unfinished-part-leaves-unfold-with-its-code.md) brought the flags down to six. Each of the six is on or off, for everyone or for a Team. An installation has tens of people, so a percentage of them says nothing.

How much of a flag platform does Unfold need?

## Decision Drivers

* An administrator sees at once who gets something, and can change it in seconds.
* An installation that sets flags in its configuration keeps working.
* Less to learn, test and secure.

## Considered Options

* On or off, for everyone or per Team
* Keep the whole of ADR 0043
* Booleans in the configuration file only

## Decision Outcome

Chosen option: **on or off, for everyone or per Team**, because that is how every remaining flag is used.

* A variant is `true` or `false`. Kinds are `release`, `ops` and `permission`.
* A rule comes from the code, then the configuration file, then the watched flag file, as before, in the format of a flagd document. Of its rules Unfold reads `var`, `if`, equality, `!`, `!!`, `and`, `or`, `in` and `$ref`.
* An administrator's override under Settings › Labs is for everyone, or on for the Teams they name. It wins over every rule. A person in a named Team can still opt out of a Labs flag; an override for everyone also wins over that.
* A flag asked about one Team, such as `runs.tripwire`, looks at that Team only.

Removed: percentages, ramps, schedules, segments, prerequisites, experiments with their `flag.exposed` and `flag.tracked` events, flags that exclude each other, the export as flagd JSON, asking another flag service over OFREP, and answering OFREP.

The settings `flags.providers`, `flags.strategy` and `flags.console` are refused with the reason. Rollouts and segments that an earlier version stored stay in the database and in a Tenant export, no longer apply, and are named once in the log at startup as `flag.rollout_ignored`.

### Consequences

* Good, because "on for Team bronze" is the whole answer to who gets something.
* Good, because the browser no longer records who reached which flag.
* Bad, because a flag service such as Flipt or Unleash can no longer decide Unfold's flags.
* Bad, because an installation that authored a percentage or a segment has to choose again after the upgrade.

### Confirmation

* `test/flags.test.ts` covers the layers, the override for everyone and per Team, opting out, a rule Unfold does not read, and a database from before this decision.
* `test/api-flags.test.ts` covers the same over HTTP, and `test/config-schema.test.ts` the refused settings.

## Pros and Cons of the Options

### Keep the whole of ADR 0043

* Good, because a hosted service with many customers may want percentages one day.
* Bad, because nobody uses it and every change has to keep it working.

### Booleans in the configuration file only

* Good, because there is nothing to evaluate.
* Bad, because an administrator could not switch something off without a deployment.

## More Information

* This decision replaces the rollout, segment, experiment, provider and OFREP parts of ADR 0043. Its registry, layers, watched file, Labs choices and audit trail stay.
* The removed code is in the Git history before this decision's pull request.
* Re-evaluate when one installation serves enough people for a percentage to mean something.
