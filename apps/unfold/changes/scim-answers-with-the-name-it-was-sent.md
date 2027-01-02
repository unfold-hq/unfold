---
type: fixed
---
An identity provider that syncs people through SCIM no longer rewrites everybody at every sync when nothing changed.

Unfold now answers with the name and email types it was sent. Authentik compares them, so it wrote every person again at each full sync and filled the action log.
