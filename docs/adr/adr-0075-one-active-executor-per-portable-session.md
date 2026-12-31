---
status: accepted
date: 2026-12-31
decision-makers: Ryan Grippeling
---

# One active executor per portable session

## Context and Problem Statement

A person can leave a local agent, continue on a personal Kubernetes host or delegate to a Team. How can several devices steer the same work without concurrent edits or duplicate spend?

## Decision Drivers

- Preserve private context and explicit approval of shared work.
- Recover from network partitions and ambiguous paid starts.
- Respect [Ploeg's authority](adr-0002-ploeg-is-the-only-engine.md) over managed work.

## Considered Options

1. Transfer control explicitly after a verified stop.
2. Promote the last synced copy automatically on disconnect.
3. Allow simultaneous executors and merge later.

## Decision Outcome

Chosen option: "Transfer control explicitly after a verified stop", because disconnection alone cannot prove that an agent stopped. Each portable session has one execution holder at a time. Observing or steering from another device leaves control in place. A move requires proof that the old holder stopped, a verified checkpoint and an atomic change of generation. A fork creates a separate session and branch. Delegation reserves control for Ploeg until parking is confirmed. Unfold tracks outcomes and never runs the agent.

### Consequences

The owner can switch screens freely. A lost host can delay a move. An uncertain dispatch blocks further execution until reconciled. The guarantee covers participating agents only.

### Confirmation

Exercise competing moves, stale commands, a partition after dispatch and a lost acknowledgement after transfer. Verify zero overlapping holders, at most one paid start per operation and no automatic restart after cancellation.

## Pros and Cons of the Options

### Explicit transfer

Provides an auditable boundary for authority and privacy. Requires compatible hosts and a reliable stop acknowledgement.

### Automatic promotion

Recovers quickly when a machine fails. A partition can leave the old agent active with newer files.

### Merge later

Allows parallel exploration. Merging files cannot reverse external actions or spend.

## More Information

See the [source review](../research/2026-12-31-personal-workspaces.md) and the [managed execution contract](../workflows/managed-execution.md).
