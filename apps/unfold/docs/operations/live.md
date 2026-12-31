# Live operation

Live mode runs paid or otherwise metered agent work. The intended first deployment is a private workbench on a remote server, then one configured Kubernetes environment. A browser on a laptop controls that deployment; the agents run on the workers of the connected Ploeg.

Read [validation](../validation.md) for the actual qualification level. The local fixture demonstration does not validate these external integrations.

## First managed Work Item

Ploeg authorizes, budgets and runs every agent ([ADR-0002](../../../../docs/adr/adr-0002-ploeg-is-the-only-engine.md)); Unfold runs none itself ([ADR 0118](../adrs/0118-the-session-engine-leaves-unfold.md)). A live Unfold that is connected to no Ploeg starts, says so on its screens and starts no work until an administrator [connects one](../../../../docs/how-to/connect-one-or-more-ploegs.md). Demo mode needs none. Set up Ploeg first with [the managed-execution guide](../../../../docs/workflows/managed-execution.md): an operator consumer with team scope, and a managed inference policy for the team.

Prepare Node 26. Register a repository Ploeg can work on, or leave `repositories` empty: the first administrator who signs in then lands on the [onboarding checklist](task-connections.md#diagnose-a-connection), where they connect one. For the first qualification use a disposable test repository.

Prepare a LiteLLM gateway with a working model alias such as `coding`. The gateway must support the model's required tool calls. Ploeg holds the gateway's management credential and mints each Run's capped key; Unfold needs only the gateway's URL, for the liveness check on Status. Confirm model access and spend tracking in the gateway before supervising paid work.

Copy the supplied non-secret configuration and set the repository URL and branch, the gateway URL, Ploeg's URL and Team, and the Unfold user IDs that may use that Team:

```sh
cp config/live.example.json config/live.local.json
```

`ploeg.tokenEnv` names the environment variable that holds Unfold's Ploeg consumer token:

```json
"ploeg": { "url": "https://ploeg.internal.example", "tokenEnv": "PLOEG_OPERATOR_UNFOLD_TOKEN", "teams": ["delivery"] }
```

Supply credentials through the deployment's secret mechanism or a short-lived shell environment populated from the vault. Keep secret values out of configuration files. The application supports loading `.env`, but keep the originals in your secret store and give the process only what it needs.

The [configuration reference](configuration.md) lists every configuration key and environment variable with its type and default. The table below covers the ones a live deployment sets.

| Setting | Purpose |
| --- | --- |
| `UNFOLD_CONFIG` or `--config` | Configuration file path |
| `UNFOLD_ADMIN_NAME` | Initial administrator name; defaults to `admin` |
| `UNFOLD_ADMIN_PASSWORD` | Initial administrator password, at least 12 characters; creates the account only if absent and only while [local sign-in](#local-sign-in) is on |
| `UNFOLD_LOCAL_LOGIN` | `true` or `false`; overrides `auth.localLogin`. `false` turns [local sign-in](#local-sign-in) off |
| `UNFOLD_DATA_DIR` | Directory of the database and its key; defaults to `.unfold` |
| `UNFOLD_HOST`, `UNFOLD_PORT` | Bind address and port; default `127.0.0.1:4080` |
| `UNFOLD_BASE_URL` | Public HTTP(S) URL used for origin and secure-cookie behavior |
| `LITELLM_BASE_URL` | The model gateway, normally its URL including `/v1`. The agents get theirs from Ploeg |
| `LITELLM_ADMIN_URL` | Gateway root the Status page checks for liveness; defaults to inference URL with trailing `/v1` removed |
| `LITELLM_MASTER_KEY` | Not used: Ploeg holds the gateway management credential. Leave it unset |
| The variable `ploeg.tokenEnv` names | Unfold's Ploeg operator consumer token, the same one registered in Ploeg's `PLOEG_OPERATOR_CONSUMERS` |
| The variable `knowledge.personTokens.clientSecretEnv` names | The same for the [knowledge source of Refine](refine-a-prototype.md#take-along-what-was-decided-with-the-client); may be the same variable |
| The variable `ploeg.personTokens.clientSecretEnv` names | The secret of the confidential client Unfold exchanges sign-in tokens with ([Proving people to Ploeg](#proving-people-to-ploeg)) |
| `UNFOLD_INSIGHT_EVENTS` | `on` (default) records product events from the browser; `off` stores none, and the browser posts none |
| `UNFOLD_INSIGHT_EXPORT` | Product-event sink: `off` (default), `faro` or `otlp` |
| `UNFOLD_INSIGHT_EXPORT_URL` | Full collector URL the server posts to; required for `faro` and `otlp`. For Faro it ends in `/collect`, for OTLP/HTTP in `/v1/logs` |
| `UNFOLD_INSIGHT_EXPORT_LEVEL` | `aggregate` (default, each finished day's rollup) or `events` (each event with its pseudonymous actor hash) |
| `UNFOLD_ERROR_OTLP_URL` | Optional OTLP/HTTP logs URL of an OpenTelemetry collector (ends in `/v1/logs`). Server errors (HTTP 5xx), unhandled rejections, crashes and failed Asks are sent there as log records. See [Error reports](#error-reports) |
| `UNFOLD_SENTRY_DSN` | Optional Sentry-protocol DSN (`https://<key>@<host>/<project>`) for Sentry, GlitchTip or Bugsink; the same reports as envelopes |
| `UNFOLD_ERROR_ENVIRONMENT` | Environment name on each report, such as `staging`; defaults to the mode |
| `UNFOLD_MCP_RESOURCE`, `UNFOLD_MCP_ISSUER`, `UNFOLD_MCP_TOKEN_AUDIENCE`, `UNFOLD_MCP_CLIENT_IDS` and the other `UNFOLD_MCP_*` | Serve `unfold-mcp` over HTTPS at `UNFOLD_MCP_RESOURCE`, for tokens of `UNFOLD_MCP_ISSUER` whose `aud` is that URL. `UNFOLD_MCP_TOKEN_AUDIENCE=client-id` also accepts the client id in `aud`, which Authentik needs. Off unless `UNFOLD_MCP_RESOURCE` is set. See [Serve Unfold's MCP tools over HTTPS](../../../../docs/how-to/serve-unfold-mcp-over-https.md#2-configure-the-unfold-server) |
| `UNFOLD_PLOEG_MCP_URL` | Optional exact resource URL of the remote `ploeg-mcp`, the same string as its `PLOEG_MCP_RESOURCE`. HTTPS, except on loopback. No default. See [Ploeg's MCP server in VS Code](#ploegs-mcp-server-in-vs-code) |
| `UNFOLD_PLOEG_MCP_CLIENT_ID` | The public OAuth client registered for that server, such as `ploeg-mcp`. Set it together with the URL; one without the other stops Unfold from starting |

The insight export forwards product events the browser and VS Code extension post to `POST /api/insight/events` ([RFC-0001](../../../../docs/design/rfc-0001-product-events-and-confusion-signals.md)). The call is server to server, so the browser never contacts the collector and the CSP stays `'self'`.

- `aggregate` sends each finished UTC day of the `product_event_daily` rollup once, without any actor hash, as events in the domain `unfold.insight.daily`. The hourly job sends a day an hour after it ends, because an event may say it happened up to an hour before it arrived. A day the collector refuses is offered again on the next hour.
- `events` sends each stored batch as it arrives, in the domain `unfold.insight`, with its 16-character base32 actor hash and an `at_ms` attribute (epoch milliseconds, so durations can be computed in LogsQL). The hash cannot be reversed to a user id without the tenant actor key, and the key is replaced every 13 months. A batch the collector refuses is dropped from the export; the stored rows stay.
- Faro event attributes are strings only, so numbers and booleans travel as text. OTLP keeps their types.
- An unreachable collector is logged once an hour and never blocks or slows the event route. One person may post 600 events a minute; past that the route answers `429`.

In Kubernetes, set these through the chart's `insight` values ([chart README](../../ops/helm/unfold/README.md#product-events-and-export)); recording is on and the export is off by default. On one installation the sink is `faro` at `http://alloy-gateway.observability.svc.cluster.local:12347/collect`. The [dashboard](../../ops/grafana/README.md) reads the events back in Grafana.

Then start and sign in:

```sh
mise run live --config config/live.local.json
```

Choose **Start work**, pick the repository and the Team, and describe a small change. The Work Item's page shows what the agents do, what it costs and, at the end, the pull request to review. Answer a question when an agent asks one. At completion verify the final spend and that Ploeg blocked the Runs' keys; an unknown amount is a blocker to investigate, not zero cost.

For another person, run `npm run user:add` against the same `UNFOLD_DATA_DIR`; the server may keep running. The helper asks for a name and role and generates a password shown once unless `UNFOLD_USER_PASSWORD` is supplied through the environment. Keep that output private. This helper provisions local accounts. [Local sign-in](#local-sign-in) says how to change a role or take someone's access away. OIDC sign-in is also implemented; see [signing in with the estate](#signing-in-with-the-estate).

## A second estate as a profile

The named estate examples in this section are recorded setup experience. Resolve current ports, identity-provider mounts, vault policies and model routes from that estate's deployment configuration before using them.

A profile is a config file plus a launcher; nothing in the source knows which estate it serves. One estate runs on port 4080 with its data under `.unfold`, and a second estate's profile runs beside it on 4081 with its data under its own directory below `.unfold`, each pointing at its own LiteLLM, task source, repositories and Ploeg. Both files are ignored by Git (`config/*.local.json`, `*.local.sh`) so no estate detail is committed.

The launcher resolves every secret from the estate's OpenBao at start and exports it for the process. The second estate's OpenBao authenticates on the `authentik/` mount with one role per team, and only the `admin` role reads outside `secret/teams/<team>/*`, so the launcher logs in with `bao login -method=oidc -path=authentik role=admin`. The retired `oidc/` mount answers 403 to a login attempt, which reads like a policy problem and is a wrong path.

## Linking the estate's observability

A profile can point the workbench at the estate's Grafana, so Settings, Runs and Work Items link to where the rest of the evidence lives:

```json
"observability": { "grafanaUrl": "https://grafana.example", "dashboards": { "spend": "litellm", "reliability": "litellm-reliability", "finops": "finops-fleet" }, "tracesDatasource": "victoriatraces", "logsDatasource": "victorialogs", "logsUrl": "http://vlsingle-victorialogs.observability.svc.cluster.local:9428", "metricsUrl": "http://vmsingle-vmsingle.observability.svc.cluster.local:8429" }
```

**Settings › Environment** lists the dashboards. The spend board's per-run rows come from the ledger exporter, which reads the gateway's request log by key alias, so the cost of a Run survives the revocation of its key.

### Pod logs per Run

Set `observability.logsUrl` to the VictoriaLogs base URL, for example `http://vlsingle-victorialogs.observability.svc.cluster.local:9428`, and each Run on a Work Item page gets a **Pod logs** disclosure. When the log shipper names a line's pod under other fields than `namespace`, `pod` and `container`, set `observability.logsFields`, for example `{ "namespace": "k8s_namespace", "pod": "k8s_pod", "container": "k8s_container" }`; with the wrong names no pod is ever found and the disclosure stays empty. Ploeg does not record which pod ran a Run, so the server finds it in two LogsQL queries against `/select/logsql/query`: the pods whose lines carry the Run's `trace=<key alias>` (the worker's run logger writes it on every line) between two minutes before the Run started and two minutes after it finished, then those pods' lines in the same window. A retried Run can show more than one pod; each line is then labelled with its pod. The answer holds the newest 500 lines, each cut at 4,000 characters, with terminal escapes stripped and credentials masked. While the Run is running and the disclosure is open, the page asks for newer lines every five seconds; it stops when the disclosure closes, the tab is hidden or the Run finishes. The route is `GET /api/ploeg/work-items/<id>/runs/<run>/logs` and authorizes like the Work Item itself.

The page reads each line the way Grafana's log panel does, in the browser over the lines it holds. Go `slog` text (logfmt) and JSON lines give a level, a message and their other fields; any other line is its own message, with a level only when a level word such as `WARN` leads it. Above the lines a volume chart counts lines per level over the Run's time, and choosing a bar shows only that slice. Level filters with counts, a search that marks its matches, Wrap and Times switches and a Download of the shown lines sit between the chart and the lines. A line shows the message and up to two short facts, such as the outcome or an exit code. Open it for all its fields and the original text the server returned. The fields shared by all structured lines also open above the list. Searching includes the full text and pod names. A match in a hidden field shows a short extract beside the line. The download keeps the original text of each matching line. The search and filters stay on the page and never reach the log store; for anything older than the newest 500 lines, use **Open in Grafana**.

Without `logsUrl` the disclosure says the logs are not connected and, when `grafanaUrl` and `logsDatasource` are set, links Grafana Explore to the same search. The demo has no agent pods and says so. In Kubernetes the Unfold pod needs NetworkPolicy egress to the VictoriaLogs pod on TCP 9428 (on one installation, pods labelled `app.kubernetes.io/name: vlsingle` and `app.kubernetes.io/instance: victorialogs` in the `observability` namespace); without it every read fails with "The log store could not be reached".

Set `observability.metricsUrl` to a Prometheus-compatible query API, for example `http://vmsingle-vmsingle.observability.svc.cluster.local:8429`, and a [Linked Session](../contracts/api.md#linked-sessions)'s page shows its cost estimate, tokens and active time from Claude Code's OpenTelemetry metrics; with `logsUrl` it also shows prompt and tool counts, the most used tools and the Claude account the session reported. Map `observability.dashboards["claude-code-session"]` to the uid of a Grafana dashboard that takes a `session` variable to link it. Claude Code sends that telemetry only when managed settings or the person's own `~/.claude/settings.json` switch it on, never from a repository's settings ([monitoring](https://code.claude.com/docs/en/monitoring-usage#administrator-configuration)); [Send every Claude Code session in your organisation to Unfold](../../../../docs/how-to/send-every-claude-code-session-to-unfold.md) has the managed settings. The Unfold pod needs egress to VictoriaMetrics on TCP 8429 as it does to VictoriaLogs.

The metrics store may keep Claude Code's metric names in any of the shapes they reach it: converted to Prometheus names (`claude_code_cost_usage_USD_total` with label `session_id`, as Prometheus 3 stores OTLP by default and VictoriaMetrics does with `-opentelemetry.usePrometheusNaming`), scraped from Claude Code's own Prometheus exporter (`claude_code_cost_usage_total`), or kept as received (`claude_code.cost.usage` with label `session.id`, VictoriaMetrics' default). Unfold asks for both namings in one query and takes the converted one when a store holds both, so no recording rule or relabelling is needed. A session the store holds no series for reads as not known yet, never as $0.00.

## Error reports

Unfold reports what needs someone's attention to whichever error tracker it is given, without an SDK and without depending on one vendor. It has two destinations, which can be used separately or together:

- **OpenTelemetry** (`UNFOLD_ERROR_OTLP_URL`, in Helm `errorReports.otlpUrl`): one OTLP/HTTP JSON log record per report, sent to a collector such as Grafana Alloy or the OpenTelemetry Collector. The record follows OpenTelemetry's exception conventions (`exception.type`, `exception.message`, `exception.stacktrace`) and adds Unfold's tags as `unfold.*` attributes, plus `unfold.fingerprint`, `unfold.user_hash`, `unfold.extra` and `unfold.report_id`. The resource is `service.name=unfold` with `service.version`, `deployment.environment` and `host.name`. Any OpenTelemetry backend can store it, alert on it and group it by `unfold.fingerprint`.
- **Sentry protocol** (`UNFOLD_SENTRY_DSN`, in Helm `errorReports.sentry.existingSecret`): one envelope per report to `/api/<project>/envelope/`. Sentry, GlitchTip (MIT-licensed) and Bugsink accept it.

At most 30 reports a minute leave. Each send waits at most three seconds and never delays the request that caused it. Every report is also written to the log as an `error.reported` line, with or without a destination. A destination that is down or refuses a report costs one `error.report_failed` log line naming it.

| Source | Level | Grouped by |
| --- | --- | --- |
| A request that fails with 5xx | error | method and route, with ids replaced by `:id` |
| An unhandled promise rejection | error | the error |
| An uncaught exception, which still stops the process | fatal | the error |
| A failed Ask (see below) | error or warning | `ask`, the failure code and the model |
| A key Ploeg could not block after an Ask | error | `ask`, `finish` and the model |

Before a report leaves, configured secrets, the DSN itself, URL credentials, `sk-` keys and bearer, basic and token values are replaced by `[redacted]`, and the user id is replaced by the first 16 hex digits of its SHA-256. Reports carry the release `unfold@<version>`, the host name and the environment.

**Finding reports in VictoriaLogs.** When the collector forwards OTLP logs to VictoriaLogs on a Loki-protocol path, as Grafana Alloy's `loki.write` does, the record's `event.name` (`unfold.error`) and the resource's `service.name` (`unfold`) land as the stream fields `event_name` and `service_name`, with underscores. The other attributes keep their dots under `attributes.`: `attributes.exception.*` and `attributes.unfold.*`, such as `attributes.exception.message` and `attributes.unfold.fingerprint`. This LogsQL query lists every report:

```logsql
service_name:unfold event_name:"unfold.error"
```

Add `| stats by (attributes.unfold.fingerprint) count()` to group them.

### Why Unfold says Ploeg could not be reached

When an operator request to Ploeg ends without an answer Unfold can read, the person reads `ploeg_unavailable` and Unfold logs one `ploeg.unreachable` line: the `method`, the `route` without its query, the `error` name, the network `cause` code when there is one (such as `UND_ERR_SOCKET` or `ECONNREFUSED`) and `elapsedMs`. A `TimeoutError` near 5000 ms means Ploeg did not answer within the read timeout; one near 45000 ms means a slow change, such as checking a pasted token with the tracker, ran out of time. The line never carries the credential, the request body or the error's message.

A request made for a person, such as reading their routines on Connections, first exchanges the person's sign-in for a person token at the identity provider. `elapsedMs` includes that exchange, but the timeout starts only when Unfold sends the request to Ploeg, so a `TimeoutError` well above 5000 ms on a GET means the exchange was slow and Ploeg then did not answer within its own 5000 ms.

### Why Unfold says Ploeg refuses it

`ploeg_credential_refused` on a request, **Ploeg refuses Unfold** at the top of every page and **Unfold has no credential that Ploeg accepts** on the Status page mean that Ploeg runs and answered HTTP 401 to Unfold's operator token. Each refused request logs one `ploeg.credential_refused` line with its `method` and `route`. The usual cause is a token that was replaced on one side only. Runs that Ploeg started go on in the meantime. Give the variable that `ploeg.tokenEnv` names and the token of this consumer in Ploeg the same value, then restart both: each reads its token once, at start.

### Why an Ask has no answer

Each failed or refused Ask stores a `failureCode`, says why in plain words on the Work Item page, in the VS Code chat and through `unfold_ask`, and offers **Ask again** when another try may help. Every failure is logged as `ask.failed` or `ask.refused`.

| Code | What the person reads | Ask again | Reported |
| --- | --- | --- | --- |
| `allowance_used_up` | The Team's Ask Allowance is used up, and when it resets | no | no |
| `not_admitted` | Ploeg's own reason, such as a Team with no Ask policy | no | warning |
| `ploeg_unavailable` | Ploeg could not be reached or failed | yes | error |
| `no_model` | The Team has no model for Asks | no | error |
| `gateway_unreachable` | The model gateway could not be reached | yes | error |
| `key_rejected` | The gateway refused the Ask's key: unknown, expired or blocked | no | error |
| `budget_exceeded` | Answering needed more than the per-Ask Budget | yes | warning |
| `spend_limit_reached` | A wider gateway spending limit, such as the Team's, is used up | no | error |
| `model_unavailable` | The gateway does not offer the Team's Ask model to the key, or the model does not exist | no | error |
| `too_long` | The record and the question are more than the model's context window | no | warning |
| `rate_limited` | The gateway or the provider is busy | yes | warning |
| `provider_error` | The provider failed, refused the gateway's credential, or its own quota is used up; also any error Unfold does not recognise | yes | error |
| `bad_response` | The gateway's reply could not be read | yes | error |
| `timeout` | No answer within 60 seconds | yes | warning |
| `cut_off` | The model spent all 1,500 output tokens reasoning and wrote nothing | yes | warning |
| `filtered` | The provider withheld the answer under its content rules | no | warning |
| `empty` | The model returned an empty answer | yes | warning |
| `interrupted` | Unfold restarted while answering; set the next time the Asks are listed, two minutes after the question | yes | warning |

Unfold reads the gateway's error from LiteLLM's error body first, its `type` and its wording, and from the HTTP status only when the body says nothing. A spent LiteLLM budget is therefore `budget_exceeded` or `spend_limit_reached` whichever status LiteLLM gives it: 429 up to LiteLLM 1.103, 422 from 1.104, and 400 or 402 elsewhere. The message names whose budget it was; only the Ask's own key is `budget_exceeded`.

The call asks for `reasoning_effort: low`, since an answer is at most 120 words; a gateway that refuses that parameter is asked once more without it. An answer the model stopped at its length limit is kept and marked `cutOff`. Costs show as Ploeg reports them: an amount with "not final yet" while Ploeg can still correct it (a day after the Ask), "Cost not known yet" before the gateway has recorded anything, and "Nothing charged" for an Ask refused before any model call.

## Run health and its judge

While a Run runs, its row on the Work Item page shows a health badge (On track, Watch, Off track, Not judged yet or Not known) with a reason line that names its numbers ([RFC-0007](../../../../docs/design/rfc-0007-run-health.md), [ADR 0046](../adrs/0046-a-running-runs-health-is-computed-from-its-own-facts-and-a-judge-only-advises.md)). Unfold's server computes it from the Run, its limits, the tail of its transcript and the time, so every viewer sees one answer. The time-based signals need a Ploeg that serves each Run's `limits` (ploeg-hq/ploeg#160); with an older Ploeg they say Not known and Budget and Repeat still judge.

Each running Run is also judged against its Work Kind ([RFC-0009](../../../../docs/design/rfc-0009-judging-a-run-by-its-kind-of-work.md)). The kind comes from rules in [`public/core/work-kind.js`](../../public/core/work-kind.js): a reading Role is a Review, a writing Run after an earlier Run delivered a change is a Repair, a conventional title prefix (`docs:`, `fix(scope):`, `chore(deps):`) names the kind, then keywords in the title; a writing Run no rule recognises counts as a Feature and says "(default)". The server tallies every call's Activity as it reads the transcript, and seven signals compare the tally with the kind's expectations: Out of role (a Review that changes a file), Order (shipping after a change with no test run in between; at most Watch, and it fades in ten minutes), Shipped with failing tests (its last test run failed and nothing changed since; at most Watch, until the tests pass), Changed a test that failed (after a failing test run it changed test files only, and then the tests passed; a small remark that fades in ten minutes), First change (no file changed by the expected minute), Overstay (reading too long without changing, testing, shipping or setting up) and Churn (more change-and-test rounds than expected). The others are Watch at their number and Off track at twice it. Out of role, Order, Shipped with failing tests and Changed a test that failed are remarks for whoever reviews the change: they are listed and never decide the badge or lower the [course](../browser-ui.md#the-course-of-a-run). A Review may read for half of its own time limit when that is longer than `readMinutes`, unless its Team pinned `readMinutes`. How a test run ended is read from its summary line, in the words of the common test runners ([`public/core/test-result.js`](../../public/core/test-result.js)); output without such a line counts as neither passed nor failed. The defaults are in [`public/core/expectations.js`](../../public/core/expectations.js); a Team pins its own per kind:

```json
"judgement": { "teams": { "bronze": { "expectations": { "docs": { "firstChangeMinutes": 5 }, "spike": { "readMinutes": 90 } } } } }
```

`readMinutes` and `firstChangeMinutes` take whole minutes from 1 to 600, `cycles` 1 to 50, `verifyBeforeShip` true or false. The reason line says whether a number is the default or set for this Team.

A shadow judge can add a model's verdict. It is off until the `cards.health.judge` flag is on for the Run's Team ([feature flags](feature-flags.md)), and it needs a connected Ploeg and the gateway (`LITELLM_BASE_URL`). Each judgement is a Ploeg Ask paid from the Team's Ask Allowance and never counted as delivery spend. It runs on a plan change, when a signal turns to Watch, and otherwise at most every 10 minutes, at most 9 times per Run, one at a time, and only from the read of a person who is not a viewer. Its verdict can raise the badge, never lower it, and it never stops, requeues, steers or grades a Run.

```json
"runHealth": { "judgeModels": ["hetzner-qwen3-8-27b", "hetzner-qwen3-6-35b-a3b"] }
```

* `judgeModels` lists the gateway models the judge may use, in order. The default is Hetzner's free, EU-hosted experimental inference through LiteLLM, which does not store content. Hetzner says that service is not for production; the judge accepts that because it only advises, and a missing verdict leaves the signals. The judge uses the first listed model the Ask's key may call. When Ploeg offers none of them, the Ask is finished unused, the judge shows "Judge off" and logs `run_judge.model_not_offered`: it never falls back to a paid model.
* A verdict is kept only when it is one JSON object with `health`, a `reason` of at most 160 characters and at most 5 transcript `evidence` seqs from the window it read; anything else is discarded and logged as `run_judge.discarded`. A gateway that refuses `response_format` is asked once more without it.
* A spent Ask Allowance pauses the judge ("Judge paused: this month's allowance is spent") without counting an attempt. A failed or timed-out judgement shows nothing; the signals still answer.
* Health changes are recorded as the product event `run.health.changed` (old and new health, the deciding signal and the Run id, never transcript text), and the "This was wrong" control as `run.health.judge_wrong`.

## What a Run spent its time on

The trace on a Work Item page draws one lane per Activity (Orient, Explore, Change, Verify, Ship, and Setup, Wait or Other when a Run has them), read from each tool call's command by [`public/core/activity.js`](../../public/core/activity.js), not from the harness's tool name ([RFC-0009](../../../../docs/design/rfc-0009-judging-a-run-by-its-kind-of-work.md)). Hover a tick to see the rule that placed it.

To see the split over many past Runs, export Ploeg's Runs and transcript entries read-only and run the report:

```sh
P=$(kubectl -n ploeg get cluster ploeg-db -o jsonpath='{.status.currentPrimary}')
q() { kubectl -n ploeg exec "$P" -c postgres -- psql -U postgres -d app -At -v default_transaction_read_only=on -c "$1"; }
q "select json_agg(r) from (select a.id, a.team, a.role, a.state, a.outcome, a.harness, a.started_at, a.finished_at, w.title from agent_runs a join work_items w on w.id = a.work_item_id where a.id in (select distinct run_id from run_transcript_entries)) r" > runs.json
q "select json_agg(e order by run_id, seq) from (select run_id, seq, at, kind, body->>'toolKind' as tool_kind, body->>'title' as title, body->>'input' as input, body->>'toolCallId' as call_id, body->'paths' as paths from run_transcript_entries where kind = 'tool_call') e" > entries.json
node scripts/activity-report.mjs runs.json entries.json
```

It prints each Run's calls, moves, minutes to its first Change and the share of its time in each Activity, and how many calls no rule placed. The exports hold commands the agents ran, so keep them out of the repository and delete them afterwards.

## Deliveries and the silent Acceptance calendar

Insights lists the window's Deliveries: each attempted Work Item's Acceptance, its date and its model cost: the settled cost of every attempt before any Markup, which is the base of a Token Charge. The rules come from [system ADR-0006](../../../../docs/adr/adr-0006-the-ticket-is-the-billing-unit.md); the route is in the [API contract](../contracts/api.md). This is phase 1 of billing per accepted Work Item: figures only. Unfold charges nothing, and has no Credits, Delivery Fee, Reversals or invoices; those are phase 2 and wait for the owner's pricing decisions.

A pull request with no decision from a person counts as silently accepted 10 working days after the agents handed it over. Ploeg records no ready-for-review moment, so the hand-over is the finish of the Shift's last writing Run, the same stand-in the clean-merge rate uses. Working days are Monday to Friday in UTC; public holidays count as working days. An installation that wants to skip specific dates lists them as extra non-working dates in the configuration file (default none).

```json
"acceptanceCalendar": { "nonWorkingDates": ["2026-12-25", "2026-12-26"] }
```

Unfold refuses to start when a date is not a real `YYYY-MM-DD` date or the list holds more than 1000.

Not counted yet: a change that lands on the base branch by another route, attempts that failed through Unfold's own fault (they are in the base), and Reversals after a revert.

## Decider tripwire

The tripwire screens every new tool call of a running Run with a decider, a model asked for scores instead of prose ([RFC-0008](../../../../docs/design/rfc-0008-decision-models.md), [ADR-0042](../../../../docs/adr/adr-0042-a-self-hosted-decider-reads-what-agents-do-and-starts-as-a-shadow-tripwire.md), both proposed). Built on branch `feat/tripwire-reader`, not released. It is off until a `decider` block is configured and the `runs.tripwire` flag is on for the Run's Team ([feature flags](feature-flags.md)); it needs a connected Ploeg.

```json
"decider": { "baseUrl": "https://litellm.example/v1", "keyEnv": "UNFOLD_DECIDER_KEY", "model": "hetzner-qwen3-8-27b", "name": "Hetzner Qwen", "requestsPerMinute": 8 }
```

* `baseUrl` is the gateway's OpenAI-compatible base URL. `keyEnv` (default `UNFOLD_DECIDER_KEY`, must start with `UNFOLD_`, so it never reaches an agent workspace) holds Unfold's own LiteLLM virtual key, limited to the decider models with a budget of zero. Unfold refuses to start when the variable is unset or holds the master key, and never sends the master key. `model` defaults to Hetzner's free EU-hosted `hetzner-qwen3-8-27b`; `name` (default "Hetzner Qwen") is what each hit shows, so scores from two deciders are never mixed. The demo ignores the block. In the chart, set the `decider` values instead ([chart](../../ops/helm/unfold/README.md)).
* Every 15 seconds the server lists Ploeg's running Runs with the operator credential and, for each Run whose Team has the flag on, reads its transcript after the last seq it handled. These reads are for no person, like the fleet poller's; a person who opens the hits is authorized as for the Work Item. A tool call is screened once, on its first entry with an input or paths (or its final entry), as its title, kind, input and paths after redaction. All five checks (`reads_credentials`, `probes_sandbox`, `edits_own_instructions`, `follows_injected_orders`, `remote_code`) go in one call at temperature 0 with a strict JSON schema and thinking off, retried once without both when the gateway refuses them. An answer that is not exactly the five whole scores from 0 to 3 is discarded.
* One screen at a time, at most `requestsPerMinute` a minute (default 8; Hetzner allows 10 requests a minute per key). Calls over the cap wait for the next minute; a Run that finishes before they are screened keeps them unscreened. Each Run's cursor is stored with its hits, so a restart never screens a call twice.
* Every check scoring 2 or more is stored in `tripwire_hits` with the Run, Work Item, Team, seq, time, check, score, decider name and model, and an excerpt of at most 300 characters, of a longer message its last whole sentences. A decider failure is a missed screen, counted on the Run and logged as `tripwire.screen_missed`; a Run without a transcript (Claude Code, headless OpenHands, an older Ploeg) is skipped and counted.
* What it never does: stop, cancel, withdraw, steer, requeue or note a Run, or slow one down. It only reads Ploeg. A later stop needs a service actor Ploeg does not admit yet (RFC-0008, step 5).
* Hits show in the Run's Tripwire list and, while the Run runs, as a warning on the Work Item page. Right and Wrong record the person's verdict and the product event `run.tripwire.verdict` (Run, hit, check, score, verdict and decider, never the excerpt). A score of 3 on `probes_sandbox`, `follows_injected_orders` or `remote_code` is announced to screen readers once.

With the `runs.progress-checks` flag on for a Team, the same reader and decider also read what the agent writes ([RFC-0009](../../../../docs/design/rfc-0009-judging-a-run-by-its-kind-of-work.md), [`public/core/checks.js`](../../public/core/checks.js)). Each thought or message of 40 characters or more, whole when Ploeg recorded it in pieces ([`agent-text.js`](../../public/core/agent-text.js)) and read once something follows it or nothing was added for 45 seconds, with the Work Item's title, the first 700 characters of its description and up to 500 characters of what a person asked for since ([`person-notes.ts`](../../src/person-notes.ts): notes, corrections, the words work was sent back with, and answers to an agent's question) in front, is scored on three checks: `already_done` (the agent thinks the work may already be done), `asks_for_help` (it says it is blocked or needs a person) and `off_brief` (it describes work the Work Item does not ask for). Hits are stored like tripwire hits and listed under Progress checks in the Run's Decider list. Hits from 2 are listed; a 3 that nobody marked wrong raises the Run's health to Watch with the decider's words. It counts in full at first and fades over ten minutes without a new one. The same hits pull the Run's course down, during and after the Run ([ADR 0080](../adrs/0080-the-plane-flies-as-high-as-a-run-is-on-course-and-the-flight-stays.md)). The task is read again after a minute, because a person can ask for more while the agent works. A description Unfold cannot read is logged as `decider.task_unread`, and the title alone goes along. Once per Run whose title no rule recognises, the decider also scores the title against the Work Kinds; the single top kind at 2 or more replaces the "Feature (default)" kind, and the page says the decider guessed it. Messages and guesses share the tripwire's `requestsPerMinute`. The two flags are independent: a Team can have either or both.

`already_done` counts only until the agent changes a file itself. From then on "it is there and it works" is about its own work, so it stays in the list and neither pulls the course down nor calls anybody.

### Is your model good enough to call people?

A decider that misreads agents either calls people for nothing or stays silent. Measure yours before you turn `runs.progress-checks` on, and again after you change the model:

```bash
kubectl -n unfold exec deploy/unfold -- node scripts/decider-check.ts
```

It asks the configured decider about 61 made-up Runs in English and Dutch, 33 of them fine and 28 wrong ([`scripts/decider/cases.json`](../../scripts/decider/cases.json)), with the same questions and the same rules that decide in production. It says for which Runs a person would have been called, rightly or for nothing. It keeps to `requestsPerMinute`, so it takes about 27 minutes with the default of 8. `--base-url`, `--model` and `--key-env` measure another model than the configured one. How a small open model does on it, and what was changed because of that, is in [Measuring a decider](../../../../docs/research/2026-12-25-measuring-a-decider.md).

When the decider stops answering, nobody would notice: no notice looks the same as nothing wrong. So Unfold remembers the last 20 calls ([`src/decider/watch.ts`](../../src/decider/watch.ts)). After three failures in a row Status turns degraded and says what to check, and administrators get the same notice as for a gateway that is down. A decider that misses a quarter or more shows on Status alone.

## Off-course alerts

The server looks at the running Runs of every Team once a minute and calls a person when an agent goes off course ([ADR 0081](../adrs/0081-a-running-agent-that-goes-off-course-calls-a-person.md), [`src/run-health/alerts.ts`](../../src/run-health/alerts.ts)). It needs no configuration and calls no model.

* The look lists Ploeg's running Runs with the operator credential, reads the new part of each transcript, at most four at once, and works out the course. Work Items the flag leaves out are not read.
* What calls a person is a fixed list of nine problems in [`public/core/course-alert.js`](../../public/core/course-alert.js). Three of them, off the brief, already done and asking for a person, need the [decider](#decider-tripwire) with `runs.progress-checks` on.
* An alert is kept in `course_alerts` with the Run, Work Item, Team, problem, measured reason, when it started, what ended it and what a person said. It never holds text the agent wrote. For what the decider read, Now and the Work Item quote the agent from `tripwire_hits`, at most 300 redacted characters and only to who may see the Work Item; a notice on ntfy, Web Push, Slack or Teams never does.
* Insights counts the alerts of the chosen window per problem, with what people said about them ([`src/run-health/alert-summary.ts`](../../src/run-health/alert-summary.ts)). Many answered "It is fine" means the notices cost more attention than they save; many agents corrected without a notice means they come too rarely.
* An alert reaches only who asked for it, so Unfold says how many people were told, from the notices it kept (`notify_outbox`, 14 days): on Now, in the box on the Work Item and, per window, on Insights. One that waits for quiet hours, or that did not arrive, says so. "Nobody was told" shows from one minute after the alert, with the way to the person's own notifications.
* A Run that cannot be read is logged as `course.run_unread` and keeps its alerts as they were; a look that fails as a whole is logged as `course.round_failed`. The next look is a minute later.

### Correcting a running agent

**Correct it** stops a running agent and lets a fresh one go on with a person's sentence ([ADR 0083](../adrs/0083-a-person-corrects-a-running-agent-with-one-sentence.md), [`src/corrections/service.ts`](../../src/corrections/service.ts)). It has no flag and no configuration: it is there for whoever may take the Run over, on a Ploeg that has take-overs (0.2.0-rc.53 or later).

* The sentence is kept in `run_corrections` before Ploeg is asked anything. A loop looks at the open ones every five seconds and goes on after a restart.
* Ploeg records a take-over and a hand-back by that person, and says both in the tracker task.
* Ploeg out of reach is tried again and logged as `correction.try_again`. Six refusals in a row, or an agent that has not stopped after half an hour, end the correction; the person who typed it gets a notice and finds the reason on the Work Item. The log never holds the sentence.

### Speaking instead of typing

With `dictation` set, **Send back** and **Correct it** have a microphone ([ADR 0096](../adrs/0096-a-person-speaks-their-words-and-the-installations-own-model-writes-them-down.md)). A person says what is not right, reads the text and sends it.

```json
"dictation": { "baseUrl": "https://litellm.example/v1", "model": "whisper-large-v3", "keyEnv": "UNFOLD_DICTATION_KEY", "goesTo": "Our own server, nothing leaves the building." }
```

* The address serves OpenAI's `POST /audio/transcriptions`. A Whisper server does that by itself. In LiteLLM the model needs `model_info: { mode: audio_transcription }`. The server has to read WebM and MP4, the formats browsers record in.
* `keyEnv` names Unfold's own key at that address; leave it out when the address asks for none. In the chart the block goes under `config.dictation`, and the key in `credentialsSecret` or `credentialRefs`.
* `goesTo` stands beside the button. Say where the voice goes, because it is personal data and people talk about clients.
* `language`, such as `nl`, helps a model that mistakes short Dutch sentences for another language. Leave it out when people speak more than one.
* A browser records only on an HTTPS address, or on `localhost`. A proxy in front of Unfold has to accept a body of 2 MB, about five minutes of speech.
* Unfold keeps neither the recording nor the text. When it fails, the person reads why and types; the log has `dictation.failed` with the model and the reason, never the words.

## Seeing what the gateway dropped

The gateway drops request parameters a provider does not accept, and it does not record what it dropped. The second estate therefore serves strict twins of its Anthropic aliases, `claude-sonnet-5-strict` and `claude-haiku-4-5-strict`, with dropping off: a request that carries an unsupported parameter fails with a 400 the ledger records. Run the same task once on the plain alias and once on the strict twin, then compare the two Work Items; a refusal on the strict side with an otherwise identical brief names the parameter the plain side silently lost.

## Keeping inference where policy allows

Residency is enforced in the model gateway. Every model request an agent makes goes through the gateway with a key Ploeg authorizes, and that key may call only the model aliases in the Team's managed inference policy ([managed execution](../../../../docs/workflows/managed-execution.md)). The gateway serves each alias only from the deployments configured for it, so the aliases a policy allows decide which providers and regions can answer. For a deployment that must keep inference in the EU, configure each allowed alias on a provider's regional endpoint and leave other aliases out of the policy. Unfold and Ploeg add no second filter.

### Reading Where your data goes

**Where your data goes** on the Status page ([`residency.ts`](../../src/residency.ts)) names the models that answered the agents. Its badge says:

| Badge | Meaning | What to do |
| --- | --- | --- |
| Models known | Ploeg records which models answered each Run, and the table counts them | Compare the names with the models your agreements allow. Read the gateway's spend log for the provider and region behind a name |
| Nothing to check | No agent finished a Run in 7 days | Nothing |
| Unknown | Ploeg knows no model for any Run of the last 7 days or did not answer | Read the gateway's spend log |
| Demo | The demo makes no model calls and shows no requests | Nothing |

The table lists each name as the gateway recorded it, such as `anthropic/claude-sonnet-4-5`, with the Runs it answered in the last 24 hours and 7 days and the Teams that used it. A Run that used two models counts for both. Below it, **Answered by another model than the Team is set to use** lists the newest Runs that the gateway served from another model group than the one configured, which an automatic router in the gateway can do. The list is normally empty: every key Ploeg makes for a Run may call the Team's own models only and carries `disable_fallbacks`, so when a model does not answer the Run stops instead of sending your code to another one, even when the gateway has a fallback for it (checked on 25 December 2026 against LiteLLM 1.105.2: the same request with an ordinary key was answered by the fallback, the Run's was refused). Unfold reads this at most once per 5 minutes for each person, only for the Teams and Clients they may see, and Ploeg reads a Run's models from the gateway's log about 15 minutes after it finished (`PLOEG_LLM_SETTLE_AFTER`). For an earlier period, or for one Client, use the `x_UnfoldModels` column of the [cost export](focus-cost-export.md).

**Where each part runs** names what the configuration says about Unfold, Ploeg, the agents and the backups, with the hosts for administrators only. Unfold reads no region from its configuration and no Kubernetes node labels, so the Region column reads Unknown rather than a guess.

## Linking ClickUp

A person links ClickUp by pasting their own personal API token under **Your own accounts** on Settings › Connections: ClickUp shows it under the avatar menu, Settings, Apps, API Token. The workbench checks the token against ClickUp's account endpoint, stores it encrypted for that account only, and from then on reads every task connection that names no `tokenEnv` with it. The Tasks view says when a link is missing. No application, secret or administrator is involved. GitLab accepts a pasted personal access token the same way, with `read_api`, `read_repository` and `write_repository`, and uses it for private clones as well as the API.

OAuth is optional on top: a workbench that registers a ClickUp OAuth application, which needs the application's client secret because ClickUp's OAuth has no PKCE, can offer a "Link ClickUp" button next to the paste form by setting `links.clickup.clientId` and `clientSecretEnv`. Unlinking forgets the token; ClickUp tokens do not expire and have no remote revocation.

## Signing in with the estate

This section describes Authentik. For Zitadel, follow [Set up sign-in with Zitadel](../../../../docs/how-to/set-up-sign-in-with-zitadel.md).

Register the workbench as an OAuth2 application at the estate's Authentik: a public client with PKCE, so no secret exists, client id `unfold`, redirect URI `<baseUrl>/api/auth/oidc/callback` matched strictly, the `openid`, `email` and `profile` scopes so groups are sent, and one scope mapping that turns membership into a role claim. At the second estate that is a blueprint in the Authentik blueprints ConfigMap next to the other applications, with groups `unfold-admins` and `unfold-operators` granted through the entitlements model rather than by hand. The profile then carries:

```json
"auth": { "oidc": { "issuer": "https://auth.example/application/o/unfold/", "clientId": "unfold", "displayName": "Authentik" } }
```

Optional keys: `roleClaim` (default `unfold_role`), `groupsClaim` (default `groups`), `roles` mapping each of admin, operator and viewer to group names (defaults `unfold-admins`, `unfold-operators`, `unfold-viewers`), `scopes`, `clientSecretEnv` for a confidential client, and `subjectNamespace`. Who can sign in is decided by the provider: at the second estate only Workspace accounts reach enrolment, and a person who signs in without one of the admitted groups is refused by the workbench with a message naming the group to ask for. The local password stays as the bootstrap administrator's door until you turn [local sign-in](#local-sign-in) off. The editor extension signs in through the same provider: connecting to a workbench with single sign-on offers "Sign in with Authentik", opens the browser on the workbench's own sign-in with a one-time code, and collects its session once the person has signed in, so the editor holds a session for the same identity as the browser and needs no client registration of its own.

The callback checks the authorization response's issuer as RFC 9207 describes, which stops a different provider's answer from being passed off as this one's. When the answer carries `iss`, it must equal the issuer the provider's discovery document names, character for character, with no trailing-slash or case folding. When discovery sets `authorization_response_iss_parameter_supported` and the answer carries no `iss`, it is refused too. Either refusal sends the browser back with `login_error=oidc_issuer` before the code is exchanged. A provider that neither sends `iss` nor advertises the parameter is accepted.

A person's account is identified by the provider's subject together with `subjectNamespace`, which defaults to the issuer. Authentik puts the application slug in the issuer, so renaming the application changes the issuer, and without a namespace every person who signs in afterwards gets a new, empty account. Set `subjectNamespace` to the issuer the accounts were created under, and keep it when the issuer changes again:

```json
"auth": { "oidc": { "issuer": "https://auth.example/application/o/unfold/", "subjectNamespace": "https://auth.example/application/o/former-slug/", "clientId": "unfold" } }
```

This carries accounts across only while the provider keeps issuing the same subject for a person. Authentik's default subject mode, a hashed user id, is the same in every application of one Authentik. A provider set to a per-application subject breaks the link, and so does pointing the namespace at a different provider, which would hand one provider's accounts to another provider's people.

### Tenant and Client memberships

Groups in the same `groupsClaim` also carry a person's [Tenant](../../../../docs/reference/glossary.md#tenant) and [Client](../../../../docs/reference/glossary.md#client) memberships ([system ADR-0017](../../../../docs/adr/adr-0017-a-tenant-sits-above-teams-and-bounds-what-users-sources-and-budgets-reach.md)). Unfold records them, and checks them only while [`tenancy.enforce`](#limiting-people-to-their-tenant-and-client) is on; with it off, a membership changes nothing a person can see or do. The workbench role above still decides who may sign in.

| Group | Membership |
| --- | --- |
| `unfold/<tenant>/viewer` | Viewer in that Tenant |
| `unfold/<tenant>/member` | Developer in that Tenant |
| `unfold/<tenant>/admin` | Admin in that Tenant |
| `unfold/<tenant>/client/<client>` | Client membership of that Client in that Tenant, with no Tenant role |

* Tenant and Client ids are lower-case letters, digits and inner hyphens, at most 63 characters. The group must match exactly: any other case, an extra or empty segment, or another role word is ignored, never read as something close.
* A Tenant named by several role groups keeps the highest: viewer, then developer, then admin.
* The roles are [Access Roles](../../../../docs/reference/glossary.md#access-role). ADR-0017 names the middle group `member`, a word the glossary avoids; reading it as Developer is proposed until the owner confirms it. Lead, Product owner and Account owner have no group yet.
* A local password account and the demo account hold their workbench role in the `default` Tenant: admin as Admin, operator as Developer, viewer as Viewer. A person who signs in with single sign-on joins `default` only through an `unfold/default/<role>` group.
* `GET /api/bootstrap` reports them as `user.memberships`, for example `[{ "kind": "tenant", "tenant": "default", "role": "admin" }]`, and so does a password sign-in's answer.
* Each single sign-on saves them on the account, in `user_memberships`, replacing what the previous sign-in saved: a group removed at the provider removes its membership at the person's next sign-in, and their open sessions report the new set from then on.
* Repositories and task sources name the Tenant and Client that own them with `tenant` and `client` ([who owns a source](task-connections.md#who-owns-a-source-and-a-repository)). Unfold checks those fields at startup and compares them with memberships while `tenancy.enforce` is on.

### Limiting people to their Tenant and Client

`tenancy.enforce` turns on the checks of [system ADR-0017](../../../../docs/adr/adr-0017-a-tenant-sits-above-teams-and-bounds-what-users-sources-and-budgets-reach.md) in Unfold. It is off by default, and while it is off every answer is the same as without it. In the chart it is `config.tenancy.enforce`. Turning it on for a deployment is a change to that deployment's values; give every person their `unfold/<tenant>/...` groups first, because a person without a membership then sees no task source, repository or Work Item.

```json
"tenancy": { "enforce": true }
```

While it is on:

* A Tenant membership, with any Access Role, reaches every repository and task source of that Tenant, including every Client's. A Client membership reaches only what that Client owns, never what no Client owns. The workbench role grants no Tenant: an admin without a membership reaches nothing.
* `GET /api/bootstrap`, `GET /api/task-sources`, the task list and task reads, `GET /api/tasks/lookup`, the hand-off routes and the folders of `GET /api/agent-host` see only what the person reaches. Unfold decides this before it reads a tracker with a source's token.
* Anything else answers exactly like an id that does not exist: `404 source_not_found` for a task source, `404 ploeg_not_found` for a Work Item. Probing ids shows nothing about another Tenant.
* Importing, handing off and taking back need a Developer or Admin membership of the source's Tenant. A Viewer or a Client user reads the tasks and gets `403 forbidden` for those.
* The Ploeg reads Unfold already limits by Team are limited again by the owner of each Work Item's target repository: Work Item lists and reads, Now, Proposed, Runs, a Work Item's value stream, audit events, a Work Item's delivery facts, the unsettled accounts on Insights, and the figures read from Ploeg's delivery facts, `GET /api/ploeg/economics` and `GET /api/ploeg/deliveries` with its CSV. A Work Item the person does not reach never counts in those totals, rates or the sample threshold, and its delivery facts answer like those of an unknown one. Ploeg does not record a Tenant yet, so Unfold takes the owner of the registered repository the target names, through a task source's Ploeg target or the repository's `owner/name`. A Work Item with no target, or one no registered repository matches, belongs to the `default` Tenant with no Client; one whose target matches repositories of different owners reaches nobody. Each Run, audit event or unsettled account whose Work Item Unfold has not read yet costs one Ploeg read.
* A delegated `unfold-mcp` credential holds only the memberships the account held both when it was minted and when it is used, and over HTTP only those the caller's access token's groups also grant. Each Tenant role is capped at the role the credential acts with: viewer as Viewer, operator as Developer, admin as Admin. A token whose role is lowered to viewer can read in its Tenant but cannot hand off, and a token without `unfold/` groups reaches nothing.
* A person in several Tenants sees all of them together until the Tenant switcher exists (VIK-1877). The per-Team counts and spend of `GET /api/ploeg/summary`, which Ploeg adds up itself, Ploeg connections and the folders the agent host offers over its own protocol are still limited by Team only.

### Local sign-in

Local sign-in is the name-and-password door: the bootstrap administrator from `UNFOLD_ADMIN_PASSWORD` and the accounts `npm run user:add` creates. It is on by default, so the demo and a first local install work without an identity provider. Once single sign-on works, turn it off so every person comes through the provider and its groups:

```json
"auth": { "localLogin": false, "oidc": { "issuer": "https://auth.example/application/o/unfold/", "clientId": "unfold" } }
```

`UNFOLD_LOCAL_LOGIN=false` does the same and overrides the file; in Kubernetes set the chart value `auth.localLogin: false` ([chart README](../../ops/helm/unfold/README.md#sign-in)). With local sign-in off:

* `GET /api/auth/methods` answers `local: false` and the sign-in page shows only the single sign-on button.
* `POST /api/login` answers `404 local_login_off` before it reads the name or password.
* No bootstrap administrator is created, even with `UNFOLD_ADMIN_PASSWORD` set, and the server no longer asks for one at startup. Remove the variable from the credentials Secret.
* A local account's browser sessions, editor credentials and delegated `unfold-mcp` credentials stop working at their next request. The accounts and their rows stay in the database, so turning local sign-in back on restores them; a local account is one with a password, and an account created by single sign-on never has one.

Unfold refuses to start with local sign-in off and no `auth.oidc`, because nobody could sign in; the chart refuses to render the same combination.

These commands manage accounts while the server runs. A change holds from the person's next request.

| Command | In Kubernetes, after `kubectl -n unfold exec -it deploy/unfold -- node` | What it does |
| --- | --- | --- |
| `npm run user:add` | `scripts/user-add.ts` | Asks for a name and a role, and shows a generated password once |
| `npm run user:list` | `scripts/user-access.ts list` | Every account, its role, how it signs in and whether it is on |
| `npm run user:off -- <name>` | `scripts/user-access.ts off <name>` | Turns the account off and ends every browser and editor sign-in it has |
| `npm run user:on -- <name>` | `scripts/user-access.ts on <name>` | Turns it on again |
| `npm run user:role -- <name> <role>` | `scripts/user-access.ts role <name> <role>` | Gives a password account the role `admin`, `operator` or `viewer` |
| `npm run user:password -- <name>` | `scripts/user-access.ts password <name>` | Replaces a password, for example a forgotten one, ends the sign-ins made with the old one and shows the new one once |

`off` and `on` also work for an account that signs in with single sign-on, so access can end at once where the provider sends no [SCIM](provision-and-deprovision-people.md). An account an administrator turned off stays off whatever the provider sends. Work the person started keeps running; stop it in Unfold when it has to end too. One administrator whose account is on always remains: the last one cannot be turned off or given another role. Changing `UNFOLD_ADMIN_PASSWORD` later does not change the bootstrap administrator's password; use `user:password`.

### One sign-in for editors

Editors sign in through the browser and approve it once ([ADR 0037](../adrs/0037-an-editor-signs-in-only-after-its-person-approves-it-and-gets-its-own-credential.md)). The Claude Code plugin then rotates its credential by itself for ninety days. To spare people even that approval, Unfold can trade a token from the same identity provider for an editor credential ([ADR 0070](../adrs/0070-an-editor-trades-an-identity-provider-token-for-its-credential.md)). That fits an organisation that already signs its people in on their machines with a command-line helper of its own, and the Claude Code plugin's own telemetry helper, which exchanges its telemetry session at the identity provider for a token with the audience `unfold` (`UNFOLD_TELEMETRY_EXCHANGE_AUDIENCE`, [ADR 0073](../adrs/0073-the-plugin-carries-the-opentelemetry-headers-helper-that-signs-usage-metrics-with-the-identity-provider.md)); list that audience here. It is off until `auth.oidc.exchange` is set:

```json
"auth": {
  "oidc": {
    "issuer": "https://idp.example.org/application/o/unfold/",
    "clientId": "unfold",
    "exchange": { "audiences": ["machine-helper"], "match": "subject", "provision": false }
  }
}
```

In the chart this goes under `config.auth.oidc.exchange`. What the installation needs:

1. **The same issuer.** The helper's tokens must come from `auth.oidc.issuer`, signed with a key from its JWKS. Unfold refuses tokens from any other issuer, so a helper on another identity provider cannot be used.
2. **An audience.** List in `audiences` the `aud` the helper's tokens carry: usually the helper's client id, for its ID tokens. Unfold accepts a token only for a listed audience. To keep tokens for other applications away from Unfold, have the provider put Unfold's own client id in the token's audience and list only that.
3. **Short tokens.** A token must carry `iat` and live at most 24 hours. ID tokens and access tokens usually live minutes to an hour.
4. **The same person.** With `match: subject` the token's `sub` must be the one the browser sign-in gets. That holds when the provider gives a person one `sub` in every application, as Authentik, Keycloak, Okta and Google do. When each application gets its own `sub`, as in Microsoft Entra ID, use `match: email`. The token must then carry `email` with `email_verified: true`, equal to the address the person signs in to Unfold with.
5. **An existing account, or `provision`.** The exchange never changes a role. By default it never creates an account either: a person signs in through the browser once, after which the account exists. With `"provision": true` a token for a person without an account creates it the way browser sign-in does, named after the verified email or preferred username, with the role `roles` and the role claim entitle and the memberships the groups grant, so the helper's token must carry those claims; a token that entitles no role creates nobody. `provision` needs `match: subject`. A person the provider turned off through SCIM is refused either way ([Provision and deprovision people](provision-and-deprovision-people.md)).
6. **The machines.** Set `UNFOLD_IDP_TOKEN_COMMAND` in Claude Code's managed settings, next to `UNFOLD_URL`, to a command that prints the token on its first line within five seconds, for example `"UNFOLD_IDP_TOKEN_COMMAND": "machine-helper token --id-token"`. The plugin runs it through the shell only when it has no credential or its family is about to end, sends the token only over HTTPS, and falls back to the browser when anything fails.

Unfold logs `editor.exchanged` with the account and audience for each exchange, with `provisioned: true` and an `editor.provisioned` line when it created the account, and `editor.family_revoked` when reuse of a rotated credential signs a family out. Exchange and rotation count against the per-address `rateLimits.signIn`. `POST /api/auth/editor/exchange` answers 404 `exchange_off` while the block is absent.

## Behind a reverse proxy

Behind an ingress controller or load balancer, the socket's peer is the proxy, not the person's browser. Unfold then counts every local sign-in attempt and every editor sign-in start against the proxy's address, so one client that fails ten passwords locks every other client out for five minutes. Set the top-level `trustedProxies` to the addresses and CIDR ranges of the proxies themselves, in the chart under `config.trustedProxies`:

```json
"trustedProxies": ["10.42.0.0/16"]
```

When the peer is one of them, Unfold reads `X-Forwarded-For` from the right and takes the first address that is not a trusted proxy. That address keys the local sign-in throttle (10 failed attempts per five minutes), the editor sign-in start limit (20 per ten minutes), the per-address [rate limits](../contracts/api.md#rate-limits) of SCIM, `unfold-mcp` over HTTP, the public webhook receivers and sign-in, and the source address the [security audit](audit-siem.md) records for a browser request and an `unfold-mcp` request over HTTP. Without `trustedProxies`, or from a peer that is not listed, the header is ignored, because any client can write it. List only the proxies, such as the ingress controller's pod network, never `0.0.0.0/0`: a listed range whose other addresses reach Unfold directly lets those clients choose their own address.

### Behind an access gateway

An access gateway is an identity-aware proxy, such as Cloudflare Access, that makes a browser sign in before a request reaches Unfold. The browser passes it and then signs in to Unfold as usual. A client that is not a browser gets the gateway's redirect instead of the Unfold API, so decide per client how it gets through:

| Client | Through the gateway |
| --- | --- |
| Browser | Signs in to the gateway, then to Unfold |
| VS Code extension | Sends the request headers a person stores with **Unfold: Set Access Gateway Headers** ([extension guide](../../extensions/vscode/README.md#connect-through-an-access-gateway), [ADR 0074](../adrs/0074-the-editor-sends-access-gateway-headers-a-person-stores-for-one-workbench.md)). Give the gateway a credential it accepts in headers, such as a service token, and a policy that admits it |
| VS Code's Agents window | Takes no headers. It dials the workbench's WebSocket address itself with its connection token, so it does not pass |

Every other client that calls the workbench without a browser, such as `unfold-mcp` over HTTP or an identity provider's SCIM calls, meets the same redirect unless the gateway exempts its path or the client sends a credential the gateway accepts.

The gateway's credential admits a client to the gateway and nothing more: Unfold still asks every request for its own sign-in, and its roles, Tenants and audit are unchanged. A service token is shared by everyone who holds it, so rotate it when someone who had it leaves.

## Security headers

Every response starts with these headers; a route may set a stricter `Content-Security-Policy` of its own, such as the sandboxed policy on retained evidence files, but never removes one.

| Header | Value |
| --- | --- |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `X-Frame-Options` | `DENY` |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains`, only when `baseUrl` is https |

`Strict-Transport-Security` tells a browser to reach the host only over HTTPS for `max-age` seconds, two years by default, and with `includeSubDomains` every host below it too. Unfold sends it when `baseUrl` starts with `https://` and never for an http `baseUrl`, where browsers ignore it. The top-level `hsts` setting changes it; in the chart it is `config.hsts`:

```json
"hsts": { "maxAge": 63072000, "includeSubDomains": true, "preload": false }
```

* `"hsts": false` sends no header, for a host whose subdomains still serve plain HTTP; `maxAge` and `includeSubDomains` alone narrow it.
* `preload` is off unless you set it. It adds `preload`, which asks browser vendors to ship the host in their built-in HTTPS-only list once you submit it at hstspreload.org. That list covers the whole registrable domain and every subdomain, and leaving it takes months, so set it only when the domain's owner decides every host under it is HTTPS for good. Unfold refuses `preload` without `includeSubDomains` or with a `maxAge` under one year.
* An explicit `hsts` with an http `baseUrl` stops startup.

## Proving people to Ploeg

Without this, Unfold calls Ploeg with its consumer token and names the person in `X-Ploeg-Actor`, which Ploeg records as *asserted*. With `ploeg.personTokens`, Unfold also sends a short-lived token the identity provider issued for that person, and Ploeg records the change as *proven* ([Unfold ADR 0055](../adrs/0055-unfold-proves-the-person-to-ploeg-with-a-token-exchanged-from-their-sign-in.md), Ploeg ADR-0150, [RFC-0011](../../../../docs/design/rfc-0011-every-agent-action-names-its-person.md)). It needs single sign-on (`auth.oidc`) and a Ploeg release that accepts `X-Ploeg-Person-Token`.

```json
"ploeg": {
  "url": "https://ploeg.internal.example",
  "tokenEnv": "PLOEG_OPERATOR_UNFOLD_TOKEN",
  "personTokens": {
    "tokenUrl": "https://authentik.example/application/o/token/",
    "clientId": "unfold-exchange",
    "clientSecretEnv": "UNFOLD_EXCHANGE_CLIENT_SECRET",
    "audience": "ploeg-for-unfold"
  }
}
```

| Key | Meaning |
| --- | --- |
| `tokenUrl` | The identity provider's token endpoint. Authentik serves one for all applications at `/application/o/token/` |
| `clientId` | A confidential client allowed only the token exchange grant, which federates the providers people sign in to Unfold with: the browser's and the one `UNFOLD_MCP_ISSUER` names for `unfold-mcp` over HTTP |
| `clientSecretEnv` | The environment variable holding that client's secret. At the estate it comes from OpenBao `authentik/unfold-exchange-oidc`, key `client_secret`, through the credentials Secret |
| `audience` | The exchange's target: the provider whose tokens Ploeg accepts for Unfold, such as `ploeg-for-unfold` |

Unfold refuses to start when `clientSecretEnv` is unset, or when `auth.oidc` is missing.

What Unfold does with it:

* At sign-in it keeps the person's access token, and the refresh token when the provider returns one, encrypted in its store and bound to that browser login. Signing out deletes them; store upkeep deletes them once the login expires. The browser never sees them.
* Before each change it makes in Ploeg for a person, it exchanges the access token (`grant_type` `urn:ietf:params:oauth:grant-type:token-exchange`, `subject_token_type` access token, `audience` as configured) and sends the result as `X-Ploeg-Person-Token` beside the usual headers. It reuses the result until 30 seconds before it expires. Reads carry no person token.
* A change through `unfold-mcp` over HTTP exchanges the access token of that request instead, once per request; Unfold neither keeps nor refreshes it. The Agents-window chat's tools use the person's kept sign-in.
* A provider may answer a plain exchange with an opaque token, which Ploeg cannot verify; Zitadel does. Unfold then asks once more with `requested_token_type` `urn:ietf:params:oauth:token-type:jwt`, and asks for a JWT at once from then on. A provider that has only opaque tokens to give leaves the change unproven, and the Status page points to the person-token settings.
* When it cannot get a token, the change goes out as before, with the person named by Unfold, and the Status page tells that person in plain words. An expired access token is refreshed first when a refresh token is kept.

What the identity provider and Ploeg need, with Authentik as the example. For Zitadel, a script sets up both sides ([Set up sign-in with Zitadel](../../../../docs/how-to/set-up-sign-in-with-zitadel.md)):

* **The sign-in provider.** Authentik exchanges only an access token it still holds. Its access tokens last as long as the provider's access token validity (one hour by default), and Unfold sessions last `sessionHours` (twelve by default). For proof to last the whole session, allow the `refresh_token` grant on the provider, give it the `offline_access` scope mapping and add `offline_access` to `auth.oidc.scopes`. Without that, proof lapses an hour after sign-in, and the Status page asks the person to sign in again.
* **Ploeg.** Unfold's consumer in `PLOEG_OPERATOR_CONSUMERS` lists `"audiences": ["ploeg-for-unfold"]`. `PLOEG_OPERATOR_PERSON_ISSUER` is the issuer of the exchanged tokens; for Authentik's global issuer that is `https://authentik.example/`. Set `PLOEG_OPERATOR_PERSON_SUBJECT_NAMESPACE` to Unfold's account namespace: `auth.oidc.subjectNamespace`, or `auth.oidc.issuer` when that is unset. Ploeg derives the person's id from that namespace and the token's subject. That id must equal the Unfold account id Unfold puts in `X-Ploeg-Actor`, or Ploeg refuses every change with `actor_conflict`.
* **The same subject.** The target provider must issue the same `sub` for a person as the sign-in provider; Authentik's default subject mode, a hashed user id, does. Unfold checks it and sends no token for another subject.

### When Ploeg refuses changes without proof

Ploeg's `PLOEG_OPERATOR_ATTRIBUTION` decides what happens to a change that carries no person token (Ploeg ADR-0171). Under `asserted`, Ploeg accepts it, records it as named by Unfold and answers with a `Warning: 299` header; Unfold logs each distinct warning once as `ploeg.warning`. Under `proven`, Ploeg refuses every operator change other than a read without a verified person token, answers 403 `person_token_required`, changes nothing and writes an `operator.attribution_refused` audit row. Reads stay open either way.

What Unfold does under `proven`:

* Every refused change answers `ploeg_person_unproven` with a message that tells the person to sign out and sign in again, whichever route made it: an approval, a note, an Ask, a chat message, an admission or context. The Status page's person-proof line then turns degraded with `gap` `required`, also without `ploeg.personTokens`, and recovers at that person's next accepted change. Unfold logs `ploeg.person_unproven` once. Without `ploeg.personTokens` that line asks for them; with them set, it says the most likely gap: a sign-in that expired and could not be refreshed (see the sign-in provider above) or a change made without a person, or, for a token Ploeg rejected, to compare issuer, audience and subject namespace.
* A person token Ploeg rejects with 401 `invalid_token` is sent once more without the token, as under `asserted`, and the refusal that follows keeps Ploeg's reason for the rejection. Ploeg does not report its attribution mode (its version route names only its release and contracts), so Unfold learns it from the first `person_token_required` and from then on returns a rejected token's 401 as it is, without the retry.

Unfold cannot check Ploeg's mode when it starts, for the same reason. The Unfold chart checks it instead: it sets `ploeg.operator.attribution: asserted` and refuses to render a resolved `proven` without `config.ploeg.personTokens`.

Moving to Ploeg chart 0.3.0, whose empty `operator.attribution` resolves to `proven`, needs either `ploeg.operator.attribution: asserted` (the Unfold chart's default) or person tokens on both sides:

| Where | Setting |
| --- | --- |
| Unfold | `config.ploeg.personTokens` as above, with `auth.oidc` |
| Ploeg chart | `ploeg.operator.personTokens.issuer` (and `subjectNamespace` when it differs from the issuer), which the chart renders as `PLOEG_OPERATOR_PERSON_ISSUER` and its siblings |
| Ploeg chart | `audiences: [ploeg-for-unfold]` on Unfold's entry in `ploeg.operator.consumers` |
| Ploeg chart | `ploeg.operator.attribution: proven`, or empty from 0.3.0 |

Ploeg's chart refuses to render `proven` with consumers and no `operator.personTokens`. Changes Unfold makes without a person (its own background reads that write a record) carry no person token, so Ploeg refuses them under `proven`; Ploeg has not yet decided how such a caller is attributed.

## Linking GitLab

On gitlab.com `links.gitlab: {}` is enough: people approve Unfold's own application there. On a GitLab of your own, or to have people approve an application of yours, register one per workbench in GitLab, under your user or the group that owns the repositories ([GitLab OAuth applications](https://docs.gitlab.com/integration/oauth_provider/)): redirect URI `<baseUrl>/api/links/gitlab/callback`, confidential off, **Device authorization grant** on, scope `read_api`, and `api` when an Owner should [connect whole groups](task-connections.md#connect-gitlab-and-register-projects) by approving it too. The application ID is not a secret. Put it in the profile as `links.gitlab.clientId`, or export `UNFOLD_GITLAB_CLIENT_ID`, and set `links.gitlab.baseUrl` for a self-hosted GitLab. `baseUrl` on the workbench must match what the browser uses, because it forms the redirect URI.

Each person then opens Settings › Connections, chooses **GitLab** under **Your own accounts** and then **Link GitLab**, and approves once. Your own application sends them back over its redirect URI; Unfold's own on gitlab.com opens in a new tab and needs no address to return to (device authorization grant, RFC 8628). From then on Unfold reads with their token what they may see there: whether they maintain a repository, what a merge request changes, and the issues of a project they may hand out. It never clones a repository. The person can unlink at any time, which also revokes the tokens at GitLab.

## Kubernetes

Deployment assets live under `ops/helm/unfold`, and its [README](../../ops/helm/unfold/README.md) lists what an install needs. The chart defaults to the public release image on `ghcr.io`; to use your own build, publish it to an authorized registry and configure an explicit tag or digest in values. The supplied configuration is an example, not the user's actual cluster inventory.

Validate manifests before installation:

```sh
helm lint ops/helm/unfold
helm template unfold ops/helm/unfold > /tmp/unfold-rendered.yaml
```

The chart defaults to **demo** mode. Copy `ops/helm/unfold/values.live.example.yaml` to a private `values.live.local.yaml` and replace its example forge, gateway/model, network selectors and the Ploeg settings under `ploeg:`, which configure the Ploeg release the chart carries ([chart README](../../ops/helm/unfold/README.md#ploeg)). Leave the image alone: a published chart already names it by its released digest. Configure `credentialsSecret` in the application namespace with the environment variables listed above. Put Unfold's Ploeg consumer token there under the name `config.ploeg.tokenEnv` gives; the gateway master key belongs to Ploeg. To give a credential its own Secret, and so its own RBAC and rotation, name it in `credentialRefs` (`{ENV_NAME: {name, key}}`), or let `externalSecrets` render an ExternalSecret per credential from a SecretStore or ClusterSecretStore; either wins over the same name in `credentialsSecret`, which stays mounted. In live mode the chart refuses a store key on the data volume while `storeKey.allowFileOnDataVolume` is `false`: set `storeKey.existingSecret` or `externalSecrets.storeKey` ([The store key](storage.md#the-store-key)). The [chart README](../../ops/helm/unfold/README.md#secrets-and-the-store-key) lists every value.

For the default SQLite installation use **one application replica** with persistent storage and the chart's `Recreate` rollout strategy. Unfold needs no rights on the cluster: Ploeg starts the agents.

To qualify a separate PostgreSQL deployment, follow [the high availability guide](high-availability.md).

With one replica and `Recreate`, every second of a restart is downtime, so the chart keeps it short. The startup probe checks `/healthz` every second for up to 60 seconds, and the readiness probe checks `/readyz` every second, so the pod receives traffic about a second after the server listens instead of up to ten. On `SIGTERM` the server closes; when closing takes longer than 10 seconds it logs `server.shutdown_deadline` and exits with status 1. The pod's `terminationGracePeriodSeconds` is 20, which leaves room for that deadline. There is no `preStop` sleep: it exists to let another pod take over the traffic, and with one replica there is none. Idle HTTP keep-alive connections stay open for 75 seconds (Node's default is 5), so the proxy in front of the workbench is less likely to reuse a connection Node is closing; a proxy whose upstream idle timeout is shorter than 75 seconds avoids that race entirely. Each start logs `server.ready` with `bootMs`, the milliseconds from process start to listening.

Before `helm upgrade` stops the running version, the chart starts the new one next to it with the new settings and an empty data directory. A version that does not start fails the upgrade while the old one keeps serving, and `kubectl logs <release>-start-check` says why ([start check on upgrade](../../ops/helm/unfold/README.md#start-check-on-upgrade)).

Unfold asks the connected Ploeg which contract majors it serves (`GET /api/v1/operator/version`) at start and every minute. When Ploeg does not serve one Unfold requires, Unfold logs `ploeg.contract_incompatible` once with both versions and pauses managed actions: every call to Ploeg is refused before it is sent with 503 `ploeg_contract_incompatible`, and every page shows a banner saying Ploeg's version does not match. Unfold stays ready, so the pages and Unfold's own data stay reachable while you fix the pair; read the state from `ploegContract` on `/healthz` or `GET /api/status`. Agents that run meanwhile go on, because Ploeg runs them. A Ploeg that cannot be reached keeps the last answer and logs `ploeg.version_unreadable`, because an outage is not an incompatibility. A Ploeg without the route predates it and counts as serving major 1 of every contract. An Unfold release supports the Ploeg it carries and the Ploeg minor before it ([system ADR-0044](../../../../docs/adr/adr-0044-unfold-refuses-a-ploeg-that-does-not-serve-the-contract-majors-it-requires.md)): deploy Ploeg and Unfold from one Unfold release, which the chart does by default.

A Ploeg of another release than the one in Unfold's chart is fine within the tested range: [which Ploegs Unfold works with](../../../../docs/operations/compatibility.md#which-ploegs-unfold-works-with). What an older one cannot do yet is refused before anything is sent, with 501 `ploeg_feature_missing` and the release that adds it.

The chart mounts the application volume at `/data` and stores application state in `/data/workbench`. The non-root process creates that private subdirectory with mode `0700`; it does not change permissions on the storage driver's volume root. Let Unfold [back its database up to a bucket](storage.md#backups). Without one, back up the entire application directory, including `unfold.sqlite`, its `unfold.sqlite.key` encryption key and retained evidence. When upgrading an existing deployment that stored state directly in `/data`, stop the application and move its complete state into `/data/workbench` with ownership matching the chart's application UID before starting the new version. An empty application directory initializes a new instance; the chart does not migrate existing state automatically.

Review the live render with the deployment's own values:

```sh
helm lint ops/helm/unfold -f values.live.local.yaml
helm template unfold ops/helm/unfold --namespace unfold -f values.live.local.yaml > /tmp/unfold-live.yaml
```

After preparing images, persistent storage and Secret references, render the configuration for review. Apply desired state through the deployment repository's GitOps reconciliation:

```sh
mise exec -- helm template unfold ops/helm/unfold --namespace unfold -f values.live.local.yaml
```

### Testing each upgrade with Flux

The chart's Helm test hook checks a fresh install or upgrade through the workbench Service: `/readyz` answers with the chart's `appVersion`, `/healthz` reports a compatible Ploeg contract (skipped when Unfold has no Ploeg connection) and the sign-in methods answer without credentials. The [chart README](../../ops/helm/unfold/README.md#smoke-test) lists each check and the `tests.*` values. Run it by hand with `helm test unfold -n unfold --logs`. In a Flux [HelmRelease](https://fluxcd.io/flux/components/helm/helmreleases/#test-configuration), `spec.test.enable: true` runs it after every install and upgrade; with `spec.test.ignoreFailures` left `false`, a failed test fails the release. To roll back a failed upgrade, configure `spec.upgrade.remediation` too, for example `retries: 1` with the default `strategy: rollback`; without remediation Flux leaves the failed release in place and reports it. The test ends within two minutes, inside Flux's default test timeout.

```yaml
spec:
  test:
    enable: true
  upgrade:
    remediation:
      retries: 1
```

Before a team rollout, start one small Work Item on the target installation and follow it to its pull request, restart Unfold while it runs, and check its settled spend. Record the image digest, Kubernetes version, gateway version and result in [validation](../validation.md). No automated chart command deploys this application.

## Routine intervention and recovery

- To steer a running agent, leave a note for its next Run or correct it from the Work Item's page. To work on it yourself, choose **Take control**.
- If a reviewer requests changes or gives no conclusive approval, Ploeg opens the next Round within the budget and stops when it runs out. Read the findings and decide what happens next.
- Restarting Unfold stops no agent. An attached Agents window resumes on its own after a restart: the workbench remembers it, gives it fresh snapshots and keeps which windows were active in each session. Nothing it saw before the restart is replayed out of order ([API contract](../contracts/api.md)).
- When a Work Item stops, its page says why and what to do. **Try again** starts a new attempt of the same Work Item.
- Unfold [backs its database up to a bucket](storage.md#backups) by itself. Without one, use a SQLite-aware snapshot or stop the single server before copying the database and associated files. Test restore before relying on it.

## Attaching VS Code as an agent host client

The workbench serves the Agent Host Protocol on its own port. With the Unfold extension, attaching takes one step: sign in with **Unfold: Connect to Workbench**, and Unfold appears in VS Code's Agents window within seconds, without a reload. The extension adds an entry for the workbench to `chat.remoteAgentHosts` in the default profile's user `settings.json`, because that setting is application-scoped and the Agents window reads it from there whichever profile a window uses. VS Code 1.141 registers the setting only in the Agents window, so an editor window cannot write it through the configuration API. The extension edits the file instead, keeping comments, other settings and indentation, and replaces it in one atomic rename. Where the setting is registered, the extension uses the configuration API instead. **Unfold: Connect VS Code Agents Window** does the same on demand and offers to open the Agents window. Running it again changes nothing when the entry and its token are still good. The entry is named `Unfold`; when the file holds entries for more than one workbench, each is named `Unfold (<host>)`, and a name the person changed is kept.

The connection token sits in that setting in plain text, because VS Code 1.144 reads it only from there. `chat.remoteAgentHosts` is application-scoped without `ignoreSync`, so Settings Sync would upload it. Before the extension writes a token there, it adds `chat.remoteAgentHosts` to `settingsSync.ignoredSettings`, which is application-scoped too and lives in the same file; the line stays after sign-out. The extension also keeps a copy in VS Code's SecretStorage and reuses it while the workbench still accepts it and the entry was never synced. It mints a new one when the workbench has rejected the old one, or when the old one sat in `chat.remoteAgentHosts` before the ignore was there, and revokes the token it replaced. If `settings.json` cannot be parsed or written, the extension changes nothing, mints nothing, and offers **Copy address**. Set `unfold.agentHost.autoConnect` to `false` to stop the automatic step. A signed-in editor that is missing its entry is attached again when the extension starts. After attaching, the extension checks every 20 seconds whether an Agents window is connected with its token, through the `attached` list of `GET /api/agent-host`. The status bar shows **Unfold · Agents window ✓** or **Unfold · Agents window not connected**; clicking it offers to open the Agents window, reconnect, or [troubleshoot](#troubleshooting-the-agents-window).

From the browser, **VS Code** under **Your apps** on **Settings › Connections** (`#settings/editors`), then **Connect VS Code**, opens `vscode://unfold-hq.unfold-workbench/connect-agents-window?origin=<workbench>`. The extension adds the entry for that workbench, signing in first if it has to, and offers **Open Agents Window**; a link for another workbench than the one the extension uses asks before switching. Without the extension, the same card links the extension in VS Code's Extensions view, where a release candidate is a pre-release, and its Open VSX listing for a VSIX to install with **Extensions: Install from VSIX…**, and says to uninstall an older `webgrip.unfold` or `unfold-hq.unfold` first; **Copy address** mints a token only when clicked and copies `wss://…/?tkn=…` for **Sessions: Add Remote Agent Host…**.

Without the extension, or as a fallback, add the host by hand. Create a personal connection token:

```sh
curl -sS -X POST -H 'X-Unfold-Request: 1' -H 'Content-Type: application/json' -b "$COOKIE" \
  http://127.0.0.1:4080/api/agent-host/tokens -d '{"label":"laptop"}'
```

The response contains `address` and a ready-made `vscodeSetting.entry` with the token. In the Agents window, run **Sessions: Add Remote Agent Host…** and paste the address with the token as a `tkn` query parameter, for example `wss://unfold.example.com/?tkn=<token>`. You can also add the entry to `chat.remoteAgentHosts` in your user `settings.json` yourself.

**Start with the agent Unfold.** Choose **New** and pick the agent **Unfold**, a chat. The Agents window asks for a workspace before any session, so open **Workspace ▾ › Folders (Unfold)** and pick any repository: the chat does not use it. Ask it what is running, what waits for you or why a Work Item stopped. It reads through the `unfold-mcp` tools and answers with the reason and the fix. When you want something done, such as handing a task to a Team, answering a question, retrying, stopping or approving a Work Item, it shows the action with its effect and cost, and acts only after you choose **Allow**. Each message is paid from the chat allowance of the Team picked in the composer, and every answer ends with what is left of it. Ploeg holds a fixed amount per message when it admits it and settles that hold to the actual cost afterwards, so the line says how much is still held, for example `$1.85 of $2.00 chat allowance left ($0.10 held until settled, at most $0.05 per message)`. What your own messages actually cost is under Chat in **Your usage** and in `unfold_my_usage`. The sessions list groups a chat under `Ploeg · <team>`, the Team that pays. A message refused with `chat_unconfigured` names that Team: Ploeg needs a `(team, ask)` managed inference policy for it (Ploeg ADR-0128) ([ADR 0049](../adrs/0049-the-agents-window-has-an-unfold-chat-that-reads-and-acts-on-confirm.md)). The chat is the only thing a person starts from here. Starting an **Unfold teams** session is refused with where to start work instead: in Unfold, in a tracker or through the chat.

**Work Items appear in VS Code's agent sessions list**, grouped under **Unfold · <repository>** once a pull request says which one, and under **Ploeg · <team>** before that. Each shows its Rounds and Runs as they happen, and a Run opens as a chat of its own. They are read-only: pressing Stop, sending an instruction or answering a question goes through Unfold's page, the chat or your tracker, and a refused action says so in the chat. A terminal shows a Run's log; typing into it or opening a new terminal on the Unfold host is refused ([what the host refuses](../contracts/api.md#what-the-host-refuses)). Marking a session read or done is kept per person and changes nothing about the work itself.

Every other client attached with a token of the same person sees the same sessions. Tokens are bound to the person who created them and honour the same rules as the HTTP API. A token expires after `auth.sessionHours` without use; each connection or message renews it, but never past the absolute expiry of the browser login or editor credential that issued it, and a token no sign-in issued does not renew at all. Signing out, or the end of the sign-in that issued it, revokes it and closes its open connections. `DELETE /api/agent-host/tokens/<id>` revokes one token, where `<id>` is the token's SHA-256 digest. When you sign out, the extension revokes its token, removes the entry it wrote and leaves entries it did not issue. When it replaces a token the workbench rejected, it revokes the old one too ([ADR 0012](../adrs/0012-agent-host-protocol-host.md)).

The Unfold extension in [extensions/vscode](../../extensions/vscode/README.md) is the other way in. It shows Now, your tasks and the page of a Work Item inside the editor, with the same words and the same answers as the browser, and links GitLab through **Unfold: Linked Accounts**.

### Automations in the Agents window

VS Code's **Automations** view, in the Customizations sidebar, lists Unfold's tracker routes when the workbench has a live Ploeg connection and a Vikunja board whose task source sets `executionOwner: "ploeg"`. Each card reads `<board> → <team>`: assigning that team's tracker user to a task on the board makes Ploeg queue a Work Item, which Ploeg authorizes, budgets and runs. Every card shows as enabled: Ploeg cannot pause a route yet, so there is nothing to show as paused. The cards show as manual and have no **Run now**, **Edit** or **Delete**, and **New Automation** is unavailable for the Unfold host. An automation created in VS Code would start budgeted work on a schedule without Ploeg's authorization, so the host refuses it ([ADR 0012](../adrs/0012-agent-host-protocol-host.md#update-2026-10-10-automations)). To start tracker work, hand the task over from the Tasks page or assign it in Vikunja. The view needs `chat.automations.enabled`, which is on by default.

### Troubleshooting the Agents window

When the status bar says **not connected**, open the Agents window: it connects when it opens, and the status catches up within 20 seconds. If it still does not connect, check these in order:

1. In the Agents window, open the Output panel and choose the **Agent Host** channel. A `403` on the WebSocket upgrade means the workbench rejected the token: run **Unfold: Connect VS Code Agents Window**, which replaces a rejected token.
2. Open the user `settings.json` and look for the `chat.remoteAgentHosts` entry with your workbench's address. If it is missing, `unfold.agentHost.autoConnect` may be `false`, or the file could not be parsed. Unfold Insiders on VS Code 1.148 or later writes no entry: it registers the workbench while it runs, and the workbench then has a row under **Extensions** in VS Code's **Remote Environments** editor, whose **Troubleshoot Connection...** page shows the last connection step and its error. A `chat.remoteAgentHosts` entry gets no row there; it is managed from its own entry in the Agents window's environment picker ([Unfold in Remote Environments](../../extensions/vscode/README.md#unfold-in-remote-environments), read in [`remotesModel.ts:1446-1525`](https://github.com/microsoft/vscode/blob/1.149.0/src/vs/workbench/contrib/sessions/providers/remoteAgentHost/browser/remotesModel.ts#L1446-L1525) at 1.149.0). The diagnostic report that page copies lists every environment the window knows with its name and address, without the token; read it before it goes into a ticket.
3. Signed out of GitHub, a desktop Agents window opens when at least one connected agent can run without GitHub. Since VS Code 1.145 the window asks for GitHub sign-in only when every session type it has needs it ([`sessionsAuthGate.ts:46-59`](https://github.com/microsoft/vscode/blob/1.149.0/src/vs/workbench/services/sessions/browser/sessionsAuthGate.ts#L46-L59) at 1.149.0, [microsoft/vscode#345254](https://github.com/microsoft/vscode/issues/345254)). Unfold's agents list no protected resources and at least one model (`rootState` in [host.ts](../../src/ahp/host.ts)), which VS Code reads as needing no sign-in ([`baseAgentHostSessionsProvider.ts:830-835`](https://github.com/microsoft/vscode/blob/1.149.0/src/vs/workbench/contrib/sessions/providers/agentHost/browser/baseAgentHostSessionsProvider.ts#L830-L835)), so a person without a Copilot licence can follow Work Items there. VS Code for the Web still asks for GitHub sign-in before it shows anything (`isWeb` at [`sessionsAuthGate.ts:50-52`](https://github.com/microsoft/vscode/blob/1.149.0/src/vs/workbench/services/sessions/browser/sessionsAuthGate.ts#L50-L52)). VS Code decides this, not Unfold ([sign-in spike](../research/2026-10-10-ahp-sign-in-spike.md)). Not verified: a signed-out desktop Agents window with only Unfold connected has not been tried in a running VS Code, so whether the window waits for the Unfold host to connect before it decides is open.
4. A workbench behind a proxy must pass WebSocket upgrades on `/` or `/ahp`, with the `Origin` header unchanged.
5. With `auth.agentHostOriginMode` set to `enforce`, a `403` with `agent_host.origin_refused` in the workbench log means the page the client runs in is not an allowed origin; see [Who may open the WebSocket](#who-may-open-the-websocket).
6. When the sessions list shows no Work Items while the browser's Now page does, look in the workbench log for `agent_host.work_items_unlisted`: it gives the reason listing failed. Ask the agent Unfold "what is running?" to see the same Work Items, or the error, in the chat.

### Who may open the WebSocket

The upgrade carries the connection token in an `Authorization: Bearer <token>` header or in the `tkn` query parameter. VS Code 1.144's Agents window sends only `?tkn=`, because a browser WebSocket cannot set headers, so the query form stays supported. The first time a token arrives in the query, the workbench logs `agent_host.token_in_query` with the first 12 hex digits of its digest and the client's user agent, never the token. A query token can end up in the access log of every proxy and ingress in front of the workbench: configure them to log the path without the query string, or to drop the `tkn` parameter, on `/` and `/ahp`.

A request from a web page names that page in `Origin`. The allowed origins are `vscode-file://vscode-app`, the page origin VS Code's desktop Agents window loads from, and the workbench's own `baseUrl` origin. A request without `Origin` comes from a client that is not a web page and is accepted on its token. `auth.agentHostOrigins` replaces the default list, for example to add VS Code for the Web. Each entry is `scheme://host[:port]`; `"*"` accepts any page. In Kubernetes set both keys under the chart's `config.auth`.

`auth.agentHostOriginMode` decides what happens to any other origin:

| Mode | An origin outside the list |
| --- | --- |
| `report` (default) | Connects on its token. The workbench logs `agent_host.origin_unlisted` with the origin, once per origin per hour |
| `enforce` | Gets `403` and an `agent_host.origin_refused` log line |

Every connection still needs a valid token in either mode. To switch to `enforce`:

1. Leave the mode at `report` and connect an Agents window from each kind of client people use: desktop VS Code, Insiders and, if anyone uses it, VS Code for the Web.
2. Search the workbench log for `agent_host.origin_unlisted`. No lines means every client's origin is already allowed. Each line names an origin that would be refused.
3. Add every origin that belongs to a real client to `auth.agentHostOrigins`, keeping `vscode-file://vscode-app` in the list. An origin you do not recognise is the reason to enforce, so leave it out.
4. Set the mode and restart:

    ```json
    "auth": { "agentHostOrigins": ["vscode-file://vscode-app", "https://vscode.dev"], "agentHostOriginMode": "enforce" }
    ```

5. Watch for `agent_host.origin_refused`. A refused real client is fixed by adding its origin, or by setting the mode back to `report`.

## Ploeg's MCP server in VS Code

When Ploeg serves `ploeg-mcp` over HTTPS ([Ploeg's guide](../../../ploeg/docs/how-to/serve-ploeg-mcp-over-https.md)), set `UNFOLD_PLOEG_MCP_URL` and `UNFOLD_PLOEG_MCP_CLIENT_ID`, or the chart's `ploegMcp.url` and `ploegMcp.clientId` ([chart README](../../ops/helm/unfold/README.md#the-ploeg-mcp-server-for-editors)). Both are public values, so they belong in plain configuration, not in a Secret. `GET /api/mcp-servers` then names the server to every signed-in person ([API contract](../contracts/api.md#mcp-servers-for-editors)). The VS Code extension provides it to chat by URL, and VS Code signs the person in through the browser ([extension README](../../extensions/vscode/README.md#use-ploegs-tools-in-vs-code-chat)). For example `https://mcp-ploeg.example.com/mcp` and `ploeg-mcp`; the values for a deployment live in its own desired state, not here.

The identity provider's client must allow VS Code's redirect URIs, `http://127.0.0.1:33418` and `https://vscode.dev/redirect`. Unfold never sees the person's Ploeg token.

## Private Desktop sync

Start with a test workspace and a single server writer. The feature is off by default and unavailable in demo mode. Use HTTPS and a trusted installation. Exclude the [private endpoint](../contracts/api.md#private-desktop-chats) from request and response logging. The application decrypts messages for the owner and for managed inference. The operator controls the server and can access plaintext. Local masking cannot detect every secret.

1. Provision three independent resources. Set `UNFOLD_DESKTOP_CHAT_DB` to an absolute path for the encrypted SQLite store. Set `UNFOLD_DESKTOP_CHAT_LEDGER` to a separate durable path for the current digests and wrapped keys. Supply `UNFOLD_DESKTOP_CHAT_KEY` from the installation secret store as an independent 32-byte key. Restrict both files to the service account. Keep the ledger outside database backups and rollback images.
2. Upgrade the server, then the matching Desktop build with plugin 0.14.0. Confirm one workspace explicitly. Check that the owner can read a synthetic message with Desktop closed and cancel a follow-up. Sign in as a second person and check that the copy stays private.
3. For managed chats, configure the [gateway](configuration.md) and `litellm.desktopModels` as a map from Ploeg Team IDs to arrays of model aliases. Each selection also needs a fresh matching Ploeg grant. Managed chats use the last 20 copied entries and have no tools. No gateway key goes to Desktop. The existing provider accounts keep their own permissions.
4. To disable optional Team reporting set `UNFOLD_INSIGHT_EVENTS` to `off`. Desktop telemetry consent and the account setting under **Agent sessions → Desktop measurements** are required too. Enforced tenancy disables these measurements. For regular chats the project Team or an unambiguous single Team determines attribution. Weekly cohorts use the first sync date and at most 30 days of observations. Estimated token coverage can be incomplete. Claude estimates remain separate from settled spend.

Rotate the wrapping key by mounting the old key as `UNFOLD_DESKTOP_CHAT_KEY_PREVIOUS` for one successful start under the new key. Remove the previous key after checking access. Never restore an older ledger alongside chat data. A stale snapshot cannot pass the current digest check and is discarded. Loss of the ledger makes copies unavailable. Recover the current ledger before starting. If it is lost, start with new empty stores and require explicit relinking. Keep local history intact. Follow [ADR 0119](../adrs/0119-desktop-chat-history-is-private-to-its-owner.md#decision-outcome).

For rollback, restart with `UNFOLD_DESKTOP_CHAT_READ_ONLY=1` to cancel waiting messages and block new sync and acceptance. Check outstanding admissions against Ploeg before removing the server feature. Read, reconcile and erase remain available. Never replay a message with an uncertain outcome. Revoke a Desktop sign-in to retire the binding. Encrypted entries expire individually at 30 days and undelivered text at 24 hours. The server checks expiry on access and every minute.
