## 1. Contracts and boundaries

- [x] 1.1 Obtain a decision on [ADR-0075](../../../docs/adr/adr-0075-one-active-executor-per-portable-session.md#L1). Define new domain terms in [the model](../../../docs/domain/model.yaml#L1) and run `mise run domain`.
- [x] 1.2 Specify version negotiation, per-object authorization, host states, checkpoints, receipts, retention and cancellation. Test older clients with the capability disabled.
- [x] 1.3 Check released Ploeg support for idempotent dispatch, reconciliation and parking. Close any gaps upstream and consume a released contract before enabling delegation.

## 2. Personal environments

- [ ] 2.1 Add authorized project and host discovery to Unfold, Desktop and Android. Test revocation, offline Mac and local work with the cluster unavailable.
- [ ] 2.2 Package the headless companion and private pairing in Desktop. Verify scoped destination authentication and deny access from a second account.
- [x] 2.3 Prepare a separate cluster change for isolated persistent volumes, controller, private connectivity and quotas. Dry-run duplicate starts and verify bounded allocations. [Cluster proposal](https://github.com/unfold-hq/unfold-cluster/pull/25).
- [ ] 2.4 Implement idle drain, sleep, explicit wake and usage display. Test active calls, transfers, failed writes, storage retention and spend limits.

## 3. Session control and transfer

- [x] 3.1 Persist holder generations and command receipts. Race steering and moves across devices and reject stale commands after reconnect.
- [x] 3.2 Implement freeze, reviewed export, isolated restore and recovery. Round-trip staged, unstaged and untracked files. Reject secret fixtures, corrupt payloads and dirty targets.
- [ ] 3.3 Test native resume per provider and require confirmation for a fresh agent. Verify history privacy, queue binding, checkpoint expiry and independent forks.
- [x] 3.4 Inject partitions before and after ownership commit. Prove only one executor can proceed and no pending command is replayed twice.

## 4. Managed work and qualification

- [ ] 4.1 Add distinct personal continuation and Team delegation actions with an exact sharing and budget preview. Test lost dispatch replies, pause, cancellation and restart.
- [ ] 4.2 Implement takeover of both existing and delegated Work Items on either host. Block until parking and revision checks succeed.
- [ ] 4.3 Document recovery, costs, privacy, provider support and rollback. Complete English and Dutch UI checks.
- [ ] 4.4 After separate staging approval, test Android on mobile data with the Mac off, wake, return locally, delegate and take back. Capture redacted evidence and exercise rollback.
- [x] 4.5 Run strict OpenSpec validation, `python3 scripts/validate_adr_consistency.py .`, `mise run docs-check` and `mise run verify`. Include results and skipped checks in the pull request.
