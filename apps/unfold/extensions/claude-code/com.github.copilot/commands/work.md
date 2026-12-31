---
description: Run the step of a Work Item that waits for you on your own computer; in a Copilot session it names the Claude Code route
argument-hint: "<work item id or Unfold link>"
---

This command runs the Unfold plugin's `scripts/unfold-work.mjs`. It starts the cluster's own agent on this computer, in closed containers in Docker. VS Code gives a Copilot session no path to the plugin's scripts, so this session cannot run it.

Tell the person exactly that, in one or two sentences, and that the route is Claude Code: open Claude Code and run `/unfold:work` with the same arguments. The Unfold panel in Orca does the same, and the Work Item's page in Unfold can give the step to the cluster.

Do not search for the script, do not run any command, and do not try to do its work another way.
