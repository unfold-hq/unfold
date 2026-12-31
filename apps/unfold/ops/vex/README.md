# OpenVEX statements

A statement says why a finding does not count for the release gate. Each one is scoped to one image at one digest, carries a status and a justification from the OpenVEX vocabulary, and is attested onto the image by the signing step. It is a `<name>.openvex.json` file in this directory. Harbor's project allowlist stays empty; a suppression without a statement here does not exist.

**No statement is in force.** Unfold publishes one image, the workbench, and holds it to zero critical and zero high findings in [ops/security/cve-budgets.yaml](../security/cve-budgets.yaml). The statements that existed were for the agent image, which left with Unfold's own engine ([app ADR 0118](../../docs/adrs/0118-the-session-engine-leaves-unfold.md)).

## What the image leaves out

The [Dockerfile](../../Dockerfile) installs Node, the CA bundle and Wolfi's base layout, and nothing else: no shell, no package manager and no git. Fewer packages is the first answer to a finding.

Node carries its own SQLite, which no scanner reports: Node 26.15.1 compiles in 3.54.1 with FTS5. That copy holds Unfold's database. CVE-2026-154739 and CVE-2026-154740, two high heap overflows in FTS5 that SQLite 3.55.0 still has (read 2026-12-24), need an FTS5 table and a full-text query on it, through SQL or a database file the attacker supplies. Unfold creates no FTS5 table, takes no SQL from a request and opens only the database it writes in its own data directory. Check this again when Unfold adds full-text search or opens a database file from anywhere else.

## When to add one

The image builds on Wolfi and takes the newest Wolfi package at build time ([ADR-0056](../../../../docs/adr/adr-0056-unfold-images-build-on-wolfi-and-ci-needs-no-docker-hub-account.md)), so a fixed package reaches it with the next build. Add a statement only when a rebuild cannot remove the finding, no fixed release can be installed, and one of these holds:

- The vulnerable code is unreachable in the image, or its one caller there fixes the input the flaw needs.
- Only someone who already runs commands in the same container can supply its input. Such a statement names that boundary, carries an `Expires YYYY-MM-DD` of at most 30 days and says what removes it.

A pull request and the merge queue count only the findings a change adds: a finding the image built from the base commit also has, the same vulnerability in the same package, does not stop the merge ([ADR-0064](../../../../docs/adr/adr-0064-a-pull-request-is-held-to-the-cve-findings-it-adds-and-a-release-to-the-absolute-budget.md)). A push to `development`, the release train and the publication still count every finding, so an inherited finding without a fix needs a statement here, or a change that removes the package, before the next release.
