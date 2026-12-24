---
type: fixed
---

A running session no longer fails when Ploeg is away for a moment, for example when Unfold and Ploeg restart together.

Unfold asked Ploeg once whether it still held the work, both after its own restart and before each next agent, and stopped the session when no answer came. It now asks again for as long as Ploeg's lease on the work lasts, and the session says how long that is. An agent whose own machine restarts still stops.
