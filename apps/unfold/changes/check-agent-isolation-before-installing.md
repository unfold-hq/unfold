---
type: added
---
Check before you install that your cluster isolates agents: the cluster check now tries the sandbox runtime and NetworkPolicy.

It starts one empty pod under the workspace RuntimeClass. It fails when that pod does not start, or when the pod can still be called or call out although its NetworkPolicy forbids it, and warns when the pod shares the kernel of the node.
