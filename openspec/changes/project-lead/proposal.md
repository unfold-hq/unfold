## Why

A developer with several desktop chats has to remember which one owns a change, ask for progress and reconcile an old failure with a later pull request. A project can already [prepare work](../../../apps/unfold/docs/adrs/0107-a-project-is-a-conversation-that-puts-work-ready.md#L32). It should also help the developer find a trustworthy answer when the work began in a chat without a ticket.

## What Changes

Pin **Project lead** above the project folders. Ask once, see which sources answered, correct the destination and continue in the original chat. A private **My attention** view lists decisions from accessible projects and takes the person into one project to act.

A first useful delivery answers “What needs me?” from existing facts, including an explicit gap for missing evidence. The next lets a person ask selected chats without interrupting them. Later deliveries support tracked goals, scoped delegation and a daily briefing. [Design and delivery gates](design.md#delivery-and-measurement) describe when to enable each.

## Capabilities

### New Capabilities

- `project-lead` combines project evidence, routes questions, follows work and prepares decisions.
- `personal-overview` assembles an individual's attention list without sharing context across projects.

### Modified Capabilities

None. Existing project conversation, coordination, Linked Session and Work Item contracts keep their current meaning.

## Impact

Proposed for apps/unfold. The [desktop client](https://github.com/unfold-hq/unfold-client/pull/4) already offers a project conversation, chat selection and reversible folder and title suggestions. This proposal describes the wider project and privacy requirements. The server remains the authority for project access and offers. Desktop owns local chat inclusion and delivery. Ploeg remains the only execution engine for managed work under [ADR 0118](../../../apps/unfold/docs/adrs/0118-the-session-engine-leaves-unfold.md#L8). No release, migration or provider calls in this proposal.

## Non-goals

No agent with unrestricted access to every chat. No transfer of private transcripts, second scheduler, silent resume, automatic approval, merge or deployment. No change to tracker priority or to the pinned Ploeg bundle.
