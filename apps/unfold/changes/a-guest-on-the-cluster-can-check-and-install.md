---
type: added
---
You can check a cluster and install on it with rights on your own namespaces only; the check lists what the people who run the cluster have to look up.

Set `preflight.clusterRights: false`. The workbench now asks for rights on agent-sandbox objects only when `workspaceProvisioner` is `sandbox`; before, an installer without those rights was refused.
