---
type: how-to
audience: [operator]
owner: unfold
last_verified: 2026-12-25
verified_by: "Run on 2026-12-25 on a kind cluster with Kubernetes 1.36 and Helm 4.3.1, as a ServiceAccount that held only the rights of step 1: the check, an installation, an upgrade and an uninstall of this chart with Ploeg 0.2.0-rc.213, with the restricted Pod Security level on all three namespaces; Helm 3.19.0 installed it with the extra rule. The Kyverno table comes from kyverno 1.20.0 apply with the CEL policies of kyverno-policies (baseline, restricted and best practices) over the chart rendered from the example settings file. The network policy of step 5 was applied with a namespace-wide deny under a running installation with a real GitLab, and a task went from ClickUp's stand-in to a merge request. No registry mirror was used; its values were rendered."
---

# Install on a cluster other people run

To install Unfold with its Ploeg on a shared cluster, you need three namespaces and the right to two named objects from the people who run it. This page has the manifest to send them, the check that lists what they have to look up for you, and what their own rules will say about these pods.

Use it next to [Install from one settings file](install-from-one-settings-file.md) or [Self-host the whole stack](self-host-the-whole-stack.md). Those pages assume you may do everything on the cluster.

## 1. Ask for namespaces and one admission policy

Send this to whoever runs the cluster, with the name of your own group for `your-team`. The namespace `unfold` holds the installation, `unfold-workspaces` the agent workspaces of Unfold's sessions, and `unfold-connections` the credentials that people connect on the screen.

```yaml
apiVersion: v1
kind: List
items:
  - apiVersion: v1
    kind: Namespace
    metadata:
      name: unfold
      labels: {pod-security.kubernetes.io/enforce: restricted}
  - apiVersion: v1
    kind: Namespace
    metadata:
      name: unfold-workspaces
      labels: {pod-security.kubernetes.io/enforce: restricted}
  - apiVersion: v1
    kind: Namespace
    metadata:
      name: unfold-connections
      labels: {pod-security.kubernetes.io/enforce: restricted}
  - apiVersion: rbac.authorization.k8s.io/v1
    kind: RoleBinding
    metadata: {name: unfold-installers, namespace: unfold}
    roleRef: {apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: admin}
    subjects: &installers
      - {apiGroup: rbac.authorization.k8s.io, kind: Group, name: your-team}
  - apiVersion: rbac.authorization.k8s.io/v1
    kind: RoleBinding
    metadata: {name: unfold-installers, namespace: unfold-workspaces}
    roleRef: {apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: admin}
    subjects: *installers
  - apiVersion: rbac.authorization.k8s.io/v1
    kind: RoleBinding
    metadata: {name: unfold-installers, namespace: unfold-connections}
    roleRef: {apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: admin}
    subjects: *installers
  - apiVersion: rbac.authorization.k8s.io/v1
    kind: ClusterRole
    metadata: {name: unfold-worker-admission}
    rules:
      - apiGroups: [admissionregistration.k8s.io]
        resources: [validatingadmissionpolicies, validatingadmissionpolicybindings]
        resourceNames: [ploeg-unfold-agent-security]
        verbs: [get, create, update, patch, delete]
  - apiVersion: rbac.authorization.k8s.io/v1
    kind: ClusterRoleBinding
    metadata: {name: unfold-worker-admission}
    roleRef: {apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: unfold-worker-admission}
    subjects: *installers
```

The last two objects are the only ones that reach outside your namespaces. The policy `ploeg-<your namespace>-agent-security` makes the API server refuse an agent pod that was changed outside the chart, and it looks at pods in your namespace only. Helm 3 creates objects without telling the API server their name first, so with Helm 3 the ClusterRole needs a second rule with the same resources, `verbs: [create]` and no `resourceNames`.

If they refuse the policy, set `ploeg.security.workerAdmission.enabled: false` and `ploeg.supportProfile: unsupported`. You then run outside the deployment that Ploeg's [threat model](../../apps/ploeg/docs/security/threat-model.md) covers, unless their own admission rules refuse the same pods.

KEDA, External Secrets Operator, the Prometheus Operator and agent-sandbox bring their own kinds of objects, and the built-in role `admin` does not always cover those. When your values turn one of them on, ask first, for example with `kubectl auth can-i create scaledjobs.keda.sh -n unfold`.

## 2. Say that the namespaces exist

```yaml
createWorkspaceNamespace: false
```

Put it in a file beside your values. With other names than the ones above, set `workspaceNamespace` and `ploeg.secretStore.kubernetes.namespace` too. Two installations on one cluster cannot share those two namespaces.

## 3. Let the check make the list of questions

