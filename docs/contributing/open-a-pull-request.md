---
type: how-to
audience: [contributor, agent]
owner: unfold
last_verified: 2026-12-27
verified_by: "The section on what only the merge queue checks was written on 2026-12-27 from the logs of the 26 merge queue runs that failed from 24 to 26 December 2026; every command in its table was run that day on development and passed. Rewritten for GitHub on 2026-11-16 against .github/pull_request_template.md, the gate job of .github/workflows/on_pull_request.yml and docs/adr/adr-0055-github-unfold-hq-is-the-project-home.md."
---

# Open a pull request

1. When people using Unfold will notice the change, add a release note in `apps/unfold/changes` ([Write release notes](../../apps/unfold/docs/operations/release-notes.md)); otherwise put `Release-Note: none` in a commit message of a `feat` or `fix` change.
2. Run `mise run verify` (and `mise run docs-check` after a docs or `AGENTS.md` change) and keep the output for the description. When you cannot run all of it, run at least [what only the merge queue checks](#what-only-the-merge-queue-checks).
3. Write the description from the [template](https://github.com/unfold-hq/unfold/blob/development/.github/pull_request_template.md): what changed and why, how you verified it, and the risk areas from the [review guide](review.md) that it touches. Never name a tracker URL or ticket id ([ADR-0055](../adr/adr-0055-github-unfold-hq-is-the-project-home.md)).
4. Push the branch to `github.com/unfold-hq/unfold`, or to your fork, and open the pull request into `development`, in the web interface or with `gh pr create --repo unfold-hq/unfold --base development --body-file description.md`.
5. Wait for the `gate` check ([the pull request gate](../operations/ci.md#the-pull-request-gate)). A pull request from a fork skips the image build of `build-contexts`; `development` builds it after the merge.
6. Stack a dependent change as its own pull request, and say in its description which pull request it builds on.

## What only the merge queue checks

A pull request to `development` runs only the fast jobs, so a green one can still fail in the merge queue, which takes it out again ([the pull request gate](../operations/ci.md#the-pull-request-gate)). Of the 26 queue runs that failed from 24 to 26 December 2026, 10 failed on the first row below. Each command takes a few seconds. Those that name a test run in `apps/unfold`, after `npm ci`; the others run at the root.

| When you changed | Run first |
| --- | --- |
| An `/api/` path the browser calls | `node --test test/replay-routes.test.ts`; add a new path to [`public/replay/routes.js`](../../apps/unfold/public/replay/routes.js) |
| A table in the store | `node --test test/personal-data.test.ts test/tenant-export.test.ts` |
| A word, state or code that comes from Ploeg | `node --test test/ploeg-contract.test.ts`, and `npm run extension:test` for a new glyph |
| An error code | `node --test test/error-catalogue.test.ts` |
| A route or its OpenAPI description | `node --test test/fuzz.test.ts` |
| A forge or tracker, or a list of their names in `src` | `node --test test/integration-registries.test.ts` |
| The API, configuration or chart people build on | `mise exec -- uv run --frozen python scripts/compatibility.py`, which needs the release tags |
| A requirement under `openspec` | `mise exec -- openspec validate --all --strict --no-interactive`; the text of a requirement may hold 500 characters |

To run every check on the pull request itself, add the `full-ci` label.
