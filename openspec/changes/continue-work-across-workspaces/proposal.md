## Why

A developer wants to leave the Mac behind, steer work from Android and later continue on either machine. Reading synced chat alone cannot restore the working files or establish which agent may continue.

Source is the owner's request of 2026-12-31 (1B, 2A, 3C). No tracker ID was supplied.

## What Changes

- Keep local work available and offer an on-demand personal Kubernetes environment that sleeps when idle and retains its files and settings.
- Let the owner follow and steer one active session from several devices. Move it explicitly or fork independent work on another branch.
- Offer two choices when leaving the desk. Continue the personal agent remotely or give a reviewed brief and code to a Team through Ploeg. Take work back on either host.

## Capabilities

### New Capabilities

- `personal-workspaces` covers project discovery, private access, provisioning, sleep and recovery.
- `session-handoffs` covers execution ownership, checkpoints, forks, delegation and taking work back.

### Modified Capabilities

None of the published OpenSpec capabilities change.

## Non-goals

No public terminal, transparent process migration, automatic delegation, new execution engine in Unfold or change to Android release infrastructure.

## Impact

Unfold needs project and handoff controls. Desktop, the headless companion and Android need compatible releases. Cluster operators provide isolated storage and compute. Any missing Ploeg guarantees require an upstream release first. Private histories, repository access, provider credentials and spending limits remain separate controls. This proposal deploys nothing.
