## ADDED Requirements

### Requirement: One active executor

A portable session MUST allow authorized steering from multiple devices and restrict execution to one current holder. Every command MUST target the displayed execution generation and be deduplicated.

#### Scenario: Competing moves

- **WHEN** Desktop and Android request different destinations for the same generation
- **THEN** at most one transfer succeeds and stale steering, writes and starts are rejected
- **AND** observers see the winning location and ordered outcomes after reconnecting

#### Scenario: Source unreachable

- **WHEN** the source cannot confirm a safe stop or loses contact during transfer
- **THEN** the destination cannot execute until the stop and latest checkpoint are verified
- **AND** queued private messages stay bound to the original session and machine

#### Scenario: Intentional parallel work

- **WHEN** the owner explicitly forks a verified checkpoint
- **THEN** a separate session starts on an independent branch and worktree after approval of its own limits

### Requirement: Transfer personal work in either direction

The owner MUST be able to move between local and personal Kubernetes hosts with a reviewed checkpoint containing repository identity, base revision, approved working changes, conversation context, decisions and outstanding tasks.

#### Scenario: Move away and come back

- **WHEN** the owner moves local work to Kubernetes and later returns it to a clean local worktree
- **THEN** each destination verifies the revision and restores approved staged, unstaged and untracked changes before taking control
- **AND** the owner sees one continuous history and whether the provider resumed the original session

#### Scenario: Native resume unavailable

- **WHEN** the destination cannot safely resume the provider session
- **THEN** it offers a new agent with the reviewed context and starts only after confirmation
- **AND** it identifies excluded state such as running terminals

#### Scenario: Unsafe or incomplete transfer

- **WHEN** secret scanning, revision verification, destination authorization or restoration fails
- **THEN** the transfer stops without overwriting destination edits or exposing credentials
- **AND** the owner can recover the source after verifying no destination acquired control

### Requirement: Delegate and take back

Unfold MUST distinguish continuing a personal agent from delegating a Work Item to a Team. Ploeg alone SHALL authorize, budget and execute managed work.

#### Scenario: Give work to Unfold

- **WHEN** the owner selects a Team and approves the exact shared brief, branch revision, findings and spending limit after the personal agent stops
- **THEN** Unfold links one Work Item and requests one Shift through Ploeg
- **AND** private history and credentials remain unavailable to the Team

#### Scenario: Ambiguous dispatch

- **WHEN** a submission times out or Unfold restarts before recording the result
- **THEN** the same operation is reconciled with Ploeg before any retry and no duplicate paid Run or personal fallback starts
- **AND** paused or cancelled work stays stopped

#### Scenario: Take back on either host

- **WHEN** an authorized owner selects local or Kubernetes for a new or previously delegated Work Item
- **THEN** personal execution waits for confirmed parking, no active Run and verification of the returned branch, findings and remaining tasks
- **AND** the Work Item retains its audit link and managed execution cannot restart automatically
