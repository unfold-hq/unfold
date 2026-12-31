---
type: security
---
Commits and pull requests of linked sessions no longer show the address of your Unfold, unless you turn that on for a repository.

Until now every linked session was asked to add `Unfold-Session: <address of its page>` to its commits and the same address to its pull requests, also in public repositories. To keep that link where you want it, set `sessionLinks: true` on the repository in the configuration. The `Assisted-by` line and the marker that say an AI agent wrote the change stay everywhere. Commits made before this release keep the address they have.

The Unfold plugin for Claude Code 0.24.1 follows this. An older plugin's skill can still ask for the trailer.
