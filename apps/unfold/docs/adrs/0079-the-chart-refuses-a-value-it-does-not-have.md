---
status: proposed
date: 2026-12-24
decision-makers: Ryan Grippeling
review-by: 2027-06-24
---

# The chart refuses a value it does not have

## Context and Problem Statement

The chart's [values.schema.json](../../ops/helm/unfold/values.schema.json) refuses a misspelt key under `config`, `auth`, `delivery` and most other objects, but not at the top level and not under `image`, `ingress`, `service` and `storage`. `ingres.enabled: true` or `storage.sise: 8Gi` rendered and installed without a word, so the installation ran with the default while its values said something else. Nobody finds that by reading the values again. The [start check on upgrade](../../ops/helm/unfold/README.md#start-check-on-upgrade) does not find it either: the new version starts perfectly well with the default.

Ploeg's chart had the same gap and closes it under Ploeg ADR 0154.

## Decision Drivers

* A setting that does nothing says so before it reaches the cluster.
* Values that work today keep working.
* One answer for the whole chart, not a list of parts that are checked.

## Considered Options

* Refuse every name the chart does not have
* Warn in the notes that Helm prints after an installation
* Leave it to `helm lint` in the repository that holds the values

## Decision Outcome

Chosen option: **refuse every name the chart does not have**, because the render stops before anything in the cluster changes, and Helm names the key.

1. Every object with fixed names is closed, the top level included.
2. Free stay the maps whose names belong to someone else: labels, annotations, selectors, resources and other parts of the Kubernetes API, and `ploeg`, which Ploeg's own schema checks.
3. Free at the top level are also `global`, which Helm passes down from a parent chart, and names that start with `x-`, for YAML anchors.

### Consequences

* Good, because a typing error costs one failed `helm upgrade` with the name of the key, not a search through a running installation.
* Bad, because an installation that carries a value left over from an older chart has to remove it before its next upgrade. Such a value did nothing. Nobody could be warned, because no stable release exists yet, so [breaking-changes.yaml](../contracts/breaking-changes.yaml) records it.

### Confirmation

* [`test/chart-unknown-values.test.ts`](../../test/chart-unknown-values.test.ts) walks the schema and fails when an object with fixed names stays open, and renders one misspelt key for each place that this decision closed.
* On 2026-12-24 the values of three existing installations passed the new schema without a change.
* Reconsider when the chart becomes a dependency of a chart that passes it values of its own.

## Pros and Cons of the Options

### Warn in the notes

* Good, because no upgrade stops.
* Bad, because GitOps tools such as Flux and Argo CD do not show the notes, and that is how most installations upgrade.

### Lint in the repository with the values

* Good, because it finds the error in the pull request.
* Bad, because it uses the same schema: without this change it finds nothing.

## More Information

The [compatibility policy](../../../../docs/operations/compatibility.md) covers Helm values.
