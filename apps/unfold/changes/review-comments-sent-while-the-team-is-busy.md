---
type: fixed
---
Review comments submitted in VS Code while the Team is busy are no longer dropped: the Team gets each comment with its file and line.

Before, VS Code queued the comments behind the running turn and the Team received only the text `/act-on-feedback`. Queued comments on a candidate that waits for review now open Request changes with those comments, as comments sent from an idle chat do.
