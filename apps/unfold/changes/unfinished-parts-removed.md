---
type: removed
---
Unfold no longer has Requests, Client Sign-off, Microsoft Teams notices, Shared Signals, MCP events, skills over MCP or trace comments.

These parts were behind a feature flag and never proven against the real tools. Their flags are gone too: `intake.requests`, `client.sign-off`, `client.sign-off-comment`, `linked.trace-comment`, `notifications.teams`, `identity.shared-signals`, `mcp.events` and `mcp.skills`.

Remove `intake`, `notifications.teams` and `identity.sharedSignals` from your configuration before you upgrade: Unfold refuses to start with one of them and says why. SCIM still turns off the account of someone who leaves. An account a Shared Signals event turned off stays off until an administrator turns it on under People.
