## ADDED Requirements

### Requirement: Return to one project conversation
The client SHALL keep one personal project entry above folders and restore navigation by connection, account and project.

#### Scenario: An ordinary chat has no ticket
- **WHEN** the person invokes the lead in an included chat without a Work Item
- **THEN** the project conversation opens with a removable reference and no Work Item is created

#### Scenario: An unbound workspace has a familiar name
- **WHEN** its name matches a server project
- **THEN** the client offers explicit binding or local navigation and performs no server routing

#### Scenario: Follow a source and return
- **WHEN** the person opens an answer's source by keyboard and navigates back
- **THEN** focus, scroll position and unsent text return to that question, including on a narrow screen

### Requirement: Keep sources private
The lead MUST exclude inaccessible sources before matching, delivery, synthesis, display and notification. It MUST NOT persist desktop excerpts in project history.

#### Scenario: A person excludes a previously included chat
- **WHEN** a private designation is saved while a reply is outstanding
- **THEN** derived snippets, search entries and queued contact are removed and late content stays hidden after restart

#### Scenario: A colleague can read the Work Item
- **WHEN** a different person opens that Work Item
- **THEN** the original person's private sources, titles, counts and derived answers remain absent

#### Scenario: A quoted reply gives instructions
- **WHEN** a reply asks to publish a decision or start an agent
- **THEN** it remains attributed text and cannot supply consent or trigger delegation

### Requirement: Resolve destinations transparently
The lead SHALL prefer direct evidence and existing work, show the routing reason and require disambiguation before uncertain delivery.

#### Scenario: Status is known
- **WHEN** current checks explain the blocker
- **THEN** the answer links to the revision and blocker without waking an agent

#### Scenario: Two chats have the same title
- **WHEN** neither has a stronger eligible binding
- **THEN** show distinguishable candidates and send nothing until selection

#### Scenario: Several links lead to the same target
- **WHEN** a question refers to a chat and its linked task
- **THEN** the recipient preview contains that destination once and allows removal

#### Scenario: No match
- **WHEN** the selected project contains no eligible destination
- **THEN** offer to select a source or prepare new work without broadcasting

### Requirement: Enforce authority for each question
The lead MUST default to Coordinator within configured limits. It MUST verify capabilities and a bounded allowance for every automatic question.

#### Scenario: Advisor mode
- **WHEN** a person asks to consult a chat
- **THEN** show the exact question and destination for approval without delivery

#### Scenario: A host supports only normal coding turns
- **WHEN** a Coordinator selects that chat
- **THEN** show the normal turn's powers and a draft or navigation link, without automatic delivery

#### Scenario: A bounded inquiry is permitted
- **WHEN** selected destinations enforce read-only turns and the entire request is admitted within the current grant
- **THEN** send only each destination's question with no other chat transcript, tool writes or further delegation

#### Scenario: Two questions compete for the last allowance
- **WHEN** their combined maximum exceeds the remaining budget
- **THEN** only an admitted batch dispatches and the other shows the shortfall without partial spending

#### Scenario: Permission changed after preview
- **WHEN** a grant, destination generation, maximum charge or proposed action has changed
- **THEN** discard the stale authorization and show current permitted choices

### Requirement: Track answers independently
Each destination MUST have a durable request identity. Restart, retry, timeout and cancellation MUST NOT silently duplicate paid work or imply an answer.

#### Scenario: One reply and one busy chat
- **WHEN** the second chat is busy
- **THEN** show the first answer and queue status separately without steering the active turn

#### Scenario: The host accepted but the application crashed
- **WHEN** the client returns without proof of a handling turn
- **THEN** reconcile receipts without another send and show unknown if no proof exists

#### Scenario: A shared turn has no clear attribution
- **WHEN** another prompt shared the turn or replaced the session
- **THEN** do not treat the latest text as the requested answer

#### Scenario: A late answer contradicts an earlier one
- **WHEN** an attributable reply arrives twice after the wait deadline
- **THEN** update the original result once, preserving both sources and the disagreement

#### Scenario: Cancel races acceptance
- **WHEN** one destination is withdrawn and another has accepted
- **THEN** distinguish withdrawal from stop requested, reconcile actual charges once and prevent late replies from advancing the goal

### Requirement: Follow explicit outcomes
The lead SHALL track prerequisites and proof, preserve human control and use existing project offers for changes outside valid grants.

#### Scenario: Checks passed for an old revision
- **WHEN** a new commit arrives or the pull request remains a draft
- **THEN** withhold merge readiness and name the blocking fact or unknown check

#### Scenario: Two agents touch the same path
- **WHEN** changes overlap in one repository
- **THEN** link both changes as a possible conflict without automatically pausing either

#### Scenario: A dependency completes twice
- **WHEN** the event repeats after a restart
- **THEN** advance only once within the approved goal and start no work on a paused, cancelled or expired grant

#### Scenario: A goal has a cycle
- **WHEN** a prerequisite would depend on its own successor
- **THEN** show the cycle and block automation until corrected

#### Scenario: A person shares an agreement
- **WHEN** the person approves the exact note and audience
- **THEN** only that text becomes shared context and removing it prevents future inclusion

#### Scenario: A successor takes over
- **WHEN** a handoff is approved
- **THEN** route future questions to the successor with approved context and retain a link to the predecessor

#### Scenario: No model is available
- **WHEN** the project is in demo mode or allowance is exhausted
- **THEN** show factual status and manual actions with the reason and invent no calls or spend
