## Context

The [Desktop chat registry](https://github.com/unfold-hq/unfold-client/blob/b5a29205837a95fe43f8744d5560a9d97892dd9a/src/renderer/src/components/unfold/ticket-sheet/open-chats.ts#L11) tracks visible tabs. A [project conversation](../../../apps/unfold/src/conversation/desk.ts#L48) has one key per project and person. Neither can identify two closed chats in one folder. The [Linked Session inbox](../../../apps/unfold/src/linked-inbox.ts#L61) marks collection as delivery. Using it for remote prompts could lose a correction between collection and execution.

## Goals / Non-Goals

**Goals** include owner continuity across disconnections, deliberate model choice and useful aggregate evidence before and after a Work Item exists.

**Non-goals** include a cloud copy of a working tree, transferring provider accounts, replaying arbitrary terminal input, changing old plugin semantics or charging for linked activity.

## Decisions

### Locate a conversation independently of its provider

Propose a versioned Desktop capability through the [signed-in plugin](../../../apps/unfold/extensions/orca/src/connection.ts#L161). The server binds an opaque link to tenant, authenticated owner, authorized project, workspace, originating host and persistent chat ID. Enforce uniqueness transactionally. A renewed login may rebind the same verified device. Never infer ownership from a path, title, supplied person ID or repository match. A folder works without Git.

Desktop enumerates persisted chats at link time and subscribes to host changes, including closed tabs and remote workspaces. Route remote sessions through their original host. Map verified provider session IDs as aliases within this scope. Preserve the link across model changes. Give forks new IDs. When identity is ambiguous, keep separate records and exclude ambiguous costs. A Work Item association requires independent authorization and can change without altering the chat. Return links resolve only after sign-in and permission checks.

### Sync a bounded owner view

Use separate storage and routes under a proposed `/api/desktop-chats` namespace. Reuse the [conversation view](../../../apps/unfold/public/views/linked-sessions.js#L74) and its safe entry types. Legacy session lists, messages, project feeds, exports and administrator overrides must never expose private fields or accept Desktop commands. Apply [proposed ADR 0119](../../../apps/unfold/docs/adrs/0119-desktop-chat-history-is-private-to-its-owner.md#L1).

Desktop sends masked, size-limited batches with link generation, sequence, stable entry ID and revision. Acknowledge only contiguous committed changes. Upsert newer revisions, including partial replies. Reject conflicting replays. Recover gaps from a bounded snapshot and replay newer changes. Persist deletions as revision markers. A new link generation invalidates stale uploads. Show sync time, missing ranges and expiry. Offline here means Desktop is unreachable while the browser can reach Unfold.

Proposed defaults are 30 days of history per entry and 24 hours for an undelivered prompt. Display limits before linking. Reject expired history on reimport. Erasure revokes the generation immediately and removes its wrapped key and queued content. Preserve only required accounting facts. Block reenrollment from silently importing erased history. Rotate wrapping keys outside the database. Test restore against revocations before serving data.

### Deliver on the originating host

1. Save a follow-up with a client message ID, expected conversation revision, model selection, order and encrypted content. Return the existing receipt on an identical retry. Reject changed content under the same ID.
2. Allow one outstanding delivery per chat. The bound host checks local session state, permissions and revision. Serialize cancel and acceptance with a conditional update. A lease permits inspection only. Execution needs committed acceptance. A predecessor's acknowledged reply advances the expected revision for the next queued message. Unexpected local edits require owner review.
3. Persist the message ID locally before submitting it through the native host. Reconcile a lost acknowledgement with [Desktop's recorded-send lookup](https://github.com/unfold-hq/unfold-client/blob/b5a29205837a95fe43f8744d5560a9d97892dd9a/src/main/runtime/rpc/methods/structured-sessions/history/structured-agent-session-send-recorded.ts#L32). A recorded send may be rejected. Check its actual outcome. If uncertain, block later delivery and show the owner what needs resolution. Never replay on lease expiry.
4. Keep tool prompts and local approvals intact. Stop on pause, revocation, expired queue entry or an incompatible host. For accepted work, request stop where supported, reconcile actual outcome and costs, and never convert stop into retry. A separate [handoff](../../../apps/unfold/src/linked-handoff.ts#L1) requires confirmation.

### Offer LiteLLM through Unfold

Expose Team-scoped model aliases from explicit server configuration after checking membership and chat availability. The [pinned contract](../../../apps/ploeg/docs/contracts/README.md#L246) supplies the authoritative grant at admission. Avoid paid discovery and gateway admin access. A stale offer can fail. Show that failure and refresh the picker. Leave current providers and callers without an explicit selection unchanged.

The original Desktop host submits each managed turn after acceptance. Use [managed execution](../../../docs/workflows/managed-execution.md#L43) and extend [ChatService](../../../apps/unfold/src/chat/service.ts#L175) to validate the requested alias against configuration and the grant. Use it throughout the turn. Keep context scoped to that chat. Avoid persisting decrypted text in the ordinary chat store. Never give the model access to local tools through a read-only Chat grant.

Persist one admission ID per managed message before contacting Ploeg. Reconcile uncertain admission by ID. Never reuse the existing fresh-ID retry for these messages. Record dispatch before inference. Finish even on selection refusal, cancellation or error. After interruption recover settlement only, with no new inference. Link the final amount to the originating turn. External provider sessions continue through their own agents.

### Measure outcomes separately from content

Keep private usage keyed by link, turn and source event ID. Deduplicate cumulative snapshots by source and revision. Match settlements by admission ID. Prefer settled cost over overlapping estimates. Where a cumulative estimate cannot be split, keep it out of additive totals. Keep existing [billing inputs](../../../apps/unfold/src/linked-usage.ts#L23) unchanged.

Use fixed weekly Team cohorts by first observed chat activity. Count distinct chats reaching each milestone within 30 days, show cohort age and denominator, and count only verified associations. Report per-turn errors and time from acceptance to first reply separately from queue delay. Count switches between consecutive known choices in one chat. Exclude unknown measurements from averages and show coverage.

Derive optional aggregates from allow-listed events under [system ADR-0023](../../../docs/adr/adr-0023-unfold-measures-happiness-and-confusion-with-first-party-events-surveys-and-bug-reports.md#L36). Use tenant-scoped pseudonyms and opaque analytics identifiers. Publish fixed groups with at least five contributors, suppress complementary deductions and disallow arbitrary intersections. Apply the same rules to exports. Keep operational data outside analytics sinks.

## Risks / Trade-offs

- A compromised server can read decrypted content during authorized reads. Disclose that boundary, restrict access, test redaction and disable sync when keys are unavailable.
- A disconnected host can lose unsynced text. Show the watermark and keep the original local history intact.
- Some providers cannot prove acceptance after a crash. A visibly blocked message is safer than duplicate paid work.
- Small Teams may see no breakdown. Keep personal usage available without weakening suppression.

## Migration Plan

Ship additive storage, routes and independent capability flags first. Release the matching plugin and Desktop adapter next. Invite owners of existing links to confirm sync before importing any history. Test on a synthetic workspace before enabling managed turns and finally aggregate reports. Older clients retain the live relay. Roll back by disabling writes and dispatch first, settling accepted work, invalidating pending deliveries and retaining authorized read, export and purge operations. Never replay a queue on re-enable.

## Open Questions

No product choice blocks planning. ADR 0119 needs review before enabling persistence. Its scope is the new Desktop protocol. The existing [ADR 0047 relay](../../../apps/unfold/docs/adrs/0047-people-link-their-own-agent-sessions-through-a-plugin-agent-trace-and-telemetry-never-a-claude-sign-in.md#L130) remains unchanged.
