---
type: changed
---
A new Unfold starts without a Ploeg, so an administrator can connect one on the screen later.

It used to stop at the start when `ploeg.url` or `ploeg.tokenEnv` was missing. With the Helm chart, set `ploeg.enabled: false` and leave `config.ploeg` out.
