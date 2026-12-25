---
type: how-to
audience: [owner, operator, integrator]
owner: unfold
last_verified: 2026-12-25
verified_by: "Written with the implementation on branch feat/focus-cost-export, Parquet added on feat/focus-parquet-export: src/focus-export.ts, the /api/ploeg/cost-export route in src/http.ts and the Insights button in public/ploeg-activity.js. test/focus-export.test.ts checks every exported file against the FOCUS 1.4 Cost and Usage column table and rules, read on 2026-10-30 from tag v1.4 (commit f1eeb30, 2026-06-05) of github.com/FinOps-Open-Cost-and-Usage-Spec/FOCUS_Spec and from focus.finops.org/docs/specification/v1-4/. The Parquet tests read every written file back with hyparquet and compare it with the CSV; a written file was also read with pyarrow and DuckDB by hand on 2026-10-30. Not loaded into a FinOps tool, and not run through the FinOps Foundation's focus-validator. The billing system section was written with src/cost-export-readers.ts on 2026-11-17 and checked by test/cost-export-readers.test.ts against a fake API server; no real TokenReview was made."
---

# Export AI cost per Client (FinOps FOCUS)

Unfold can write the model cost of your agents' work as a [FinOps FOCUS](https://focus.finops.org/) 1.4 file. FOCUS is the open format FinOps tools read for cloud bills, so you can load your AI spend next to your cloud spend and charge it back to each Client. One row is one Run's model usage on one day, or one Work Item's usage on one day, with the Client and Tenant it belongs to.

The export is figures, not a charge. Unfold sends nothing anywhere: you download the file, or a tool fetches it from the API.

## Who can export

