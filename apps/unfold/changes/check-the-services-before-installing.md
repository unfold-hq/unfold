---
type: added
---
Check your services before you install: the cluster check now calls your model gateway, forge, sign-in, repositories and database.

It calls them from inside the cluster with the credentials your values name, and only reads. It says when an address has no answer, a token or master key is refused, a model is missing at the gateway, the identity provider names another issuer, or a repository cannot be cloned or lacks its base branch.
