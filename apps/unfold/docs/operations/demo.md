---
type: tutorial
audience: [owner, operator, contributor]
owner: unfold
last_verified: 2026-12-30
verified_by: "On 2026-12-30 the walkthrough was written again without the sessions Unfold ran itself (ADR 0118) and clicked through in Chromium on a checkout; read refuseDemoCredentials in src/config.ts, scripts/record-replay.ts and public/replay/routes.js. The docker command was run that day with 0.4.0-rc.436 and eleven screens opened in Chromium without an error."
---

# A ten-minute coworker walkthrough

Purpose: show a coworker how people start, follow and review the work of agents in Unfold. The demo shows made-up Work Items and says so on every page. No agent runs, no model is called and nothing is spent. Ten minutes is a walkthrough budget, not a measured onboarding benchmark.

## Before the meeting

With Docker, start the released image, which needs no clone:

```sh
docker run --rm -p 127.0.0.1:4080:4080 -e UNFOLD_MODE=demo ghcr.io/unfold-hq/unfold:0.4.0-rc.436
```

Stopping that container discards what you did in it. From a clone, use Node 26. From the Unfold root, run `mise run demo`; from `apps/unfold`, run:

```sh
npm run demo
```

Open `http://127.0.0.1:4080`. The explicit demo flag creates the demo operator without a login. Bind only to the default loopback interface for a local demonstration. The same data directory keeps projects and settings across restarts; choose a fresh directory for a fresh demonstration:

```sh
UNFOLD_DATA_DIR=.unfold/demo-walkthrough npm run demo
```

Starting this path requires `npm ci --omit=dev` once, for the server's runtime dependencies; `mise run setup` from the Unfold root already does it. Running the development type checker separately requires `npm ci`.

## Walkthrough

| Time | Show or do | What a coworker should understand |
| --- | --- | --- |
| 0–1 min | Open the workbench, which lands on **Now**, and point at the **Demo** badge in the status strip | One list holds everything that waits for a person, and nothing here is real |
| 1–3 min | Press **Try it** and follow the practice round: give a task away, answer a question, decide on the result | The whole loop, and why a change whose tests pass can still be wrong |
| 3–5 min | On **Now**, open **Round half-cent totals consistently** | A Work Item that is ready for review says what was asked, what was delivered, whether the checks passed and what to look at first. The review itself is a pull request on the forge |
| 5–6 min | Open **Draft the market-sizing section of the research brief** and show where the answer goes; the demo keeps none | An agent that misses something asks, and stops until a person answers |
| 6–7 min | Open **Reject negative quantities in the cart API** and read why it stopped | Stopped work says why, what it cost and what a person can do about it |
| 7–8 min | Open **Proposed** and approve or reject a proposal | Agents may propose work; nothing runs until someone approves it |
| 8–9 min | Open **Tasks**, choose **Start work on this** and read the sheet without starting | A person sees the Team, the agent of each step, the budget and what the agents get before anything starts |
| 9–10 min | Open **Agents** and **Status** | Which agent stands on each step, and whether agents can work now |

Nothing you do here reaches a tracker, a forge or an agent. To see work go through a real Ploeg, use the [local demonstration](../../../../docs/workflows/local-demo.md).

## What demo mode refuses

Demo mode signs every visitor in as `demo-operator`, an administrator, with no login. A credential a demo-mode Unfold held would therefore act for anyone who opens the page. Unfold refuses to start in demo mode when its configuration would reach a real external system with a credential, and names the setting:

| Refused in demo mode | Why | Instead |
| --- | --- | --- |
| A `ploeg` block without `demo: true` | Every visitor would act on that Ploeg as the operator consumer | `mode: live`, or `ploeg.demo: true` for the illustrative Ploeg |
| `ploeg.tokenEnv` or `ploeg.personTokens`, also with `ploeg.demo` | The demo Ploeg needs no credential | Remove them |
| `billing` | It writes lines into a real billing tool with its credential | `mode: live` |
| `links` | A GitLab or ClickUp account one visitor links would act for every visitor | `mode: live` |
| A task source's `tokenEnv`, or `reports.tokenEnv` | The tracker token would read and write for every visitor | Remove the token; a task source without one still reads public projects |
| `notifications.slack` | Its bot token would act in a real Slack workspace for every visitor | Remove it, or `mode: live` |
| `LITELLM_MASTER_KEY` in the environment | The gateway master key | Unset it |

The message reads, for example, `Demo mode gives every visitor admin; it cannot use a real Ploeg. Set mode: live, or use ploeg.demo`. The refusal comes before Unfold creates its data directory. The demo already ignores `decider`, refuses `UNFOLD_MCP_RESOURCE`, and files no reports. Error reports (`UNFOLD_SENTRY_DSN`, `UNFOLD_ERROR_OTLP_URL`) stay allowed: they only send, and give a visitor nothing to act with.

The Helm chart refuses the same settings under `config` when `mode` is `demo`, at render time, and mounts `credentialsSecret` only in live mode. The local demonstrations that pair the demo runtime with a real local Ploeg, such as [the local demonstration](../../../../docs/workflows/local-demo.md), build their configuration in code and bind Unfold to loopback, so they never pass through these checks.

## The hosted replay

The marketing site's `/demo/` page replays this demo without a server ([ADR-0015](../../../../docs/adr/adr-0015-the-hosted-demo-is-a-recorded-replay-of-the-deterministic-demo.md)). [The recorder](../../scripts/record-replay.ts) runs the demo in-process on a fixed clock and records every view the interface reads. [The replay script](../../public/replay/replay.js) answers the interface's API from that recording on the `/demo` page only; the product never serves `public/replay/`. Its [route table](../../public/replay/routes.js) lists what it refuses, which is almost every change. A page that reads something the recording lacks says **Not in this recording** in a neutral notice, without an error code or **Try again** ([`core/failure.js`](../../public/core/failure.js)).

The site build records the replay itself, from the same checkout, into `apps/site/replay/`, which Git ignores. Nothing is committed after a change to this interface, the demo runtime or the illustrative Ploeg data. The recorder loads the demo with `--demo` and no configuration file, so the refusals above never apply to it. The recording fails, and so does the site build, when Unfold's browser code calls an API path that `routes.js` neither answers nor refuses. `mise run demo-record` from the Unfold root records it on its own.

## CTO discussion

The proposition is a shared operating contract: people choose an objective and authorization, then spend their attention on blockers and evidence. Team configuration and portable procedures carry reusable knowledge; the harness can change behind a maintained adapter. Workspaces run remotely when the service is deployed remotely.

Roles execute in sequence and the control plane has one writer. The fixture does not exercise live model access, OIDC sign-in or cluster isolation. Completing it does not merge a change, and a read-only prompt is not a sandbox. See the [architecture](../architecture.md) and [validation evidence](../validation.md).

The next useful experiment is one real repository and one small live budget. Time registration through reviewed result, test an interrupted connection, exercise a human response, settle the spend and verify cleanup. Compare that complete workflow with an existing workbench before expanding this implementation.
