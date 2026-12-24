---
type: added
---
The check before an installation says when KEDA and Ploeg are set to different databases, which keeps every agent from starting.

KEDA counts the waiting work itself, at the address in `ploeg.executor.scaler`. After moving Ploeg's database, change that address together with the Secret that holds the connection URI. `helm test` now compares the two.
