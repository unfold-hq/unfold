---
type: added
---
An administrator can end someone's access from the command line, also without single sign-on.

`user:off` turns an account off and ends its browser and editor sign-ins at once, `user:on` turns it on again, `user:role` gives another role, `user:password` replaces a forgotten password and `user:list` shows every account. In Kubernetes they run inside the Unfold pod while it keeps working. Until now an account could be added but never taken away.
