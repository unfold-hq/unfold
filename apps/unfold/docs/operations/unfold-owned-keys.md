---
type: how-to
audience: [owner, operator, integrator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Read src/unfold-keys.ts and its callers. On 2026-12-30 the labels of workspaces, verifier Pods and signed candidates left this page with the code that wrote them (ADR 0118)"
---

# Move to Unfold's own keys

Unfold tags its own facts in the messages it sends. That name carried the previous owner's domain. [ADR-0067](../adrs/0067-unfold-names-identifiers-that-do-not-resolve-with-tag-uris-on-unfoldhq-dev.md) moves it to a name on `unfoldhq.dev` in two releases: this one writes both, with the same value, and the next one writes only the new name. Whatever reads the retiring name must move **before you upgrade to the next release**.

| What | Retiring name | New name | Who reads it | What to change |
| --- | --- | --- | --- | --- |
| Agent Host Protocol `_meta` key | `dev.webgrip.unfold` | `dev.unfoldhq.unfold` | Agent host clients that show Unfold's own facts | Read the new key |
| OCI `org.opencontainers.image.source` default | `https://github.com/webgrip/unfold` | `https://github.com/unfold-hq/unfold` | Only a locally built image; the release workflow sets its own value | Nothing |

## What an older Unfold wrote

Unfold no longer makes workspaces, verifier Pods or signed candidates ([ADR 0118](../adrs/0118-the-session-engine-leaves-unfold.md)), so nothing writes these any more. You may still meet them:

* **Labels** `dev.webgrip.unfold/…`, `unfoldhq.dev/…`, `dev.unfoldhq.unfold/…` and `unfold/session` on leftover Pods, volumes and containers. [What is left on the cluster](upgrades.md#what-is-left-on-the-cluster) says what to do with them.
* **Signed candidates** you exported. Those of the first version have the predicate type `https://webgrip.dev/attestations/agent-candidate/v1`, the later ones `https://docs.unfoldhq.dev/unfold/contracts/agent-candidate.v2.schema.json`. A verifier that checks both accepts both types. Unfold's repository keeps [the schema](https://github.com/unfold-hq/unfold/blob/3670ecc3d/apps/unfold/docs/contracts/agent-candidate.v2.schema.json) in its history.
