# Reading a Desktop chat while the computer sleeps

Source review on 2026-12-31 for [proposed ADR 0119](../../apps/unfold/docs/adrs/0119-desktop-chat-history-is-private-to-its-owner.md#desktop-chat-history-is-private-to-its-owner). This review used code and test definitions. It did not exercise a live gateway or inspect personal chats.

## Where the current behavior stops

| Question | Evidence | Consequence for the proposal |
| --- | --- | --- |
| Which chat? | [Desktop tracks a tab and session separately](https://github.com/unfold-hq/unfold-client/blob/b5a29205837a95fe43f8744d5560a9d97892dd9a/src/renderer/src/components/unfold/ticket-sheet/open-chats.ts#L11). The [project conversation key](../../apps/unfold/src/conversation/desk.ts#L48) combines a person and project. | Preserve persistent chat identity across tab closure and support several chats per project. |
| Can the browser read while Desktop sleeps? | The [relay](../../apps/unfold/src/linked-conversation.ts#L90) needs a recent poll. [ADR 0047](../../apps/unfold/docs/adrs/0047-people-link-their-own-agent-sessions-through-a-plugin-agent-trace-and-telemetry-never-a-claude-sign-in.md#update-2026-10-25) excludes storing relay answers. | A separate, disclosed persistence boundary is needed. |
| Can the existing inbox execute a correction? | [Collection marks a message delivered](../../apps/unfold/src/linked-inbox.ts#L61). [Desktop checks recorded sends by message ID](https://github.com/unfold-hq/unfold-client/blob/b5a29205837a95fe43f8744d5560a9d97892dd9a/src/main/runtime/rpc/methods/structured-sessions/history/structured-agent-session-send-recorded.ts#L32). | Reconcile acceptance and outcome separately. |
| Can existing usage data explain model choices? | [Daily aggregation](https://github.com/unfold-hq/unfold-client/blob/b5a29205837a95fe43f8744d5560a9d97892dd9a/src/main/usage/reporting/token-usage/agent-token-usage.ts#L9) loses chat identity. [Linked telemetry](../../apps/unfold/src/linked-sessions.ts#L472) checks for Claude Code. [ChatService](../../apps/unfold/src/chat/service.ts#L175) selects the first granted model. | Track individual turns and validate an explicit choice on the server. |
