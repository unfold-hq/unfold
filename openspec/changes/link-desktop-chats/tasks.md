## 1. Agree on the boundary

- [x] 1.1 Review [ADR 0119](adr.md#L1) with the owner before enabling storage. Confirm retention, key management, recovery and the scope shown when linking an existing workspace.
- [x] 1.2 Publish the versioned Desktop capability and failure states in the [HTTP contract](../../../apps/unfold/docs/contracts/api.md#L155) and [plugin contract](../../../apps/unfold/extensions/orca/src/contract.ts#L1). Cover older server, plugin and Desktop combinations in compatibility tests.
- [x] 1.3 Define shared synthetic fixtures for two owners, two tenants, two workspaces and overlapping agent IDs. If a new domain term is needed, update [the domain model](../../../docs/domain/model.yaml#L1) and run `mise run domain`.

## 2. Link chats and sync private history

- [x] 2.1 Add authorized, generation-scoped chat and device bindings with stable local IDs, provider aliases, fork semantics and optional Work Item links. Test duplicate reports and cross-tenant collisions.
- [x] 2.2 In the [companion client](https://github.com/unfold-hq/unfold-client), implement the link disclosure, host inventory, change subscription and return links. Prove coverage for closed tabs, folders, remote hosts, multiple providers and unticketed chats.
- [x] 2.3 Implement local redaction and bounded revision batches. Add encrypted server storage, acknowledged cursors, gap repair and deletion markers. Test interrupted replies, conflicting retries and key unavailability.
- [ ] 2.4 Extend the owner view with offline history, freshness, gaps and erase controls. Test admin, legacy inbox, Work Item reader, tenant export and diagnostic paths with sensitive markers.
- [x] 2.5 Implement expiration, rotation, unlink, revocation and backup recovery. Test that restoring an old database or reconnecting a stale device cannot restore erased history.

## 3. Continue the same session

- [x] 3.1 Add an encrypted ordered queue with stable IDs, expiry, exclusive acceptance, cancellation and authorization checks. Race cancel against accept and retry across a server restart.
- [ ] 3.2 Implement receipt reconciliation and serialized delivery in the Desktop host. Exercise disconnects before and after acceptance, duplicate receipts, busy sessions, local divergence, pause, stop and unavailable providers.
- [x] 3.3 Show send state and recovery actions on both surfaces. Prove a queued correction reaches the original chat once and cannot authorize a tool, change hosts or start a Shift.

## 4. Offer managed models

- [x] 4.1 Add Team-scoped model configuration and a read-only picker endpoint. Test denied membership, empty offers and discovery with no admission. Wire the Desktop picker alongside existing accounts.
- [x] 4.2 Extend [ChatService](../../../apps/unfold/src/chat/service.ts#L175) for explicit validated aliases and isolated chat context. Exercise the second model, changed grant, refused Budget, missing gateway and demo with a fake gateway.
- [x] 4.3 Persist the admission mapping before dispatch and reconcile interrupted turns by ID. Test cancellation, timeout, restart, delayed settlement, no fallback and no key in client payloads or diagnostics.

## 5. Explain usage

- [ ] 5.1 Add turn-level observations and source reconciliation. Extend [usage tests](../../../apps/unfold/test/my-usage.test.ts#L1) for replayed events, absent counts, switches, partial estimates and late settlement without duplicate billing.
- [ ] 5.2 Add the owner's breakdown and Team cohorts. Check synthetic denominators, repeat handoffs, unknown measurements, consent changes, small-group suppression and isolation in reports and exports.

## 6. Qualify and release

- [ ] 6.1 Verify the [continuity](specs/desktop-chat-continuity/spec.md#L1), [model access](specs/desktop-model-access/spec.md#L1) and [usage](specs/desktop-chat-usage/spec.md#L1) scenarios across the server and companion builds. Record the offline round trip and rollback with synthetic data.
- [x] 6.2 Complete English and Dutch copy, update operator and user guides, and add release notes. Document rollout order, unsupported hosts, retention, trusted server access and revocation.
- [x] 6.3 Run the companion repository's targeted checks and `pnpm check:changed` before its push. Record the compatible revision in the implementation pull request.
- [ ] 6.4 Run `python3 scripts/validate_adr_consistency.py .`, `mise run docs-check` and `mise run verify` from the repository root and paste the output in the pull request.
