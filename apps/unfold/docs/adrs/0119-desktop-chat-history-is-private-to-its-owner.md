---
status: accepted
date: 2026-12-31
---

# Desktop chat history is private to its owner

## Context and Problem Statement

A person closes their laptop and wants to read a Desktop chat in Unfold and leave a correction for the same agent. The [existing relay](0047-people-link-their-own-agent-sessions-through-a-plugin-agent-trace-and-telemetry-never-a-claude-sign-in.md#update-2026-10-25) requires a reachable machine. A link to a Work Item can expose session metadata to colleagues. Who may read or steer the chat when the computer is asleep?

## Decision Drivers

* Preserve the original session, local files and permission checks.
* Make the consequences of linking a workspace clear before content leaves the device.
* Keep team usage analysis independent of conversation text.

## Considered Options

1. Keep a private, encrypted copy of linked Desktop conversations and deliver follow-ups on the originating host.
2. Keep the existing live relay alone.
3. Transfer execution to an online agent automatically.

## Decision Outcome

Chosen option: "Keep a private, encrypted copy of linked Desktop conversations and deliver follow-ups on the originating host", because it allows reading and writing a follow-up while the laptop sleeps without moving execution or local credentials.

This proposal applies only to a new Desktop protocol. Before syncing existing or new chats, show the owner the workspace, included history, retention, server access and unlink behavior. Require confirmation for existing links too. Keep the existing plugin relay under [ADR 0047](0047-people-link-their-own-agent-sessions-through-a-plugin-agent-trace-and-telemetry-never-a-claude-sign-in.md#update-2026-10-25).

Only the authenticated owner with current access may read the copy or direct that session. An administrator role or Work Item link grants no such right. The device must be bound to that owner and workspace. Recheck access at delivery. Enforce these rules on every route, including export and recovery.

Mask secrets before upload and minimize the transcript to prompts, replies and safe tool summaries. Encrypt history and pending messages in transit and at rest with keys managed separately from the database. The server decrypts for authorized use. This requires trust in the installation operator. Bound retention, support erasure and prevent restored backups from reactivating revoked links. Exclude content from usage events, logs and action records.

Only the original host may accept a follow-up. Persist acceptance and reconcile the message identity after interruption. An unresolved send waits for the owner. A transfer to Ploeg remains an explicit handoff under [ADR 0118](0118-the-session-engine-leaves-unfold.md#decision-outcome).

### Consequences

* Good, because the owner can review the latest synced answer and cancel a waiting correction from another device.
* Bad, because the installation becomes responsible for sensitive content, key rotation, erasure and restore safety.
* Bad, because execution waits while the original host is unreachable.

### Confirmation

Before enabling sync, extend the [conversation tests](../../test/linked-conversation.test.ts#L81) and [inbox tests](../../test/linked-inbox.test.ts#L42) with a separate Desktop suite. Prove a second owner, an administrator and a Work Item reader cannot retrieve or submit private text. Inspect storage and diagnostics with a synthetic marker. Restore a backup after unlinking and verify that the copy stays inaccessible. Disconnect between acceptance and acknowledgement and prove one delivery. Run these checks in `mise run verify`.

## Pros and Cons of the Options

The live relay minimizes storage but loses the sleeping-laptop use case. An automatic online agent could respond sooner but could act without the original working tree, credentials or approvals.

## More Information

* 2026-12-31 — Proposed after reviewing [Desktop identity, the relay and delivery receipts](../../../../docs/research/2026-12-31-desktop-chat-continuity.md#reading-a-desktop-chat-while-the-computer-sleeps). No existing plugin behavior changes.

* 2026-12-31 — The owner accepted activation per workspace, including existing links, 30 days of encrypted history, 24 hours for pending messages, separate key management and revocation across restore.
