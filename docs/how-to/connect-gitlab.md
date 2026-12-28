---
type: how-to
audience: [owner, operator]
owner: unfold
last_verified: 2026-12-28
verified_by: "Read the pinned Ploeg's cmd/ploegd/runtime_connections.go (the gitlab connector), pkg/provider/gitlab/connect.go, pkg/connection/config.go (the methods a flow accepts), docs/reference/configuration.md (executor.gitlab) and docs/reference/support-matrix.yaml (forge-gitlab); read apps/unfold/src/gitlab-connections.ts, public/views/connect-forge.js and src/ploeg-steps.json (connect-gitlab, connect-gitlab-service-account and gitlab.mint), and test/connect-gitlab.test.ts against a fake Ploeg. The service-account flow is planned and was not run; nothing was run against a live GitLab. On 2026-11-24 the service-account section was reread against ploeg-hq/ploeg#464 (merged into v0.2.0-rc.131), the pinned 0.2.0-rc.134 bundle and apps/unfold/src/ploeg-steps.json; not run live. On 2026-11-26 the releases were rechecked after ploeg-steps.json recorded 0.2.0-rc.131 for connect-gitlab, connect-gitlab-service-account and gitlab.mint: #464's merge commit is v0.2.0-rc.131, gitlab_service_account first appears in that release's operator schema, and pkg/provider/gitlab/connect.go probes a pasted personal token's scopes and Maintainer reach from that release; test/connect-gitlab.test.ts covers rc.130 and rc.131 against a fake Ploeg. On 2026-12-24 the status was reread against the support matrix and ADR-0203 in the pinned 0.2.0-rc.163 bundle. On 2026-12-25 connecting by approval (every group an Owner has, one group, a broken connection repaired, a person's own account) was walked on a GitLab CE 19.7 with Ploeg and Unfold; on gitlab.com only the start of an approval was checked, no group was connected. On 2026-12-26 giving each repository its own account (choosing repositories, moving two repositories off a group's account, removing one, disconnecting the group's account) was walked on a GitLab CE 19.7 with Unfold and a Ploeg built from ploeg-hq/ploeg#661; not on gitlab.com. On 2026-12-28 connecting everything once, a Maintainer adding a repository, a Developer being refused, excluding a repository and disconnecting while an agent works were walked on a GitLab CE 19.7 with a Ploeg built from ploeg-hq/ploeg#698 and #699; not on gitlab.com."
---

# Connect GitLab

Use this when your code lives on GitLab and you want Ploeg to push agent branches and open merge requests there. Result: Ploeg holds a GitLab credential, pushes each writer Run's branch and opens a merge request for review. Unfold holds no GitLab credential ([ADR-0060](../adr/adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md)).

GitLab is **Experimental** as a forge: Ploeg implements it, but has tested its per-Run tokens only against a fake GitLab, which keeps it outside Ploeg's supported profile ([support matrix](../../apps/ploeg/docs/reference/support-matrix.md#forges)). A GitLab configured in Ploeg's chart needs `executor.gitlab.mintPerRun`: since Ploeg 0.2.0-rc.166 the chart refuses an executor whose writers would share one token.

## Today: configure GitLab in Ploeg

The operator of Ploeg sets GitLab in Ploeg's chart. The [configuration reference](../../apps/ploeg/docs/reference/configuration.md) lists every key.

1. Create a service account in the GitLab group that holds the projects agents work in, and give it the Maintainer role on them.
2. Create a token for it with scope `api` and store it in a Kubernetes Secret.
3. Set `executor.gitlab.url` to the GitLab base URL without `/api/v4`, `executor.gitlab.tokenSecret` to the Secret and `executor.gitlab.mintPerRun: true`. Ploeg then mints a project access token for each Run, limited to its project, and revokes it when the Run settles.
4. Set `executor.gitlab.webhookSecret` and add a project or group webhook to `https://<ploeg>/webhooks/forge/gitlab` with the same secret, so Ploeg hears about merge request events.
5. If a Team has a reading Role, set `executor.gitlab.readTokenSecret` to a read-only token; the chart refuses to render without one.

