# ADR Review Manifest

## ADR Review Completed

Reviewed on 2026-12-31 by Codex for [link-desktop-chats](proposal.md#L1).

## Accepted Records Reviewed

- [System 0002](../../../docs/adr/adr-0002-ploeg-is-the-only-engine.md#L1) and [application 0118](../../../apps/unfold/docs/adrs/0118-the-session-engine-leaves-unfold.md#L53) constrain execution.
- [System 0023](../../../docs/adr/adr-0023-unfold-measures-happiness-and-confusion-with-first-party-events-surveys-and-bug-reports.md#L36) and [application 0068](../../../apps/unfold/docs/adrs/0068-a-person-sees-their-own-usage-and-nobody-elses.md#L31) constrain analytics and personal usage.
- [Application 0047](../../../apps/unfold/docs/adrs/0047-people-link-their-own-agent-sessions-through-a-plugin-agent-trace-and-telemetry-never-a-claude-sign-in.md#L130) keeps the existing relay transient.
- [Application 0049](../../../apps/unfold/docs/adrs/0049-the-agents-window-has-an-unfold-chat-that-reads-and-acts-on-confirm.md#L33) and [0069](../../../apps/unfold/docs/adrs/0069-linked-session-cost-is-billing-input-recorded-as-an-estimate-at-api-list-prices.md#L1) distinguish managed admission from estimated usage.

## Records Created

[Proposed application ADR 0119](../../../apps/unfold/docs/adrs/0119-desktop-chat-history-is-private-to-its-owner.md#L1) introduces a private Desktop copy and binds continuation to the original host.

## Supersessions

None. The new capability is separately negotiated and leaves the existing plugin relay intact.

## Validation

```sh
$ python3 scripts/validate_adr_consistency.py .
validate-adr-consistency: OK (74 record(s) in docs/adr, registry-checked)
```

## Notes

The validator covers the system ledger. The [application ledger](../../../apps/unfold/docs/adrs/README.md#L125) lists 0119 as proposed. The owner must ratify the storage decision before rollout.
