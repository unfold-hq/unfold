---
type: changed
---
The Claude Code plugin's relay holds one request to Unfold for all your sessions, and an ended session's conversation can be read while the relay runs.

Before, the relay held one request per running session. With plugin 0.24.0 and this Unfold it holds one, and lists every session whose transcript is still on your machine, so the session page can show an ended session's conversation while any Claude Code session runs there and half an hour after. Against an older Unfold the relay falls back to one request per running session.
