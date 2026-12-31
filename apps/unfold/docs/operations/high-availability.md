---
type: reference
audience: [owner, operator, contributor]
owner: unfold
last_verified: 2026-12-31
verified_by: "Isolated PostgreSQL replication and failover rehearsal with scripts/check-postgres-ha.mjs and Helm rendering in test/chart-ha.test.ts. Cluster failover and live routing remain unverified."
---

# Qualify a replicated installation

**Experimental. Keep the existing route and writer in service.** The charts are opt-in. The [single writer](live.md) remains the default. Neither a Helm upgrade of that writer nor a snapshot import is an online migration. The [storage decision](../adrs/0120-postgresql-for-replicated-unfold.md) explains the trade-offs.

## Rehearse on isolated data

From `apps/unfold`, with PostgreSQL 18 tools on the path, run the following checks.

```sh
mise exec -- node scripts/check-postgres-ha.mjs
mise exec -- node --test test/chart-ha.test.ts
mise exec -- node scripts/check-canary.mjs
```

The last command needs Prometheus `promtool` on the path and checks the rendered queries against synthetic time series. The first command creates private temporary Unix sockets, a primary and two streaming standbys. It copies a test SQLite database, including an encrypted value and an on-demand file, starts three stable application instances and one candidate, and checks scheduler takeover and job ownership. It stops one standby, commits another write, checks replay on the remaining standby and promotes it manually after stopping the writer. This exercises the database separately from operator failover.

To rehearse an import, use an immutable, complete SQLite backup in an isolated environment with a new database. Use the same application version and configuration as the snapshot. Mount the original store key through the secret store as `UNFOLD_STORE_KEY`. Supply `UNFOLD_STORAGE=postgres`, `PGHOST`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` and the path `PGSSLROOTCERT` through the deployment. Then run `mise exec -- node scripts/import-postgres.ts "$SNAPSHOT"`. Never point it at a live SQLite volume.

The import requires a fresh schema, checks SQLite integrity, copies rows in a transaction, checks returned values, counts, constraints and the encryption key, and advances sequences. A failed import leaves the schema unusable. Retry in a fresh database. An explicit `UNFOLD_POSTGRES_BOOTSTRAP=empty` is only for a new empty installation. The chart never sets it. SQLite backup, restore, user maintenance scripts and key rotation are outside the PostgreSQL procedure.

## Prepare a separate installation

1. Install CloudNativePG with support for [synchronous replication and failover quorum](https://cloudnative-pg.io/docs/current/replication/). Use the independent `ops/helm/unfold-postgres` chart in the application namespace. Set `imageName` to a supported PostgreSQL image with a major version tag and digest and choose a durable `storageClass` and volume `size`. Reserve three eligible nodes. Use a Kubernetes version that supports topology spread constraints with the app label and pod template hash as match keys. The cluster waits for one synchronous standby. Losing both standbys stops commits. Configure continuous WAL archiving, backups in a separate failure domain and prove point-in-time recovery before storing real data. Retaining the cluster on chart uninstall cannot replace backups.
2. Use a fresh release name and a dedicated test host. Set `mode=live`, `highAvailability.enabled=true`, `highAvailability.cluster` to the database release name and `storeKey.existingSecret` to a shared key. Connect to the existing Ploeg contract with the bundled engine disabled. The chart uses the cluster's read-write Service, application credential and CA. Keep local scratch files disposable. Do not configure a separate SQLite chat ledger. Verify three ready replicas on distinct nodes and capacity for surge pods. Readiness checks database access. A ten-second pre-stop delay allows endpoint propagation, followed by at most sixty seconds for shutdown.
3. For progressive delivery, install [Flagger with Gateway API](https://docs.flagger.app/tutorials/gatewayapi-progressive-delivery), a compatible Gateway controller and a Prometheus installation that selects the generated PodMonitor. Allow only the scraper to reach the internal metrics port 9099. Give Flagger exclusive ownership of the new route and Services. Ensure the reconciler does not restore the replica count of a scaled-down candidate. Configure `highAvailability.canary.enabled`, `host`, `gateway`, `gatewayNamespace` and `prometheus` under the same canary block. Reserve the suffix `-primary` for the stable Deployment. The first release establishes a baseline without canary analysis. Verify it on an isolated host.
4. For subsequent versions Flagger requests 5%, 25%, 50% and 100% candidate traffic. Each 90-second step checks the last minute of candidate traffic. Fewer than 100 estimated requests, any observed server error or aborted response, a p95 above 750 ms or missing series fail the analysis. Scrape every ten seconds. Health probes do not count. Low volume can block promotion. Verify route weights and error handling externally as well. A request that never reaches a pod is invisible to its counters.

## Measure authenticated traffic

From a disposable client in the test namespace, set `UNFOLD_TEST_USER` and `UNFOLD_TEST_PASSWORD` from test credentials. Use the HTTPS origin of the test Gateway or the internal test Service from a trusted isolated network. Run `mise exec -- node scripts/check-ha-traffic.mjs "$TEST_ORIGIN" 90 1500` across a rollout. The last arguments are duration in seconds and per-request timeout in milliseconds. It signs in once, reads the project list over a fresh connection every 100 ms, reports status counts and the slowest response and exits unsuccessfully on even one failure. Repeat through the Gateway during database promotion. Account for requests still waiting when the service recovers. Keep the client timeout fixed when comparing results.

## Required evidence before moving traffic

* Prove continuous, ordered capture of writes from the old writer and an atomic handoff that fences it before the new writer accepts mutations. Compare all data including project bytes, audit chains, queue leases and authentication. This snapshot tool supplies no change capture or write fence. **Do not cut over from a running SQLite installation using this tool.**
* Run sustained authenticated reads, idempotent writes and long-lived streams through the actual Gateway. Measure every timeout, reset, failed response, missing write and duplicate side effect. Exercise an application drain, loss of a node, automatic database promotion and return of the old primary. An idle database session can reconnect before dispatching a new statement. A disconnected standalone application read can retry once. Mutations never replay. The scheduler must reacquire its lock. An active transaction, chat lock, lost election or exhausted reconnect budget forces the process to fail closed. Readiness tolerates a short failover window. Requests may wait or fail. Do not assume uninterrupted connections or retry an ambiguous mutation.
* Confirm background jobs, chat cancellation, active refinements, authentication callbacks, file exports and Ploeg interactions across processes. Check both versions against the same schema. Use additive schema changes first and defer removal until the rollback window closes.
* Inject a bad candidate and missing telemetry separately. Require a return to 100% stable traffic, healthy primary replicas, zero lost writes and no duplicate Runs. Then prove a healthy promotion. Roll back the application to a compatible digest on the same PostgreSQL history. After new writes, routing back to a stale SQLite snapshot loses data.
* Keep the old installation authoritative until all gates pass. If any gate fails, retain its traffic and investigate on the isolated installation.
