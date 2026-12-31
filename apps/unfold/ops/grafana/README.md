# Unfold insight dashboards

[`unfold-insight.json`](unfold-insight.json) is the Grafana dashboard for the product events [RFC-0001](../../../../docs/design/rfc-0001-product-events-and-confusion-signals.md) exports from Unfold. It carries the stat panels and tables of the RFC's illustration (`docs/design/img/insight-tables.png`): median time to resolve, tabs per decision, undo rate, regret rate, a per-path table and confusion signals per screen, plus a table of the daily rollup. It shows stat panels and tables rather than time series, because each question has one current value.

## Import

The owner's staging cluster provisions dashboards; this repository only supplies the JSON for it to import. In Grafana, open **Dashboards → New → Import**, upload the file, and pick the VictoriaLogs datasource for `logsDatasource`. The dashboard uid is `unfold-insight`, so a provisioning job can pin it. Do not provision it from here: production desired state lives in the owner's cluster repository.

## Variables

| Variable | What it does |
| --- | --- |
| `logsDatasource` | The VictoriaLogs datasource. |
| `sink` | How the events reached VictoriaLogs. Alloy's `faro.receiver` stores the attributes as `event_data_*` keys in a logfmt message; an OTLP collector stores them as `attributes.*` fields. Each choice renames them to the same names, so every query works with either sink. |
| `min_people` | The fewest distinct people a cell needs before it is shown. It is a hidden constant, 5 by default. |

## Data

The **Screens and link-outs** row reads the two events the browser sends today, `screen.viewed` and `link_out.opened`. `UNFOLD_INSIGHT_EXPORT_LEVEL=events` fills the Needs-you row: each event carries `actor`, `work_item.id`, `screen`, its catalogue properties and `at_ms`. The median time to resolve is computed from `at_ms`, because Faro events get the time they arrived at VictoriaLogs as `_time`. `aggregate`, the default, sends only finished days to the domain `unfold.insight.daily`, with `count` and `actors` and no actor hash; only the **Events per day** table reads them.

The queries were checked against Alloy 1.20 `faro.receiver`, an OTLP receiver and VictoriaLogs 1.53, using the owner's staging cluster's `alloy-gateway` pipeline and 7 synthetic people. VictoriaLogs keeps 30 days on the owner's staging cluster, so the dashboard's window is the last 30 days.

## Suppression

A cell or table row is empty unless at least `min_people` distinct people contributed to it. An empty panel reads "No data yet, or too few people", because Grafana cannot put the variable into that text and a query cannot tell the two cases apart once the filter has run. Each query does this with a `filter people:>=${min_people}` stage after counting distinct actors, the way the other DevEx dashboards do, so a small team's events never identify a person. On an instance with a single user every cell stays empty at the default. Lower `min_people` only where the instance's users have agreed to it.

## Desktop performance

Desktop users opt in with **Share desktop performance with Unfold**. Choose separately for each signed-in server account. With multiple servers connected, only actions tied to a specific project server are eligible. App-wide measurements pause. Live single-tenant installations with product events enabled accept samples from operators and admins. Demo mode, enforced tenancy and viewer accounts cannot post. The server checks the current choice on every batch and deletes that account's buckets on withdrawal. A disconnected device can lose a batch. Counts are observations, not billing or audit records.

The plugin reads consent through GET /api/insight/desktop. POST on that route changes the choice or submits at most 50 action, outcome and millisecond triples with the current revision. The payload limit is 32 KiB and the existing per-person insight limit applies. The server aggregates by UTC day, pseudonymous account, action, outcome and duration rounded up to 1 ms below 100 ms, 10 ms below one second and 100 ms thereafter. It keeps today plus seven prior days. It never sends these buckets to the general product event export.

The central Grafana dashboards use two Prometheus-compatible instant-query sources. Enable OAuth forwarding and GET for each. Set UNFOLD_GRAFANA_ISSUER to the trusted HTTPS Grafana client issuer on the same origin as the workbench identity provider and UNFOLD_GRAFANA_AUDIENCE to its audience. The provider must sign access tokens and issue the same stable subject across these clients. Different subjects fail closed. Only existing enabled SSO accounts can query. No user selector, email fallback, service credentials or arbitrary PromQL are supported. Disable query caching and dashboard snapshots for private data.

- Append /api/v1/query?query=desktop_summary to /api/insight/desktop/mine for the caller's counts and p95 over today and six preceding UTC days.
- Append the same suffix to /api/insight/desktop/shared for seven complete UTC days. Each action and outcome requires five distinct accounts. Empty results mean no eligible samples.

Session selection measures until the sidebar observes the selected session plus a frame estimate. Chat and CLI measure the folder launcher up to session creation. The input sample uses a trusted input event and two animation frames, at most once per second. These estimates do not measure display hardware latency or model response time.
