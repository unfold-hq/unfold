---
status: accepted
date: 2026-12-31
review-by: 2027-03-31
---

# Use PostgreSQL for replicated Unfold

## Context and Problem Statement

[SQLite](0002-native-node-and-single-writer-storage.md) keeps a small installation simple. Replacing the sole writer interrupts service. A rolling deployment needs overlapping versions to see the same accounts, project files and job leases. Who owns the data and the background work while both versions run?

## Decision Drivers

* Preserve committed work across a node failure.
* Keep the default installation and demo usable on one machine.
* Test a candidate on real requests before entrusting it with recurring work.
* Keep Ploeg responsible for dispatch and execution.

## Considered Options

* SQLite on one persistent volume
* Replicated PostgreSQL with the Node driver `pg`
* Application-level dual writes

## Decision Outcome

Chosen option: "Replicated PostgreSQL with the Node driver `pg`", because it provides transactions, synchronous replication and session locks across servers. The owner requested PostgreSQL, application replicas and progressive delivery together. The choice of storage is accepted. A live transition still requires the [qualification gates](../operations/high-availability.md).

A dedicated worker owns a writer session per process so that existing synchronous transaction boundaries hold. In the replicated deployment it also keeps two read-only sessions to distinct database members. Unfold serializes startup, elects a scheduler on the stable version and uses transaction-scoped locks for explicit write transactions. Flagger directs HTTP traffic to the candidate. PostgreSQL schema changes must work with both versions until the rollback window closes.

### Consequences

* Good, because replicas can read the same project files and a departing worker releases its session locks.
* Bad, because a slow database call blocks the application event loop up to the timeout. A disconnected transaction must be discarded before reconnecting. A lost chat lock requires shutdown. Queue leases and downstream idempotency still matter.
* Bad, because the SQL adapter, operator, backup policy, routing controller and metrics collection all need qualification. The migration bridge uses a SQLite revision journal and a durable write fence. A snapshot alone cannot migrate an active writer without losing intervening changes. Read continuity during promotion requires two agreeing sessions and synchronous apply. New writes depend on the current primary.

### Confirmation

Run `mise exec -- node scripts/check-postgres-ha.mjs` from the application with PostgreSQL tools on the path. Exercise a node loss and a failed release under load on a disposable installation before considering production traffic.

## Pros and Cons of the Options

### SQLite on one persistent volume

* Good, because recovery and setup are simple.
* Bad, because replacing a writer requires stopping its predecessor.

### Replicated PostgreSQL with the Node driver `pg`

* Good, because independent replicas share transactions and a synchronous standby can retain acknowledged writes.
* Bad, because losing quorum stalls writes. A promotion takes time and session locks are local to the old primary.

### Application-level dual writes

* Good, because both stores could be populated during migration.
* Bad, because a crash between commits can split the histories of a paid action.

## More Information

* 2026-12-31 — The [operating guide](../operations/high-availability.md) separates isolated tests from deployment evidence.
