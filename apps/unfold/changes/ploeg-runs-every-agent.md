---
type: removed
---
**Sessions**, the page where Unfold ran agents itself, is gone: every agent now runs through Ploeg, started with **Start work** or from your tracker.

You still send an agent a message while it works, answer its questions, stop it, and take the work over in your own app. Two things are gone with the page: pausing an agent to let it go on later, and approving each action in the browser. An old link to a session opens **Work**. Nothing that was stored is deleted, and the export of a person or a Tenant still holds the old sessions.

For whoever runs Unfold: an upgrade starts with the configuration you have. Finish or deliver the sessions that still work first, because the new version cannot. Unfold names each setting that no longer does anything in its log (`maxConcurrentSessions`, `teams`, `crews`, `models`, `runtime`, `docker`, `kubernetes`, `execution`, `gatewayPolicy`, `delivery`, `litellm.ttl`, `litellm.settlementDelayMs`, and `verify`, `executionOwner`, `access` and `mcp` of a repository), and the chart does the same for `workspace…`, `createWorkspaceNamespace` and `delivery`. There is one image now: `unfold-agent` is no longer published. Unfold needs no rights on the cluster, so it also removes no old workspaces: [What an upgrade asks of you](https://github.com/unfold-hq/unfold/blob/development/apps/unfold/docs/operations/upgrades.md#after-the-agent-engine-is-gone) says what is left to delete. `GET /api/sessions` answers an empty list, and the rest of `/api/sessions` and `/api/task-imports` answers 410.