```sh
helm upgrade --install unfold-preflight oci://ghcr.io/unfold-hq/charts/unfold --version <version> \
  -n unfold -f values.yaml -f shared-cluster.yaml --set install=false --set preflight.clusterRights=false
helm test unfold-preflight -n unfold --logs
helm uninstall unfold-preflight -n unfold
```

`preflight.clusterRights: false` makes [the check](../../apps/unfold/ops/helm/unfold/README.md#check-the-cluster-first) ask for nothing outside your namespaces. What it could not read becomes a `WARN` with the command that answers it, so you can send those lines on:

```text
WARN storage.className
     found: The API server did not let this check read StorageClass objects, so the value is not compared with the cluster.
     fix:   Compare it with the answer to "kubectl get storageclass", which whoever runs the cluster can give you
```

When `helm upgrade` itself answers `RuntimeClass "kata" not found`, the cluster has no sandbox runtime by that name. Run `helm test` anyway for the rest of the report, and send them [Run agent code in a sandbox runtime](run-agent-code-in-a-sandbox-runtime.md): the runtime goes on the nodes, so it is theirs to install.

Then install as the page you follow says, with the extra file.

## 4. Know what their rules will say

Every pod meets the `restricted` Pod Security level. Against the baseline, restricted and best-practice policies of Kyverno these findings stay, and they need an exception or an answer:

| Rule | Found on | Answer |
| --- | --- | --- |
| Read-only root file system | The agent's containers in a worker pod, `harness` and `worker-bin` | An agent installs packages and writes build output. Every other container has a read-only root |
| Every container has a probe | Worker pods and the pods of `helm test` | They run to an end and serve nothing, so there is nothing to probe |
| Drop `CAP_NET_RAW` | Every pod, when the rule looks for that name | The pods drop `ALL`, which includes it |
| Images from your own registry only | Every pod | Set the addresses below |

There is no one setting for the registry; copy these images, keep the digests and name them:

```yaml
image: {repository: registry.example.com/unfold-hq/unfold}
workspaceAgentImage: {repository: registry.example.com/unfold-hq/unfold-agent}
imagePullSecrets: [{name: registry-pull}]
ploeg:
  image: {repository: registry.example.com/ploeg-hq/ploegd}
  worker:
    image: {repository: registry.example.com/ploeg-hq/ploeg-worker}
  imagePullSecrets: [{name: registry-pull}]
  executor:
    harness:
      image: registry.example.com/ploeg-hq/agent-runner:<version>@sha256:<digest>
```

The version and digest of `agent-runner` are in the `values.yaml` that the settings command wrote. A Team that names an image of its own keeps it.

## 5. When the namespace denies all traffic

Ploeg's chart brings the network policies for Ploeg and its workers. Unfold's chart brings none for the workbench, so where the cluster denies what no policy allows, nobody can open it and it reaches nothing. Add this one, with your own ingress controller, gateway and addresses:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: unfold-workbench, namespace: unfold}
spec:
  podSelector:
    matchLabels: {app.kubernetes.io/name: unfold, app.kubernetes.io/instance: unfold}
  policyTypes: [Ingress, Egress]
  ingress:
    - from:
        - namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: ingress-nginx}}
      ports: [{protocol: TCP, port: 4080}]
  egress:
    - to:
        - namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: kube-system}}
      ports: [{protocol: UDP, port: 53}, {protocol: TCP, port: 53}]
    - to:
        - podSelector: {matchLabels: {app.kubernetes.io/name: ploeg}}
      ports: [{protocol: TCP, port: 8080}]
    - to:
        - namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: ai}}
      ports: [{protocol: TCP, port: 4000}]
    - ports: [{protocol: TCP, port: 443}, {protocol: TCP, port: 6443}]
```

The last rule covers the API server, the identity provider and the forge. Add the port of your mail server when Unfold sends mail, and of your backup bucket when it is not 443. Agent sessions that run in `unfold-workspaces` also call the workbench on port 4080; admit that namespace when you use them.

Without the policy people get no answer, and the workbench's log says `ploeg.unreachable` with the cause `EAI_AGAIN`: it cannot even look up a name.

## 6. Tell them what they will see

* **Pods that come and go.** The Jobs are named `ploeg-worker-<team>-…` and stay in your namespace. With `ploeg.executor.type: cronjob`, which the settings file writes, every Team starts one each minute to look for work, and it ends within seconds when there is none. With KEDA they start only for work.
* **An alert about a failed Job.** Many clusters alert on every failed Job. [A cluster alert about a failed worker Job](https://github.com/ploeg-hq/ploeg/blob/development/docs/ops/alerts.md#a-cluster-alert-about-a-failed-worker-job) says what each one means. The work itself is already back in the queue or shows in Unfold.
* **A drained node.** They can drain a node at any time. An agent that ran there starts again on another node, and its task keeps its place.