Without a group service account, `supportProfile: unsupported` and `executor.sharedForgeToken: true` let every writer Run push with the token from step 2 instead, and GitLab must then be the release's only forge. That token reaches every project its user can, so keep the user's memberships to the projects agents work in.

## Today: connect GitLab through Ploeg's connection API

Ploeg can also connect GitLab at runtime, through its connection flows with method `oauth` (an instance with a GitLab OAuth application) or `token` (a pasted token, when the instance has no OAuth application). [Let operators connect trackers and forges](../../apps/ploeg/docs/how-to/let-operators-connect-trackers-and-forges.md) describes the configuration.

Unfold starts the `token` flow from **Settings › Connections › Connect GitLab**: an Admin pastes the personal access token of a GitLab service account they made (scope `api`, Maintainer on the projects) under **I already have a service account**, and Unfold relays it to Ploeg once and keeps no copy. The installation's `connections.allow` must list `{port: forge, kind: gitlab, instance: gitlab, methods: [token]}`. Choosing projects works. Adding one needs a connection Ploeg can mint each Run's credential through (Ploeg 0.2.0-rc.131 and later, with a token that has `api` and Maintainer reach); otherwise Ploeg answers `capability_missing` and the projects are configured in Ploeg's chart as above. [Diagnose a connection](../../apps/unfold/docs/operations/task-connections.md#connect-gitlab-and-register-projects) has the details.

## Connect GitLab in Unfold by approving it

An Owner approves Unfold in GitLab once. After that, whoever maintains a repository adds it to a project themselves. Nobody makes or pastes a token, and nobody needs a new GitLab account.

