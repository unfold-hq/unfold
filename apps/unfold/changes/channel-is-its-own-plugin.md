---
type: changed
---
The Unfold channel for idle Claude Code sessions is now its own plugin, unfold-channel, off by default, so other sessions start no extra process.

If you start Claude Code with the channel development flag, install `unfold-channel@unfold` and start with `--dangerously-load-development-channels plugin:unfold-channel@unfold`. The channel now asks the `unfold` plugin's relay for messages and holds no credential itself.
