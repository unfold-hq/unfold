# Changelog

> **This file is no longer updated.** It holds the commit-generated notes up to its last entry. Release notes are now written per change in [`apps/unfold/changes`](changes/README.md), lead every [GitHub release](https://github.com/unfold-hq/unfold/releases) and show in the workbench under *What's new*; see [Write release notes](docs/operations/release-notes.md).

## [0.3.0-rc.16](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.15...vloer-v0.3.0-rc.16) (2026-09-11)

### Added

* **brand:** add the Unfold identity and hold Apache-2.0 in CI ([63615ee](https://forgejo.webgrip.dev/webgrip/unfold/commit/63615ee96e3223992d5ef913a4aafaa5f60e0cb9))
* **extension:** publish through Open VSX and mirror releases to GHCR ([32c1d79](https://forgejo.webgrip.dev/webgrip/unfold/commit/32c1d79a82c17f3aeceb149307dfcb8168a99207))
* **ui:** repaint the workbench on the brand palette and self-host Archivo ([fcb99c6](https://forgejo.webgrip.dev/webgrip/unfold/commit/fcb99c6c3d772e167b842f98564accd87d988149))

### Fixed

* **ci:** stop the licence gate depending on a network tool install ([1d617dc](https://forgejo.webgrip.dev/webgrip/unfold/commit/1d617dc14aa26fadebdbc03252bc007ddc38e3f2))

## [0.3.0-rc.15](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.14...vloer-v0.3.0-rc.15) (2026-09-11)

### Added

* **release:** publish the application image to GHCR so Harbor stops being the only door ([48d37f3](https://forgejo.webgrip.dev/webgrip/unfold/commit/48d37f3518bc4b12aed3bf88f8ebec34b0f129d7))

### Docs

* **landscape:** add ecosystem explanation, domain model and explorer ([abe8294](https://forgejo.webgrip.dev/webgrip/unfold/commit/abe8294f0201b18761ad50f9d257a20afa6a3063))

## [0.3.0-rc.14](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.13...vloer-v0.3.0-rc.14) (2026-09-11)

### Fixed

* **kubernetes:** frame API request bodies and use writable state directory ([b02ef2a](https://forgejo.webgrip.dev/webgrip/unfold/commit/b02ef2a079de67a1065cb2f7adc1c12b7801b5d1))

### Docs

* **product:** clarify tickets and research outcomes ([a874ac3](https://forgejo.webgrip.dev/webgrip/unfold/commit/a874ac3578ab0bc9e66a8e27af10e016cfacdb59))

## [0.3.0-rc.13](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.12...vloer-v0.3.0-rc.13) (2026-09-11)

### Added

* **delivery:** verify canonical candidates before human approval ([4f3ec05](https://forgejo.webgrip.dev/webgrip/unfold/commit/4f3ec055494c648605fd31b6cebfcf6092d94aec))
* **demo:** launch a local Ploeg and workbench test stack ([977a21d](https://forgejo.webgrip.dev/webgrip/unfold/commit/977a21d18a2fe020626dcf483495d4b26b957c32))
* **ploeg:** bind human sessions and tracker imports to shared execution ([60f6cae](https://forgejo.webgrip.dev/webgrip/unfold/commit/60f6cae447d0e716f83d328a711003178fffdfd4))
* **vscode:** inspect scoped Ploeg work and execution bindings ([9d4e495](https://forgejo.webgrip.dev/webgrip/unfold/commit/9d4e49511a44d4fe6d79e61fb793826ba8ac2847))

### Fixed

* **demo:** finish Git metadata writes before confirming pause ([efeac15](https://forgejo.webgrip.dev/webgrip/unfold/commit/efeac15e64be8191b4aa855a15c332cd05dc4529))
* **demo:** recover interrupted workspace initialization ([164e928](https://forgejo.webgrip.dev/webgrip/unfold/commit/164e928a2b264286dcf858d2c4c20fbf4500ec25))
* **vscode:** resolve workbench guide in packaged extension ([e1018e5](https://forgejo.webgrip.dev/webgrip/unfold/commit/e1018e562f38ada44ecc14270c9b00713c1c666a))

### Docs

* record unified architecture and qualification evidence ([6423765](https://forgejo.webgrip.dev/webgrip/unfold/commit/6423765ae861d25e4ef336760010af0c0e61db7f))

## [0.3.0-rc.12](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.11...vloer-v0.3.0-rc.12) (2026-09-10)

### Fixed

* **ui:** show sub-cent spend, keep the editor panel still while it refreshes, and name the brief check ([d58632c](https://forgejo.webgrip.dev/webgrip/unfold/commit/d58632cc38cedf37f982bfb3aae662c9a7e7b825))

## [0.3.0-rc.11](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.10...vloer-v0.3.0-rc.11) (2026-09-10)

### Fixed

* **ui:** the status label helper called itself ([626ae1f](https://forgejo.webgrip.dev/webgrip/unfold/commit/626ae1fd2bf15a05775868cb74a449467e980fbb))

## [0.3.0-rc.10](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.9...vloer-v0.3.0-rc.10) (2026-09-10)

### Added

* **sessions:** a person accepts or rejects a completed session, and settlement says what it is doing ([c904752](https://forgejo.webgrip.dev/webgrip/unfold/commit/c9047526307f1326d23d44bfc4a4522801a747e5))

## [0.3.0-rc.9](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.8...vloer-v0.3.0-rc.9) (2026-09-10)

### Added

* **vscode:** say where a session runs, choose the model, and review before creating ([fd52717](https://forgejo.webgrip.dev/webgrip/unfold/commit/fd527178c58447f12399db7e991d7ebedd213389))

## [0.3.0-rc.8](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.7...vloer-v0.3.0-rc.8) (2026-09-10)

### Added

* **sessions:** screen the brief before spending, cap runaway roles, and tidy what the session shows ([4c0fbd0](https://forgejo.webgrip.dev/webgrip/unfold/commit/4c0fbd08f14d92ebda1e4e512aeef0327c2d7115))

## [0.3.0-rc.7](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.6...vloer-v0.3.0-rc.7) (2026-09-10)

### Added

* **auth:** the editor signs in through the browser with the estate's identity provider ([ef6b084](https://forgejo.webgrip.dev/webgrip/unfold/commit/ef6b084666004dcc0c003403061c66fd3ff8be17))

## [0.3.0-rc.6](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.5...vloer-v0.3.0-rc.6) (2026-09-10)

### Added

* **links:** link ClickUp or GitLab by pasting a personal token, with no application registered ([d6618d6](https://forgejo.webgrip.dev/webgrip/unfold/commit/d6618d65ea0c07dbcb54b1a7aeed568ca5893820))

## [0.3.0-rc.5](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.4...vloer-v0.3.0-rc.5) (2026-09-10)

### Added

* **auth:** sign in with the estate's identity provider ([00f2654](https://forgejo.webgrip.dev/webgrip/unfold/commit/00f26546f81205230e1494ebc3095fed79930f7a))
* **links:** let a person link their GitLab account and clone private repositories with it ([4a8d390](https://forgejo.webgrip.dev/webgrip/unfold/commit/4a8d3905d52ae046d610644a53510b8dd55fda5a))
* **sessions:** a Gateway tab that shows who served each request and what the gateway did ([f855279](https://forgejo.webgrip.dev/webgrip/unfold/commit/f855279b27b7fdb39ded9c1a6f5460703259d464))
* **sessions:** automatic tool approval in isolated placements, live observed spend, and a budget-exhausted failure ([da48c58](https://forgejo.webgrip.dev/webgrip/unfold/commit/da48c585cbf1c001c6379d44da7e241bf6a804b2))
* **sessions:** gateway policy that fails closed, the brief each role received, and a cost curve ([aeaac5b](https://forgejo.webgrip.dev/webgrip/unfold/commit/aeaac5beadc468ae8c261f73e0996cf1fb713df0))
* **sessions:** link every session to the estate's dashboards, traces and logs, and list strict aliases ([6c2264d](https://forgejo.webgrip.dev/webgrip/unfold/commit/6c2264dd2a7a0168c7034ac6648ab251ee8fda62))
* **sessions:** show what the crew did, which model answered, and let analysis roles answer without a verdict ([38fc0ec](https://forgejo.webgrip.dev/webgrip/unfold/commit/38fc0ecdc8a055fb596773d6c88550b136afed48))
* **sessions:** try a failed session again, duplicate it, and link ClickUp beside GitLab ([24071ad](https://forgejo.webgrip.dev/webgrip/unfold/commit/24071ad1bbf9df9280c3da8f9c00182b68c48c33))
* **vscode:** bring the editor to parity with the workbench ([45835eb](https://forgejo.webgrip.dev/webgrip/unfold/commit/45835eb75edb2568bc69388c1d260d07bf66f69f))

### Fixed

* **links:** name the GitLab exchange failure and explain a confidential application ([972e9cf](https://forgejo.webgrip.dev/webgrip/unfold/commit/972e9cfa8d4dfa5e41d0e4ff5445b2a43e6ef429))
* **runtime:** tell a gateway outage from a refusal, and let the clone step report git's error ([0383266](https://forgejo.webgrip.dev/webgrip/unfold/commit/0383266e5a25d4c996020d32a139cbf12d50b0a4))
* **ui:** declare the observed spend before the session template uses it ([6d2bb99](https://forgejo.webgrip.dev/webgrip/unfold/commit/6d2bb99ef9f70d7995c31c4d0fb9658e851f900f))
* **workspace:** keep the linked credential on the repository the manager validates ([66b16f9](https://forgejo.webgrip.dev/webgrip/unfold/commit/66b16f97708a95f3b2a8320f0369acb2cb5510d8))

### Docs

* propose that people sign in with the estate and link their own accounts ([4ac1df0](https://forgejo.webgrip.dev/webgrip/unfold/commit/4ac1df0ffca34c1854d7435843dee878d6fd2acf))
* record what Ploeg and Unfold each do, propose the operator read API, list gateway capabilities ([00bcb9c](https://forgejo.webgrip.dev/webgrip/unfold/commit/00bcb9c8ed18d91194efcd3ce474c5efb01f2eef))
* regenerate the consolidated design for tickets PV-079 through PV-085 ([8fe8487](https://forgejo.webgrip.dev/webgrip/unfold/commit/8fe8487b656bcf6073abdbce4b8d136f028751c2))

## [0.3.0-rc.4](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.3...vloer-v0.3.0-rc.4) (2026-09-10)

### Fixed

* **release:** take the distribute lanes that use the runner's own cosign ([49b98db](https://forgejo.webgrip.dev/webgrip/unfold/commit/49b98db662202e5e9bee5aaf8410a71a07463936))

### Docs

* record the outcome of the first three hosted releases ([3c2585d](https://forgejo.webgrip.dev/webgrip/unfold/commit/3c2585d5ef4af56d8c76d8fa098b2d1bc63dbffb))

## [0.3.0-rc.3](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.2...vloer-v0.3.0-rc.3) (2026-09-10)

### Added

* **kubernetes:** offer user namespaces for workspace pods ([cd8913a](https://forgejo.webgrip.dev/webgrip/unfold/commit/cd8913a321b3c0f4b05b20adb023f96b8fa31223))

### Fixed

* **release:** hold the GitHub mirror until its repository exists ([de584c0](https://forgejo.webgrip.dev/webgrip/unfold/commit/de584c0f3bdc4480a516f6174b3e5c363f5c5a3e))

## [0.3.0-rc.2](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.3.0-rc.1...vloer-v0.3.0-rc.2) (2026-09-10)

### Fixed

* **release:** create the release directly so Forgejo emits the published event ([6dec99c](https://forgejo.webgrip.dev/webgrip/unfold/commit/6dec99c73161f04b29fd68b174264545512ea734))

## [0.3.0-rc.1](https://forgejo.webgrip.dev/webgrip/unfold/compare/vloer-v0.2.0...vloer-v0.3.0-rc.1) (2026-09-10)

### Added

* let sandboxes dial out through a pull-based relay instead of exposing a port ([7ebe8d6](https://forgejo.webgrip.dev/webgrip/unfold/commit/7ebe8d6aa4cbd05882627f9357019f0926a7571e))
* release images, chart and extension on one hardened Forgejo train ([3cf87fa](https://forgejo.webgrip.dev/webgrip/unfold/commit/3cf87fa4f2cdcc72f6b62b5077eb1e65c45db307))
* run agent workspaces in a sandboxed container and choose placement per session ([bd5aca3](https://forgejo.webgrip.dev/webgrip/unfold/commit/bd5aca3e467ca52737c32fce84141bb1efebaabc))
* serve every session as an Agent Host Protocol host over WebSocket ([f3c88c3](https://forgejo.webgrip.dev/webgrip/unfold/commit/f3c88c3fa52339a3172ec2975e5048d8d849f990))
* show the recorded cause of workspace failures ([5c226d4](https://forgejo.webgrip.dev/webgrip/unfold/commit/5c226d441a590d5df72def8fc2aa89f7d90301c4))
* sign every captured candidate with in-toto provenance and an Agent Trace record ([b56967e](https://forgejo.webgrip.dev/webgrip/unfold/commit/b56967e725f80895d22aae175519f13e4b821059))
* **vscode:** attach the workbench as an agent host from the command palette ([5e8863a](https://forgejo.webgrip.dev/webgrip/unfold/commit/5e8863a18c6df2a0fe97b0446ab0217fa6a1f5f9))
* **vscode:** rebuild the operator experience for review, decisions and live progress ([e985884](https://forgejo.webgrip.dev/webgrip/unfold/commit/e9858843c12590c80f1bda40a0f282772103a9a7))
* warm Kata sandboxes through the Sandbox CRDs, pool assignment and in-place capture ([2144acc](https://forgejo.webgrip.dev/webgrip/unfold/commit/2144acc59010541653d4eb0b51500117fb6df30c))

### Docs

* record which release prerequisites are done and which are deferred ([b4ad5e7](https://forgejo.webgrip.dev/webgrip/unfold/commit/b4ad5e72537bac88b2e66c0e6a8f2f52d0076085))

### CI

* build the docs site from the repository root like the generate step ([90365cb](https://forgejo.webgrip.dev/webgrip/unfold/commit/90365cbe749e36aa8c3c6e722475daaadf8c8eb7))

### Internal

* pin opencode 1.18.30 through mise and ignore local launch scripts ([d23e5c9](https://forgejo.webgrip.dev/webgrip/unfold/commit/d23e5c9859fa2f9dae76761e0466151cb8d566dc))

# Changelog

## Unreleased

### Added

- A pull transport for sandboxes: the agent image bakes a worker that dials out to the workbench, so a Docker container publishes no port and a pod needs no Service or ingress rule; candidates are captured in place through the same channel, and warm pods receive their session over it. [ADR 0011](docs/adrs/0011-sandboxes-dial-out-through-a-relay.md).
- An Agent Host Protocol 0.9.0 host on the workbench port: sessions, chats, permissions, questions and changesets over WebSocket for any number of clients, with personal connection tokens from `POST /api/agent-host/tokens` and a VS Code `chat.remoteAgentHosts` entry. [ADR 0012](docs/adrs/0012-agent-host-protocol-host.md).
- A `sandbox` provisioner for Kubernetes using the agent-sandbox CRDs: cold `Sandbox` objects under a RuntimeClass or `SandboxClaim`s against a warm Kata pool, with an example template under `ops/cluster/agent-sandbox`. [ADR 0013](docs/adrs/0013-sandbox-crd-placement-with-warm-kata-pools.md).
- Signed candidates: an in-toto provenance statement and an Agent Trace record in DSSE envelopes, a public key endpoint and `scripts/verify-candidate.mjs`. [ADR 0014](docs/adrs/0014-signed-candidates.md).
- Research notes on the sandbox landscape, the Agent Host Protocol and Kubernetes 1.36 and 1.37 features under `docs/research/`.
- A `docker` workspace backend. The clone and the OpenCode server run inside a hardened container from the pinned agent image, bind-mounted to the session directory, with only the session's scoped LiteLLM key inside. Candidate capture waits for a confirmed container stop. Qualified against the locally built image by `scripts/probe-docker.mjs` without inference.
- Per-session workspace placement. `runtime.backends` lists the enabled backends, `POST /api/sessions` and task imports accept `placement`, and the browser and VS Code extension offer the choice when more than one backend is enabled. [ADR 0009](docs/adrs/0009-workspace-placement-is-a-session-choice.md).
- `runtime.agentEnvironment`, an allow-list of environment variable names copied from the server process into local and Docker workspaces, refusing names that carry workbench, gateway, cluster or vault authority. `kubernetes.agentSecrets` and the chart's `workspaceAgentSecrets` mount named Secrets into the agent container only.

- Forgejo release pipeline in the estate's shape: `on_pull_request`, `on_source_change`, `on_release_published` and `on_docs_change`, semantic-release on one `v<semver>` train that versions the chart, both `package.json` files and the VSIX, Harbor images built from the tag, a CVE budget gate before cosign signing, chart push, Forgejo and GitHub mirrors, and extension publication to Open VSX and optionally the Marketplace. [ADR 0010](docs/adrs/0010-one-release-train-with-zero-cve-images.md), [releases](docs/operations/release.md).

### Changed

- Both images are rebuilt on Docker Hardened Images (Alpine) through the Harbor proxy. The workbench image is shell-less and package-manager-free; the agent image fetches the musl OpenCode binary at build time and upgrades from the hardened feed. Trivy reports zero findings at every severity for both, against 14 critical and 83 high on the previous Debian agent image.
- The Helm chart defaults both images to its `appVersion`, so pinning the chart pins the images; `workspaceImage` and `image.tag` become overrides.
- `/api/health` and `/healthz` report the version from `package.json` instead of a hardcoded string.
- The GitHub workflow tree is removed; Forgejo is the sole workflow tree and GitHub a mirror.
- Workspace failures now record the actual cause. The failing command, its exit code or signal and the tail of its standard error are captured for `git` steps and the OpenCode launch, redacted, bounded and shown in the browser and VS Code failure notice as `failure.detail`. Runtime exception text still never enters the failure record.

## 0.2.0 — 2026-09-09

### Added

- One server-side task connection contract with Forgejo, GitHub, GitLab, ClickUp and Vikunja adapters, plus explicit demonstration tasks.
- Task browse, preview and operator-led import into queued sessions, retaining source identity and revision. A separate start action authorizes execution.
- Repository/source execution ownership declarations that keep the interactive lane separate from sources reserved for Ploeg.
- Candidate export with a manifest, binary-capable patch and Git snapshot bundle for supported workspaces.
- VS Code 0.2.0 Linked Tasks view, task import and retained snapshot commands, and explicit candidate downloads.
- A full example configuration for all five task providers, provider setup guidance, a coworker walkthrough and the current Unfold self-improvement loop.

### Scope

Task adapters read provider APIs. They do not change assignment/status, install webhooks or publish proposals. Connection registration uses administrator configuration; OAuth/App installation and a graphical connection wizard remain planned. Ploeg continues to own unattended dispatch; distributed claims and canonical WorkOrders are not supplied by an interactive import.

Candidate export preserves reviewable repository changes. Independent live verification, forge publication, merge and release remain human operations. See [the iteration guide](https://github.com/unfold-hq/unfold/blob/3670ecc3d/apps/unfold/docs/operations/iteration-0.2.0.md) for supported scope and [validation](docs/validation.md) for executed checks and unqualified integrations.

## 0.1.1 extension and first implementation increment — 2026-09-09

- Browser/editor keyboard evidence navigation, durable draft/focus/reading behavior and safe actionable failure guidance.
- Reviewable Ploeg foundation patch for scope preservation, authenticated intake and required explicit review approval, with Go/PostgreSQL qualification pending.
- Backlog candidate evidence and remaining acceptance work preserved in generated briefs and exports.

## 0.1.0 — 2026-09-09

- Initial native Node 24/SQLite workbench with durable sessions, crews, event replay, local authentication, budget authorization and human intervention.
- Deterministic Git/Node demo with real regression evidence and zero model calls.
- OpenCode integration, command bridge, LiteLLM virtual-key lifecycle and Kubernetes workspace provisioning.
- Initial VS Code extension, complete product/market design, 78-ticket backlog, import artifacts and deployment examples.