1. An Admin of Unfold who is Owner of the groups in GitLab opens **Settings › Connections › Connect GitLab** and chooses **Continue to GitLab**.
2. GitLab opens in a new tab with a code. They check that Unfold shows the same one, then choose **Authorize** and **Confirm**. The tab closes by itself. Unfold asks with the device authorization grant ([RFC 8628](https://www.rfc-editor.org/rfc/rfc8628)), so GitLab needs no address to send anyone back to.
3. For each top-level group they own, Unfold hands the approval to Ploeg, which makes one service account that is Maintainer of the group and keeps only that account's own token in its secret store. Ploeg renews that token by itself. A group with an account that works is left alone; a broken one is repaired.
4. Unfold withdraws the approval. When GitLab does not confirm that, the page says where to remove it.

After that, [make a project](../../apps/unfold/docs/browser-ui.md#projects) in Unfold: it lists the repositories the account reaches, checks the one you choose and lets agents work in it. A Maintainer sees the ones they maintain ([Let Maintainers connect their own repositories](../onboarding/gitlab.md#admin-connect-gitlab-once)).

### Who pushes, and with what

An agent never gets the token of that account. For each Run, Ploeg uses it to mint a project access token for the one repository of that Run: a writer gets the Developer role, a reader may only read. GitLab shows a temporary bot named `ploeg-run-…` on the commits and the merge request, and the commits name the person the work is for. The token stops when the Run settles, when a crashed Run loses its Lease, and by itself within 48 hours if Ploeg could not end it. The Developer role cannot change protected branches, CI variables, members or webhooks.

GitLab mails the Maintainers and Owners of a repository about tokens that are about to expire, from 01:00 UTC. An agent that works at that hour causes such a mail, although nobody has to do anything. With [ploeg-hq/ploeg#701](https://github.com/ploeg-hq/ploeg/pull/701) in your Ploeg, `runTokensWithoutMail` stops it.

### Keep a repository out

The account of a group is Maintainer of everything in it, so decide about the repository that deploys your cluster before you connect:

- The person who installed Ploeg lists it in `targetRegistration.exclude`, by its full path or as `group/*` ([Ploeg's how-to](https://github.com/ploeg-hq/ploeg/blob/development/docs/how-to/register-work-targets-at-runtime.md)). Unfold then does not show it, nobody can add it, and no Run gets a token for it. This needs a Ploeg with [ploeg-hq/ploeg#698](https://github.com/ploeg-hq/ploeg/pull/698).
- Or choose **Connect one group only** under **Other ways to connect** and name a group or subgroup it is not in. Then the account itself cannot reach it either.

### Stop everything at once

**Disconnect** on the same page removes the repositories and the connection. With [ploeg-hq/ploeg#699](https://github.com/ploeg-hq/ploeg/pull/699) in your Ploeg it also ends the tokens of agents that are working. The account stays in GitLab until an Owner deletes it there. Deleting that account in GitLab also works when Unfold is down: Ploeg can then mint nothing any more.

### An account per repository

**Give each repository its own account**, under **Other ways to connect**, makes an account that works in one repository only. It is for somebody who is Maintainer of repositories but not Owner of their group, and for an installation where no token may reach a whole group. Unfold chooses this way by itself for an approval by somebody who owns no group. It needs GitLab 18.11 or later, and a new approval for every repository you add later, because Unfold keeps nothing that could connect a repository without one.

**When the CI uses other private repositories.** GitLab starts a pipeline only for an account that can read every project the CI configuration includes, and the jobs of that pipeline fetch with the same account. Unfold therefore reads the CI configuration of the default branch while you connect. For the private projects it includes, clones or fetches packages from, the new account becomes a Reporter. Such an account belongs to the top-level group, so approve as an Owner of that group. The page names those projects under the repository. Without an Owner the account reaches the repository alone, and a person starts its CI in GitLab. Unfold does not see a project that a job names only through a variable of its own; make the account a Reporter there yourself. If the CI starts to use another project later, do the same, or disconnect the repository and connect it again.

A repository that agents already reach through a group's account can be ticked here too. Ploeg then moves it, with its webhook, to its new account, and the Lists and work that name it stay.

**Which application GitLab asks about.** On gitlab.com it is Unfold's own, named Unfold and registered by the project; GitLab names it before you confirm. A GitLab of your own needs an application you register there ([GitLab onboarding](../onboarding/gitlab.md#a-gitlab-of-your-own)). Without one, the page asks for a temporary Owner token with the scope `api` and the path of one group; Ploeg uses that token once and revokes it.

**What has to be in place.** Ploeg serves the `gitlab_service_account` method from 0.2.0-rc.131 ([ploeg-hq/ploeg#464](https://github.com/ploeg-hq/ploeg/pull/464), [Ploeg ADR-0203](../../apps/ploeg/docs/adrs/0203-a-gitlab-forge-connection-is-a-group-service-account-that-mints-a-project-token-per-run.md)), and its `connections.allow` must list the method for the instance `gitlab`. An account per repository needs Ploeg 0.2.0-rc.249 ([ploeg-hq/ploeg#661](https://github.com/ploeg-hq/ploeg/pull/661), [ploeg-hq/ploeg#664](https://github.com/ploeg-hq/ploeg/pull/664)) and GitLab 18.11 or later; with an older Ploeg the page connects whole groups. An Unfold built against an older Ploeg refuses it with `ploeg_step_unavailable`. GitLab gates service accounts and project access tokens by plan: on gitlab.com they need Premium or Ultimate, and the Owner must be identity-verified ([Ploeg's how-to](../../apps/ploeg/docs/how-to/let-operators-connect-trackers-and-forges.md)).

Connecting this way was walked on a GitLab CE 19.7, whole groups on 2026-12-25 and single repositories on 2026-12-26. What would bring GitLab inside Ploeg's supported profile, as GitHub App installation tokens and Forgejo repository tokens already are, is a qualified run against a live GitLab.

## Related

- [Integrations](../reference/integrations.md#port-forges): every forge, how each connects and what it speaks.
- [Connect ClickUp](connect-clickup.md), the tracker side of the same pattern.
