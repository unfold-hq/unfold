# Moving personal work between hosts

Source review on 2026-12-31. These are code and contract observations, without a live transfer test.

- The [handoff implementation](../../apps/unfold/src/linked-handoff.ts#L37) carries a branch revision and findings. The [takeover flow](../../apps/unfold/extensions/claude-code/commands/takeover.md) provides a return path for parked work.
- [Project messaging](../../apps/unfold/extensions/orca/src/projects.ts#L41) and [private Desktop history](../../apps/unfold/docs/adrs/0119-desktop-chat-history-is-private-to-its-owner.md) have distinct audiences.
- The [headless companion](https://github.com/unfold-hq/unfold-desktop/blob/main/docs/ARCHITECTURE.md#L58) is a candidate for a personal host. The [session engine decision](../../apps/unfold/docs/adrs/0118-the-session-engine-leaves-unfold.md) places execution outside Unfold.

These interfaces do not establish that a provider can resume on another machine. The proposed pilot must test that separately from restoring files and reviewed context.
