# Unfold

Unfold turns units of work into pull requests that AI agents write and you review.

You describe a *Work Item*: something you have decided to do, or a problem described well enough that a solution can be conceived. You assign it to an agent team. Unfold runs the agents with a budget and a credential that expires, until a pull request is ready for your review. Work can also create work: splitting a Work Item or making it ready is a job for agents too.

![A Work Item in the Unfold demo that is ready for review. It shows how long each step took, that the checks passed, what was asked and what was delivered, with the buttons Open pull request and Send back.](docs/assets/demo-review.png)

Unfold is experimental and has no 1.0 yet. You run it on your own Kubernetes cluster. A hosted version for agencies is planned and does not exist yet. [unfoldhq.dev](https://unfoldhq.dev/) shows it in a short film and lists [what is new](https://unfoldhq.dev/changes), in English and [Dutch](https://unfoldhq.dev/nl).

## Try the demo

[Watch the recorded demo](https://unfoldhq.dev/demo/) in your browser, or run it yourself. You need Docker and nothing else:

```sh
docker run --rm -p 127.0.0.1:4080:4080 -e UNFOLD_MODE=demo ghcr.io/unfold-hq/unfold:0.4.0-rc.337
```

1. Open <http://127.0.0.1:4080>. **Now** lists what waits for you.
2. Press **Try it** and give a made-up task away, answer the agent's question and decide on the result. It takes about a minute.
3. Open **Round half-cent totals consistently**, a change that is ready for review: what was asked, what was delivered, whether the checks passed, and what to look at first.
4. Open **Draft the market-sizing section of the research brief** to see how an agent asks for help and where you answer. The demo keeps no answers.

The demo shows made-up Work Items and says so on every page. No agent runs, no model is called, there is no login and nothing is spent. It shows how you follow and review work, not how well a model writes code. The [ten-minute walkthrough](apps/unfold/docs/operations/demo.md#walkthrough) shows the rest. Unfold has no stable release yet, so there is no `latest` tag; newer versions are on the [releases page](https://github.com/unfold-hq/unfold/releases).

Next: [evaluate Unfold](docs/get-started/evaluate.md), or [run your own installation](docs/get-started/self-host.md).

## What it works with

| Part | Works today | Experimental |
| --- | --- | --- |
| Takes tasks from | ClickUp, Vikunja, GitHub Issues; reads tasks from Jira Cloud, GitLab and Forgejo | |
| Opens pull requests on | GitHub, Forgejo | GitLab |
| Agent that writes the change | OpenHands | Claude Code, OpenCode, Codex, Goose, Qwen Code, Pi and Hermes |
| Models | Any model behind your own LiteLLM gateway | |

The [integrations list](docs/reference/integrations.md) has every connection with its status, including what is only planned. *Experimental* means it works and its tests pass, but few people have used it.

Unfold never merges a pull request and never deploys to production. You do that.

## How it fits together

| Part | What it does | Where it lives |
| --- | --- | --- |
| **Ploeg** (Go) | Authorizes, budgets and executes every agent Run | [github.com/ploeg-hq/ploeg](https://github.com/ploeg-hq/ploeg), pinned here at [apps/ploeg](apps/ploeg/) |
| **Unfold application** (TypeScript) | Where people define, follow and review work | [apps/unfold](apps/unfold/README.md) |

Unfold runs no agents itself; Ploeg does ([ADR-0002](docs/adr/adr-0002-ploeg-is-the-only-engine.md)). The two deploy separately. The [glossary](docs/reference/glossary.md) defines the terms: a *Run* is one Role executing against a Work Item, and a *Shift* is the whole attempt.

## Work on Unfold

You need [mise](https://mise.jdx.dev/). It installs every other tool at the pinned version.

```sh
git clone https://github.com/unfold-hq/unfold.git
cd unfold
mise trust
mise install
mise run setup          # Ploeg's contract bundle, per-app tools, npm, pnpm and uv dependencies
mise run verify         # every gate; run it before you deliver
mise run demo-unified   # Ploeg, Unfold and PostgreSQL; deterministic, no model calls
```

Run every tool through `mise exec -- <command>`, not from your `PATH`.

## Common tasks

| Command | What it does |
| --- | --- |
| `mise run verify` | Both application gates, the site gates and the cross-application qualification |
| `mise run demo` | Unfold alone with made-up Work Items, without Ploeg or model calls |
| `mise run demo-unified` | Unfold with the pinned Ploeg and PostgreSQL; a stand-in plays the agents |
| `mise run integration` | Starts, follows and cancels work in Unfold against that Ploeg, without a model |
| `mise run docs-check` | Links, generated models, agent instruction files and the strict Zensical build |
| `mise run docs-build` | Build the documentation site |
| `mise tasks` | List every task |

Live-provider tests stay opt-in. The demos say they are deterministic and never invent model calls or spend.

## Working with the released Ploeg

Unfold works with a [range of Ploeg releases](docs/operations/compatibility.md#which-ploegs-unfold-works-with), and the two release on their own ([ADR-0074](docs/adr/adr-0074-unfold-and-ploeg-release-on-their-own-and-one-unfold-connects-to-any-number-of-ploegs.md)). For its tests, its documentation and the Ploeg in its chart it pins one release of [ploeg-hq/ploeg](https://github.com/ploeg-hq/ploeg) ([ADR-0039](docs/adr/adr-0039-unfold-depends-on-a-released-ploeg-through-its-contract-bundle-and-go-module.md)). [apps/unfold/ploeg-release.json](apps/unfold/ploeg-release.json) pins Ploeg's contract bundle on GHCR by version and digest, and [apps/unfold/scripts/unified-demo/go.mod](apps/unfold/scripts/unified-demo/go.mod) pins its Go module at the same version. This repository holds no copy of Ploeg's source.

- **Empty `apps/ploeg`?** Run `mise run ploeg-contract` (part of `mise run setup`). It unpacks the pinned bundle after checking its digests. Without it, `verify` and the docs build fail. A leftover checkout of the old submodule is refused; delete it with `rm -rf apps/ploeg`.
- **Changing Ploeg:** land the change in `ploeg-hq/ploeg` and let it release. Ploeg's release then runs `scripts/consume-ploeg-release.sh` and opens one `fix(ploeg)` pull request that moves both pins; it merges when the required checks are green. That cuts no Unfold candidate; the next one carries it. To move by hand, run `scripts/consume-ploeg-release.sh 0.x.y-rc.N`.
- **An Unfold change that needs the new Ploeg** goes in a separate commit with its own scope, and names what it needs in [ploeg-features.json](apps/unfold/src/ploeg-features.json), so an older Ploeg keeps working.
- **The pin check:** [scripts/ploeg-contract.py](scripts/ploeg-contract.py) `check` runs in `verify` and fails when the bundle and the Go module name different releases or `apps/ploeg` holds another bundle. In CI it also requires the registry tag to still be the pinned digest.

Before you change behavior that crosses Ploeg and Unfold, read [managed execution](docs/workflows/managed-execution.md).

## Repository layout

| Location | Contents |
| --- | --- |
| `apps/ploeg` | Ploeg's unpacked contract bundle, ignored by Git: schemas, domain model, ADRs and docs of the pinned release |
| [apps/unfold](apps/unfold/) | TypeScript front end, VS Code extension, Helm chart |
| [apps/site](apps/site/) | The website at [unfoldhq.dev](https://unfoldhq.dev/), in English and Dutch, released on its own |
| [docs](docs/index.md) | System explanation, how-to guides, glossary, decisions |
| [scripts](scripts/) | Verify, release and documentation tooling |

## Contributing

- The trunk is `development`. Use [Conventional Commits](https://www.conventionalcommits.org/).
- Other sessions share this checkout. Stage only the paths you wrote, and never run `git add -A`, `git add .` or `git commit -a`.
- Read the app's own `AGENTS.md` before you change that app, for example [apps/unfold/AGENTS.md](apps/unfold/AGENTS.md).
- Production desired state lives in the operator's cluster repository, not here.
- Agents start from [AGENTS.md](AGENTS.md) and [llms.txt](llms.txt).

## Documentation

- Published: [Unfold documentation](https://docs.unfoldhq.dev/)
- In the repo: start at [docs/index.md](docs/index.md)
- Product direction: [Who Unfold is for](docs/concepts/who-unfold-is-for.md)

## History

This repository was assembled from two applications, and it preserves both histories and 70 namespaced tags. On 2026-10-03 Ploeg moved to its own repository, with the module `github.com/ploeg-hq/ploeg` and releases from `v0.1.0`. The versions of Ploeg that Unfold published before the move are still available. The [migration record](docs/migration.md) tracks the release cutover.

## License

Code is [Apache-2.0](LICENSE). Each application keeps its original notices and bundled third-party licenses. The [Unfold](docs/brand/TRADEMARK.md) (proposed) and [Ploeg](apps/ploeg/docs/brand/TRADEMARK.md) trademark policies apply. Unfold's visual identity is in [docs/brand](docs/brand/README.md).