Operators and administrators, and the billing systems configured as cost export readers ([below](#read-the-export-from-a-billing-system)). A viewer gets 403. The rows cover only the Teams your account reaches in Ploeg, and, while `tenancy.enforce` is on, only the Tenants and Clients your memberships reach, the same as the Deliveries ledger on Insights. In demo mode the export has no rows: the demo makes no model calls, so it has no cost. The file says so in the `X-Unfold-Demo: true` header.

## Download it from Insights

Open **Insights**. The **Deliveries** section has **Cost per month (FOCUS)** with two downloads next to **Download CSV**: **CSV** for a spreadsheet and **Parquet** for a data tool such as DuckDB or BigQuery. Choose the calendar month (UTC) in the list before them: this month so far, or one of the twelve before it. Both files hold that month's settled cost per Run, in US$. When the file is saved, the page says what it adds up to and which Runs it leaves out. For another period, one Client, another currency or JSON Lines, use the API.

## Fetch it from the API

```sh
curl -H "Cookie: …" "https://unfold.example/api/ploeg/cost-export?month=2026-10&client=acme&format=csv" -o acme-2026-10.csv
```

| Parameter | Values | Default |
| --- | --- | --- |
| `month` | A UTC calendar month, `YYYY-MM` | The current month |
| `from`, `to` | UTC dates `YYYY-MM-DD`; `from` is included, `to` is not; at most 366 days | Instead of `month` |
| `tenant`, `client` | Keep only one Tenant's or one Client's rows | All you reach |
| `granularity` | `run`: one row per Run. `work-item`: one row per Work Item per day | `run` |
| `unsettled` | `exclude` or `include` (see below) | `exclude` |
| `currency` | `USD` or `EUR` | `USD` |
| `usdToEur` | The euros one US dollar buys, such as `0.9210`. Required with `currency=EUR` | None |
| `provider` | The model provider, such as `Anthropic`, when you know all usage went there | `unknown` |
| `format` | `csv`, `jsonl` or `parquet` | `csv` |
| `linkedSessions` | `exclude` or `include`: add the recorded Claude Code estimate of Linked Sessions ([below](#linked-session-estimates)) | `exclude` |

A wrong value answers 400 `cost_export_filter` with the reason. The [API contract](../contracts/api.md) and [OpenAPI document](../contracts/openapi.yaml) describe the route.

The response headers say what the file adds up to and what it leaves out:

| Header | Meaning |
| --- | --- |
| `X-Unfold-Focus-Version` | `1.4` |
| `X-Unfold-Billed-Cost` | The sum of `BilledCost` over every row, in the currency of the file |
| `X-Unfold-Settled-Runs` | Runs in the period with a settled cost |
| `X-Unfold-Free-Runs` | Settled Runs that cost 0 although a model answered them: the model is free, or the gateway has no price for it |
| `X-Unfold-Unsettled-Runs` | Runs in the period whose cost is not settled yet |
| `X-Unfold-Unreported-Runs` | Runs that finished without reporting a cost. They have no row |
| `X-Unfold-Unowned-Work-Items` | Work Items whose repository is registered to more than one owner. They have no row |
| `X-Unfold-Truncated` | `true` when Unfold stopped after 10,000 Work Items with activity since the period began, or, with `linkedSessions=include`, after 2000 Linked Sessions or 500 of their Work Items. The file is then incomplete. Ploeg lists the newest activity first, so the oldest work is what is missing, and a shorter period does not help unless it begins later. An export of a month further back takes longer, because Unfold reads past everything that came after it |
| `X-Unfold-Linked-Session-Rows` | With `linkedSessions=include`: how many Linked Session rows the file has |

## Compare it with the invoice of your model provider

Ploeg settles each Run at what the model gateway charged its key, so the total of a month matches the gateway's own spend log for the same Runs. The invoice of the provider can differ, for these reasons:

- **A model without a price in the gateway** costs 0 in the file, whatever the provider charges. [Self-host the whole stack](../../../../docs/how-to/self-host-the-whole-stack.md) says how to give every alias a price.
- **Runs the gateway booked nothing for** have no row. Usually they stopped before the model answered. When it is most of your Runs, check that the gateway keeps its spend log.
- **Sessions and questions to Ask** use the same gateway and are on the invoice, but they are not part of a Work Item, so they are not in this file.
- **The day a Run counts on** is the UTC day it finished. A Run that worked across midnight on the last day of a month is in the next month's file, while the provider splits it.
- **Taxes, credits and discounts** of the provider are not in the gateway's prices.

## Read the export from a billing system

A billing job that runs in the same Kubernetes cluster as Unfold can fetch the export as itself, without a person's sign-in and without a secret anyone has to create ([ADR 0071](../adrs/0071-a-billing-system-reads-the-cost-export-with-its-own-service-account-token.md), proposed). The job presents a projected service account token; Unfold asks the API server who it belongs to with a TokenReview.

1. Give the job its own service account, such as `focus-reader` in namespace `billing`.
2. List it in the configuration (with the Helm chart, under `config`):

    ```yaml
    costExportReaders:
      - id: billing
        serviceAccount: billing/focus-reader
        audience: unfold-cost-export
        tenant: default
        teams: [delivery]
    ```

    `audience` is a name you choose; the job's token must carry it, and no other reader's token does. `tenant` is the one Tenant whose cost the job reads, and `teams` the Ploeg Teams. With this list set, the chart lets the workbench's service account create TokenReviews (a ClusterRole and ClusterRoleBinding named `<namespace>-<release>-reader-tokens`). The [configuration reference](configuration.md#costexportreaders) lists every key.

3. Mount a projected token for that audience in the job's Pod and send it as a bearer token:

    ```yaml
    apiVersion: batch/v1
    kind: CronJob
    metadata:
      name: focus-export
      namespace: billing
    spec:
      schedule: "0 3 2 * *"
      jobTemplate:
        spec:
          template:
            spec:
              serviceAccountName: focus-reader
              automountServiceAccountToken: false
              restartPolicy: OnFailure
              containers:
                - name: fetch
                  image: curlimages/curl:8.11.1
                  args:
                    - sh
                    - -c
                    - >-
                      curl -fsS -H "Authorization: Bearer $(cat /var/run/secrets/unfold/token)"
                      "http://unfold.unfold.svc:4080/api/ploeg/cost-export?month=$BILLING_MONTH&format=parquet"
                      -o /tmp/unfold-focus.parquet
                  env:
                    - { name: BILLING_MONTH, value: "2026-10" }
                  volumeMounts:
                    - { name: unfold-token, mountPath: /var/run/secrets/unfold, readOnly: true }
              volumes:
                - name: unfold-token
                  projected:
                    sources:
                      - serviceAccountToken:
                          audience: unfold-cost-export
                          expirationSeconds: 600
                          path: token
    ```

    Replace the address with your workbench Service (`<release>.<namespace>.svc` on the chart's port) and `BILLING_MONTH` with the month you bill, or leave `month` out for the current one; the parameters are those of [the API](#fetch-it-from-the-api). Where a NetworkPolicy isolates the workbench, admit the job's namespace to its port. The snippet only fetches the file; your job loads it into the billing system from there.

What the reader gets:

- Only `GET /api/ploeg/cost-export`. Any other API route answers 403 `reader_route`; it never changes anything.
- Only the rows of its `teams` whose Work Item belongs to its `tenant`, also while `tenancy.enforce` is off. `tenant` and `client` parameters can narrow that, never widen it.
- 401 `unauthenticated` for a token the API server does not accept for that audience and that exact service account: another audience, another service account, an expired token or none.
- The `export` rate limit, counted for the reader, and an audit record of each download with the actor `reader:<id>`, never a person.

A billing system outside the cluster cannot use this; it needs a person's credential as before.

## How Unfold fills the FOCUS columns

| FOCUS column | Value |
| --- | --- |
| `BillingAccountId`, `BillingAccountName` | The Tenant |
| `SubAccountId`, `SubAccountName` | The Client, or the Tenant when the repository names no Client |
| `SubAccountType` | `Client` or `Tenant` |
| `ResourceId` | `unfold:run:<id>` per Run, `unfold:work-item:<id>` per Work Item |
| `ResourceName`, `ResourceType` | The Work Item title, or null for a Run, which has no name; `Run` or `Work Item` |
| `Tags` | `unfold/workItem`, `unfold/team`, `unfold/repository`, `unfold/tenant` and, when there is one, `unfold/client` |
| `ChargeCategory`, `ChargeFrequency` | `Usage`, `Usage-Based` |
| `ChargeClass` | Always null: no row corrects a closed billing period |
| `ChargePeriodStart`, `ChargePeriodEnd` | The UTC day the Run finished, start included and end excluded |
| `BillingPeriodStart`, `BillingPeriodEnd` | That day's calendar month |
| `BilledCost`, `EffectiveCost`, `ListCost`, `ContractedCost` | The settled cost, all four the same: Unfold knows no list price, discount or commitment |
| `BillingCurrency` | `USD`, or `EUR` with `currency=EUR` |
| `PricingCurrency`, `PricingCurrencyEffectiveCost` | `USD` and the cost in US$, as the model gateway recorded it |
| `ServiceName`, `ServiceCategory`, `ServiceSubcategory` | `Model usage`, `AI and Machine Learning`, `Generative AI` |
| `ServiceProviderName`, `HostProviderName`, `InvoiceIssuerName` | The `provider` parameter, else `unknown` |
| `ConsumedQuantity`, `ConsumedUnit`, `PricingQuantity`, `PricingUnit` | Null. FOCUS allows a quantity only next to a `SkuPriceId` from the provider's price list. Ploeg records which models answered a Run, not a price id or the tokens of each, so Unfold writes both to `x_` columns instead |

Unfold's own columns start with `x_Unfold`, as FOCUS requires of custom columns:

| Column | Value |
| --- | --- |
| `x_UnfoldSpendStatus` | `Settled` or `Unsettled` |
| `x_UnfoldObservedCost` | For an unsettled row, the cost seen so far, in the billing currency; otherwise null |
| `x_UnfoldExchangeRate` | The `usdToEur` rate the request gave; null in US$ |
| `x_UnfoldWorkItemId`, `x_UnfoldExternalReference` | The Work Item and its ticket, such as `VIK-41` |
| `x_UnfoldRunId`, `x_UnfoldRunCount` | The Run (null on a Work Item row) and how many Runs the row adds |
| `x_UnfoldInputTokens`, `x_UnfoldOutputTokens`, `x_UnfoldCacheReadInputTokens`, `x_UnfoldCacheCreationInputTokens` | Token counts. On a Work Item row a count is null when any of its Runs did not report it |
| `x_UnfoldCostSource`, `x_UnfoldCostBasis` | `ploeg-run` and `metered` on a Run or Work Item row; `linked-session` and `telemetry-estimate` on a Linked Session row. The two never share a row |
| `x_UnfoldMarkupPercent`, `x_UnfoldBillableCost` | The owner's markup on the row's source that day, and the row's cost plus that markup. On a settled Run row the cost is `BilledCost`, which itself stays the metered cost; on a Linked Session row it is the estimate. Null on an unsettled row, which is never billable |
| `x_UnfoldEstimatedCost`, `x_UnfoldLinkedSessionCount` | Only on a Linked Session row: the recorded estimate and how many sessions the row adds. Null on a Run row, which holds no estimate |
| `x_UnfoldModels` | The models that answered the row's Runs, by the names the gateway recorded, separated by commas. Null when no Run on the row called a model, when the gateway has not reported it, and on a Linked Session row |

## Unsettled spend is never billed

A Run's cost settles once it finished and holds no budget. Before that it is unsettled ([delivery economics](../contracts/api.md)). FOCUS says `BilledCost` holds only amounts as invoiced, never estimates, and its `ChargeClass` marks nothing but corrections. So Unfold never puts unsettled spend in a cost column:

- `unsettled=exclude`, the default, leaves those Runs out. `X-Unfold-Unsettled-Runs` counts them.
- `unsettled=include` writes them with every cost column 0, `x_UnfoldSpendStatus` `Unsettled` and the amount seen so far in `x_UnfoldObservedCost`. A FinOps tool that adds `BilledCost` adds nothing for them.

## Markups

An administrator sets a markup per Tenant, or per Client, under Billing (`PUT /api/billing/usage-markups`): for Ploeg Runs (`source: ploeg-run`), for Linked Sessions (`linked-session`), or for both at once (`all`, the default). A row's billable amount is its own cost plus the markup on its own source; an estimate is never added to a metered cost, and no recorded or metered column carries a markup. Without a markup the billable amount equals the cost. A changed markup applies from its first day on, today or later, so an exported month keeps its amounts.

## Linked Session estimates

People who run Claude Code on their own machine and link the session to a Work Item ([Link your Claude Code sessions](../../../../docs/how-to/link-claude-code-sessions.md)) cause cost that Ploeg never sees. Unfold records Claude Code's own estimate of each session at API list prices, from the metrics store, and keeps it after the store drops the session ([ADR 0069](../adrs/0069-linked-session-cost-is-billing-input-recorded-as-an-estimate-at-api-list-prices.md)). With `linkedSessions=include`, the export adds one row per Work Item and UTC day:

- `ListCost` is the estimate. `BilledCost`, `EffectiveCost`, `ContractedCost` and `PricingCurrencyEffectiveCost` are 0, because nobody invoiced it: a Claude plan is not billed at API prices, and FOCUS keeps estimates out of `BilledCost`.
- `x_UnfoldEstimatedCost` repeats the estimate as recorded. `x_UnfoldBillableCost` is the estimate plus the `linked-session` markup of that day for the Work Item's Client or Tenant.
- A session linked to several Work Items splits each day's estimate evenly between them, in whole micro-dollars, so the sum over Work Items is the session's estimate.
- The day of a row is the UTC day Unfold read the figure: after each live read on the session or Work Item page, and a few minutes after the session stops working or ends. A session's cost before its first reading lands on that first day.
- The row names the Work Item, Client and Tenant, never the session or the person. `ResourceType` is `Linked sessions`, `ServiceName` `Claude Code`, and the provider columns `Anthropic`.
- `granularity` does not split Linked Session rows further: they are always per Work Item and day.


Costs are recorded in US$. With `currency=EUR&usdToEur=0.9210`, every cost column is multiplied by that rate, `BillingCurrency` is `EUR`, and each row carries the rate in `x_UnfoldExchangeRate` and the US$ amount in `PricingCurrencyEffectiveCost`. Unfold never looks a rate up and never guesses one. Choose the rate your books use, such as the ECB reference rate on the last day of the month. FOCUS says `BillingCurrency` matches the currency of the invoice, so export euros only when you charge your Clients in euros.

Money on Insights is shown in nl-NL format with two decimals. The file keeps full precision: decimals with a point, no thousands separator, no currency sign and no exponent.

## File formats

- **CSV** (RFC 4180, UTF-8, CRLF): a header row of FOCUS column ids. A null is an empty cell. A text that starts with `=`, `+`, `-` or `@` gets a leading apostrophe, so a spreadsheet does not run a Work Item title as a formula.
- **JSON Lines**: one object per row with every column, `null` for null, decimals as JSON numbers and text unchanged.
- **Parquet** (`application/vnd.apache.parquet`, Snappy-compressed): the CSV's columns in the same order, each one nullable, with typed values. A FOCUS Decimal column is `DECIMAL(38,10)`, so it keeps every digit the CSV has; a Date/Time column is a UTC timestamp in milliseconds; every other column is UTF-8 text, written unchanged without the CSV's apostrophe. `Tags` is text holding its JSON object, as in CSV. The file's metadata says `FocusVersion: 1.4`. An export with no rows is still a file with every column. Unfold writes it with `hyparquet-writer` ([ADR 0060](../adrs/0060-the-focus-cost-export-writes-parquet-through-hyparquet-writer.md)).

```sh
curl -H "Cookie: …" "https://unfold.example/api/ploeg/cost-export?month=2026-10&format=parquet" -o unfold-2026-10.parquet
duckdb -c "SELECT SubAccountId, sum(BilledCost) FROM 'unfold-2026-10.parquet' GROUP BY 1"
```

FOCUS asks a data generator to state its delivery mechanism. Unfold's is **Overwrite**: each export is a complete snapshot of its period and replaces an earlier export of the same period. Export a closed month again after its last Runs settled to get every settled Run.

## What is not verified

- No FinOps tool has loaded the file yet. pyarrow and DuckDB read a Parquet file with the types above. The test checks the FOCUS 1.4 Cost and Usage column table (presence, nulls, types) and the rules this export can break, citing the specification's sections; it is not the FinOps Foundation's own `focus-validator`.
- `unknown` as a provider name is a placeholder, which the FOCUS null-handling rules discourage. Pass `provider` when you know it.
- The settled cost is what the model gateway recorded with its price table. Whether it equals the provider's invoice is not checked.
- `BillingAccountId` is the Tenant id, which is unique within one Unfold installation, not across installations.
- A billing system reading the export with its service account token is tested against a fake API server only; no real cluster's TokenReview has accepted one yet.

The FOCUS specification is copyright Joint Development Foundation Projects, LLC, FinOps Open Cost and Usage Specification (FOCUS) Series and its contributors, and published under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
