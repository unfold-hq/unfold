---
type: added
---
Check your cluster before you install: the chart compares your values with it and says what to set.

Install the chart with `install=false` and run `helm test --logs`. The report names, per value, what the cluster has: Kubernetes version, ingress class, storage class, sandbox RuntimeClass, the operators your values need and the workspace namespace. It installs neither Unfold nor Ploeg.
