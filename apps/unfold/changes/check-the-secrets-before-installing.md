---
type: added
---
Check your Secrets before you install: the cluster check says which ones and which keys are missing, and how to make them.

The check covers every Secret your values name and the ones Ploeg expects by default. It fails on a store key, operator token or worker key that Unfold or Ploeg refuses at startup, and on a token that Unfold sends and Ploeg does not know. It warns when a new installation would have no account to sign in with. The report never shows what a Secret holds.
