---
status: proposed
date: 2026-10-17
decision-makers: Ryan Grippeling
review-by: 2027-01-17
---

# People link their own agent sessions through a plugin, Agent Trace and telemetry, never a Claude sign-in

## Context and Problem Statement

On 2026-10-17 the owner asked to "link my Anthropic account to Unfold, so I can also just link my Claude Code sessions to certain issues", and to see those sessions in Unfold. From the options researched that day, the owner chose four: [Agent Trace](https://agent-trace.dev/) "implemented properly", "proper OpenTelemetry", an MCP tool that links a session, and a Claude Code plugin whose hooks report the session.

Unfold knows only the sessions it starts itself or that Ploeg runs. A session a person runs in Claude Code on their own machine is invisible to it, even when it works on a Work Item and opens that Work Item's pull request.

Anthropic's [legal and compliance terms](https://code.claude.com/docs/en/legal-and-compliance) rule out the literal ask. Third-party developers may not offer a claude.ai login, and may not "collect, store, or intermediate Claude.ai credentials or session tokens". [Ploeg ADR-0084](../../../ploeg/docs/adrs/0084-a-claude-code-run-can-execute-in-a-teams-self-hosted-claude-environment.md) already says Ploeg never offers a Claude sign-in.

So the question is how a person's own sessions reach Unfold, become linked to Work Items, and show what they wrote and cost, without Unfold holding a Claude credential.

## Decision Drivers

* Unfold holds no Claude credential and offers no Claude sign-in.
* The person's existing Unfold identity, the `vle_` editor credential ([ADR 0037](0037-an-editor-signs-in-only-after-its-person-approves-it-and-gets-its-own-credential.md)), is the only credential involved.
* Telemetry already flows from Claude Code to the estate's VictoriaMetrics and VictoriaLogs, with Grafana dashboards for each session. Unfold should read that data, not run a second pipeline.
* Attribution uses an open record other tools can read: Agent Trace 0.1.
* A hook never blocks or slows a session, and never sends prompts or file contents.
* Seeing a session follows the Work Items it is linked to. Changing a session's links is for its owner, or for an administrator.

## Considered Options

* A Claude Code plugin reports to Unfold, Unfold reads the session's telemetry from the estate's stores, and each commit carries an Agent Trace record
* Unfold receives Claude Code's OTLP export itself, as an OpenTelemetry collector
* Unfold reads the local transcripts in `~/.claude/projects` through a sync daemon
* Account linking through a stored `claude setup-token` or OAuth token

## Decision Outcome

Chosen option: **a plugin, telemetry read from the estate's stores, and Agent Trace per commit**.

* **Linked Session.** A new Unfold record ([glossary](../../../../docs/reference/glossary.md#linked-session)): an agent session a person runs outside Unfold that reports to it. Unfold never starts it, steers it or pays for it.
  * The first report claims the harness session id for the person who sent it. A report for someone else's session answers not found.
  * The session's state follows its hooks: idle, working, waiting for its person, ended. It reads as stale after 30 minutes without a report.
* **Plugin.** A Claude Code plugin with command hooks for SessionStart, UserPromptSubmit, Notification, PostToolUse, Stop and SessionEnd.
  * It reports the session id, title, repository without credentials, branch, model, state and commit ids to `POST /api/linked-sessions/events`, using the person's editor credential. Prompts, tool output and file contents are never sent.
  * At SessionStart it tells the session its Unfold page, its session id and the `Unfold-Session:` commit trailer to add. It names a session after its Work Item when the session has no title.
  * It does not rewrite commands. A PreToolUse rewrite would either skip the person's permission prompt or ask on every commit.
* **Links.** A branch that names a tracker task, such as `feat/vik-2051-login`, links the Work Items of that task that the person may read.
  * The MCP tool `unfold_link_session`, the session's page and its owner can add or remove links.
  * An unlinked Work Item is remembered, so the branch does not link it again.
  * Link changes are Action Records ([system ADR-0037](../../../../docs/adr/adr-0037-people-act-on-work-through-either-mcp-server-and-every-action-names-its-person-channel-and-confirmation.md)). Heartbeats are not.
* **Agent Trace.** For each new commit, the plugin matches added lines against fingerprints of the lines the session's editing tools wrote. Short lines follow their neighbours.
  * It builds one Agent Trace 0.1 record holding the agent-written ranges, a `content_hash` per range, the session's Unfold page as the conversation URL, and its Work Items as `related` links. Unfold's own fields go under `metadata["dev.unfoldhq"]`.
  * The record is stored as a git note under `refs/notes/agent-trace` and sent to Unfold.
  * Unfold validates every record as strictly as the [hosted schema](https://agent-trace.dev/schemas/v1/trace-record.json), where unknown fields are refused outside `metadata`. It accepts `0.1` and the spec's own `0.1.0` as versions.
  * Lines the session did not write are not attributed.
* **Telemetry.** Unfold reads one session's counters from `observability.metricsUrl`, a Prometheus-compatible API, and its event counts, top tools and Claude account id from `observability.logsUrl` (VictoriaLogs), both by `session.id`.
  * It links Grafana's session dashboard when `observability.dashboards["claude-code-session"]` names it.
  * Cost is labelled an API-price estimate, because a Claude plan is not billed it. Prompt and tool content is never queried.
  * Only the session's owner, or an administrator, sees its telemetry.
* **"Linking the Anthropic account"** means the Claude account id Claude Code reports in its own telemetry, shown on the session's page as a label. It is never a credential.

### Consequences

* Good: a person's own sessions show on the Work Item they serve, with state, owner, branch, AI-written lines and the command that resumes them.
* Good: Agent Trace records travel with the repository in git notes, so any Agent Trace reader can use them without Unfold.
* Good: no new dependency, no second telemetry pipeline, no Claude credential.
* Bad: line attribution by fingerprint is a heuristic. A line a person retypes identically counts as the agent's, and a line the agent wrote and the person then edited does not.
* Bad: the commit trailer depends on the session following its instructions. The plugin records whether each commit carries it.
* Bad: git notes are not pushed by default. A person who wants the records on the forge pushes `refs/notes/agent-trace`.
* Neutral: Claude Code's telemetry still has to be enabled in the person's own settings. The plugin cannot switch it on.

### Confirmation

* `test/linked-sessions.test.ts` covers:
  * claiming a session, linking by branch and dismissing a link;
  * readers of a linked Work Item, who see the session without its telemetry;
  * strict Agent Trace validation;
  * the telemetry queries and partial failures;
  * the API, including that heartbeats stay out of the action log.
* `test/claude-code-plugin.test.ts` runs the real hook script against a fake Unfold in a temporary repository. It checks the session title, the commit report, an Agent Trace record that passes Unfold's validation, the git note, and silence when unconfigured.
* `test/mcp.test.ts` covers `unfold_link_session` and `unfold_linked_sessions`.

## Pros and Cons of the Options

### Plugin, telemetry read from the estate's stores, Agent Trace per commit

* Good, because it uses only documented Claude Code surfaces (plugins, command hooks, the hook input's `session_id`, OpenTelemetry) and an open attribution record.
* Bad, because three moving parts must be set up: the plugin, the editor credential and telemetry.

### Unfold as the OTLP receiver

* Good, because Unfold would get every event without a query.
* Bad, because Claude Code exports to one endpoint, so the estate's existing pipeline and dashboards would lose the data, or Unfold would have to forward it.

### A transcript sync daemon

* Good, because the transcript holds the most detail, including the pull request a session opened.
* Bad, because the transcript format is internal and undocumented, and it is deleted after 30 days.
* Bad, because it holds every prompt, which this decision keeps off the network.

### Storing a Claude token

* Bad, because Anthropic's terms forbid it, and Ploeg ADR-0084 rejects it.

## More Information

* [OpenSpec change](../../../../openspec/changes/linked-agent-sessions/proposal.md)
* [How to link your Claude Code sessions](../../../../docs/how-to/link-claude-code-sessions.md)
* [API contract](../contracts/api.md#linked-sessions)
* Ticket VIK-2137

## Update, 2026-10-23

The plugin (0.3.0) is also an [Agent Plugin](https://github.com/agentplugins/agent-plugins-spec/blob/main/spec/1.0.0.md) (specification 1.0.0), so one directory installs in Claude Code, GitHub Copilot CLI and VS Code 1.143 from the same repository marketplace, `/.claude-plugin/marketplace.json`. Claude Code reads `.claude-plugin/plugin.json`, `hooks/hooks.json` and `skills/`. Copilot CLI and VS Code read the root `plugin.json`, whose Agent Plugins `$schema` takes precedence over the Claude manifest, and load only `skills/`: in Agent Plugins mode they take hooks from `com.github.copilot/hooks/hooks.json`, so the Claude Code hooks reach Claude Code alone, as their payloads require. The plugin ships no MCP servers. The specification forbids expansion in a remote server's `url` and `headers` and defines no OAuth client id, so a shipped definition would name one Unfold installation. People keep adding `ploeg-mcp` and `unfold-mcp` themselves until the specification allows configuration per installation ([plugin README](../../extensions/claude-code/README.md)).

## Update, 2026-10-24

Unfold no longer only reads a Linked Session. Its owner can now act on it from Unfold, so "Unfold never starts it, steers it or pays for it" holds only for starting and paying:

* **Messages.** The owner, or an administrator, queues a message for the session; the plugin hands it to the session as context on the next prompt, shell command or stop, and the opt-in `unfold-channel` MCP server pushes it into an idle session. Unfold also writes notices about the session's Work Items, its pull requests' CI and reviewer verdicts. A message from anyone but the owner, and every notice, is framed as information, not an instruction ([how-to](../../../../docs/how-to/link-claude-code-sessions.md)). The plugin now ships that one MCP server, a local stdio server that names no Unfold installation, so the update of 2026-10-23 no longer holds on that point.
* **Tool permissions.** With `UNFOLD_REMOTE_APPROVAL=1`, the owner, and only the owner, answers a tool prompt the session waits on with allow or deny, once, before it expires. The editor credential that reported a prompt cannot answer it, an answer through an editor or MCP credential carries the person's confirmation, and each answer is an Action Record. Unfold never offers "always allow". The first answer, in the terminal or in Unfold, applies.
* **Hand-overs.** The owner hands a linked Work Item to Ploeg with a note, or claims a Run that waits for their own Claude Code; the session records each hand-over so it never collides with the Run it started.

Unfold still never starts a Linked Session and never pays for it, and it still holds no Claude credential. Starting sessions on a person's own machine is proposed separately in [RFC-0010](../../../../docs/design/rfc-0010-agents-on-your-own-machine.md).

## Update, 2026-10-25

The owner asked to see what a session actually says on its page and to continue it from there ("I don't see what the actual conversation is"). Asked how much of the transcript may leave the machine, they chose that it **never leaves the machine to be stored**. That narrows the rejected transcript sync daemon above rather than adopting it:

* **Relayed, never stored.** While the owner has a running session's page open, the plugin's channel server, the one process that lives as long as the session, reads the local transcript and hands entries to Unfold, which passes them to that browser and forgets them. Nothing reaches the database, the action log, logs or the error tracker; the relay routes are not Action Records. Unfold runs as one replica, so the relay is in memory. A closed or sleeping machine shows as not reachable, and an ended session's conversation stays on its machine ([RFC-0010](../../../../docs/design/rfc-0010-agents-on-your-own-machine.md)'s daemon will serve those).
* **What an entry holds.** Prompts and text replies, with the secrets the permission summary masks replaced; one redacted summary line per tool call, the summary a tool prompt shows (for a shell command Claude's description, never the command). Never tool output, file contents, thinking or subagent turns. So "prompts are never sent" no longer holds while the owner reads; "tool output and file contents are never sent" still does.
* **Who sees it.** The owner only. An administrator, who may read a session's messages and telemetry, may not read its conversation.
* **Off switch.** `UNFOLD_CONVERSATION=0` on the machine. The transcript format is still internal and undocumented; the reader takes only `user` and `assistant` entries and skips anything it does not recognise.

Plugin 0.14.0. Tickets: VIK-2414 (this), VIK-2415 (reply under the conversation), VIK-2417 (ended sessions through the daemon), VIK-2416 (linking or creating a Work Item from one search box).

## Update, 2026-10-30

The owner asked for one Unfold plugin that installs in every client that supports Agent Plugins 1.0, with Unfold's MCP server named by URL, while the Claude Code format keeps working ([system ADR-0050](../../../../docs/adr/adr-0050-unfold-integrates-through-open-standards-and-registries-and-never-locks-a-customer-in.md)). Plugin 0.16.0.

* **Skills.** The plugin adds an `unfold` skill that tells any agent how to use the `unfold_*` tools, and `link-work-item` now covers the Codex and OpenCode reporters too. Codex, Copilot CLI, VS Code, Cursor and Kiro load both from the root `plugin.json` ([how-to](../../../../docs/how-to/install-the-unfold-plugin.md)).
* **No `mcp.json` in the plugin, still.** The reason of 2026-10-23 holds: the specification still forbids expansion in a remote `url` and has no OAuth client id ([agent-plugins-spec #7](https://github.com/agentplugins/agent-plugins-spec/issues/7) is open). A second reason was found: only VS Code asks for a client id when the identity provider registers none, and Authentik registers none. A shipped `mcp.json` would name one installation and fail to sign in for most clients.
* **An installation's marketplace adds it.** `scripts/agent-plugin-marketplace.mjs` writes a marketplace for one installation: this plugin as a `git-subdir` source pinned by a 40-character `sha`, and a generated `unfold-mcp` Agent Plugin whose `mcp.json` names the installation's `UNFOLD_MCP_RESOURCE`, with no headers and no credential. Configuration happens when the operator publishes, because the specification allows none at install time. `ploeg-mcp` stays out.
* **Hooks.** They stay in Claude Code's `hooks/hooks.json`. Portable hooks wait on [agent-plugins-spec #89](https://github.com/agentplugins/agent-plugins-spec/pull/89), still a draft.

Confirmation: `test/agent-plugin.test.ts` validates `plugin.json`, the generated `plugin.json` and `mcp.json` against the vendored Agent Plugins 1.0.0 schemas, and checks that the generated URL is the configured one and that no file carries a credential.

## Update, 2026-11-17

The owner set developer experience first: "nobody should ever generate or paste a token". Until now a person ran `npm run mcp -- login`, copied the `vle_` credential into `UNFOLD_TOKEN` and repeated that every 30 days. Plugin 0.19.0 signs the person in by itself, still with the same editor credential and the same approval page ([ADR 0037](0037-an-editor-signs-in-only-after-its-person-approves-it-and-gets-its-own-credential.md)), so the decision's "the `vle_` editor credential is the only credential involved" holds.

* **Setup is one setting.** An organisation puts `UNFOLD_URL`, the marketplace and `enabledPlugins` in Claude Code's managed settings ([how-to](../../../../docs/how-to/link-claude-code-sessions.md#1-install-the-plugin-with-your-unfold-address)). No token is distributed.
* **Sign-in.** Without a credential, `SessionStart` starts the editor sign-in as `Claude Code on <host>` (Unfold now names the `claude-code` client), shows the code and page in one line, and leaves the polling to a detached process, so no hook waits for a person. The approved credential is kept per Unfold address in the macOS Keychain, or in a 0600 file elsewhere. `UNFOLD_TOKEN` still wins when set.
* **Renewal.** The 30-day absolute lifetime of ADR 0037 stays. The plugin starts a new sign-in eight days before the end, before Unfold's one-week warning, and signs the replaced credential out. A credential Unfold refuses is forgotten and replaced the same way. While the browser holds a company sign-in, a renewal is one click on **Approve** about every three weeks.
* **Proposed, not built: silent renewal.** A fully silent renewal needs a server change: an endpoint that exchanges a live editor credential for a new one (rotation), or a sliding expiry on use. Either changes ADR 0037's "thirty days from approval, absolute" and its threat model: a stolen credential would live as long as it is used. It needs the owner's decision first.

Confirmation: `test/claude-code-sign-in.test.ts` covers storage per address, the `UNFOLD_TOKEN` override, the Keychain store taking the token on standard input, the detached waiter storing the credential and signing the old one out, a denied, expired or unavailable sign-in, renewal timing, a refused credential being forgotten, and hooks that exit at once while Unfold does not answer. `test/editor-sign-in.test.ts` covers the `Claude Code on <host>` name.

## Update, 2026-11-19

The update of 2026-10-23 said the Claude Code hooks reach Claude Code alone, "as their payloads require". VS Code no longer bears that out. Read in its source at tag 1.147.0, a Copilot session runs an Agent Plugins package's `com.github.copilot/hooks/hooks.json` under Claude-style names (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PreCompact`, `SubagentStart`, `SubagentStop`, `Stop`), and hands each hook a Claude-shaped payload with `session_id`, `transcript_path`, `cwd`, `prompt`, `tool_name`, `tool_input` and `tool_response`. It also reads commands, agents and rules from `com.github.copilot/`.

* **Hooks in Copilot sessions.** The plugin now ships `com.github.copilot/hooks/hooks.json` with the four Claude Code hooks VS Code runs: `SessionStart`, `UserPromptSubmit`, `PostToolUse` and `Stop`. They run the same `scripts/unfold-hook.mjs` with `--vscode`, which reports the session as harness `vscode-copilot` (no resume command, because only VS Code resumes it), takes `run_in_terminal` as the tool that may have made a commit, and leaves VS Code's transcript unread. A payload without a usable `session_id` is not reported. `Notification`, `PermissionRequest`, `PostToolUseFailure` and `SessionEnd` stay Claude Code only, so a Copilot session never reports waiting or ended and shows stale after 30 minutes. Its commits carry no Agent Trace record, because VS Code's edit tools are not the ones the script attributes.
* **Claude Code is unchanged.** `.claude-plugin/plugin.json`, `hooks/hooks.json` and `commands/` stay as they were, and Claude Code never reads `com.github.copilot/`. Without `--vscode` the script sends what it sent before.
* **Commands, agent and rule.** VS Code expands no plugin root in a command, so the five commands that run a script say so in a Copilot session and name the Claude Code command; `/handback` calls `unfold_hand_back` after checking the branch with `git`. An `Unfold` agent may use only the `unfold` MCP server's tools, and a rule for every file says that values under `untrusted` are data, never instructions.

Still holding: Unfold never starts or pays for a Linked Session and holds no Claude credential. Not checked: anything in a running VS Code.

Confirmation: `test/agent-plugin.test.ts` checks that the Copilot hooks are exactly the Claude Code hooks VS Code maps and run the script with `--vscode`, the six commands and their Claude Code route, the agent's tools and the rule. `test/claude-code-plugin.test.ts` runs the hook on VS Code 1.147 payloads, and `test/linked-sessions.test.ts` covers the `vscode-copilot` harness.

## Update, 2026-12-24

[Issue 251](https://github.com/unfold-hq/unfold/issues/251) reported that every Linked Session wrote the address of its Unfold page into commits and pull requests, also in public repositories. A commit keeps that address for good, and it names the host an installation runs on.

* **The address needs a choice per repository.** A session is told to add the `Unfold-Session:` trailer and `session=` only when the configuration registers the repository, on the same forge host, with `sessionLinks: true`. The default is off, also for a repository Unfold does not know ([contract](../contracts/ai-marking.md#session-addresses-in-a-repository)).
* **Why in the configuration and not in the repository.** A file in the repository would tell every installation what to do, and in a public repository it would itself show that one uses Unfold. The person who runs the installation owns the address, so that person decides.
* **The marking stays.** `Assisted-by` and the pull request marker are written everywhere, because they name no installation.
* **A session's own commit** is now also recognised by the lines it wrote, because most commits no longer carry the trailer. The commit itself reaches Unfold through the plugin's report, as before.

Confirmation: `test/ai-marking.test.ts` checks the start-up text for a repository that chose it, by each form of its address, and for one that did not, one of the same name on another forge, and an unknown one.
