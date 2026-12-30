---
description: Run the step of a Work Item that waits for you on this computer, with the cluster's own agent in closed containers
argument-hint: <work item id or Unfold link>
allowed-tools: Bash(node:*)
---

Start the step of an Unfold Work Item that this person chose to run on their own computer. The arguments are `$ARGUMENTS`.

Run exactly this command, once, with a time limit of ten minutes, and show the person its output:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/unfold-work.mjs" $ARGUMENTS
```

The script starts the same agent as on the cluster, in containers in Docker that reach Ploeg and nothing of this computer. The first time takes longer, because Docker gets its image.

- When it says that the agent works, stop. You do not do that work, and you do not look into its containers. Ploeg checks the result as it always does.
- When it refuses, pass that sentence on and stop. Do not retry, do not change how Docker is set up, and do not do the step another way.

`stop <id>`, `cluster <id>` and `list` go through the same script. Run them only when the person asks.
