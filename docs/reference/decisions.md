---
type: reference
audience: [owner, contributor, agent]
owner: unfold
last_verified: 2026-12-30
verified_by: "Read against the three ledgers and scripts/validate_adr_consistency.py, which mise run docs-check runs over the system and Unfold ledgers"
---

# Decisions

An architecture decision record says what was chosen, why, and what would make us choose again. Each part keeps its own ledger, and the ledger's index names every record with its status:

- [System decisions](../adr/index.md): the product as a whole, and what crosses Ploeg and Unfold.
- [Unfold decisions](../../apps/unfold/docs/adrs/README.md): the application, its editor clients and its chart.
- [Ploeg decisions](../../apps/ploeg/docs/adrs/README.md): the engine, as of the Ploeg release this documentation is built with.

## What a status means

- **Proposed**: the change it describes is not in `development` yet, or somebody still has to choose whether it stays, for example behind a flag.
- **Accepted**: the change is merged. Merging is the decision, so the pull request that brings the code also sets the status.
- **Superseded**: a later record replaced it, or its subject left the product. The record stays, and its status and its row name the later one. To go back on a decision, write a new record; do not rewrite the old one.

Ploeg keeps rules of its own in its ledger. A record in one ledger replaces a record in another by naming it in its text. The site's search finds a decision by its words.
