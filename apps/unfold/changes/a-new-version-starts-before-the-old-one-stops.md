---
type: added
---
An upgrade with a wrong setting no longer takes Unfold down: the new version first starts beside the old one, which keeps running when that fails.

`helm upgrade` then fails, and `kubectl logs <release>-start-check` says which setting to change. The check runs on an empty data directory and calls nothing outside itself. Turn it off with `startCheck.enabled: false`.
