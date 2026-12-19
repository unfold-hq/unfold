---
type: fixed
---
When your Claude Code credential is about to expire, the agent now tells you to run /unfold:login instead of pasting a new UNFOLD_TOKEN.

The sign-in keeps a credential in the macOS Keychain that renews itself. An `UNFOLD_TOKEN` in your environment or settings wins over it and is never renewed, so the hint also asks you to remove it.
