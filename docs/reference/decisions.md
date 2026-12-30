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

A record in one ledger replaces a record in another by naming it in its text. The site's search finds a decision by its words.
