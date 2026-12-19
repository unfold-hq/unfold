---
type: changed
---
The Claude Code plugin now reads your sessions' conversations for Unfold with one background process per machine, not one per session.

Before, every session started its own Node process that held a request open to Unfold, also when you never looked. With many sessions open that added up to gigabytes of memory. The relay starts with your first session and ends by itself half an hour after your last one. `UNFOLD_CONVERSATION=0` still turns it off.
