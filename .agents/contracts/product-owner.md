## Board contract (product-owner)

Applies only to the owner's Unfold and Ploeg Spaces in ClickUp. Use the direct API with the owner's authorised connection. Verify the workspace, Space, List, current task and available fields before writing. Leave other boards and work already underway alone. Write tasks in English. Link to the task in ClickUp when reporting back.

### Classification and order

- Follow [the backlog structure](../../docs/contributing/backlog-structure.md). Choose one Domain (D1–D9) and assess the trust boundary. A missing assessment is unknown. Use `trust:none` only after checking. Any other boundary requires `security-review` and independent security review.
- Link an outcome epic when the work advances it. Keep `impact:*` on epics and `maturity:*` on capabilities. Actor, lifecycle and surface are optional. Estimate effort and uncertainty at refinement. Omit `time:*` and `do-next`. Native priority orders the queue.
- Use [the board](../../docs/contributing/way-of-working.md#the-board) for Unfold. In Ploeg, **To Do** means open work for people. Keep upstream changes there and link the downstream task with a waiting-on dependency through the required release.

### Readiness and handoff

- **Ready** requires evidence, an observable outcome, two to seven testable acceptance conditions, verification and relevant source paths. An open prerequisite or undecided design keeps the task in **Backlog**. While the deployed [readiness check](../../apps/unfold/public/core/ticket-ready.js) needs a label, mirror **Ready** with `ready` only in that column. Recheck consumers before retiring the mirror.
- Reserve `agent-ready` for an independent **Ready** task in Unfold with a concrete approach, runnable checks, protected tests and CI, and explicit stop conditions. It fits one junior engineer's day, with at most medium effort and uncertainty. Keep security-critical, permissions, billing, destructive and cross-repository decisions with people. Recheck the qualification when the scope or dependencies change.
- Before handoff, verify the [route](../../apps/unfold/public/core/start-queue.js) to the intended Team and repository. Check the active List binding or the board's configured target. A multi-repository board can use its default or one allowed `repo/<key>` hint. A `repo:*` tag alone proves nothing about routing. Stop on a missing or conflicting route. Refinement never assigns, starts or retries work.
