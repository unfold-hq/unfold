---
type: fixed
---
The check before an installation fails when the workspace namespace belongs to an installation in another namespace.

It passed before, and Helm then refused the installation. The check now names the owner and the setting to change, `workspaceNamespace`.
