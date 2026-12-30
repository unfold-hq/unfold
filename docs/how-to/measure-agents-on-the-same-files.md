---
type: how-to
audience: [contributor]
owner: unfold
last_verified: 2026-12-30
verified_by: "node --test scripts/eval/together/together.test.mjs; one scripted round of each arm on 2026-12-30 in the image node:26-bookworm, as root and as uid 1000, with Ploeg 0.2.0-rc.303"
---

# Measure agents that change the same files

Use this to find out what it brings when agents on neighbouring tasks talk while they work, or fit their pull requests beside each other. Result: one `result.json` per round with the merges that conflicted, how many of eight checks hold once everything is merged, the time, the tokens and what was said.

One command starts a whole installation in one directory: PostgreSQL, Forgejo with an invented shop, a released Ploeg, this checkout of Unfold and two agents (Claude Code). It assigns three tasks at once that touch the same file and must agree on how an order is kept. Nobody told the agents that format. When they are done, a script merges the pull requests in the order of the tasks and tries the shop. It stops everything it started.

| Arm | What is on |
| --- | --- |
| `plain` | nothing |
| `fit` | `fitOpenPullRequests` of the Team ([Ploeg ADR-0226](https://github.com/ploeg-hq/ploeg/blob/development/docs/adrs/0226-a-writing-run-fits-its-pull-request-beside-the-others-that-are-open-before-review.md)) |
| `talk` | Ploeg's live messages and the coordinator of the project |

## Try it without a model

You need Linux on amd64, Node 26, `git`, `curl`, `tar`, `npm` and, as root, `setpriv`. Install Unfold first with `npm ci` in `apps/unfold`.

```bash
node scripts/eval/together/run.mjs --arm talk --out .build/together/dry
```

Without a model address the agents follow a script. That proves the round, never an agent: `result.json` says that no model was called.

## Measure with a model

The model is one address that speaks Anthropic's Messages API, such as a LiteLLM gateway.

```bash
UNFOLD_EVAL_MODEL_URL=https://litellm.example.internal/v1 \
UNFOLD_EVAL_MODEL_KEY=... \
UNFOLD_EVAL_MODEL=my-model \
node scripts/eval/together/run.mjs --arm plain --out .build/together/plain-1
```

- The key stays in the round's own gateway. The agents get a key that only works there.
- `UNFOLD_EVAL_MODEL_EXTRA` is a JSON object that goes into every call, such as a limit on thinking.
- `--minutes` (50) stops a round that takes longer, and `--agents` (2) sets how many work at once.
- `--tools` is where the programs are kept, so a second round downloads nothing.

Take at least three rounds for each arm and let the arms take turns: `plain`, `fit`, `talk`, `plain` and so on. Another user of the same model slows all of them. Then put the rounds side by side:

```bash
node scripts/eval/together/compare.mjs .build/together/*/result.json
```

In a pipeline, run each round as a job of its own in `node:26-bookworm`, one at a time, and keep the output directory as an artifact.

## Read the result

- **Merged without conflict** counts the merges after the first one of each round.
- **Checks together** tries `order`, `total` and `packing` on one file. When a merge conflicts, the script keeps both sides and goes on. A check for a command that nobody delivered never holds.
- `<task>.patch` holds what each agent delivered, `sessions/` what it read and did, and `work-items.json` what Ploeg recorded. Read them before you explain a number.
- A round that ran out of time says `inTime: false`. Count it, do not repeat it.
