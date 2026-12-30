# Agent Substrate against Unfold and Ploeg

> Survey date: 2026-12-14. The owner asked for a fresh deep look at Agent Substrate, because the project changed a lot since Ploeg and the homelab last assessed it in September and October, and for how Unfold could use it.
>
> **Method.** Four research agents ran in parallel: a crawl of the documentation and the gRPC API, a dig through the repositories, releases and governance, an ecosystem sweep with absence checks for each of our components, and a read-only seam map over this repository at `development` `4cfabb41` and Ploeg at `origin/development` `b92c7d29`. The load-bearing claims were then re-checked first-hand with `gh` against upstream `main` at `ac05faae`: the release list, issue #1660, the `atelet` manifest, the README's compatibility statement, the egress credential guide and the actor RPCs in `ateapi.proto`. Ploeg is cited from the contract bundle Unfold pins, 0.2.0-rc.149, under `apps/ploeg`.
>
> **Landing.** `AGENTS.md` has no protocol-research contract block, so this follows the earlier dossiers: this record, a catalogue entry `agent-substrate` in [`standards.yaml`](agent-standards/standards.yaml) (ADR 0065), a re-survey paragraph in [the ledger](2026-09-11-ecosystem-alternatives.md#appendix-adjacent-components-and-communication-protocols), and watchlist item T77 in [the protocol-gap dossier](2026-10-13-protocol-integration-gaps.md#watchlist).

## Verdict

**Assess, adopt nothing yet. Maturity no longer decides it; fit and the install do.** Agent Substrate is now 1.0 with a written compatibility promise, a CNCF Sandbox project, GA on GKE, and it closed the credential and identity gaps our earlier verdicts named. Three of our recorded re-evaluation triggers have fired because of it, and this record is that re-evaluation. It still is not worth running for Unfold today, for three reasons:

1. **The value is in suspend and resume, and we have no Run that pauses yet.** A Ploeg Run is a short job whose time goes to Kata scheduling, a single builder slot and cold retries ([Ploeg research 2026-10-05](../../../ploeg/docs/research/2026-10-05-substrate-language-and-run-bottlenecks.md), §1). Substrate's memory snapshots pay off for paused, attended and interactive Runs ([Ploeg ADR-0101](../../../ploeg/docs/adrs/0101-a-paused-run-keeps-its-pod-and-session-for-a-bounded-time-and-is-never-retried-automatically.md), [Unfold ADR 0044](../adrs/0044-sessions-run-in-ploeg-with-a-harness-chosen-per-session-and-interaction-kept.md)), and none of those is built.
2. **It does not install on our clusters without patches.** No upstream Helm chart, no Talos profile, two open bugs that a Talos user hit, and worker pods that run as root with `SYS_ADMIN`, unconfined seccomp and no RuntimeClass, which [system ADR-0045](../../../../docs/adr/adr-0045-agent-code-runs-under-kata-or-gvisor-chosen-by-what-the-node-and-the-work-need.md)'s admission policy refuses as written.
3. **It replaces agent-sandbox rather than sitting under it.** Substrate neither implements nor consumes `agents.x-k8s.io`. Moving to it is a second executor beside the one Ploeg has not qualified yet, not an upgrade of it.

**What Unfold would use it for, when a trigger fires:** a Ploeg executor for paused and attended Runs that suspends a Run's whole machine to object storage and resumes it in under a second on any node; per-Run credentials attached at an egress gateway Ploeg does not have to run; and an actor identity (SPIFFE certificate and JWT) that replaces pod-IP pinning in the credential gateway. Section 5 gives the order.

**Absences.** Substrate's code, issues and documentation mention none of Unfold, Ploeg, LiteLLM, Talos, OpenHands, opencode, A2A or AHP. Unfold mentioned Substrate nowhere before this record: not in the catalogue, the ledger or any ADR.

## 1. What it is now

Self-description: "Substrate is a low-opinion runtime, not an agent SDK. The workloads it runs do not have to be AI agents", and "Every actor runs inside a dedicated gVisor (`runsc`) or Cloud Hypervisor microVM sandbox … Plain Linux containers are not supported" ([README](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/README.md)). Google's launch post: it "takes the core secure runtime and snapshotting capabilities of Agent Sandbox and pairs them with a minimal control plane designed to bypass some of the limitations of Kubernetes" ([Google Cloud, 2026-05-21](https://cloud.google.com/blog/products/containers-kubernetes/bringing-you-agent-sandbox-on-gke-and-agent-substrate)).

**Mechanics that change a decision.**

- **Actors on shared workers.** An *Actor* is a record in Substrate's PostgreSQL, not a Kubernetes object. Many actors are placed on fewer warm worker pods of a `WorkerPool`. Idle actors are snapshotted (volumes, root filesystem, or memory) to object storage and resumed elsewhere; the north-star target is 100 ms p95 activation ([architecture](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/docs/concepts/architecture.md)).
- **The API** is gRPC `substrate.ateapi.v1`, Go module `go.ate.dev/substrate` ([`ateapi.proto`](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/api/ateapi/v1/ateapi.proto)): `CreateActor`, `ResumeActor`, `SuspendActor`, `RevertActor`, `DeleteActor`, per-actor `EgressPolicy`, `MintActorJwt`, `Tag` (a copied snapshot; `CreateActor` with `source_tag` forks). States: `ACTOR_STATE_RESUMING`, `RUNNING`, `SUSPENDING`, `SUSPENDED`, `CRASHED`, `DELETING`, `REVERTING`. The only CRDs are `WorkerPool` and `SandboxConfig` in `ate.dev/v1`.
- **No claim, no TTL, no idle detection, no budget.** Suspend is an explicit call. The only limit is `ActorTemplate` CPU and memory. Idle, timeout and spend policy stays with the caller. Per-actor usage events (`ate.actor.usage_sampled`, CPU and memory every minute) are emitted over OTLP ([observability](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/docs/guides/observability.md)).
- **Isolation.** `gvisor` (default; the worker calls `runsc` itself) or `microvm` (a Kata 4.4 guest on Cloud Hypervisor v53.1 in v1.1.0-rc.3, through `/dev/kvm`). No RuntimeClass anywhere ([sandbox classes](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/docs/reference/sandbox-classes.md)).
- **Credentials.** Each actor has its own default-deny `EgressPolicy`. A rule's `replaceHeaders` swaps a placeholder header for a credential from `credentialUri` (a pluggable gRPC `CredentialProvider` that receives the actor's SPIFFE id), an `actorJwt`, or an RFC 8693 `tokenExchange`. "The actor never holds the secret" ([egress credential injection](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/docs/guides/egress-credential-injection.md)). Two actors can carry different keys to the same host.
- **Identity.** Each active actor gets a one-hour SPIFFE X.509 certificate `spiffe://<trust-domain>/actor/<atespace>/<name>`; the gateway mints ES256 actor JWTs served by `ate-idp-server` with OIDC discovery. [#1660](https://github.com/agent-substrate/substrate/issues/1660) closed on 2026-10-22.
- **Footprint.** `ate-api-server`, `ate-idp-server`, `ate-controller`, the `atelet` DaemonSet, worker pods, `atenet-router` and `atenet-egress` (each skippable), `podcertificate-controller`, an optional Kubernetes credential provider; PostgreSQL (bundled or your own) and an object store (GCS, S3-compatible, or Azure through a plugin). Valkey was removed on 2026-08-25 ([#940](https://github.com/agent-substrate/substrate/commit/60073ecd)).
- **Kubernetes** 1.36 or later; 1.36 needs the `ClusterTrustBundle`, `ClusterTrustBundleProjection` and `PodCertificateRequest` gates on every kubelet; 1.35 and earlier do not work ([operator install](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/docs/guides/operator-install.md)).

**Maturity, as facts.**

| Fact | Value |
| --- | --- |
| Version | v1.0.0 on 2026-11-05, v1.0.1 on 2026-11-20 (latest), v1.1.0-rc.3 on 2026-12-11 ([releases](https://github.com/agent-substrate/substrate/releases)) |
| Promise | "we will not break existing APIs or configuration formats without a major version bump"; features behind preview gates are exempt ([README](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/README.md), [version skew](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/docs/reference/version-skew-policy.md)). v1.1.0-rc.3 still lists breaking changes inside 1.x |
| Governance | CNCF Sandbox, vote passed, [cncf/sandbox#523](https://github.com/cncf/sandbox/issues/523) closed 2026-10-20; donated with gVisor at KubeCon NA ([Google Open Source, 2026-11-05](https://opensource.googleblog.com/2026/11/sandboxing-untrusted-ai-agents-at-scale.html)) |
| Concentration | 19 maintainers, 16 Google and 3 Solo.io ([MAINTAINERS.md](https://github.com/agent-substrate/substrate/blob/main/MAINTAINERS.md)); about 78 % of the 1,066 commits since 2026-09-15 come from Google, 4 % from Solo.io |
| Products | GKE GA on 2026-11-09 for Standard clusters on 1.37 ([release notes](https://docs.cloud.google.com/kubernetes-engine/docs/release-notes)); kagent 1.x runs only on it; Google Agent Executor ([google/ax](https://github.com/google/ax)) embeds it; Azure has an experimental single-tenant installer ([Azure/substrate-aks](https://github.com/Azure/substrate-aks)) |
| Go SDK | No separate client: import `go.ate.dev/substrate` (gRPC stubs and a CRD clientset). No Python or TypeScript SDK |
| Helm | None upstream ([#79](https://github.com/agent-substrate/substrate/issues/79), PRs [#4149](https://github.com/agent-substrate/substrate/pull/4149) and [#4295](https://github.com/agent-substrate/substrate/pull/4295) open). The only published chart is kagent's fork, `oci://ghcr.io/kagent-dev/substrate/helm` |

**Corrections to our own records.** The repository never moved from `kagent-dev`. `agent-substrate/substrate` is upstream (created 2026-05-13); `kagent-dev/substrate` is Solo.io's fork (2026-05-26), 119 commits ahead with charts and OpenShift fixes, and kagent builds against it through a Go `replace`. The versions our September and October records cite (`v0.2.0-beta5` to `beta8`, `v0.3.0-alpha1`) are tags on that fork. Several facts in them are no longer true; the table in section 7 lists each.

## 2. Layer map

| Seam | Implemented today | Already bet on | What Substrate claims |
| --- | --- | --- | --- |
| Who decides a Run happens, budgets, leases | Ploeg's dispatch plane ([ADR-0032](../../../ploeg/docs/adrs/0032-keep-the-dispatch-plane-and-compete-on-authorized-spend.md), [ADR-0071](../../../ploeg/docs/adrs/0071-ploeg-keeps-its-state-in-postgresql-and-is-not-a-kubernetes-operator.md)) | Ploeg | Nothing: "Sub-Actor Provenance … needs to be recorded in the system that calls substrate" ([security](https://github.com/agent-substrate/substrate/blob/ac05faaec1797b86b899a2160d8a49e4777c2528/docs/security/security.md)) |
| Starting a Run's sandbox | KEDA ScaledJob, then a launcher creates a cold `SandboxClaim` ([executor contract](../../../ploeg/docs/contracts/executor.md)) | agent-sandbox `v1beta1` | `CreateActor` and `ResumeActor` against warm `WorkerPool`s |
| Warm capacity | `SandboxWarmPool` at `replicas: 0`; Ploeg backlog #126 open | agent-sandbox | `WorkerPool` with `/scale`; request parking while saturated |
| Kernel boundary | RuntimeClasses `kata` and `gvisor` (system ADR-0045) | Kata and gVisor as equals | Its own `runsc` and Kata-on-Cloud-Hypervisor, outside RuntimeClass |
| Pause, suspend, resume | **Nobody.** Ploeg ADR-0101 keeps the pod; ADR-0075 checkpoints to the forge and Postgres; neither is built | — | Memory, rootfs or volume snapshots to object storage; resume on any worker |
| Credential attach | In-worker proxies (ADR-0034), the credential gateway behind a flag (ADR-0197) | Ploeg's own gateway | Per-actor egress policy with pluggable providers |
| Workload identity | Pod IP resolved through the Kubernetes API (`pkg/credentialgateway/pods.go`) | — | SPIFFE certificate and actor JWT per actor |
| Forge fences (which branch a Run may push) | Ploeg's forge proxy and push fence | Ploeg | Nothing |
| Model metering | LiteLLM per-Run virtual keys (Ploeg ADR-0008) | LiteLLM | Nothing; CPU and memory usage only |
| Where people see and steer work | Unfold | Unfold | Nothing |

The empty row is pause and resume. That is where Substrate could earn its keep.

## 3. Component by component

- **Unfold application: orthogonal.** Unfold submits work and never executes it ([ADR 0023](../adrs/0023-unfold-submits-work-to-ploeg-and-never-executes-it.md)). Its own Sandbox provisioner ([`src/runtime/sandbox.ts`](https://github.com/unfold-hq/unfold/blob/3670ecc3d/apps/unfold/src/runtime/sandbox.ts)) is due for deletion in the OpenSpec change `sessions-run-in-ploeg`. Wiring Substrate into it would be thrown away. Unfold's interest is indirect: a paused Run that resumes in a second is a better experience on every surface that shows one.
- **Ploeg's executor: competing with agent-sandbox at the same seam.** The executor SPI is the HTTP run API ([executor contract](../../../ploeg/docs/contracts/executor.md)); any launcher that starts a worker which claims a Run qualifies. A Substrate launcher would call `CreateActor` from a template that runs `ploeg-worker`, then `ResumeActor`. The worker inside dials ploegd, so the actor's egress policy must allow ploegd, the forge and LiteLLM. Ploeg's own record already says "Evaluate each as an executor behind the executor SPI" ([ecosystem fit](../../../ploeg/docs/cncf/ecosystem-fit.md), row "Agent Substrate, OpenShell").
- **Ploeg's dispatch plane: complementary.** Substrate has no budget, lease, tracker or forge, and says provenance belongs to the caller. kagent's own move onto Substrate shows the shape: the control plane above, Substrate as the runtime.
- **Isolation (system ADR-0045): in tension.** Substrate runs gVisor or a Kata guest, which matches our two classes in kind, but not through RuntimeClass, so the admission policy that refuses an agent pod without `runtimeClassName: kata` or `gvisor` would refuse Substrate's workers, and the workers themselves run as UID 0 with `SYS_ADMIN` and `NET_ADMIN`, seccomp and AppArmor unconfined, and no user namespace. Upstream's own security page marks worker capability reduction "In Progress" and its threat model rates escape to a root worker High (T-21). The `microvm` class needs `/dev/kvm`, so on production it fits only the bare-metal AX41 worker ([system ADR-0040](../../../../docs/adr/adr-0040-unfold-production-runs-on-a-rented-eu-talos-cluster-and-the-homelab-is-staging.md)), exactly where Kata already runs.
- **Credential gateway (Ploeg ADR-0034, ADR-0197): partly overlapping.** Substrate now binds a different credential per actor, which is what [ADR-0034](../../../ploeg/docs/adrs/0034-the-harness-gets-placeholders-the-worker-keeps-credentials.md)'s trigger asked for. It does not enforce forge fences, which [ADR-0197](../../../ploeg/docs/adrs/0197-no-credential-enters-a-run-pod-and-a-credential-gateway-outside-it-attaches-each-one-a-run-uses.md)'s trigger also requires, and it injects headers, not the per-Run push rules Ploeg's forge proxy applies. A per-Run LiteLLM key would have to be written as a per-actor secret or served by a `CredentialProvider` keyed on the actor's SPIFFE id; Ploeg's `llmbroker` could be that provider.
- **Checkpoints (Ploeg ADR-0075): different layer, both useful.** ADR-0075 rejected snapshotting the workspace because it leaves state outside Postgres and the forge. Substrate's snapshot is runtime state, not evidence; the forge checkpoint stays the record, and a suspended actor is only a faster way back to the same Run.
- **Talos: not supported, user reports only.** Zero mentions in the repository. A Talos 1.14.4 user on Kubernetes 1.37 with Cilium hit [#3326](https://github.com/agent-substrate/substrate/issues/3326) (the API server rejects every token when the service-account issuer is not `kubernetes.default.svc`) and needed `atelet`'s GKE host paths patched out ([#2669](https://github.com/agent-substrate/substrate/issues/2669)); the self-managed install profile is still open ([#1782](https://github.com/agent-substrate/substrate/issues/1782)).
- **Object storage on a tenant cluster.** S3-compatible stores work through the `s3` backend, but all actors' snapshots move with one static key; per-actor snapshot tokens exist on GCS only ([#4126](https://github.com/agent-substrate/substrate/issues/4126)). One key over every tenant's memory snapshots strains [system ADR-0009](../../../../docs/adr/adr-0009-one-tenant-per-agency.md)'s per-tenant isolation. Garage was not tested.
- **agent-sandbox: peer, not layer.** Substrate has zero references to `agents.x-k8s.io`. agent-sandbox's multi-cluster example calls it "a peer OSS project. Not a layer above or below agent-sandbox" and notes its mapping "None of this is implemented" ([ARCHITECTURE.md](https://github.com/kubernetes-sigs/agent-sandbox/blob/cd0761d5001baaf293460cd382ee318744d6b249/examples/multi-cluster-fleet/ARCHITECTURE.md)).
- **Harnesses.** Claude Code runs in Substrate (`demos/claude-code-multiplex`, and [agent-substrate/claude-managed-agents](https://github.com/agent-substrate/claude-managed-agents) for Anthropic's self-hosted sandboxes). OpenHands and opencode have zero mentions; Codex is prose only.
- **Protocols.** Substrate speaks gRPC only. It hosts MCP servers as actors and drops open MCP connections on suspend ([GKE about page](https://docs.cloud.google.com/kubernetes-engine/ai-ml/about-agent-substrate)). Zero mentions of A2A or AHP.

## 4. The one honest scenario

**Paused and attended Runs.** When Ploeg ships ADR-0101 or the `interactive-runs` change, a Run that waits for a person keeps its pod, its node and its harness session for up to the bounded time. On Substrate it would be `SuspendActor` the moment the Run yields: memory and filesystem go to object storage, the node is free, and the person's reply resumes it in well under a second on whatever worker is free. That is the gap the layer map shows nobody owns, and it is the trigger two Ploeg ADRs already wrote for agent-sandbox ("ships pause and resume of a sandbox, so a paused pod can release its node").

**The tension.** It strains three things we decided:

- system ADR-0045's admission, because the workers do not use RuntimeClass and run as root with `SYS_ADMIN`;
- Ploeg ADR-0071's "agent-sandbox is already that operator", because Substrate is a second control plane with its own PostgreSQL;
- ADR-0009's tenant isolation, because of the single S3 key.

**The shape that survives** is narrow. Substrate is a second executor beside agent-sandbox, used only for Runs that can pause, on the bare-metal worker, in its own namespace with a scoped admission exception. Ploeg keeps the lease, budget, forge fences and the forge checkpoint. Substrate's snapshot store is a per-cell bucket. The worker inside an actor is the same `ploeg-worker` image speaking the same run API. Without paused Runs, none of this is worth its footprint.

## 5. Implementation path, cheapest first

1. **Record and correct (now, this change).** The catalogue entry, the ledger paragraph and watchlist T77. Ploeg's [ecosystem fit](../../../ploeg/docs/cncf/ecosystem-fit.md) row, its [landscape](../../../ploeg/docs/research/2026-09-26-agent-orchestration-landscape.md) row ("Pre-1.0, breaking changes promised, heavy node install") and the trigger lists of ADR-0032 and ADR-0034 are stale or fired; those corrections belong in Ploeg's repository.
2. **A spike on kind, no cluster change (S–M).** Install Substrate v1.x with the in-cluster S3 store, create an `ActorTemplate` from the `ploeg-worker` image, and let it claim a Run from `mise run demo-unified`'s ploegd. Measure create-to-claim, suspend and resume times for a Claude Code session with a cloned repository, and record whether the harness survives a memory snapshot. Only after paused Runs are accepted in Ploeg.
3. **A Talos qualification (M).** On a staging node with a patched `atelet`, Kubernetes 1.37, Cilium and Garage. Gate on #3326 and #2669 being fixed upstream or carried as a documented patch.
4. **A `substrate` executor type in Ploeg's chart (L)**, behind a flag, for Roles that can pause, with a `CredentialProvider` served by Ploeg's broker. Ploeg's decision, in Ploeg's repository.

**Never:**

- run Substrate inside the Unfold application or its chart;
- let Substrate decide whether a Run happens, hold its budget, or be the record of its progress;
- depend on kagent to reach Substrate, or on GKE-only features (GCS per-actor tokens, Workload Identity);
- give its workers a blanket exemption from the runtime admission policy;
- replace agent-sandbox for short Runs that never pause.

## 6. Recommendations and triggers

1. **Ring `assess`, not `hold`.** Maturity stopped being the reason in November. Fit and installability are the reasons now, and the record should say so.
2. **Treat three triggers as fired and answered by this record:** Ploeg ADR-0032 ("Agent Substrate completes its CNCF donation and tags v1"), Ploeg ecosystem fit ("Agent Substrate or OpenShell reaches 1.0 with a Kubernetes path that a Ploeg executor could claim from") and Ploeg ADR-0034 ("Agent Substrate ship per-sandbox credential injection that can bind a different credential per Run"). The answer to each is this dossier: re-evaluated, not adopted, for the reasons above. ADR-0197's trigger has not fired, because Substrate enforces no forge fence.
3. **Do not start the spike before paused Runs are accepted** in Ploeg (ADR-0101 or `interactive-runs`). Without them it measures a feature nobody uses.
4. **Bring Substrate's snapshot model into the ADR-0101 design either way:** an explicit suspend on yield, fidelity levels, and a version guard on resume are worth copying even on agent-sandbox.
5. **Correct Ploeg's stale rows** in its own repository (step 1 above).

**Re-evaluation triggers.** Any one of these moves the entry to `trial` and starts step 2:

- Ploeg accepts ADR-0101 or merges `interactive-runs`, so a Run can wait for a person;
- upstream publishes Helm charts ([#79](https://github.com/agent-substrate/substrate/issues/79) closed) **and** both [#3326](https://github.com/agent-substrate/substrate/issues/3326) and [#2669](https://github.com/agent-substrate/substrate/issues/2669) are closed;
- upstream's security page marks worker capability reduction done: non-root workers or a worker user namespace;
- Substrate starts its workers through a RuntimeClass, or agent-sandbox implements its `WorkerPool` mapping;
- per-actor snapshot credentials on S3 land ([#4126](https://github.com/agent-substrate/substrate/issues/4126));
- agent-sandbox ships pause and resume of a sandbox that frees the node (the ADR-0075 and ADR-0101 trigger); then compare the two head to head before choosing either.

The entry moves to `hold` if Google's share of maintainers stays above 80 % at the CNCF incubation review, or if the upstream project and kagent's fork diverge at the API.

## 7. Changed since our last records

| Our earlier claim (Ploeg and homelab records, Sep–Oct 2026) | Today |
| --- | --- |
| Moved from `kagent-dev/substrate` to `agent-substrate/substrate` | Wrong: `agent-substrate` was always upstream; `kagent-dev` is a fork |
| v0.2.0-beta5 to beta8, v0.3.0-alpha1; "pre-1.0, breaking changes promised" | Those are fork tags. Upstream v1.0.1 stable with a compatibility promise |
| `atelet` privileged with host `/dev`, root workers with many capabilities | `atelet` unprivileged (root, four capabilities). Workers `privileged: false` but root with `SYS_ADMIN`, `NET_ADMIN`, unconfined seccomp |
| A 6-node Valkey cluster plus a second PostgreSQL | Valkey removed; PostgreSQL only |
| Snapshots in GCS | GCS, S3-compatible or Azure; per-actor tokens on GCS only |
| One static header per hostname from a Kubernetes Secret, collides with per-Run LiteLLM keys | Per-actor egress policy, pluggable providers, actor JWT, RFC 8693; per-Run keys are possible |
| Signed actor identity pending (#1660); kagent sends an insecure identity header | #1660 closed 2026-10-22; kagent verifies actor JWTs and the header is gone |
| Needs `PodCertificateRequest` `v1beta1` and Kubernetes 1.37 | 1.36 or later, `v1` or `v1beta1` |
| Calls `runsc` itself, no RuntimeClass | Still true |
| `ateom-microvm` with Cloud Hypervisor | Renamed `ateworker-microvm`; Kata 4.4 guest on Cloud Hypervisor |

## Not verified

- No install was run: Talos, Cilium and Garage as the snapshot store are untested.
- Resume times are upstream's targets, not measurements of a Ploeg worker.
- Whether a Claude Code or OpenHands session survives a memory snapshot with open model streams; GKE documents that open database and MCP connections are dropped.
- The GKE launch stage per region, and KubeCon talk titles, which came from search summaries.
- Whether agent-sandbox's `Suspended` operating mode frees a node the way ADR-0101's trigger means.
- Contributor affiliation for accounts without a company field; Google's share may be understated.
