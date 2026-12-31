## ADDED Requirements

### Requirement: Compose a personal attention list
The client SHALL assemble authorized status rows locally and MUST NOT provide a combined project transcript or a cross-project action to a model.

#### Scenario: Two servers use the same project and task IDs
- **WHEN** both connections are active
- **THEN** show separately labelled groups and open each decision only in its owning context

#### Scenario: A server cannot answer
- **WHEN** the other projects have no pending decisions
- **THEN** show incomplete coverage and the last successful update separately from confirmed counts

#### Scenario: The same question appears in two views
- **WHEN** both rows identify the same scoped object, action and revision
- **THEN** count it once and restore attention for a subsequent unresolved revision

#### Scenario: Access disappears
- **WHEN** a person loses project access before following a notification
- **THEN** remove affected rows and deny the destination without revealing cached content

### Requirement: Offer a private daily briefing
The client SHALL allow a person to opt into one local briefing per local date and disable it without affecting work.

#### Scenario: The device slept through the scheduled time
- **WHEN** it wakes and opens twice that day
- **THEN** prepare one current briefing without external delivery, sensitive notification text or model calls

#### Scenario: The user disables the briefing
- **WHEN** the next scheduled time passes
- **THEN** no notification is produced and no Work Item or watch is cancelled
