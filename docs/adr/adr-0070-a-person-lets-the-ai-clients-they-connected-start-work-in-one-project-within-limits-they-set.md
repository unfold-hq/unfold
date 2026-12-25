---
status: proposed
date: 2026-12-25
decision-makers: Ryan Grippeling
---

# A person lets the AI clients they connected start work in one project, within limits they set

## Context and Problem Statement

The owner wants the conversation of a Claude project to start jobs in Ploeg, so that the work runs in Ploeg and not in Claude's own threads (owner, 2026-12-25). Since that day `unfold_start_work` does so, and [ADR-0037](adr-0037-people-act-on-work-through-either-mcp-server-and-every-action-names-its-person-channel-and-confirmation.md) has it ask the person first with an MCP elicitation, and refuses a client that cannot show one.

That fits a person who is reading along. The conversation of a project often runs while nobody is: it plans, waits, and picks up the next piece of work hours later. Whether every Claude app shows an elicitation there is not documented either. A project that may only start work while somebody watches cannot run by itself, which is what it is for.

How can an AI client start work while the person is away, without a model ever deciding by itself what may be spent?

## Decision Drivers

* A model never acts on its own (ADR-0037). Somebody agreed to exactly what happens, and the record says who and to what.
* The most it can cost is known before it starts, and small unless the person says otherwise.
* It ends by itself. A permission nobody remembers is a risk.
* Nothing changes for a person who does not ask for it.
* Ploeg's scope freeze holds: the design needs no new Ploeg route.

## Considered Options

* A standing permission per person and project, given in the browser, with a number of jobs a day, an amount for one attempt and a last day
* Ask every time, as today
* Proposals: the client writes the work down and a person starts it later
* A switch for the whole installation that lets AI clients act without asking

## Decision Outcome

Chosen option: "A standing permission per person and project, given in the browser, with a number of jobs a day, an amount for one attempt and a last day", because it moves the person's agreement to before the start instead of dropping it.

1. **It is off until a person turns it on**, on the page of one project, for themselves. It covers starting work with `unfold_start_work` and nothing else: approving, stopping, handing off and every other action keep asking.
2. **Three limits, all required**: at most 20 jobs a UTC day (3 is offered), an amount for one attempt, and a last day at most 90 days ahead (30 is offered). The lower of this amount and the project's own budget goes to Ploeg, whose caps for the Team apply on top.
3. **The person agrees to a text, not to a form.** The page writes out what may start, where, by which Team, how often, for how much and until when. The browser sends that text back and Unfold stores it only when it equals the text it would write itself, so a project that changed in between is read again.
4. **It covers what the text names.** The Team and the repositories are fixed when the person agrees. When the project later gets another Team or repository, a start there asks again. The goal, brief and files are those the project has at the start, and the text says so.
5. **Each start names its basis.** The Action Record and Ploeg get the permission's id and the SHA-256 of the agreed text as the confirmation, in the place where a confirmed start has its own.
6. **The same words start once a day.** Unfold derives the request id from the person, the project, the day and the work itself, so a client that repeats a call gets the Work Item it already started, and no second one.
7. **Only a client that signed in as the person over HTTPS uses it.** An editor credential on a machine keeps asking. Giving and changing a permission needs a browser session, so a client cannot give itself one.
8. **It can be seen and stopped.** Everyone who reads the project sees who allowed what. The person and an administrator can stop it at any time. Work that already started keeps running and can be stopped as before.

When a start is not covered, or today's are used up, the tool asks the person as before.

This amends ADR-0037 for one action: "every action that changes state asks the person first" becomes "every action rests on a text the person agreed to first".

### Consequences

* Good, because the conversation of a project can start work at night, and the most it can spend a day is written on the project's page.
* Good, because every start still leads back to a person and the words they agreed to.
* Bad, because the model chooses the title and brief of each job without a person reading them first. The pull request is still reviewed, and nothing merges by itself.
* Bad, because text a model reads, such as an issue or a web page, can lead it to start work the person did not mean. The limits bound what that costs; the Team's isolation bounds what it reaches.
* Bad, because the amount counts per attempt. A person who restarts work spends it again; the text says "for one attempt".
* Neutral, because Unfold cannot tell a project's own conversation from its threads: both use the person's connection.

### Confirmation

* `apps/unfold/test/start-permissions.test.ts` covers giving, changing and ending, each limit, the day count, a repeated call, what Ploeg refused, and who and what a permission does not cover.
* `apps/unfold/test/mcp-http.test.ts` lets a client without elicitation start work over HTTPS under a permission, and checks the Action Record, what Ploeg received, the end of the day's starts and the end of the permission.
* The browser flow `start-permission` (`apps/unfold/scripts/browser/start-permission.mjs`) gives, changes and stops one at 1440 and 390 pixels.
* Not proven yet: a start by the conversation of a real Claude project.

## Pros and Cons of the Options

### Ask every time, as today

* Good, because a person reads each start.
* Bad, because a project cannot start anything while its person is away, or in a client that shows no form.

### Proposals

* Good, because a person still reads each start, at a moment of their own.
* Bad, because the work waits for a person again. It stays possible: a client can write a tracker task and leave it unassigned.

### A switch for the whole installation

* Good, because it is one setting.
* Bad, because one administrator then agrees for everyone, for every action, without an amount.

## Re-evaluation triggers

* Ploeg takes a limit per person or per project itself.
* A client can prove which conversation calls, so a permission can name one.
* Work started under a permission is withdrawn or rejected more often than work a person confirmed.

## More Information

* Amends [ADR-0037](adr-0037-people-act-on-work-through-either-mcp-server-and-every-action-names-its-person-channel-and-confirmation.md), as above. Its attribution rules stand.
* Builds on [ADR-0069](adr-0069-a-project-is-the-one-thing-a-person-makes-to-set-unfold-up.md): the project is where this is given.
* [How to connect Claude](../how-to/serve-unfold-mcp-over-https.md#claude-and-a-claude-project) and [the API](../../apps/unfold/docs/contracts/api.md#start-permissions).
