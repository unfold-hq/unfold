---
status: proposed
date: 2026-12-26
decision-makers: Ryan Grippeling
review-by: 2027-03-26
---

# An unfinished part leaves Unfold with its code

## Context and Problem Statement

[ADR 0089](0089-a-feature-flag-exists-only-while-somebody-still-has-to-choose.md) keeps a flag only while somebody still has to choose. Some flags guarded parts that were built and never tried against the real tool they are for, or an earlier attempt at a page that a later one answers better, and that nobody asked to keep. Each still costs work: every change has to keep it compiling, tested, described and secure, and its page in Settings asks a person to think about it.

What happens to a part behind a flag that nobody uses and nobody waits for?

## Decision Drivers

* Unfold holds what people use.
* A part that reaches another system is proven against that system, or it is not offered.
* Bringing a part back stays possible.

## Considered Options

* Remove the part with its code, settings, documents and flag
* Keep the code behind a flag that is off
* Keep the code and turn it on for everybody

## Decision Outcome

Chosen option: **remove the part with its code, settings, documents and flag**, because the Git history keeps the work and the running product does not have to.

| Part removed | What does the job now |
| --- | --- |
| Requests from feedback tools, forms and email (`intake.requests`) | A person files the task in the tracker |
| Client Sign-off (`client.sign-off`, `client.sign-off-comment`) | The Agency decides Acceptance; [system ADR-0049](../../../../docs/adr/adr-0049-a-client-sign-off-is-input-to-acceptance-bound-to-the-head-commit-and-each-client-has-an-approver.md) stays proposed |
| Agent Trace comment on the pull request (`linked.trace-comment`) | The `agent-trace` report of the pull request's checks |
| Microsoft Teams notices (`notifications.teams`) | ntfy, Web Push and Slack |
| Shared Signals receiver (`identity.shared-signals`) | SCIM turns an account off and ends its credentials |
| MCP events (`mcp.events`) | Webhooks, or asking again |
| Skills over MCP (`mcp.skills`) | The plugin installs its skills |
| Live Work Item view and Unified Work Item page (`work.live-view`, `work.unified`) | The Work Item page, and the clear page of [ADR 0087](0087-the-work-item-page-answers-what-waits-for-you-and-whether-it-is-good.md) while its flag is on |
| The loop and the Fleet board on Now (`now.loop`, `now.fleet`) | Now, and the clear page of [ADR 0088](0088-now-is-one-list-of-what-waits-for-you.md) while its flag is on |
| Team builder, a demo (`teams.builder`) | Ploeg's Teams, chosen per List under Connections; the [design](../design/2026-11-01-agent-team-builder.md) stays proposed |
| The AI judge of a running Run (`cards.health.judge`) | Run health from the Run's own facts ([ADR 0046](0046-a-running-runs-health-is-computed-from-its-own-facts-and-a-judge-only-advises.md)) and the decider's progress checks |
| The decider's checks on tool calls (`runs.tripwire`) | The fixed patterns that mark risky calls, which count in Run health |

A removed setting is refused with the reason, so nobody believes it still works: `intake`, `notifications.teams`, `identity.sharedSignals` and `runHealth`.

Nothing deletes stored data. The tables of a removed part stay in the database of an installation that used it, unread. An account a Shared Signals event turned off stays off until an administrator turns it on under People.

### Consequences

* Good, because there is less to learn, test and secure.
* Good, because a page on the website describes something that exists.
* Bad, because an installation that used one of these parts loses it at the upgrade.
* Bad, because bringing a part back means adapting old code to the Unfold of that day.

### Confirmation

* `npm run check` fails when code reads a flag the registry does not have.
* `test/config-schema.test.ts` and the configuration schema refuse a removed setting.

## Pros and Cons of the Options

### Keep the code behind a flag that is off

* Good, because turning it on takes a minute.
* Bad, because untried code grows old while it looks finished.

### Keep the code and turn it on for everybody

* Good, because it would be used at last.
* Bad, because nobody has proven these parts against the real tools.

## More Information

* The code of every part above is in the Git history before this decision's pull request.
* Release notes name each removed part.
