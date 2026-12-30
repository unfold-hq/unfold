# Unfold Helm chart

This chart installs Unfold, Ploeg's front end: one workbench Deployment with a persistent volume and its Service. Unfold starts no agent and has no rights on the cluster's API. The chart also carries the Ploeg release this Unfold release was tested with, as the `ploeg` dependency (see [Ploeg](#ploeg)).

By default it runs the deterministic **demo**, which needs nothing outside the cluster except the public image and a default StorageClass, once `ploeg.enabled` is `false`. The demo says it is one and makes no model calls. Every demo visitor is an administrator, so the chart refuses `mode: demo` together with a real `config.ploeg`, `config.links`, a task source `tokenEnv` or `config.reports.tokenEnv` ([what demo mode refuses](../../../docs/operations/demo.md#what-demo-mode-refuses)).

## Images

| Image | Default | Notes |
| --- | --- | --- |
| Workbench | `ghcr.io/unfold-hq/unfold@<digest>` | Public. The published chart sets `image.tag` to its version and `image.digest` to the digest the release pushed; see [release artifacts](../../../../../docs/operations/artifacts.md). For a private copy set only `image.repository` and `imagePullSecrets`: the digest stays. |

The chart in this repository leaves `image.tag` and `image.digest` empty and renders the tag of its `appVersion`. Only the release fills them, after the image is pushed ([publication order](../../../../../docs/operations/ci.md#publication-and-recovery)), so set neither in a cluster that installs a published chart.

## Demo install

```sh
helm install unfold oci://ghcr.io/unfold-hq/charts/unfold --version <version> -n unfold --create-namespace --set ploeg.enabled=false
```

## Check the cluster first

With `install: false` the chart installs neither Unfold nor Ploeg. It renders one check instead: a Helm test pod in the workbench image that compares your values with the cluster and says, per value, what it found and what to set.

```sh
helm upgrade --install unfold-preflight oci://ghcr.io/unfold-hq/charts/unfold --version <version> \
  -n unfold --create-namespace -f values.live.local.yaml --set install=false
helm test unfold-preflight -n unfold --logs
helm uninstall unfold-preflight -n unfold
```

When you may only change your own namespaces, add `--set preflight.clusterRights=false`. The check then renders no ClusterRole, and each line it cannot answer becomes a `WARN` with the command that whoever runs the cluster can answer it with ([Install on a cluster other people run](../../../../../docs/how-to/install-on-a-cluster-other-people-run.md)).

Without a values file yet, use `--set mode=live,install=false`: the check then lists what this cluster offers for each value. It works on incomplete values, which an installation refuses.

| Subject | `FAIL` when |
| --- | --- |
| Kubernetes version | It is older than 1.30, or the API server does not answer from a pod |
| Node architecture | No ready node is amd64: Ploeg's released images run on amd64 only, Unfold's on arm64 too. A cluster with other nodes as well is a `WARN` until `ploeg.nodeSelector` and `ploeg.executor.nodeSelector` hold `kubernetes.io/arch: amd64` |
| `config.ploeg.url`, `config.ploeg.tokenEnv` | One is empty in mode live while `ploeg.enabled` installs a Ploeg or `config.ploeg` names one. `helm install` and `helm upgrade` refuse the values too, before they change anything. With `ploeg.enabled: false` and no `config.ploeg`, Unfold starts without a Ploeg and an administrator connects one on the screen |
| `ingress.className`, `ingress.host` | Ingress is on, and the class does not exist, is empty without a default class, or the host is empty. Ingress off is a `WARN` |
| `storage.className` | The StorageClass does not exist, or is empty without a default class |
| Every RuntimeClass under `ploeg.executor` and `ploeg.security.workerAdmission` | It does not exist, or no ready node matches its node selector. A handler the check does not know as Kata Containers or gVisor is a `WARN` |
| `ploeg.executor.type`, `externalSecrets.enabled`, `ploeg.monitoring.*.enabled` | The value needs KEDA, agent-sandbox, External Secrets Operator or the Prometheus Operator, and the cluster does not serve its API |
| Every Secret the values name, Ploeg's defaults included | It does not exist, lacks a key a value or a `tokenEnv` or `clientSecretEnv` in `config` names, or holds a store key, operator token, worker signing key or bootstrap registry the program refuses at startup. A missing pull Secret or `ingress.tlsSecret`, a Secret in a namespace that does not exist yet, and a credential that ends in a line break are a `WARN` |
| `ploeg.operator.consumers` | It is empty, or none of its Secrets holds the token Unfold sends |
| `ploeg.executor.litellm.adminUrl`, models | LiteLLM does not answer, has no database, is older than 1.103.0, or does not let the master key manage keys; or it lacks a model that a Ploeg Team, Role or policy names |
| `config.litellm.baseUrl` | Nothing answers there, or not as a model gateway |
| `config.auth.oidc.issuer`, `ploeg.operator.personTokens.issuer` | The provider does not answer with its OpenID configuration, or names another issuer |
| `ploeg.executor.<forge>.url`, `ploeg.config.connections.instances.<name>.url` | The forge does not answer, or refuses Ploeg's token. A forge that people connect on screen has no token yet, so it only has to answer |
| `ploeg.database.existingSecret` | The Secret holds no connection URI, or PostgreSQL takes no connection there |
| `ploeg.executor.scaler` | `dbName` is not the database in Ploeg's connection URI. Another `host` or `port` is a `WARN`, because two names can lead to one database |
| NetworkPolicy rules | The rules these values lead to leave out an address that Ploeg or its workers call: PostgreSQL in another namespace, a forge on a private address, or one missing from `ploeg.networkPolicy.runtimeForgeUrls`. The line gives the value to set. A rule it cannot judge, such as one that selects a namespace by another label, counts as good |
| A pod under the workers' RuntimeClass | It did not start under that class. A pod with the same kernel as the check is a `WARN`: Kata Containers and gVisor show a kernel of their own |
| NetworkPolicy | The cluster does not enforce it: a pod could still be called on a port its policy leaves out, or could still call out |
| `auth.localLogin` | `UNFOLD_ADMIN_PASSWORD` is shorter than 12 characters. No password and no `config.auth.oidc` is a `WARN`: nobody can sign in to a new installation |

`helm test` exits with an error when a line says `FAIL`. A `WARN` never fails it. When a node cannot pull the image, `helm test` stops after three minutes with `trying and failing to pull image` instead of a report; that node cannot run Unfold either.

The check reads the cluster through its own ServiceAccount, which may list ingress classes, storage classes, runtime classes and nodes, and get the namespaces above (none of these with `preflight.clusterRights: false`), the Secrets the values name and its own test pod, one by one. The chart passes it names, switches and addresses from your values, never a credential. Where a value pairs an address with a credential, the check sends that credential to that address, reads only and follows no redirect. The report never shows a credential; from a Secret it shows key names and, for PostgreSQL, the host. A cluster that denies egress by default must let the check's pod (`app.kubernetes.io/name: unfold-preflight`) reach what Unfold and Ploeg will reach. Secrets the External Secrets Operator will create from `externalSecrets`, and those of Ploeg workers in a separate `ploeg.executor.namespace`, are not checked. The report ends with what else it did not check.

The check's own pod has no NetworkPolicy, so an address can answer the check while Ploeg may not call it. The `NetworkPolicy rules` line covers that by comparing the rules with the addresses the names lead to. When a private address belongs to an ingress controller or load balancer in this cluster, some network plugins, Cilium among them, look at the pods behind it: name their namespace as the peer instead of the address.

In live mode `helm upgrade` also starts the pod `<release>-check-run-<revision>`, which stands in for a Run. It runs the workbench image under the first RuntimeClass Ploeg's workers name, holds no credential and no Kubernetes access, and has a NetworkPolicy that lets the check call one port and lets the pod call nothing. The check tries that port, a port the policy leaves out, and a call from the pod back to the check. The pod tries one node only, so it does not prove that every node has the runtime. It stops after an hour; run the `helm upgrade` command again to start a new one. `helm uninstall` removes it. As with every Helm test, the finished pod of the check itself stays; `kubectl delete pod <release>-check -n <namespace>` removes that one.

`install` has no other meaning. Leave it out to install; the chart refuses `true`.

## Ploeg

`Chart.yaml` depends on `ploeg` from `oci://ghcr.io/ploeg-hq/charts` at exactly the release [apps/unfold/ploeg-release.json](../../../ploeg-release.json) pins, and the published chart vendors that chart ([system ADR-0043](../../../../../docs/adr/adr-0043-an-unfold-release-is-one-chart-that-carries-the-ploeg-it-was-tested-with.md)). Ploeg's values go under `ploeg:`, unchanged from Ploeg's own chart; Ploeg needs at least `ploeg.database.existingSecret.name` and `ploeg.executor.litellm.adminUrl`, as the [live example](values.live.example.yaml) shows. `ploeg.enabled` (default `true`) turns the dependency off for the demo or a cluster that runs Ploeg elsewhere.

### Names

Both charts name their Deployment, Service and ServiceAccount after the Helm release unless an override says otherwise. This chart therefore sets `ploeg.fullnameOverride: ploeg`, so a release called `unfold` installs Unfold's objects as `unfold` and Ploeg's as `ploeg`, and Ploeg answers at `http://ploeg.<namespace>.svc:8080`. The chart refuses to render when the two names meet: a release called `ploeg` with the default, or `ploeg.fullnameOverride` set to the release name. An existing install whose Ploeg objects carry the release name keeps them by setting `ploeg.fullnameOverride` to that name, provided the release is not also Unfold's name.

### Network policy

Ploeg's chart renders a default-deny NetworkPolicy for ploegd. While `ploeg.networkPolicy.ploegd.ingressFrom` is empty it admits port 8080 from every pod; once that list names any caller, it admits only those and Ploeg's own pods. This chart then adds the NetworkPolicy `<release>-to-ploegd`, which admits the Unfold workbench's pods (`app.kubernetes.io/name: unfold` and the release's `app.kubernetes.io/instance`) to ploegd on port 8080, so naming the gateway or Prometheus in `ingressFrom` never locks the workbench out. Leave the workbench out of `ingressFrom`. NetworkPolicies add up, so the extra policy widens nothing beyond that one caller.

### Attribution

`ploeg.operator.attribution` is `asserted` by default. It decides whether Ploeg accepts an operator change that names its person only in `X-Ploeg-Actor` (`asserted`) or refuses every change without a verified person token with 403 `person_token_required` (`proven`), as Ploeg ADR-0171 sets out. Ploeg's own chart leaves the value empty, which resolves to `asserted` before chart 0.3.0 and to `proven` from 0.3.0; this chart sets `asserted` so that a Ploeg upgrade does not turn the default for an Unfold that sends no person tokens. With `proven`, set `config.ploeg.personTokens` too: this chart refuses to render a resolved `proven` without it, because Ploeg would then refuse every change Unfold makes. Ploeg's chart in turn needs `ploeg.operator.personTokens` and the consumer's `audiences`; [Live operation](../../../docs/operations/live.md#when-ploeg-refuses-changes-without-proof) lists every setting.

Only `scripts/consume-ploeg-release.sh`, which Ploeg's release runs, moves the dependency: `mise run ploeg-pin <version>` rewrites its version and `Chart.lock` together with the other pins. A checkout downloads the locked chart into `charts/`, which Git ignores, with `mise run setup` or `mise exec -- python3 scripts/ploeg-contract.py chart`; `helm template` and `helm lint` of this directory need it, even with `ploeg.enabled=false`.

## Scheduling and pod metadata

All of these apply to the workbench pod only and are empty by default.

| Value | Use it to |
| --- | --- |
| `priorityClassName` | Rank the workbench in a cluster that uses priority classes. |
| `nodeSelector`, `tolerations`, `affinity` | Place the workbench on particular nodes. |
| `podLabels`, `podAnnotations` | Add metadata that other tools act on, such as a policy engine or Reloader. They are added to the chart's own labels and its config checksum, never replacing them. |
| `extraEnv` | Add environment variables, for example a credential read from a Secret other than `credentialsSecret`. Entries take the Kubernetes `env` form and come after the chart's own. |

## Smoke test

The chart ships a Helm test hook, the pod `<release>-smoke-test`, which `helm test` and Flux's `spec.test.enable` run after an install or upgrade. It runs `node` in the workbench image, so no other image is pulled, and calls the workbench through its Service at `http://<release>.<namespace>.svc:<service.port>`:

1. `GET /readyz` answers 200 and reports the chart's `appVersion` as its `version`. Another version fails at once: the workbench runs an image this chart release did not install.
2. `GET /healthz` reports `ploegContract.state: compatible`. `incompatible` fails with Unfold's own message naming the missing contract; `unchecked` is retried. Without a Ploeg connection (the demo, or no `config.ploeg`) `/healthz` carries no `ploegContract` and the check is skipped, not failed.
3. `GET /api/auth/methods` answers 200 without credentials and offers name and password or single sign-on, so the sign-in page can load.

Each check prints `PASS`, `SKIP` or `FAIL` with its reason. No answer, a status other than 200 from `/readyz` or `/healthz`, and a 5xx or 429 from the sign-in methods are retried once a second, for at most 90 seconds across all three checks, and the pod's `activeDeadlineSeconds` is 110, so a test never runs longer than two minutes. The pod runs as uid 1000 with a read-only root filesystem, no capabilities, no service account token and the `RuntimeDefault` seccomp profile, and takes `imagePullSecrets`, `nodeSelector` and `tolerations` from the workbench. A passed test pod is deleted; a failed one stays for `kubectl logs` until the next test run replaces it.

| Value | Default | Sets |
| --- | --- | --- |
| `tests.enabled` | `true` | Renders the test hook. `false` renders nothing for `helm test`. |
| `tests.podLabels` | `{}` | Extra labels on the test pod, for a NetworkPolicy or admission policy of your own. The chart's labels (`app.kubernetes.io/name: unfold-smoke-test`, the release's `app.kubernetes.io/instance`, `app.kubernetes.io/component: test`) win over a label of the same name; they never match the workbench Service, so the Service never sends traffic to the test pod. |
| `tests.networkPolicy.enabled` | `false` | Adds the NetworkPolicy `<release>-smoke-test`, created before the pod and removed with it, which admits the test pod to the workbench pods' `http` port. The chart renders no NetworkPolicy for the workbench itself, so turn this on only where a policy of your own already isolates the workbench pods: on a workbench no policy selects, this one would isolate it and refuse every other caller while the test runs. A namespace that also denies egress must allow the test pod DNS and the workbench port. |
| `tests.resources` | 10m/64Mi requests, 500m/128Mi limits | The test container. |

## Start check on upgrade

Unfold runs one replica with the `Recreate` strategy, because its SQLite database has one writer. The old pod therefore stops before the new one starts, and a version that does not start with your settings would leave nothing running. So `helm upgrade` first starts the new version next to the running one: the pre-upgrade hook pod `<release>-start-check` runs the new image with the new configuration, the same environment variables and the same Secrets as the workbench, on an empty data directory in memory. It answers its own `/readyz`, stops, and only then does Helm change anything.

When it does not start, the upgrade fails, the running version keeps working, and the pod stays for you to read:

```sh
kubectl logs <release>-start-check -n <namespace>
kubectl describe pod <release>-start-check -n <namespace>
```

The log says in one line what Unfold refused. Without a log the pod never started, and `describe` says why: an image that cannot be pulled, or a Secret or key that does not exist. Fix the values and upgrade again; the next upgrade replaces the pod.

The pod has no Kubernetes token, does not mount the data volume and makes no HTTP call to anything your settings name, so it never acts on Ploeg, the gateway, a forge or a tracker. It prefers the node the workbench runs on, so the new image is already there when the workbench moves.

What it does not show:

- Whether the new version opens your database, such as a valid store key that is not the key the database was written with. Back up before you upgrade, and let the upgrade [go back by itself](#an-upgrade-that-goes-back-by-itself).
- Whether Ploeg, the gateway or a tracker answers. The [smoke test](#smoke-test) and the Status page show that after the upgrade.
- A setting that depends on a Secret this same upgrade creates through `externalSecrets`, or on a folder that only the workbench mounts. A failure that may come from there is logged as `start_check.undecided` and does not stop the upgrade.

There is no check on a first install or on `helm rollback`, and Argo CD, which renders the chart as an install, has none.

| Value | Default | Sets |
| --- | --- | --- |
| `startCheck.enabled` | `true` | Runs the check before an upgrade. |
| `startCheck.timeoutSeconds` | `240` | How long the pod may take, image pull and waiting for a Secret included. Keep it below the timeout of `helm upgrade` or your HelmRelease, five minutes by default. |
| `startCheck.resources` | 10m/128Mi requests, 1/512Mi limits | The check container. |

## An upgrade that goes back by itself

The start check stops most bad upgrades before anything changes. For the rest, let the tool that upgrades return to the release that ran before when the new one does not become ready.

With Helm 4 (Helm 3 calls the flag `--atomic`):

```sh
helm upgrade unfold oci://ghcr.io/unfold-hq/charts/unfold --version <version> -n unfold \
  -f values.live.local.yaml --rollback-on-failure --timeout 5m
```

With Flux, in the HelmRelease. `test.enable` also runs the [smoke test](#smoke-test) and goes back when that fails:

```yaml
spec:
  timeout: 5m
  test:
    enable: true
  upgrade:
    remediation:
      remediateLastFailure: true
```

Unfold does not answer from the moment its old pod stops until the tool gives up and starts it again. The timeout is therefore about as long as a failed upgrade keeps Unfold down. Keep it above `startCheck.timeoutSeconds`. Flux adds that time once more for every number in `remediation.retries`, so leave it out: a version that does not start once rarely starts the second time.

What does not go back:

- Unfold's database. The older version starts on it as the newer one left it. That is the promise from one stable release to the one before it ([compatibility](../../../../../docs/operations/compatibility.md)), and it held when 0.4.0-rc.226 started on a database that newer versions had used, twenty candidates later. Older than that: restore the backup.
- Ploeg's database, on which the release before still runs ([Recover from a failed upgrade](../../../../ploeg/docs/how-to/recover-from-a-failed-upgrade.md)).
- A Secret you changed. The older version reads the new content.

## Product events and export

Unfold records product events from the browser in its own database ([RFC-0001](../../../../../docs/design/rfc-0001-product-events-and-confusion-signals.md)). Recording is on by default and nothing leaves the install until you name a collector.

| Value | Default | Sets |
| --- | --- | --- |
| `insight.events` | `true` | `UNFOLD_INSIGHT_EVENTS`: `false` stores no events and tells the browser not to post any. |
| `insight.export` | `"off"` | `UNFOLD_INSIGHT_EXPORT`: `faro` or `otlp` forwards events to a collector. Quote `"off"`: unquoted, YAML reads it as `false` and the schema refuses it. |
| `insight.url` | `""` | `UNFOLD_INSIGHT_EXPORT_URL`, required unless the export is off. A Faro URL ends in `/collect`, an OTLP/HTTP one in `/v1/logs`. |
| `insight.level` | `aggregate` | `UNFOLD_INSIGHT_EXPORT_LEVEL`: `aggregate` sends each finished day's totals with no actor; `events` sends each event with its pseudonymous actor. |
| `errorReports.otlpUrl` | `""` | `UNFOLD_ERROR_OTLP_URL`: an OpenTelemetry collector's OTLP/HTTP logs URL (ends in `/v1/logs`). Server errors and failed Asks go there as log records with `exception.*` attributes. |
| `errorReports.sentry.existingSecret` | `""` | Secret holding a Sentry-protocol DSN; sets `UNFOLD_SENTRY_DSN` for Sentry, GlitchTip or Bugsink. |
| `errorReports.sentry.secretKey` | `sentry-dsn` | Key in that Secret. |
| `errorReports.environment` | `""` | `UNFOLD_ERROR_ENVIRONMENT`, the environment reports carry, such as `staging`; empty uses the mode. Either destination, both or neither; failures are always logged. |
| `decider.enabled` | `false` | Adds `config.decider` for the tripwire (RFC-0008, [live operation](../../../docs/operations/live.md#decider-tripwire)). Live mode only; the `runs.tripwire` flag then turns screening on per Team. |
| `decider.baseUrl`, `model`, `name`, `requestsPerMinute` | `""`, `hetzner-qwen3-8-27b`, `Hetzner Qwen`, `8` | The OpenAI-compatible gateway URL (required when enabled), the model, the name each hit shows, and the most screens a minute. |
| `decider.keyEnv`, `existingSecret`, `secretKey` | `UNFOLD_DECIDER_KEY`, `""`, `key` | Unfold's own zero-budget virtual key. With `existingSecret` set, that Secret's key becomes `keyEnv` in the workbench container only; empty, `keyEnv` comes from `credentialsSecret`. Never the LiteLLM master key. |

The server sends the export, never the browser, so the workbench pod needs egress to the collector.

## The Ploeg MCP server for editors

The VS Code extension offers people the remote `ploeg-mcp` that the workbench names in `GET /api/mcp-servers` ([API contract](../../../docs/contracts/api.md#mcp-servers-for-editors)). Both values are public: a URL and an OAuth client id, never a token. Leave both empty and the workbench names no server.

| Value | Default | Sets |
| --- | --- | --- |
| `ploegMcp.url` | `""` | `UNFOLD_PLOEG_MCP_URL`: the exact resource URL of `ploeg-mcp http`, the same string as its `PLOEG_MCP_RESOURCE`, such as `https://mcp-ploeg.example.com/mcp`. |
| `ploegMcp.clientId` | `""` | `UNFOLD_PLOEG_MCP_CLIENT_ID`: the public client registered for it at the identity provider, such as `ploeg-mcp`. Set it together with the URL. | [Running Unfold live](../../../docs/operations/live.md) describes what each level sends, and [the dashboard](../../grafana/README.md) reads it back in Grafana.

## Feature flags

`featureFlags` is a flagd document of rule changes for the flags this version of Unfold knows. The chart renders it as the ConfigMap `<name>-flags`, mounts it at `/etc/unfold-flags/flags.json` and sets `UNFOLD_FLAGS_FILE`. The ConfigMap is left out of the pod's checksum, so a change applies within about a minute, without a restart: Unfold polls the file every 5 seconds and keeps the last good rules if a change is invalid. Set flags here, not under `config.flags`; the chart refuses both. Examples and the list of flags: [Feature flags](../../../docs/operations/feature-flags.md).

```yaml
featureFlags:
  flags:
    projects.task-order:
      defaultVariant: "on"
```

## Live mode

Live mode reaches services the chart cannot guess, and none of them has a default. The chart does not check them; Unfold does at startup. In live mode it refuses to start without a Ploeg connection with `tokenEnv`. Set them in values or in the `credentialsSecret` environment:

| Service | Where |
| --- | --- |
| Ploeg, the engine | `config.ploeg.url` and `config.ploeg.tokenEnv`; the token lives in `credentialsSecret` |
| Proving people to Ploeg (optional) | `config.ploeg.personTokens` (`tokenUrl`, `clientId`, `clientSecretEnv`, `audience`); the exchange client's secret lives in `credentialsSecret` under the name `clientSecretEnv` gives. Off when absent. [Live operation](../../../docs/operations/live.md#proving-people-to-ploeg) lists what the identity provider and Ploeg need |
| Model gateway | `config.litellm.baseUrl`, or `LITELLM_BASE_URL` in `credentialsSecret` |
| Forge repositories | `config.repositories[].url` |
| Tracker | `config.taskSources[]` |

Start from [values.live.example.yaml](values.live.example.yaml). [Running Unfold live](../../../docs/operations/live.md#kubernetes) explains each setting and the credentials Secret.

## Secrets and the store key

In live mode the workbench reads its credentials from the environment. Three values decide where each one comes from:

| Value | Default | Sets |
| --- | --- | --- |
| `credentialsSecret` | `unfold-credentials` | A Secret mounted with `envFrom`: every key becomes a variable. One Secret for everything is the simplest setup, and anyone who can read it reads every credential. |
| `credentialRefs` | `{}` | One Secret key per credential, as `{ENV_NAME: {name, key}}`, each set through `secretKeyRef`. Put the operator token, the exchange client secret or the Sentry DSN each in its own Secret, with its own RBAC and rotation. A variable listed here wins over the same name in `credentialsSecret`, which stays mounted. Live mode only. |
| `storeKey.existingSecret`, `secretKey` | `""`, `key` | The Secret holding `UNFOLD_STORE_KEY`, the 32 bytes that encrypt people's links, sign-in grants and relay credentials. A key kept in `credentialsSecret` is named the same way: `existingSecret: unfold-credentials`, `secretKey: UNFOLD_STORE_KEY`. |
| `storeKey.allowFileOnDataVolume` | `true` | Without a store key Secret the workbench keeps the key in `unfold.sqlite.key` beside the database, so one copy of the volume or of a backup opens every stored secret. In live mode the chart refuses that when this is `false`; with `true` the install notes print a warning. The default keeps installs without a store key Secret rendering; the [live example](values.live.example.yaml) sets `false`. The demo keeps its key file either way. |

```yaml
credentialRefs:
  PLOEG_OPERATOR_UNFOLD_TOKEN: {name: unfold-operator, key: token}
  UNFOLD_EXCHANGE_CLIENT_SECRET: {name: unfold-exchange-client, key: client-secret}
storeKey:
  existingSecret: unfold-store-key
  allowFileOnDataVolume: false
```

The chart refuses a `credentialRefs` entry for `UNFOLD_STORE_KEY` (set `storeKey`) and for a variable another value already sets (`errorReports.sentry.existingSecret`, `decider.existingSecret` or `extraEnv`). A Secret change reaches the workbench at its next start; add a Reloader annotation through `podAnnotations` to restart it on change. [The store key](../../../docs/operations/storage.md#the-store-key) describes moving and rotating the key.

### External Secrets

With `externalSecrets.enabled: true` the chart renders one `ExternalSecret` (`external-secrets.io/v1`, served by External Secrets Operator from v0.17.0) per credential and for the store key ([ExternalSecret API](https://external-secrets.io/latest/api/externalsecret/)). Each fills its own Secret, so a vault policy can grant each path separately. The values name where a secret lives in the store, never the secret.

| Value | Default | Sets |
| --- | --- | --- |
| `externalSecrets.secretStoreRef.kind`, `name` | `ClusterSecretStore`, `""` | The store every ExternalSecret reads from; `kind` is `SecretStore` or `ClusterSecretStore`. `name` is required when enabled. |
| `externalSecrets.refreshInterval` | `1h` | How often the operator reads the store again. |
| `externalSecrets.storeKey` | `{key: "", property: ""}` | The store key's `remoteRef`. A `key` renders the Secret `<release>-store-key` (key `key`) and sets `UNFOLD_STORE_KEY` from it. Refused together with `storeKey.existingSecret`. |
| `externalSecrets.credentials` | `{}` | `{ENV_NAME: {key, property, version}}`, one `remoteRef` per variable. Each renders the Secret `<release>-<name>`, where `<name>` is the variable in lower case with `_` as `-` and a leading `UNFOLD_` dropped, and sets the variable from its key `ENV_NAME`. Refused together with a `credentialRefs` entry of the same name. |

```yaml
externalSecrets:
  enabled: true
  secretStoreRef: {kind: SecretStore, name: openbao}
  storeKey: {key: unfold/store-key, property: key}
  credentials:
    PLOEG_OPERATOR_UNFOLD_TOKEN: {key: ploeg/unfold-operator, property: token}
```

Each ExternalSecret owns its Secret (`creationPolicy: Owner`) and keeps it when the store entry disappears (`deletionPolicy: Retain`), so a deleted vault path does not erase the store key under a running workbench.

## Sign-in

| Value | Default | Sets |
| --- | --- | --- |
| `auth.localLogin` | `true` | `config.auth.localLogin`. `false` turns local name-and-password sign-in off: only single sign-on is offered, `POST /api/login` answers 404, `UNFOLD_ADMIN_PASSWORD` creates no administrator and sessions of local accounts stop working. It needs `config.auth.oidc`; the chart refuses to render without it, and refuses `config.auth.localLogin` so the switch has one place. [Live operation](../../../docs/operations/live.md#local-sign-in) describes the switch and the commands that add people and take their access away |

## Values without effect

Unfold ran agents itself until [app ADR 0118](../../../docs/adrs/0118-the-session-engine-leaves-unfold.md). The chart still takes the values that belonged to that, so an upgrade does not stop on them: `createWorkspaceNamespace`, `delivery`, every value that starts with `workspace`, and `agents.storageClass`. They change nothing, and the install notes list the ones you set. [Upgrades](../../../docs/operations/upgrades.md#after-the-agent-engine-is-gone) says what to remove from the cluster.
