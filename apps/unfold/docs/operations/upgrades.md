---
type: how-to
audience: [operator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Read what the removed engine created at 3670ecc3d (src/runtime/kubernetes.ts, sandbox.ts, docker.ts, workspace.ts, candidates.ts, unfold-keys.ts and the chart's workspace-rbac.yaml and delivery-verifier.yaml), the deprecated keys in config.v1.schema.json, and test/installation, test/config and the chart tests. The kubectl and docker commands were not run on a cluster that had sessions"
---

# What an upgrade asks of you

Most upgrades ask nothing: move the chart version and read the release notes. [Upgrade](../../../../docs/how-to/self-host-the-whole-stack.md#11-upgrade) gives the steps on a cluster, with the way back, and [compatibility](../../../../docs/operations/compatibility.md) says what keeps working. This page has the changes that leave something behind for you to clear up.

## After the agent engine is gone

Unfold ran agents itself, in sessions, until 30 December 2026. Now Ploeg runs every agent and Unfold keeps the people's side of the work ([ADR 0118](../adrs/0118-the-session-engine-leaves-unfold.md)). Work that started in Ploeg goes on as it was.

### Before you upgrade

1. **Finish or cancel the sessions that still run.** Unfold can no longer reach them afterwards. Their workspace keeps running until you delete it, and Ploeg moves their work to **Needs you** as left behind by a session. There you can cancel it and start it again as new work.
2. **Download what you still want from a session**, such as an exported candidate. The new version does not show sessions.
3. **Stop scripts that read `GET /api/sessions`.** It answers an empty list from now on. A job that deletes every workspace whose session is not in that list would delete them all. Every other address under `/api/sessions` and `/api/task-imports` answers 410 `sessions_removed`.
4. **Check that live mode has `ploeg.url` and `ploeg.tokenEnv`.** Without them Unfold starts and no work does, until an administrator connects a Ploeg ([connect one or more Ploegs](../../../../docs/how-to/connect-one-or-more-ploegs.md)).

### Settings that no longer do anything

They do not stop an upgrade. Unfold logs each one it finds at start-up as `config.deprecated`, and the chart lists the values in its install notes. Remove them when it suits you.

| Where | Settings |
| --- | --- |
| Configuration | `maxConcurrentSessions`, `teams`, `crews`, `models`, `runtime`, `docker`, `kubernetes`, `execution`, `gatewayPolicy`, `delivery`, `litellm.ttl`, `litellm.settlementDelayMs` |
| Each entry of `repositories` | `verify`, `executionOwner`, `access`, `mcp`. Take the password out of `access` |
| Chart values | `createWorkspaceNamespace`, `delivery` and every value that starts with `workspace` |
| Settings file of a fresh installation | `agents.storageClass` |

`executionOwner` on a task source still counts: it says whether its tasks can be handed to Ploeg.

Also remove what only the engine used: the Secret with the read credential for workspaces, the verifier's operator consumer in Ploeg and its token, and the Role named `operator` in Ploeg's inference policies.

`links.gitlab.scopes` now defaults to `read_api`. Unfold no longer clones or pushes, so a person who links GitLab gives it nothing more than reading.

### What is left on the cluster

The chart removes its own Roles and network policies. It leaves the two namespaces alone, because they can hold work somebody wants: `unfold-workspaces` and `unfold-verifier`, or the names you gave them. Look first at what is in them:

```sh
kubectl get pods,persistentvolumeclaims,services,secrets,networkpolicies -n unfold-workspaces -l unfold/session
```

When nobody needs it, delete both:

```sh
kubectl delete namespace unfold-workspaces unfold-verifier
```

An installation that put its workspaces in a namespace of something else deletes only what carries the label:

```sh
kubectl delete pods,persistentvolumeclaims,services,secrets,networkpolicies -n NAMESPACE -l unfold/session
```

With Docker workspaces, `docker ps -a --filter label=dev.unfoldhq.unfold/session` lists the containers.

### What stays in the data directory

Unfold deletes nothing it stored. The old sessions stay in the database and [the export of a Tenant](leaving-unfold.md) still carries them. The folders `workspaces`, `candidates`, `candidate-objects` and `delivery` in the data directory are not read any more; delete them when nobody needs them.

### One image

A release publishes one image, `unfold`, and no longer `unfold-agent`. Drop the second one from a mirror or an admission policy that names it. The image no longer contains git.
