---
type: tutorial
audience: [owner, operator, integrator, contributor]
owner: unfold
last_verified: 2026-12-30
verified_by: "On 2026-12-30 written again for the launcher without Unfold's own engine (ADR 0118); its smoke check passed with PostgreSQL 16. Read apps/unfold/scripts/unified-demo.ts, local-ploeg.ts and stand-in-agent.ts. On 2026-12-03 mise run demo-unified failed in a fresh checkout without npm ci and passed after it; on 2026-10-04 the recording moved into the site build and mise run demo-record and demo-replay-conformance were run."
---

# Local demonstration with Ploeg

[The launcher](../../apps/unfold/scripts/unified-demo.ts) runs Unfold with a real Ploeg and a private PostgreSQL on your machine. A stand-in plays the agents: it claims each Run like a worker does, reports a result after about ten seconds and changes no code. There are no model calls, paid credentials, writes to a repository or cluster changes.

## Start

Unfold pins one Ploeg release, and the launcher builds `ploegd` from the Go module that `apps/unfold/scripts/unified-demo/go.mod` pins. Use a regular macOS or Linux user, because PostgreSQL refuses to run as root, with Node 26 through mise, Go 1.26 or later and PostgreSQL 16 or later (`initdb` and `postgres`) on PATH. Go fetches the pinned Ploeg module and its dependencies when its cache is cold. The launcher does not install software or start a system PostgreSQL service.

From the Unfold root, install the tools and Unfold's npm packages once, then start the launcher:

```sh
mise run setup
mise run demo-unified
```

Wait for `unified-demo.ready`, then open the printed URL. Both applications listen on `127.0.0.1` with available ports. No login is required in this explicitly labelled local demonstration; do not expose or forward its ports to other users.

Optional environment settings:

| Setting | Purpose |
| --- | --- |
| `PG_BIN` | Directory containing the PostgreSQL binaries, if they are not on PATH. |
| `UNFOLD_DEMO_PORT` | A fixed port for Unfold; otherwise an available port is chosen. |

## Send work through it

1. On **Now**, press **Start work**. Write a task, keep the Team **delivery** and the repository **example/order-service**, and start it.
2. Open the Work Item. The implementer and then the reviewer take their Run, each for about ten seconds, and the page follows them.
3. While a Run works, leave a note for the next one, or cancel the work.
4. When both are done, the Work Item is ready for review. The pull request it names is made up, because the stand-in pushes nothing.

The stand-in does the same whatever you ask, so this shows how work is started, budgeted, followed and cancelled, not whether an agent understands your code.

## Stop and clean up

Press **Ctrl+C** in the launcher terminal. From another terminal, send `SIGTERM` to the PID printed in `unified-demo.ready`. Wait for `unified-demo.stopped`, which confirms that the processes have stopped and the printed temporary directory has been removed. Stopping discards every record; start again for a clean stack.

PostgreSQL accepts connections only through a Unix socket inside that private temporary directory. It has no TCP listener and requires no password file. Ploeg's tokens are generated for this run and never written to a configuration file or printed.

An uncatchable process kill or a host crash can leave temporary files or PostgreSQL running. Use the printed data directory to inspect that instance before cleaning up; do not stop a system PostgreSQL service or delete another stack's directory.

## Automated smoke check

```sh
mise run integration
```

This runs the launcher with `--smoke`: it starts work through Unfold's API, checks that repeating the request starts nothing twice, follows it through both Runs to review, cancels other work while an agent holds it, and checks that every key Ploeg asked for was capped and is blocked again. It prints `unified-demo.smoke-passed` and cleans up. The merge queue runs it for every change to Unfold.

## The hosted replay

The marketing site's `/demo/` page is a recorded replay of Unfold's own demo (`mise run demo`), not of this launcher ([ADR-0015](../adr/adr-0015-the-hosted-demo-is-a-recorded-replay-of-the-deterministic-demo.md)). It loads Unfold's unchanged interface; a small script answers its API from a recording, so nothing runs and nothing is sent anywhere. A banner names the Unfold commit and the recording date.

- The views come from a real demo run. **Restart the replay** in the banner starts over.
- Approving proposed work, starting work and every settings change answer "This hosted replay is recorded. Run mise run demo to try this."

The site build records the replay from the same checkout, so a change to Unfold's interface, or demo data needs no re-recording and no extra commit. Every Unfold release candidate redeploys staging, so staging's `/demo` follows the latest Unfold candidate; production's follows with the next stable site release. To record it without building the site:

```sh
mise run demo-record
```

The recording lands in `apps/site/replay/`, which Git ignores. `mise run demo-replay-conformance` records, then drives the replay in Chromium and fails on any request the recording cannot answer, a page error or a CSP violation; it needs a local Chromium (`UNFOLD_CHROMIUM_BIN` or Playwright's own).
