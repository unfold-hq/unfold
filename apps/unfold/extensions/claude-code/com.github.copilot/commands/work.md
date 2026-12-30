---
description: Do the step of a Work Item that waits for you on your own computer; in a Copilot session it names the Claude Code route
argument-hint: "<work item id or Unfold link>"
---

This command runs the Unfold plugin's `scripts/unfold-work.mjs`. It takes the step in Unfold for the person and starts their agent on it, in Orca, T3 Code or a checkout. VS Code gives a Copilot session no path to the plugin's scripts, so this session cannot run it.

Tell the person exactly that, in one or two sentences, and that the route is Claude Code: open Claude Code in this repository and run `/unfold:work` with the same arguments. The Work Item's page in Unfold also gives the task and the branch to copy.

Do not search for the script, do not run any command, and do not try to do its work another way.
