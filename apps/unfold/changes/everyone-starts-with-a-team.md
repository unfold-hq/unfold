---
type: fixed
---
On a new installation your colleagues can start work the moment they sign in.

Until now everybody but the administrators got "Your account has access to no Team", until somebody looked up their user id and added it to the configuration. The settings file now shares its Teams with everyone your identity provider lets in; their group still decides what they may do. On an installation that already runs, list those Teams under `config.ploeg.sharedTeams`. A person named in `config.ploeg.userTeams` keeps the Teams listed there.
