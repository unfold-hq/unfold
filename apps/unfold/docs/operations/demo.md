---
type: tutorial
audience: [owner, operator, contributor]
owner: unfold
last_verified: 2026-12-27
verified_by: "On 2026-12-27 the docker command was run with 0.4.0-rc.337, scripts/smoke.mjs passed against it, and the walkthrough was clicked through in Chromium. Read src/config.ts (refuseDemoCredentials), src/ploeg.ts (validatePloeg), src/auth.ts (the demo operator) and ops/helm/unfold/templates/config.yaml for the credentials section. On 2026-10-01 read scripts/record-replay.ts, public/replay/ and the root mise demo-record task for the hosted replay section; Read apps/unfold/package.json (demo, smoke), src/config.ts (demo repository, Team, port 4080, UNFOLD_DATA_DIR), src/runtime/demo.ts, scripts/smoke.mjs and examples/order-service; on 2026-09-30 the landing page, Demo badge, Sessions item, session start, evidence tabs and demo budget label were re-read in apps/unfold/public/app.js, shell.js, views/sessions.js and views/session.js at 68c90cf on feat/unfold-redesign"
---

# A ten-minute coworker walkthrough

Purpose: show a consistent way to supervise work and judge its evidence. The demo uses a deterministic agent substitute. It executes real Git and Node commands locally, with no LLM requests, provider credentials or invented token counts. Ten minutes is a walkthrough budget, not a measured onboarding benchmark.

## Before the meeting

With Docker, start the released image, which needs no clone:

```sh
docker run --rm -p 127.0.0.1:4080:4080 -e UNFOLD_MODE=demo ghcr.io/unfold-hq/unfold:0.4.0-rc.337
```

Stopping that container discards its sessions. From a clone, use Node 26 and Git. From the Unfold root, run `mise run demo`; from `apps/unfold`, run:

```sh
npm run demo
```

Open `http://127.0.0.1:4080`. The explicit demo flag creates the demo operator without a login. Bind only to the default loopback interface for a local demonstration. The same data directory retains sessions across restarts; choose a fresh directory for a fresh demonstration:

```sh
UNFOLD_DATA_DIR=.unfold/demo-walkthrough npm run demo
```

Starting this path requires `npm ci --omit=dev` once, for the server's runtime dependencies, `ws` and `hyparquet-writer`; `mise run setup` from the Unfold root already does it. Running the development type checker separately requires `npm ci`.

## Walkthrough

| Time | Show or do | What a coworker should understand |
| --- | --- | --- |
| 0–1 min | Open the workbench, which lands on **Now**, and point at the **Demo** badge in the status strip | This is executable workflow evidence with no AI spend |
| 1–2 min | Open **Sessions**, choose **New session** and create an **Order service** session with **Delivery team**. Use “Fix the rounding regression and independently review the resulting diff.” as the objective | Repository, Team and spending authorization are explicit inputs |
| 2–4 min | Select **Start team** and follow the **Activity** tab | The implementer copies an isolated fixture, proves the regression, edits source and reruns the checks |
| 4–5 min | Open the baseline and verification artifacts | A deliberately failing `node --test` baseline is followed by passing tests; green status has executable evidence |
| 5–6 min | Inspect **Workspace changes** on the **Changes** tab and **Independent review checks** on the **Checks** tab | The reviewer inspects the actual diff and reruns tests; approval is a distinct result |
| 6–7 min | Reload the browser and return to the session | A connection does not own the work; the result and event history are durable |
| 7–8 min | Create a second session; start and pause it while it runs, add an instruction, then resume | A recorded instruction and a deliberate execution intervention have different meanings |
| 8–9 min | Inspect the review outcome and the **Budget** card, which reads **Demo · no model calls** | Completion does not merge or deploy; a person reviews the change |
| 9–10 min | Explain the live deployment boundary and one-replica limit | Agents move to the server or Kubernetes in live mode; this demo has not qualified a provider or cluster |

The fixture is `examples/order-service`. Its defect is rounding `1.005` to cents with `Math.round(amount * 100)`. The deterministic writer adds `Number.EPSILON`, verifies the correction and retains the Git diff. The reviewer runs a separate check invocation. If a session fails, inspect its actual artifact and blocker; do not present it as a successful demo.

For a repeatable automated demonstration, leave the server running and execute:

