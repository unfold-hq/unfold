## ADDED Requirements

### Requirement: Explain usage for one chat

Unfold SHALL show the owner activity, agent, provider, requested and reported model when available, message and error counts, duration, available tokens and cost by source. Unknown, estimated, unsettled and settled amounts MUST remain distinguishable. A session, turn or charge SHALL be counted once across reconnects and overlapping sources.

#### Scenario: One provider has incomplete usage
- **WHEN** a chat changes providers and the second provider supplies no token or price data
- **THEN** the owner sees the switch and both periods of activity, with missing measurements marked unknown and partial totals labelled

#### Scenario: A settled amount arrives after an estimate
- **WHEN** Desktop, Claude telemetry and a Ploeg settlement describe the same attributable work and events are replayed
- **THEN** only the settled amount contributes to that turn's total, and the same spend never enters billing again
- **AND** an overlapping estimate that cannot be separated is displayed separately and excluded from the sum

### Requirement: Understand Team use without inspecting conversations

Unfold SHALL offer authorized Team aggregates for usage in linked workspaces, including sessions, turns, model and provider choices, switches, errors, latency, tokens, costs and progression to tickets, handoffs and completed work. Analytics MUST respect telemetry controls, isolate tenants and exclude message content, personal drill-down and raw identifiers.

#### Scenario: Work starts before a ticket exists
- **WHEN** a chat later gains a ticket, leads to a confirmed handoff and its Work Item finishes
- **THEN** the eligible cohort records one originating chat and each observed milestone once, with unticketed chats retained in the denominator

#### Scenario: A breakdown identifies one person
- **WHEN** a filter or combination of published totals would expose a small group
- **THEN** Unfold suppresses the revealing breakdown and its complementary cells and provides no per-person export

#### Scenario: Analytics are disabled
- **WHEN** organizational policy or the person's telemetry setting disables analytics
- **THEN** their chat contributes no optional product events and private continuity and necessary spend accounting still work
