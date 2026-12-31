## ADDED Requirements

### Requirement: Choose where to work

Unfold MUST keep local work available independently and show authorized projects and personal hosts consistently on Desktop, web and Android.

#### Scenario: Phone away from home

- **WHEN** an authenticated owner connects over a private route with the Mac off
- **THEN** the phone lists accessible projects, marks the Mac offline and lets the owner open and steer an active personal Kubernetes session without the Mac
- **AND** an offline local session shows its last sync time and cannot be steered live

#### Scenario: No cluster access

- **WHEN** provisioning is unavailable
- **THEN** the owner can still open and work on a local project

#### Scenario: Access revoked

- **WHEN** project access is revoked during an open connection
- **THEN** further project reads, commands and host starts fail and the client removes that project from its active view

### Requirement: Personal environment lifecycle

The platform MUST start an isolated personal environment on explicit request within disclosed quotas, retain files and non-secret settings across sleep and prevent another user from attaching.

#### Scenario: Start twice

- **WHEN** two devices retry the same authorized start
- **THEN** both receive the same environment identity and at most one compute allocation
- **AND** a Team colleague cannot mount the volume or read personal sessions

#### Scenario: Idle sleep and wake

- **WHEN** the configured idle interval expires without active work, transfers, pending writes or interactive use
- **THEN** compute stops and the owner sees retained storage and its continuing cost
- **AND** status polling leaves it asleep until an authorized wake restores files and settings without replaying work

#### Scenario: Active work without a connected device

- **WHEN** the owner disconnects while a personal agent is working
- **THEN** it continues within its approved limits and idle sleep waits for a safe stop
- **AND** reaching a limit pauses further spending and requires explicit approval to continue
