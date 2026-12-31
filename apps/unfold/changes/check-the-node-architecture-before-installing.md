---
type: added
---
The check before installing says when Ploeg cannot run on your nodes, because its images are for amd64 only.

On a cluster with only arm64 nodes the check fails. On a mixed cluster it names the values that keep Ploeg and its agents on the amd64 nodes.
