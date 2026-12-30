---
type: landing
audience: [owner, operator, integrator, contributor, agent]
owner: unfold
last_verified: 2026-09-30
verified_by: "mise run docs-check (every link resolves); apps/unfold/llms.txt links this page"
---

# Unfold documentation

Unfold provides durable operator sessions, agent workspaces, intervention and reviewable evidence. Start with the guide for your task.

## At a glance

- [Unfold at a glance](product/at-a-glance.md): what Unfold does for engineering leads and agency owners, its integrations, controls, security and what is new, each with its status

## Try it

- [Local fixture demonstration](operations/demo.md)
- [Shared Ploeg demonstration](../../../docs/workflows/local-demo.md): both applications and PostgreSQL without model calls

## Operate

- [Working with Unfold from ClickUp](operations/working-from-clickup.md): hand off by assigning, follow, review, accept or send back, in plain words
- [Live operation](operations/live.md): managed setup, identity, workspaces and intervention
- [Configuration reference](operations/configuration.md): every configuration key and environment variable, generated from the schema Unfold checks at startup
- [Shared execution setup and recovery](../../../docs/workflows/managed-execution.md)
- [Task connections](operations/task-connections.md)
- [Bill accepted tickets through Simplicate](operations/billing-simplicate.md): one line per accepted Work Item in your own billing tool
- [Export AI cost per Client (FinOps FOCUS)](operations/focus-cost-export.md): model cost per Run or Work Item as a FOCUS 1.4 file for any FinOps tool
- [Get notified (ntfy, Web Push and Slack)](operations/notifications.md)
- [Provision and deprovision people](operations/provision-and-deprovision-people.md): SCIM provisioning
- [What Unfold keeps about a person](operations/personal-data.md): a copy for whoever asks, removing somebody who left, and what goes by itself
- [Storage](operations/storage.md): SQLite durability, upkeep and the daily integrity check
- [Background jobs](operations/background-jobs.md): the durable job queue behind webhooks, notices, billing and reports, retries, dead jobs and `GET /api/admin/jobs`
- [Send Unfold's audit to your SIEM (OCSF)](operations/audit-siem.md): what is recorded, the hash chain, retention, signed daily checkpoints in a locked bucket, OTLP and NDJSON export
- [Leaving Unfold: export a Tenant](operations/leaving-unfold.md): the export bundle, its formats and how to use it elsewhere
- [Move to Unfold's own keys](operations/unfold-owned-keys.md): the labels, `_meta` keys and predicate type that move to `unfoldhq.dev`, and what to change before the next release
- [Release procedure](operations/release.md)

## Integrate

- [HTTP API](contracts/api.md)
- [Error codes](contracts/error-codes.md): every error code Unfold gives a person, what it means and what to do next
- [Ploeg execution](contracts/ploeg-execution.md)
- [Canonical tracker binding](contracts/ploeg-tracker-binding.md)
- [Candidate verification and approval](contracts/candidate-delivery.md)
- [AI output marking](contracts/ai-marking.md): the sentence, marker, label and commit trailers on what agents write through Unfold, and how a transparency notice points to them

## Understand and change

- [Unfold as Ploeg's front end](ploeg-front-end.md): proposed design and increment plan for retiring the application's own engine
- [Current architecture](architecture.md), [ADR index](adrs/README.md) and the [decision register](../../../docs/reference/decisions.md) across all three ledgers
- [Features by bounded context](features.md): every feature in the domain language, grouped by bounded context, with its status, evidence, ports and adapters
- [Browser UI](browser-ui.md): routes and redirects, what each screen shows, the view contract, core modules, CSS layers, tokens and accessibility rules for the browser workbench
- [Design system](design-system.md): why Unfold looks as it does, which component answers which question, and how to make one or change a screen
- [Languages](languages.md): how the browser app gets its Dutch, what to do when you add a text, and how to add a language
- [Component workbench](workbench.md): components rendered from fixtures outside the app, their stories and the layout, contrast and CSP checks they must pass
- [Shared product explanation](../../../docs/landscape/index.md), [diagrams](../../../docs/landscape/c4.md) and [open choices](../../../docs/landscape/questions.md)
- [Product domain YAML](../../../docs/domain/model.yaml), generated [rules](../../../docs/domain/rules.md) and the [combined glossary](../../../docs/reference/glossary.md)
- [Monorepo and runner proposal](../../../docs/migration-proposal.md)
- [Documentation maintenance](../../../docs/documentation.md)
- [Model gateway capabilities](product/model-gateway-capabilities.md)
- [Brand identity](../../../docs/brand/README.md) and [trademark policy](../../../docs/brand/TRADEMARK.md), shared with the rest of Unfold

## Evidence and planning

[Validation](validation.md) records exercised paths and limitations. [Dated delivery evidence](research/evidence/delivery-2026-09-11/README.md) supports the candidate path. These are observations at their recorded revisions, not blanket production qualification.

The [design chapter guide](PRODUCT-DESIGN.md) links the September planning baseline. The tracker owns priority. [The documentation audit](research/2026-09-12-documentation-audit.md) records the inventory, corrections and review limits.

People and agents use these same Markdown sources. [llms.txt](../llms.txt) is a short discovery index; structured schemas and domain models supply the machine-readable data.
