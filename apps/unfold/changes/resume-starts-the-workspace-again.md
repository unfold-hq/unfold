---
type: fixed
---
Resume works again for a paused session that runs in its own Kubernetes Pod.

It ended the session with "The workspace could not be prepared", because Kubernetes refused the new Pod. When Kubernetes refuses a workspace for another reason, the session now shows what it said, such as a quota that is used up. A session you paused also no longer says "Agent execution failed".
