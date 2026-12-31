# ADR Review Manifest

## ADR Review Completed

2026-12-31 · Codex · `continue-work-across-workspaces`

## Accepted Records Reviewed

- [ADR-0002](../../../docs/adr/adr-0002-ploeg-is-the-only-engine.md#L1) keeps managed execution with Ploeg.
- [Application ADR 0118](../../../apps/unfold/docs/adrs/0118-the-session-engine-leaves-unfold.md#L35) keeps personal hosts outside Unfold.
- [Application ADR 0119](../../../apps/unfold/docs/adrs/0119-desktop-chat-history-is-private-to-its-owner.md#L24) keeps linked chat private and delivery machine-bound.

## Records Created

[ADR-0075](../../../docs/adr/adr-0075-one-active-executor-per-portable-session.md#L1) records one active executor and explicit transfers.

## Supersessions

None.

## Validation

```text
$ python3 scripts/validate_adr_consistency.py .
validate-adr-consistency: OK (75 record(s) in docs/adr, registry-checked)
```

## Notes

The owner accepted ADR-0075 on 2026-12-31. A disconnected source must confirm it stopped before another host may proceed.
