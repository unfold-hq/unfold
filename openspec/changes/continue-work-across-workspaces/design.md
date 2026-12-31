## Context

The [linked chat decision](../../../apps/unfold/docs/adrs/0119-desktop-chat-history-is-private-to-its-owner.md#L24) covers private history. The [session engine decision](../../../apps/unfold/docs/adrs/0118-the-session-engine-leaves-unfold.md#L35) removes execution from Unfold. A personal environment here means a host for the user's companion. A [Workspace](../../../docs/reference/glossary.md#L184) remains scoped to a Ploeg Run.

## Goals / Non-Goals

### Goals

Work locally by default. Choose a personal host before leaving, continue from Android while the Mac sleeps, delegate deliberately and take the result back on either host.

### Non-Goals

No live migration of process memory, interception of arbitrary editor writes, public relay or silent substitution of a personal agent for a managed Run.

## Decisions

1. Reuse project identity and membership across clients. List projects independently of paired machines. Show host, last sync, connection and execution state separately. The phone contacts the project service and selected host through an authenticated private route. Android signs in separately through browser approval with its own revocable credential. Computer pairing remains independent.
2. Run a headless companion in a per-owner, per-project environment. An operator-managed controller accepts bounded start, status, sleep and wake requests. Unfold receives no Kubernetes credentials. Isolate volumes, network and workload identities. Enforce compute and storage quotas and show the idle policy and cost before starting. Drain writes before sleep. Failed drains remain visible. Explicit deletion requires separate confirmation.
3. For opted-in transfers persist a session ID, holder, generation, operation ID and ordered receipts. Serialize changes by comparing the expected generation. Hosts reject stale commands and stop issuing work on loss of authority. Ordinary offline local work remains independent. Never infer a safe stop from a timeout. See the [accepted decision](../../../docs/adr/adr-0075-one-active-executor-per-portable-session.md#L1).
4. Freeze the source, drain outstanding calls, preview bounded changes and exclusions, scan and encrypt the approved checkpoint for the destination. Preserve index and working tree separately. Reject path escapes, unsupported files and dirty targets. Restore in isolation, verify hashes and obtain fresh destination credentials. Commit the holder change atomically before starting. On lost acknowledgement query the receipt. Before commit only the confirmed source can resume. After commit a return requires a new transfer.
5. Keep linked history opt-in, owner-only and subject to existing retention and queue rules. Transfer only reviewed context with separate consent. Delete temporary payloads on completion or expiry. Keep identifiers and outcomes in audit records. Never move provider keys, machine settings containing secrets or raw transcripts into shared branches.
6. Reuse the [handoff](../../../apps/unfold/src/linked-handoff.ts#L37) and [takeover](../../../apps/unfold/src/take-over.ts#L9) flows. Bind approval to the Team, project, branch SHA, brief and budget. Persist intent before dispatch. Reconcile uncertain outcomes by operation ID against the selected Ploeg. Keep control locked on unknown results. Require confirmed parking and a verified return revision before personal work. Preserve the private session link separately from Team-visible evidence.

## Risks / Trade-offs

Waiting for a disconnected source sacrifices immediate availability. Show the last verified state and recovery action. A provider without portable resume loses hidden context. Show the proposed brief before a fresh start. Sleeping compute still incurs storage cost. Show retained usage and limits.

## Migration Plan

Ship additive versioned contracts behind a disabled capability. Gate each action on both peers' support. Pilot one project on staging after separate operator approval. Existing pairings and local sessions remain unchanged. To roll back, disable new starts and moves, reconcile pending receipts, export retained work and drain hosts before removing resources. Keep existing private histories under their original retention policy.

## Open Questions

No outstanding product choices. Confirm supported provider versions, storage limits and idle duration in the pilot before enabling the capability.

## Released contract check

The pinned [operator contract](../../../apps/ploeg/docs/contracts/operator-api.v1.schema.json#L2497) binds requestId to the consumer, actor and exact admission fields. Reconcile against [admission events](../../../apps/ploeg/docs/contracts/operator-api.v1.schema.json#L1786) on that same Ploeg. Event absence proves nothing. An explicitly authorized identical submission can [replay the receipt](../../../apps/ploeg/docs/contracts/operator-api.v1.schema.json#L2633). Never reconstruct the brief, change the ID or retry automatically. [Takeover](../../../apps/ploeg/docs/contracts/operator-api.v1.schema.json#L9216) has a separate commandId. HTTP 202 only requests a stop. Require [taken_over](../../../apps/ploeg/docs/contracts/operator-api.v1.schema.json#L8869), the expected owner and Shift, no active Run and a separately verified branch revision. No upstream change is required for these checks.
