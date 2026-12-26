---
type: removed
---
The AI judge of a running agent and the model that scored its commands are gone. Neither was on by default.

Their flags `cards.health.judge` and `runs.tripwire` are gone too; Unfold ignores a rule for one of them and logs `flag.unknown`. Unfold refuses to start while the setting `runHealth` is still there. Run health, the fixed patterns that mark risky commands and `runs.progress-checks`, which reads what an agent writes, stay.
