---
status: proposed
date: 2026-12-26
decision-makers: Ryan Grippeling
review-by: 2027-03-26
---

# A feature flag exists only while somebody still has to choose

## Context and Problem Statement

Unfold had 29 feature flags. Some guarded parts everybody already used. Others guarded parts that do nothing until an administrator configures them, so a person had to switch the same thing on twice. The rest guarded trials nobody finished. Every flag doubles the paths to test, to describe and to keep working.

When does a part of Unfold keep its own flag?

## Decision Drivers

* A person sets a thing up once and it works.
* A change is made and tested on one path.
* A trial ends: it stays without a flag, or it goes with its code.

## Considered Options

* A flag only while somebody still has to choose
* A flag for every part that can be switched off
* Keep the flags and change their defaults

## Decision Outcome

Chosen option: **a flag only while somebody still has to choose**, because a setting, a role or an opt-in already answers the question for the other parts.

A flag stays for a trial that waits for a judgement, or for a part that is not proven on a live installation. Everything else has no flag:

| Part | What decides now |
| --- | --- |
| Repositories added in Unfold (`repositories.stored`) | An administrator adds one |
| Notifications (`notifications.push`) | The person chooses a channel |
| Slack (`notifications.slack`) | The `notifications.slack` settings |
| Off-course calls (`runs.course-alerts`) | The person chooses the moment under Notifications |
| Session page in two columns (`linked.split-page`) | Always |
| Billing export (`billing.export`) | The `billing` settings and a mapping per Client |
| Webhooks (`events.webhooks`) | An administrator adds a receiver |
| SCIM (`identity.scim`) | The `identity.scim` settings |
| Audit export (`audit.export`) | An OTLP endpoint; an administrator reads their own Tenant's records |
| Tenant export (`tenant.export`) | An administrator starts one and types the Tenant id twice |

The fields and values that only reported such a flag go from the HTTP contract: `enabled` in the notifications, webhooks and SCIM answers, and the state `off` of a repository added in Unfold.

This changes the parts of [ADR 0059](0059-the-identity-provider-provisions-and-deprovisions-people-through-scim-and-pushed-shared-signals.md) and [ADR 0081](0081-a-running-agent-that-goes-off-course-calls-a-person.md) that put SCIM and off-course calls behind a flag.

### Consequences

* Good, because setting a part up is enough to use it.
* Good, because one path is left to test.
* Bad, because one Team or Tenant can no longer be left out of these parts with a flag.
* Neutral, because a deployment that still names one of these flags starts as before and logs `flag.unknown`.

### Confirmation

* `npm run check` fails when code reads a flag the registry does not have, or the registry holds one nobody reads.

## Pros and Cons of the Options

### A flag for every part that can be switched off

* Good, because an operator can stop any part without a release.
* Bad, because a part needs a setting and a flag, and forgetting one looks like a fault.

### Keep the flags and change their defaults

* Good, because nothing disappears.
* Bad, because both paths stay to be tested and described.

## More Information

* The flags that stay, and how to set them: [Feature flags](../operations/feature-flags.md).
* The registry the checks read: `src/flag-registry.json`, checked by `test/flags.test.ts`.
