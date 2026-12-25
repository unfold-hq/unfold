---
type: how-to
audience: [owner, operator]
owner: unfold
last_verified: 2026-12-25
verified_by: "Read the pinned Ploeg's cmd/ploegd/runtime_connections.go (the gitlab connector), pkg/provider/gitlab/connect.go, pkg/connection/config.go (the methods a flow accepts), docs/reference/configuration.md (executor.gitlab) and docs/reference/support-matrix.yaml (forge-gitlab); read apps/unfold/src/gitlab-connections.ts, public/views/connect-forge.js and src/ploeg-steps.json (connect-gitlab, connect-gitlab-service-account and gitlab.mint), and test/connect-gitlab.test.ts against a fake Ploeg. The service-account flow is planned and was not run; nothing was run against a live GitLab. On 2026-11-24 the service-account section was reread against ploeg-hq/ploeg#464 (merged into v0.2.0-rc.131), the pinned 0.2.0-rc.134 bundle and apps/unfold/src/ploeg-steps.json; not run live. On 2026-11-26 the releases were rechecked after ploeg-steps.json recorded 0.2.0-rc.131 for connect-gitlab, connect-gitlab-service-account and gitlab.mint: #464's merge commit is v0.2.0-rc.131, gitlab_service_account first appears in that release's operator schema, and pkg/provider/gitlab/connect.go probes a pasted personal token's scopes and Maintainer reach from that release; test/connect-gitlab.test.ts covers rc.130 and rc.131 against a fake Ploeg. On 2026-12-24 the status was reread against the support matrix and ADR-0203 in the pinned 0.2.0-rc.163 bundle. On 2026-12-25 connecting by approval (every group an Owner has, one group, a broken connection repaired, a person's own account) was walked on a GitLab CE 19.7 with Ploeg and Unfold; on gitlab.com only the start of an approval was checked, no group was connected."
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

An Owner approves Unfold in GitLab once, and Unfold connects every top-level group they own. Nobody makes or pastes a token.

1. An Admin of Unfold who is an Owner in GitLab opens **Settings › Connections › Connect GitLab** and chooses **Continue to GitLab**.
2. GitLab opens in a new tab with a code. They check that Unfold shows the same one, then choose **Authorize** and **Confirm**. The tab closes by itself. Unfold asks with the device authorization grant ([RFC 8628](https://www.rfc-editor.org/rfc/rfc8628)), so GitLab needs no address to send anyone back to.
3. For each top-level group, Unfold hands the approval to Ploeg, which makes a service account in the group and keeps only that account's own token in its secret store. A group that is connected and works is left alone; a broken one is repaired and keeps its repositories.
4. Unfold withdraws the approval. When GitLab does not confirm that, the page says where to remove it.
5. For each writer Run, Ploeg mints a project access token limited to that Run's project and revokes it when the Run settles, so no Run holds a token that reaches another project.

After that, [make a project](../../apps/unfold/docs/browser-ui.md#projects) in Unfold: it lists the repositories of the groups, checks the one you choose and lets agents work in it.

**One group only.** The service account is Maintainer of everything in its group. To keep a repository out of its reach, open **Other ways to connect**, choose **Connect one group only** and pick a group or subgroup without it.

**Which application GitLab asks about.** On gitlab.com it is Unfold's own, named Unfold and registered by the project; GitLab names it before you confirm. A GitLab of your own needs an application you register there ([GitLab onboarding](../onboarding/gitlab.md#a-gitlab-of-your-own)). Without one, the page asks for a temporary Owner token with the scope `api` and the path of one group; Ploeg uses that token once and revokes it.

**What has to be in place.** Ploeg serves the `gitlab_service_account` method from 0.2.0-rc.131 ([ploeg-hq/ploeg#464](https://github.com/ploeg-hq/ploeg/pull/464), [Ploeg ADR-0203](../../apps/ploeg/docs/adrs/0203-a-gitlab-forge-connection-is-a-group-service-account-that-mints-a-project-token-per-run.md)), and its `connections.allow` must list the method for the instance `gitlab`. An Unfold built against an older Ploeg refuses it with `ploeg_step_unavailable`. GitLab gates service accounts and project access tokens by plan: on gitlab.com they need Premium or Ultimate, and the Owner must be identity-verified ([Ploeg's how-to](../../apps/ploeg/docs/how-to/let-operators-connect-trackers-and-forges.md)).

Connecting this way was walked on a GitLab CE 19.7 on 2026-12-25. What would bring GitLab inside Ploeg's supported profile, as GitHub App installation tokens and Forgejo repository tokens already are, is a qualified run against a live GitLab.

## Related

- [Integrations](../reference/integrations.md#port-forges): every forge, how each connects and what it speaks.
- [Connect ClickUp](connect-clickup.md), the tracker side of the same pattern.