```sh
npm run smoke
```

The smoke script refuses a non-demo server. It creates and runs a session, checks retained baseline/verification/review evidence, requires a real Git diff and explicit reviewer approval, and checks the durable history. It does not call a model. A second invocation creates a separate isolated session.

## What demo mode refuses

Demo mode signs every visitor in as `demo-operator`, an administrator, with no login. A credential a demo-mode Unfold held would therefore act for anyone who opens the page. Unfold refuses to start in demo mode when its configuration would reach a real external system with a credential, and names the setting:

| Refused in demo mode | Why | Instead |
| --- | --- | --- |
| A `ploeg` block without `demo: true` | Every visitor would act on that Ploeg as the operator consumer | `mode: live`, or `ploeg.demo: true` for the illustrative Ploeg |
| `ploeg.tokenEnv` or `ploeg.personTokens`, also with `ploeg.demo` | The demo Ploeg needs no credential | Remove them |
| `execution` | It runs agent work under a real Ploeg | `mode: live` |
| `delivery` | Its verifier and publisher hold forge credentials | `mode: live` |
| `billing` | It writes lines into a real billing tool with its credential | `mode: live` |
| `links` | A GitLab or ClickUp account one visitor links would act for every visitor | `mode: live` |
| A task source's `tokenEnv`, or `reports.tokenEnv` | The tracker token would read and write for every visitor | Remove the token; a task source without one still reads public projects |
| `LITELLM_MASTER_KEY` in the environment | The gateway master key | Unset it |

The message reads, for example, `Demo mode gives every visitor admin; it cannot use a real Ploeg. Set mode: live, or use ploeg.demo`. The refusal comes before Unfold creates its data directory. The demo already ignores `decider` and `cardThemes.ai`, refuses `UNFOLD_MCP_RESOURCE`, and files no reports. Error reports (`UNFOLD_SENTRY_DSN`, `UNFOLD_ERROR_OTLP_URL`) stay allowed: they only send, and give a visitor nothing to act with.

The Helm chart refuses the same settings under `config` when `mode` is `demo`, at render time, and mounts `credentialsSecret` only in live mode. The local demonstrations that pair the demo runtime with a real local Ploeg, [the local shared execution demonstration](../../../../docs/workflows/local-demo.md) and the qualification scripts, build their configuration in code and bind Unfold to loopback, so they never pass through these checks.

## The hosted replay

The marketing site's `/demo/` page replays this demo without a server ([ADR-0015](../../../../docs/adr/adr-0015-the-hosted-demo-is-a-recorded-replay-of-the-deterministic-demo.md)). [The recorder](../../scripts/record-replay.ts) runs the demo in-process on a fixed clock and records every view the interface reads and the demo session above, with one fresh session per review decision. [The replay script](../../public/replay/replay.js) answers the interface's API from that recording on the `/demo` page only; the product never serves `public/replay/`. Its [route table](../../public/replay/routes.js) lists what it refuses, such as pausing or a second session. A page that reads something the recording lacks says **Not in this recording** in a neutral notice, without an error code or **Try again** ([`core/failure.js`](../../public/core/failure.js)).

The site build records the replay itself, from the same checkout, into `apps/site/replay/`, which Git ignores. Nothing is committed after a change to this interface, the demo runtime or the illustrative Ploeg data. The recorder loads the demo with `--demo` and no configuration file, so the refusals above never apply to it. The recording fails, and so does the site build, when Unfold's browser code calls an API path that `routes.js` neither answers nor refuses. `mise run demo-record` from the Unfold root records it on its own.

## CTO discussion

The proposition is a shared operating contract: people choose an objective and authorization, then spend their attention on blockers and evidence. Team configuration and portable procedures carry reusable knowledge; the harness can change behind a maintained adapter. Workspaces run remotely when the service is deployed remotely.

Roles execute in sequence and the control plane has one writer. The fixture does not exercise live model access, OIDC sign-in or cluster isolation. Completing it does not merge a change, and a read-only prompt is not a sandbox. See the [architecture](../architecture.md) and [validation evidence](../validation.md).

The next useful experiment is one real repository and one small live budget. Time registration through reviewed result, test an interrupted connection, exercise a human response, settle the spend and verify cleanup. Compare that complete workflow with an existing workbench before expanding this implementation.
