## Why

Someone starts a chat in a linked Desktop workspace before there is a ticket. On the train they open Unfold, want to check the answer and send one correction. Today the [conversation relay](../../../apps/unfold/src/linked-conversation.ts#L90) needs the computer to answer. [Desktop's daily totals](https://github.com/unfold-hq/unfold-client/blob/b5a29205837a95fe43f8744d5560a9d97892dd9a/src/main/usage/reporting/token-usage/agent-token-usage.ts#L9) cannot show which model a conversation used or whether that conversation led to work.

This proposal belongs to `apps/unfold`. Its companion is [Unfold Desktop](https://github.com/unfold-hq/unfold-client). Tracker references stay outside the repository under [system ADR-0055](../../../docs/adr/adr-0055-github-unfold-hq-is-the-project-home.md#L43).

## What Changes

- Offer the Team's configured LiteLLM models beside existing providers for new Desktop chats through the person's Unfold sign-in. Ploeg controls admission and spending for each managed message.
- Link every chat in a linked workspace across providers, including chats without a Work Item. Let the owner open the same conversation from either side.
- Keep an encrypted, redacted copy for reading while Desktop is offline. Show how far it has synced. Queue corrections for the original session and let the owner cancel while waiting.
- Show the owner model use, errors, tokens and cost provenance. Give Teams aggregate evidence of adoption, provider switches and progression to work without exposing conversations.

## Capabilities

### New Capabilities

- [desktop-chat-continuity](specs/desktop-chat-continuity/spec.md#L1) covers identity, history, delivery and revocation.
- [desktop-model-access](specs/desktop-model-access/spec.md#L1) covers model selection, authority and paid turns.
- [desktop-chat-usage](specs/desktop-chat-usage/spec.md#L1) covers measurement, privacy and reconciliation.

### Modified Capabilities

None in the published OpenSpec catalog. This extends [Linked Sessions](../linked-agent-sessions/proposal.md#L1) through a separate Desktop capability. Existing plugin contracts stay intact.

## Non-goals

No automatic cloud execution, transfer of local credentials or files, personal LiteLLM key setup, staff rankings or new billing rules. Handing work to Ploeg remains an explicit, separate action.

## Impact

Unfold needs a versioned plugin interface, private storage, delivery receipts, model selection and usage views. Desktop needs a companion release for its session host and picker. An [accepted decision](../../../apps/unfold/docs/adrs/0119-desktop-chat-history-is-private-to-its-owner.md#L1) limits persistence to linked Desktop chats. Rollout requires that decision and both sides of the protocol. This change only plans the work.
