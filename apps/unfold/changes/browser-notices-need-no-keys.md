---
type: added
---

Browser notifications work on every installation with an https address, without making keys first.

Unfold makes the key pair for Web Push itself and keeps it sealed. An installation that set `notifications.webPush` keeps its own keys, and `webPush: false` turns browser notifications off. Subscribing a browser now also turns on the channel, so the test notice arrives.
