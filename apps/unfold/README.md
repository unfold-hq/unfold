![Unfold](../../docs/brand/lockup-horizontal.svg)

The Unfold application: the browser app, its server, the editor extensions and the Helm chart. Developed in [Unfold](../../README.md); run repository-wide checks from the root.

People start work here, follow it, answer the agents and review what they made. [Ploeg](https://github.com/ploeg-hq/ploeg) authorizes, budgets and runs every agent. Unfold runs none itself ([ADR 0118](docs/adrs/0118-the-session-engine-leaves-unfold.md)).

## Try it

With Docker, start the released image:

```sh
docker run --rm -p 127.0.0.1:4080:4080 -e UNFOLD_MODE=demo ghcr.io/unfold-hq/unfold:0.4.0-rc.337
```

From a clone you need Node **26** and a modern browser. `mise install` selects the pinned tools if you use mise.

```sh
npm ci --omit=dev
npm run demo
```

Open **http://127.0.0.1:4080**; it lands on **Now**. The demo shows made-up Work Items and says so. No agent runs, no model is called and nothing is spent. The [walkthrough](docs/operations/demo.md) is a ten-minute script.

To see work go through a real Ploeg and PostgreSQL, with a stand-in for the agents, use `mise exec -- npm run demo:unified`. The [local demonstration](../../docs/workflows/local-demo.md) lists what it needs.

## What it does

- **Projects** hold the brief, files, repositories, List and budget for the work asked for there.
- **Work starts** from a text, a tracker task, a report with a marked-up screenshot, an editor or a chat app.
- **A Work Item's page** says where it stands and what a person can do: answer, correct, send back, try again, take over or cancel.
- **People's own agent sessions**, such as Claude Code, stand beside the work of the Teams and can carry it on.
- **Editors and assistants**: a [VS Code extension](extensions/vscode/README.md), the Agent Host Protocol for VS Code's Agents window, and an MCP server.

The [feature list](docs/features.md) has everything with its evidence.

## Run it for real

[Self-host Unfold](../../docs/get-started/self-host.md) sets up Unfold with Ploeg. [Live operation](docs/operations/live.md) is the reference for the configuration and the daily work. Models are reached through your own LiteLLM gateway, with API credentials. SQLite requires **one application replica**. Read the [validation matrix](docs/validation.md) for what was actually exercised.

[Task connections](docs/operations/task-connections.md) covers every tracker and forge. An administrator connects GitHub, GitLab and ClickUp from **Settings › Connections**; the others stand in the configuration, with the examples in [config/task-sources.example.json](config/task-sources.example.json).

## Use it from VS Code

Install the VSIX of the chosen release with **Extensions → … → Install from VSIX** and connect it to your Unfold or the demo. To build it from source:

```sh
npm ci --prefix extensions/vscode
npm run extension:package
```

![The extension in VS Code 1.151, photographed by the integration suite against the deterministic demo: Now in the sidebar and a Work Item whose pull request waits for review, with no model calls or spend](docs/images/vscode-session.png)

## Develop and review

```sh
npm ci
npm run typecheck
npm test
npm run check
npm run design:check
helm lint ops/helm/unfold
helm template unfold ops/helm/unfold
```

`npm run check` verifies erasable source syntax, relative source imports, JSON and basic committed-secret hygiene without executing application entrypoints. It is not a security audit. The pull request gate makes the checks fatal ([CI](../../docs/operations/ci.md)).

The server runs TypeScript on Node without a build and has six npm runtime dependencies ([architecture](docs/architecture.md)). Read the [decisions](docs/adrs/README.md) and the [HTTP contract](docs/contracts/api.md) before changing behavior. Images, chart and extension ship from one release train; see [releases](docs/operations/release.md). The [documentation index](docs/index.md) has the rest, and the [design chapters](docs/PRODUCT-DESIGN.md) keep the September 2026 proposals.

Trunk: `development`. License: [Apache-2.0](LICENSE).

## Name and mark

The application carries Unfold's brand: the Vouwvlieger mark and the Unfold wordmark ([brand reference](../../docs/brand/README.md)). The root generator (`mise run brand`) writes the mark the application draws, `public/core/brand.js` and `public/favicon.svg`. `npm run icons:build` rasterises the favicons, app icons, link preview and editor icon from it, and `npm run icons:check` confirms the committed text sources still match.

The name and mark are trademarks under [the Unfold usage policy](../../docs/brand/TRADEMARK.md) ([system ADR-0014](../../docs/adr/adr-0014-the-unfold-name-and-mark-are-trademarks-not-cc-licensed-artwork.md)).
