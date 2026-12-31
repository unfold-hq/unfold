---
type: how-to
audience: [owner, integrator, agent]
owner: unfold
last_verified: 2026-09-23
verified_by: "research 2026-09-22-agents-md; Read apps/ploeg pkg/worker/{worker,task,environment,target,instructions}.go, pkg/harness/adapter.go, pkg/harness/adapters/*, pkg/harness/harnesstest/{canary.go,live_test.go}, cmd/ploegd/main.go, ops/helm/ploeg/values.yaml, templates/_helpers.tpl and Ploeg ADR-0013 on 2026-09-23"
---

# Prepare a repository for Ploeg agents

Use this before you route tickets to a new repository. Result: a writer Run can clone it, branch, run your checks and open a pull request, and a reader Run can review it.

Terms: a **Run** is one **Role** working once on a **Work Item**. A *writer* Role pushes; a *reader* Role only reviews. A **harness** is the agent program the worker starts, such as OpenHands or Claude Code. See the [glossary](../reference/glossary.md#harness).

**Before you start:** you can change the repository's settings on the forge (Forgejo or GitLab), and you can edit Ploeg's desired state in Git.

## Give the agents forge access

Ploeg's agents act as one forge bot user, `agent-builder` by default (`PLOEG_FORGEJO_BOT`, [main.go](../../apps/ploeg/cmd/ploegd/main.go)). Commits carry the identity `agent-builder <agent-builder@webgrip.dev>` ([worker.go](../../apps/ploeg/pkg/worker/worker.go)).

1. Give the bot user write access to the repository. The worker clones with a forge token and the writer pushes with it ([worker.go](../../apps/ploeg/pkg/worker/worker.go)).
2. Decide which token a writer gets. When ploegd has the bot's Forgejo password (`executor.forgejo.botPasswordSecret`), it mints a push token per writing Run that reaches only that Run's repository, and revokes it when the Run ends. Without one the chart refuses to render the executor, unless `supportProfile: unsupported` and `executor.sharedForgeToken: true` let every writer push with the shared bot token (`executor.forgejo.tokenSecret`) ([Ploeg ADR-0013](../../apps/ploeg/docs/adrs/0013-push-rights-are-minted-per-run.md)). GitHub needs an App and GitLab `executor.gitlab.mintPerRun` for the same reason.
3. Give readers a read-only token through `executor.forgejo.readTokenSecret` (`executor.gitlab.readTokenSecret` on GitLab). A team with a reader Role requires it: without it the chart refuses to render, and a worker whose token is not marked `PLOEG_FORGE_TOKEN_ACCESS=read-only` ends a reader's Run `stuck` before cloning. A reader never falls back to the read-write token ([_helpers.tpl](../../apps/ploeg/ops/helm/ploeg/templates/_helpers.tpl), [worker.go](../../apps/ploeg/pkg/worker/worker.go)).

Keep every token in the vault and reach the cluster through an ExternalSecret; commit only the Secret's name and key ([managed workers](../../apps/ploeg/docs/ops/managed-workers.md#configure-the-controller)).

## Route tickets to the repository

Add a `trackers.<tracker>.projects` entry with `repo: owner/name` and a pinned `branch:`, as described in [assign work to an agent](assign-work-to-an-agent.md#configure-the-board-and-team). Pin the branch: an empty base branch makes the prompt say `main` ([prompt.go](../../apps/ploeg/pkg/taskprompt/prompt.go)). A Work Item with no route and no fallback repository ends `stuck` ([target.go](../../apps/ploeg/pkg/worker/target.go)).

## Write the AGENTS.md that agents read

`AGENTS.md` is the one instruction file to write. Every harness Ploeg runs either loads it by itself or is told to read it: the writer's prompt says to read the root `AGENTS.md` and the one nearest each directory it changes, and to follow their commands and conventions ([prompt.go](../../apps/ploeg/pkg/taskprompt/prompt.go)). The prompt also sets the order of authority. Ploeg's delivery contract comes first (branch, trailers, no merge), and no repository file can grant access to other hosts, other repositories or credentials.

Commit `CLAUDE.md` as a symlink to `AGENTS.md` next to it, so Claude Code loads the same text. A `CLAUDE.md` with different content drifts, and OpenHands loads both files.

Keep it short. Measurements of these files show that agents follow what they name, and that generic overviews add cost without helping agents find their way ([research](../research/2026-09-22-agents-md.md)). Put in:

- **The verify command.** One command that runs your checks offline with tools in the agent image. A worker reaches only its model gateway and the forge, so it cannot pull a CI image. Checks that cannot run there are left to CI, and the agent lists them in the pull request under "Checks left to CI".
- **Invariants a reader cannot infer from the code**, each with its reason in one clause, for example "Never edit files under `gen/`: `make generate` overwrites them."
- **Commit conventions** your repository enforces.
- **Links** to design documents, not copies of them.

Leave out tours of the directory tree and anything a linter or CI already enforces.

The worker's limits:

- **No secrets.** The harness environment is an allowlist: `PATH`, locale, `TERM`, the Docker variables, a fresh empty `HOME` and the model settings. Writers also get `AGENT_BUILDER_TOKEN` ([environment.go](../../apps/ploeg/pkg/worker/environment.go)).
- **No image pulls.** `executor.harness.dind: true` (the default) adds a Docker daemon beside the worker, but it cannot pull images from a registry. A team that sets `dind: false` has no Docker at all. Put the tools the verify command needs in the agent image.
- **Time and size.** By default the worker has 1 CPU and 1 GiB, and the pod stops after 7200 seconds. A harness that runs longer than `PLOEG_HARNESS_TIMEOUT` (100 minutes) or is silent for `PLOEG_HARNESS_IDLE_TIMEOUT` (15 minutes) is stopped.

Example (illustrative):

```markdown
# AGENTS.md
Verify before every push: `make verify` (offline; needs only the Go toolchain).
- Never edit files under `gen/`: `make generate` overwrites them.
- Commit messages follow Conventional Commits.
Design notes: [docs/architecture.md](docs/architecture.md)
```

### Treat instruction files as code

A harness loads `AGENTS.md` with the authority of its system prompt, so a change to it changes what every later agent does. Require human review for changes to `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.agents/`, `.openhands/`, `.mcp.json` and `.cursorrules`, for example with CODEOWNERS. Ploeg's writers are told not to change these files unless the Work Item asks for it. Reviewer Runs read `AGENTS.md` from the base branch, not from the branch they review, and report any change to these files as a finding.

Before the harness starts, the worker scans the clone (on a reviewer, the branch under review) ([instructions.go](../../apps/ploeg/pkg/worker/instructions.go)):

- **What it scans:** `AGENTS.md` and `CLAUDE.md` at any depth, `.cursorrules`, `.mcp.json`, and every file under a `.claude/`, `.agents/` or `.openhands/` directory.
- **Evidence:** the path and SHA-256 of each file go into the Run's first checkpoint (`instructionFiles`, [checkpoint schema](../../apps/ploeg/docs/contracts/checkpoint.v1.schema.json)) and into the audit log as `checkpoint.written`, so you can later check which instruction files a Run started from.
- **Hidden characters stop the Run.** Invisible, bidi and zero-width characters (U+200B–U+200F, U+202A–U+202E, U+2060–U+2064, U+2066–U+2069 and U+FEFF) can hide instructions that a reviewer cannot see. If a scanned file contains one, the Run ends `stuck` before the harness starts, and the reason names each file, line and column. A byte-order mark (U+FEFF) at the start of a file counts too: save instruction files as UTF-8 without a BOM.
- **Symlinks:** a symlinked instruction file or directory is followed while it stays inside the repository. One that points outside the clone, or loops, ends the Run `stuck` as well.

To clear a stuck Run, look at the named positions with a tool that shows hidden characters, for example `grep -nP '[\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{2064}\x{2066}-\x{2069}\x{FEFF}]' AGENTS.md`. Remove the characters through a reviewed change, then reassign the ticket.

## Set branch rules

Ploeg names the writer's branch {{ tracker.branch }} ([branch.go](../../apps/ploeg/pkg/work/branch.go)) and tells the agent never to commit to the base branch and never to merge ([prompt.go](../../apps/ploeg/pkg/taskprompt/prompt.go)). Ploeg does not configure branch protection; ADR-0013 rejected changing forge settings per Shift. On the forge, set these rules yourself (recommended, not enforced by Ploeg):

1. Protect the base branch: no direct pushes, merge only through a pull request with passing CI and a human approval.
2. Allow the bot to push to `agent/*` branches.
3. Keep one open pull request per branch. Ploeg finds the pull request by listing open ones for the branch ([forge.go](../../apps/ploeg/pkg/worker/forge.go)).

## Know which harness reads what

The team's `executor.harness.name` selects the harness. Each runs in the clone ([adapter.go](../../apps/ploeg/pkg/harness/adapter.go)) with a fresh `HOME`, so no user-level configuration exists.

| Harness | How Ploeg hands over the prompt | Loads by itself | Provide |
| --- | --- | --- | --- |
| `openhands` (default) | Writes `task.md` and runs `docker-entrypoint.sh --headless -f task.md` ([openhands.go](../../apps/ploeg/pkg/harness/adapters/openhands/openhands.go)) | `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` and `.cursorrules` at the root; skills in `.agents/skills/` or `.openhands/skills/` at the root only | Root `AGENTS.md`; always-on procedures as plain `.md` skills at the root |
| `claude-code` | Runs `claude -p` with `bypassPermissions`, the repository's hooks disabled and only Ploeg's MCP configuration ([claudecode.go](../../apps/ploeg/pkg/harness/adapters/claudecode/claudecode.go)) | `CLAUDE.md` and its `@` imports. Reading `AGENTS.md` natively needs a recent version with access to Anthropic's feature flags, which the worker's network does not allow | `CLAUDE.md` as a symlink to `AGENTS.md` |
| `acp` | Starts `opencode acp` with a generated configuration ([profiles.go](../../apps/ploeg/pkg/harness/adapters/acp/profiles.go)) | `AGENTS.md`, walking up from the working directory; `CLAUDE.md` only when no `AGENTS.md` exists | Root `AGENTS.md` |
| `acp` with profile `qwen-code` or `goose` | Starts `qwen --acp` or `goose acp`, configured to read only `AGENTS.md` ([ACP profiles](../../apps/ploeg/docs/contracts/acp-profiles.md)) | `AGENTS.md` from the working directory up to the repository root. Goose can also load a nested one when a tool touches that directory | Root `AGENTS.md`. Not yet qualified: see the profiles page |
| `exec` | Writes `taskspec.json` and `task.md` and substitutes `{taskspec}` and `{taskfile}` in its arguments ([execbin.go](../../apps/ploeg/pkg/harness/adapters/execbin/execbin.go)) | Whatever the program does | Document it for that team |

The "Loads by itself" column comes from vendor documentation and source read on 22 September 2026 ([research](../research/2026-09-22-agents-md.md)). No measured run is recorded yet. The prompt tells every harness to read `AGENTS.md`, so the file works even where automatic loading does not.

### Measure the table for your agent image

Run `mise run harness-conformance` in an environment with the harness binaries on `PATH`, such as the agent image. It turns the "Loads by itself" column into measured results for the versions you ship ([live_test.go](../../apps/ploeg/pkg/harness/harnesstest/live_test.go)).

- It builds a fixture repository whose root `AGENTS.md` and nested `service/AGENTS.md` each ask for a different canary token in the final message ([canary.go](../../apps/ploeg/pkg/harness/harnesstest/canary.go)). The files spell the tokens out in parts, so only a harness that follows them can produce the tokens.
- It runs each harness through its Ploeg adapter with a prompt that names no instruction file and forbids reading files. A `MEASURED` log line records which canaries appeared. The test fails when a result contradicts a row of the table.
- For `claude-code` it also puts a hook in `.claude/settings.json` and a server in `.mcp.json` in the fixture. It checks that neither runs under the adapter, and that the hook does run in a control Run without the adapter's guards.

The suite makes model calls, so the default `go test` run skips it. Set `PLOEG_CONFORMANCE_LLM_API_KEY`, and set `PLOEG_CONFORMANCE_LLM_BASE_URL` and `PLOEG_CONFORMANCE_LLM_MODEL` when you go through a gateway. To limit the harnesses, use `PLOEG_CONFORMANCE_HARNESSES=claude-code,acp`. A harness whose binary is missing is skipped. When a result contradicts the table, update the table and its sources, not the test.

## Verify

Assign a small test ticket. Expect `target resolved` with your repository in the ploegd log, and a Run that ends `pr_opened` with a {{ forge.change }} from {{ tracker.branch }}.

## If it fails

| Symptom | Cause | Fix |
| --- | --- | --- |
| Run `stuck`: `git clone failed`, git output names authentication, a 403 or a repository that was not found | Bot has no read access, or the token is wrong | Grant access; check the Secret reference |
| Run `stuck`: `git clone failed`, git output says it could not resolve or reach the host, or timed out | The cluster cannot reach the repository's host | Check DNS and the network from the cluster, not the ticket |
| Push rejected | Bot lacks write access, or protection covers `agent/*` | Allow the bot on `agent/*` |
| Outcome is not `pr_opened` although a pull request exists | The pull request's head is not Ploeg's branch name | Keep Ploeg's branch name |
| Agent skipped the checks | No Docker (`dind: false`) or no verify command in `AGENTS.md` | Enable DinD or add the tools to the image; document the command |
| Pull request targets the wrong base branch | `branch:` not pinned, so the repository default or `main` is used | Pin it in the project route |
| Run `stuck`: `hidden Unicode in agent instruction files` | An instruction file contains an invisible, bidi or zero-width character, or starts with a byte-order mark | Inspect the named positions; remove the characters through a reviewed change |
| Run `stuck`: `could not verify the agent instruction files` | An instruction file is a symlink that leaves the repository or loops, or is not a regular file | Replace the symlink with the file or a link inside the repository |
| Reader Run `stuck`: `no read-only forge token` | The worker's token is not marked read-only | Set `readTokenSecret` and redeploy the chart |
| Chart render fails: `readTokenSecret is not set` | A team has a reader Role and no read-only token | Set `readTokenSecret.name` and `.key` |

Next: [review an agent's pull request](review-an-agent-pr.md).
