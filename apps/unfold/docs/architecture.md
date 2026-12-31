# Architecture

Unfold is where people define, follow and review the work of agents. A person starts work from a project, a tracker task or their own editor; [Ploeg](https://github.com/ploeg-hq/ploeg) authorizes, budgets and runs it, whether or not a browser is open. People return to one view of progress, changes, checks, blockers and decisions.

The useful outcome is a reviewable change with evidence. More simultaneous agents alone is not the success criterion.

## Boundaries

| System | Authority |
| --- | --- |
| Tracker | Work content, priority and assignment |
| Ploeg | Dispatch, Work Items, Shifts and Runs, commands, budgets and inference authorization, the workspaces the agents work in, and publishing what they made |
| Unfold | Projects, starting and following work, answers and decisions of people, notifications, and the sessions people run themselves |
| Agent harness | Native reasoning and tool loop, and its opaque conversation state |
| LiteLLM | Model routing, scoped virtual credentials and spend records |

```mermaid
flowchart TD
  Human[Browser, editor or chat app] --> Unfold[Unfold]
  Unfold --> State[Projects, people and their decisions]
  Unfold -->|starts, steers and reads| Ploeg[Ploeg]
  Tracker[Tracker assignment] --> Ploeg
  Ploeg --> Worker[Worker: workspace and harness]
  Ploeg --> Broker[Budgets and keys]
  Worker --> Gateway[LiteLLM routing to model providers]
  Broker --> Gateway
  Worker --> Forge[Branch and pull request]
  Unfold --> Forge
```

Unfold runs no agent on a task itself. It once did, in workspaces it built on the cluster, on a Docker host or beside the server; that engine is gone ([ADR 0118](adrs/0118-the-session-engine-leaves-unfold.md), which finishes [system ADR-0002](../../../docs/adr/adr-0002-ploeg-is-the-only-engine.md)). What Unfold asks a model itself is small and bounded: a chat, Refine, an estimate and the model that reads along with a Run. Each has a budget of its own and none can write to a repository.

Unfold reads and commands Ploeg over the operator API only ([`src/ploeg.ts`](../src/ploeg.ts)), as the person who asks, and never its database. [Managed execution](../../../docs/workflows/managed-execution.md) covers setup and recovery. [`src/ploegs.ts`](../src/ploegs.ts) keeps the connections to none, one or several Ploegs, and [`src/ploeg-fleet.ts`](../src/ploeg-fleet.ts) asks them as if they were one ([system ADR-0074](../../../docs/adr/adr-0074-unfold-and-ploeg-release-on-their-own-and-one-unfold-connects-to-any-number-of-ploegs.md)). A live server that is connected to none starts, and starts no work.

## Implementation map

The server is one Node process. These are the modules to start from; the others sit beside them under the name of what they do.

| Area | Start at | What it holds |
| --- | --- | --- |
| Startup | [`src/main.ts`](../src/main.ts), [`src/config.ts`](../src/config.ts), [`src/config-schema.ts`](../src/config-schema.ts) | Wires the store, the clients, the agent host and the HTTP server; reads and checks the configuration, and accepts the settings that no longer do anything |
| HTTP | [`src/http.ts`](../src/http.ts), [`src/static.ts`](../src/static.ts), [`src/kept-reads.ts`](../src/kept-reads.ts), [`src/kept-answer.ts`](../src/kept-answer.ts) | The router with its mutation guard and redaction; static files with an ETag and compression; reads that overlapping requests share |
| People | [`src/auth.ts`](../src/auth.ts), [`src/oidc.ts`](../src/oidc.ts), [`src/identity/`](../src/identity), [`src/tenancy.ts`](../src/tenancy.ts) | Sign-in, single sign-on, SCIM, and who belongs to which tenant |
| Linked accounts | [`src/links.ts`](../src/links.ts), [`src/link-providers/`](../src/link-providers/registry.ts) | Each person's forge and tracker accounts, stored encrypted, with one adapter per provider |
| Storage | [`src/store.ts`](../src/store.ts), [`src/backup/`](../src/backup), [`src/tenant-export.ts`](../src/tenant-export.ts) | SQLite with encrypted secrets, backups and the export of everything a tenant holds |
| Ploeg | [`src/ploeg.ts`](../src/ploeg.ts), [`src/ploeg-port.ts`](../src/ploeg-port.ts), [`src/ploeg-compatibility.ts`](../src/ploeg-compatibility.ts), [`src/ploeg-demo.ts`](../src/ploeg-demo.ts) | The validated client, what Unfold needs of it, the check that a Ploeg serves the contract, and the illustrative records of the demo |
| Projects and tasks | [`src/project-setup.ts`](../src/project-setup.ts), [`src/tasks.ts`](../src/tasks.ts), [`src/task-providers/`](../src/task-providers/registry.ts), [`src/task-handoff.ts`](../src/task-handoff.ts) | Projects, their repositories and Lists; one adapter per tracker; handing a task to a Team by assignment |
| Starting work | [`src/start-work.ts`](../src/start-work.ts), [`src/start-check.ts`](../src/start-check.ts), [`src/start-permissions.ts`](../src/start-permissions.ts) | Turning a text, a task or a report into a Work Item, the checks before it, and who may |
| Following and deciding | [`src/insight.ts`](../src/insight.ts), [`src/action-records.ts`](../src/action-records.ts), [`src/run-logs.ts`](../src/run-logs.ts), [`src/tripwire/`](../src/tripwire), [`src/cards/`](../src/cards) | Counts, who did what, a Run's log and course, and the facts of a delivery |
| Sessions of people | [`src/linked-sessions.ts`](../src/linked-sessions.ts), [`src/own-work.ts`](../src/own-work.ts), [`src/take-over.ts`](../src/take-over.ts) | What people do in Claude Code, Codex or another app of their own, beside the work of the agents |
| Editors and assistants | [`src/ahp/`](../src/ahp/host.ts), [`src/mcp.ts`](../src/mcp.ts), [`src/ask/`](../src/ask) | The Agent Host Protocol server for VS Code's Agents window, the MCP server, and chats with a model |
| Refine | [`src/refinement/`](../src/refinement) | From a prototype and what was said about it to stories |
| Notifying | [`src/notify/`](../src/notify), [`src/outbound/`](../src/outbound), [`src/mail.ts`](../src/mail.ts) | Slack, mail, push and webhooks |
| Status | [`src/status.ts`](../src/status.ts), [`src/residency.ts`](../src/residency.ts), [`src/preflight.ts`](../src/preflight.ts) | Whether agents can work now, where data goes, and the checks before an installation starts |

Outside `src/`:

| Path | Role |
| --- | --- |
| [`public/`](../public/) | Browser workbench: native modules, no build step. [Browser UI](browser-ui.md) is its contract: routes, view descriptors, core modules, CSS layers, tokens and accessibility rules |
| [`public/index.html`](../public/index.html) | The page: dialogs, toast and live region, and two classic scripts that run before the first paint: [`core/theme.js`](../public/core/theme.js) applies the stored theme, [`core/ask-early.js`](../public/core/ask-early.js) asks for the first answers |
| [`public/app.js`](../public/app.js) | Browser entry: boots, redirects old hashes, routes each hash to a view, moves focus to the page heading and dispatches delegated events to the handlers views register |
| [`public/shell.js`](../public/shell.js) | Grouped sidebar with counts, top bar with breadcrumbs, search, status strip and account menu, page heading, and on phones a navigation drawer and bottom bar, around every signed-in view |
| [`public/core/`](../public/core/) | Shared browser state, API client, DOM helpers and the view descriptor contract in [`registry.js`](../public/core/registry.js); hash routes and redirects ([`route.js`](../public/core/route.js)); one formatter for money, dates and durations ([`format.js`](../public/core/format.js)); the state vocabulary ([`states.js`](../public/core/states.js)) and why a Work Item needs a person ([`reasons.js`](../public/core/reasons.js)); per-browser preferences ([`prefs.js`](../public/core/prefs.js)); the live-update scheduler ([`live.js`](../public/core/live.js)), keyboard shortcuts ([`keys.js`](../public/core/keys.js)) and navigation counts ([`counts.js`](../public/core/counts.js)); icons ([`icons.js`](../public/core/icons.js)), the brand lockup ([`brand.js`](../public/core/brand.js)) and the escape-first Markdown renderer ([`markdown.js`](../public/core/markdown.js)); the favicon dot and opt-in desktop notifications ([`favicon.js`](../public/core/favicon.js), [`attention.js`](../public/core/attention.js)) |
| [`public/components/`](../public/components/) | The shared components every screen is built from, one module and one stylesheet each, with their stories; [Design system](design-system.md) says why they look as they do and which to use |
| [`public/views/`](../public/views/) | One module per screen area, each exporting a view descriptor, including the command palette ([`palette.js`](../public/views/palette.js)); [`index.js`](../public/views/index.js) lists them, [`start.js`](../public/views/start.js) those the first page needs |
| [`public/screens/`](../public/screens/work/detail.js) | Markup modules, a directory per screen. They are DOM-free because Node tests import them |
| [`public/styles.css`](../public/styles.css), [`public/styles/`](../public/styles/) | The cascade-layer order, the Archivo `@font-face` rules and one stylesheet per layer: tokens, base, components, shell and one per view |
| [`extensions/vscode/`](../extensions/vscode/) | VS Code extension: Now, tasks, the Work Item panel, Ploeg work, linked accounts and agent-host setup |
| [`scripts/`](../scripts/) | Checks, smoke and browser checks, and the `qualify-*` scripts Ploeg's opt-in qualification runs |
| [`ops/`](../ops/) | Helm chart, local Compose, the Grafana board, sandbox runtimes for a cluster and the image's vulnerability statements |

Node 26 runs erasable TypeScript directly. The server has seven npm runtime dependencies, including `pg` for [replicated storage](adrs/0121-postgresql-for-replicated-unfold.md), `ws` for the agent host's WebSocket server ([ADR 0036](adrs/0036-the-agent-host-speaks-websocket-through-ws.md)), `yaml`, `unpdf` to read a PDF, `hyparquet-writer` for the cost export, and `nspell` with `dictionary-nl` to check Dutch words in Refine. Browser JavaScript has none and uses native modules. A checkout serves them without a build, so the demo path needs `npm ci` and nothing else ([ADR 0002](adrs/0002-native-node-and-single-writer-storage.md)). The release image serves them bundled and compressed by Vite, a development dependency that stays out of the image ([ADR 0113](adrs/0113-the-release-carries-the-browser-app-as-a-few-built-files.md)).

## Trust and spending

Configuration and the projects people make supply the repositories, Lists and Teams a request may name. Addresses and arguments are administrator configuration, never input from a prompt.

Unfold holds its login secrets, its credential for Ploeg, the linked accounts and, when a gateway is configured, keys for its own bounded model calls. It has no rights on the cluster beyond its own pod, no Docker socket and no key an agent works with: those are Ploeg's. A worker gets the credentials of its own Run from Ploeg and never talks to Unfold ([how agent code is contained](../../../docs/concepts/how-agent-code-is-contained.md)).

A spending limit on a Work Item is set and enforced by Ploeg. Unfold shows what Ploeg recorded and says so when an amount is not known. Gateway budgets, time to live and revocation reduce exposure; they are not proof of an exact ceiling for requests that are already on their way.

## Operating envelope

The default SQLite installation is a **single writer, single application replica** store. For isolated tests of a separate PostgreSQL deployment see [replicated installation](operations/high-availability.md). Durable storage does not provide distributed leases, high availability or cross-replica scheduling. Keep one server and one persistent volume. Agents scale in Ploeg; do not scale the server Deployment for them.

The demo answers from illustrative records and makes no model calls. [Validation evidence](validation.md) is the source for what was actually exercised; [live operation](operations/live.md) describes deployment requirements. A rendered Helm chart or a test against a stand-in is not a live-cluster qualification.

## Decisions and next thresholds

The [ADRs](adrs/README.md) record chosen constraints and concrete reasons to revisit them. Before broad team rollout, validate one real repository end to end: sign-in, one scoped paid Work Item, an answer from a person, disconnect and reconnect, the pull request, its cost and the retained evidence. Measure time to first reviewed result and human intervention time. Do not use agent count as a proxy for developer freedom.
