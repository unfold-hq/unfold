---
type: changed
---
The bundled Ploeg refuses to install when your forge cannot give each agent its own push token; before, agents silently shared one.

Set one of these before you upgrade, if you configure the forge in the chart:

- Forgejo: the bot's password as `ploeg.executor.forgejo.botPasswordSecret`.
- GitHub: a GitHub App.
- GitLab: a group service account's token as `ploeg.executor.gitlab.tokenSecret`, with `ploeg.executor.gitlab.mintPerRun: true`.

A forge you connect on the screen needs nothing. To keep the shared token for now, set `ploeg.supportProfile: unsupported` and `ploeg.executor.sharedForgeToken: true`.
