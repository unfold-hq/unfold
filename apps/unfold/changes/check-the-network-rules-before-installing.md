---
type: fixed
---
The cluster check now fails when the network rules in your values keep Ploeg, its workers or agents from an address they need, and says what to set.

It used to call each address from a pod without rules, so it passed while Ploeg could not reach a database in another namespace, or while agents could not clone from a GitLab on a private address. It now also calls each GitHub, GitLab or Forgejo that people may connect on screen. An untrusted or expired certificate and a name the cluster cannot find each get advice of their own.
