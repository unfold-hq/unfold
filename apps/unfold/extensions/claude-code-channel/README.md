# unfold-channel: Unfold messages in an idle Claude Code session

A Claude Code plugin with one stdio MCP server, `unfold-channel` ([`channel/unfold-channel.mjs`](channel/unfold-channel.mjs)), bound to a [channel](https://code.claude.com/docs/en/channels-reference). It pushes the Unfold messages waiting for a session into that session while it waits for your next prompt. How to turn it on is in the [how-to](../../../../docs/how-to/link-claude-code-sessions.md#when-the-session-is-idle-the-unfold-channel).

It is a separate plugin, off by default (`defaultEnabled: false` in its manifest and in the marketplace entry), because Claude Code starts a plugin's MCP servers in every session and cannot start them later ([plugin-provided MCP servers](https://code.claude.com/docs/en/mcp#plugin-provided-mcp-servers)). Kept in [`unfold`](../claude-code/README.md), it cost one Node process per session for everyone, while a channel only works for people who start Claude Code with the development flag ([incident record](../../docs/research/2026-12-19-incident-idle-sessions-exhaust-laptop-memory.md), [RFC-0012](../../../../docs/design/rfc-0012-one-conversation-relay-per-person-not-per-session.md) stage 2). It depends on `unfold`.

## How it works

- It is a one-way channel: it declares the `claude/channel` capability and no tools, and pushes `notifications/claude/channel` with `meta` `kind` and `sender`.
- It pushes nothing unless `UNFOLD_CHANNEL=1`. Then it asks every 20 seconds (`UNFOLD_CHANNEL_POLL_MS`, at least 5000).
- It asks the `unfold` plugin's relay, not Unfold. It connects to the relay's socket, at the address [`channel/relay-socket.mjs`](channel/relay-socket.mjs) computes from `UNFOLD_URL`, and sends `{"op":"inbox","pid":<its parent, the Claude Code process>}`. The relay finds the session the hooks recorded for that process, asks Unfold only when the hooks last saw it idle, and answers with the messages already framed. A plugin cannot import another plugin's files, so `relay-socket.mjs` is a copy of the `unfold` plugin's [`scripts/relay-socket.mjs`](../claude-code/scripts/relay-socket.mjs); a test keeps the two identical.
- It holds no credential, reads no other plugin's data and calls no address. When no relay answers, it pushes nothing.
- It answers `initialize` with protocol revision 2025-11-25 or older, because Claude Code does not register a channel that negotiates 2026-07-28.

## Tests

`apps/unfold/test/claude-code-inbox.test.ts` starts the real hook, which starts the relay, and then this server against a fake Unfold.
