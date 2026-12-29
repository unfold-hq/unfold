---
type: how-to
audience: [operator, developer, product-owner]
owner: unfold
last_verified: 2026-12-26
verified_by: "Read docs/how-to/connect-gitlab.md, docs/how-to/review-an-agent-pr.md, apps/unfold/src/gitlab-connections.ts, apps/unfold/src/ploeg-steps.json, apps/unfold/src/onboarding.ts (available), apps/unfold/public/views/connect-forge.js, apps/unfold/public/core/forge.js, apps/unfold/src/links.ts, apps/unfold/src/link-providers/gitlab.ts, apps/unfold/src/config.ts (links), apps/unfold/src/http.ts (the link callback), apps/unfold/public/views/account.js, apps/unfold/public/app.js, apps/unfold/public/shell.js, apps/unfold/public/views/session.js (What to do), apps/unfold/docs/operations/configuration.md (links.gitlab), apps/unfold/ops/helm/unfold/values.schema.json (config.links.gitlab) and apps/unfold/docs/operations/task-connections.md; read apps/unfold/src/engine.ts (linkHint, requireCloneLink), apps/unfold/src/error-catalogue.ts and apps/unfold/changes/ on origin/development at 235877dd. Nothing was run: no test, no installation, no GitLab. On 2026-11-26 the Status, Before you start and the table were updated for the 0.2.0-rc.131 release that src/ploeg-steps.json records for connect-gitlab-service-account and gitlab.mint, checked by test/connect-gitlab.test.ts against a fake Ploeg. On 2026-12-25 the parts about hearing of a merge request and sending it back were walked on a GitLab CE 19.7 with a mailbox, Ploeg and Unfold. On 2026-12-25 connecting by approval (every group an Owner has, one group, a broken connection repaired, a person's own account) was walked on a GitLab CE 19.7 with Ploeg and Unfold; on gitlab.com only the start of an approval was checked, no group was connected. On 2026-12-26 giving each repository its own account (choosing repositories, moving two repositories off a group's account, removing one, disconnecting the group's account) was walked on a GitLab CE 19.7 with Unfold and a Ploeg built from ploeg-hq/ploeg#661; not on gitlab.com. On 2026-12-28 connecting everything once, and then adding a repository and starting work as a Maintainer, and being refused as a Developer, was walked on a GitLab CE 19.7 with Unfold and a Ploeg built from ploeg-hq/ploeg#698 and #699; not on gitlab.com."
---

# GitLab onboarding

With GitLab connected, agents clone your GitLab projects, push their branches and open merge requests there for you to review. GitLab has two separate connections: the one Ploeg pushes and opens merge requests with (the Admin sets it up once), and each person's own GitLab link, which shows Unfold what that person maintains, so they connect their own repositories without an Admin.

**Status:** GitLab is **Experimental** as a forge: Ploeg has tested its per-Run tokens only against a fake GitLab, which keeps it outside Ploeg's supported profile ([support matrix](../../apps/ploeg/docs/reference/support-matrix.md), [Connect GitLab](../how-to/connect-gitlab.md)). Connecting needs Ploeg 0.2.0-rc.131 or later ([ploeg-steps.json](../../apps/unfold/src/ploeg-steps.json)); the pinned Ploeg is newer. It was walked on a GitLab CE 19.7 on 2026-12-25. On gitlab.com no group has been connected this way yet.

## Admin: connect GitLab once

Before you start:

- You are an Admin in Unfold, and you know your Unfold address, for example `https://unfold.example.org`.
- People sign in to your Unfold with single sign-on, and Unfold can [prove them to Ploeg](../../apps/unfold/docs/operations/live.md#proving-people-to-ploeg). Without that, the page shows the setting that is missing instead of the form.
- Your Ploeg is 0.2.0-rc.131 or later if it already pushes to another forge: below that release Unfold refuses GitLab next to another forge.
- You are an Owner of the GitLab groups agents work in; on gitlab.com those groups need Premium or Ultimate, and your account must be identity-verified. If you are only Maintainer of some repositories, on GitLab 18.11 or later, you connect those one by one.
- On a GitLab of your own, Unfold needs its address and [an application to approve](#a-gitlab-of-your-own). On gitlab.com nothing has to be registered.

**Part 1: the forge connection Ploeg uses.**

1. Open **Projects › New project** and choose **Connect GitLab** (or go to `https://unfold.example.org/#settings/connections/gitlab`).
2. Choose **Continue to GitLab**. GitLab opens in a new tab and shows the same code as Unfold. Choose **Authorize** and then **Confirm**. The tab closes. You make and paste no token.
3. Unfold connects every group you own and brings you back to the project. Choose the repository agents may work in, answer the other two questions and choose **Create project**. You do this once: from now on you and your colleagues add repositories on the page of a project, without a new approval.
4. If adding fails because Unfold cannot give each Run its own GitLab credential, nothing is added: the person who installed Ploeg configures the projects in Ploeg's chart instead (`executor.gitlab`), as [Connect GitLab](../how-to/connect-gitlab.md#today-configure-gitlab-in-ploeg) describes, including the merge request webhook.

If the page says that this installation does not connect GitLab, or that GitLab cannot be connected from this screen yet, the person who installed Ploeg and Unfold must allow GitLab connections first (`connections.allow` in Ploeg, `ploeg.connects` in Unfold); [Diagnose a connection](../../apps/unfold/docs/operations/task-connections.md#connect-gitlab-and-register-projects) has the details.

What Unfold can reach after that:

- Each top-level group you own has one GitLab account for Unfold, which is Maintainer of everything in it, also of what is made there later. Ploeg keeps its token in its secret store and renews it; no agent gets it. Unfold uses your approval only to make that account and then withdraws it, so agents never work as you.
- An agent works only in repositories somebody added to a project. Each Run gets a project access token for that one repository, which Ploeg revokes when the Run settles.
- To keep a repository away from agents, such as the one that deploys your cluster, see [Keep a repository out](../how-to/connect-gitlab.md#keep-a-repository-out).
- Under **Other ways to connect** you connect one group only, or give each repository its own account. Then you come back and approve again for every repository you add.

With a service account of your own, choose **I already have a service account** under **Other ways to connect** and paste its token (scope `api`). Unfold hands it to Ploeg once and keeps no copy.

**Part 2: let Maintainers connect their own repositories.**

Whoever is Maintainer of a repository on GitLab can add it to a project themselves, and let its Lists send work there ([ADR-0071](../adr/adr-0071-whoever-maintains-a-repository-connects-it-to-a-project.md)). An installation made from the [settings file](../how-to/install-from-one-settings-file.md) with GitLab allows this. Otherwise, set two things:

- `links.gitlab` in Unfold's configuration, so that people can link their own account. For this alone, `links.gitlab.scopes: [read_api]` is enough.
- The operators' group next to the administrators' group in Ploeg's `targetRegistration.requireClaims`. With only administrators there, Unfold keeps adding repositories with them.

On gitlab.com people then link their account the way you connected GitLab: **Link GitLab**, **Authorize**, **Confirm**.

#### A GitLab of your own

Without an application there, you and your colleagues paste tokens. With one, everybody approves instead:

1. In GitLab, create an OAuth application with the redirect URI `https://unfold.example.org/api/links/gitlab/callback` and the scopes `api`, `read_api`, `read_repository` and `write_repository`. Untick **Confidential**, because Unfold holds no client secret, and leave **Device authorization grant** ticked. Approving this way needs GitLab 17.9 or later.
2. In Unfold's configuration (Helm: `config.links.gitlab`), set `links.gitlab.baseUrl` to `https://gitlab.example.org` and `links.gitlab.clientId` to the application id (or `UNFOLD_GITLAB_CLIENT_ID`). Unfold's `baseUrl` must be its public address, because the redirect URI is built from it. The [settings file](../how-to/install-from-one-settings-file.md) sets the address; the application id goes in your second values file.

`api` is for connecting GitLab: Unfold asks for it only there. `read_repository` and `write_repository` are for Sessions that clone private repositories as the person who starts them; leave them out in both places when you do not use those. Without `links.gitlab` at all, nobody can link a GitLab account of their own. A demo installation refuses `links`. Every key is in the [configuration reference](../../apps/unfold/docs/operations/configuration.md).

**Done when** the page lists your projects under **Repositories** without **Paused** next to them, and a developer can choose **GitLab** under **Your own accounts** on **Settings › Connections**.

## Developer: connect your repository and review merge requests

You are Maintainer or Owner of the repository on GitLab, and an operator in Unfold.

1. Open **Projects › New project** and choose **Link GitLab**. Approve Unfold in GitLab, and it brings you back. Where Unfold has no application in your GitLab, choose **Make a token in GitLab** instead, create it there, paste it into **Personal token** and choose **Save token**. You do this once.
2. Unfold brings you back. Choose your repository. If it is not in the list, check that you are Maintainer of it in GitLab. If you are, ask an administrator whether Unfold may reach it.
3. Say where the tasks come from: a ClickUp List, or you start work in Unfold yourself.
4. Name the project and choose **Create project**. Its page says the next step until agents take its tasks.
5. When a Work Item waits for you, open it from **Now** (**Ready for your review**) and follow **Open merge request !N in GitLab**. Check the evidence, then merge or close it on GitLab; Unfold does not merge. [Review an agent's pull request](../how-to/review-an-agent-pr.md) has the full checklist.

**When it works**, **Your own accounts** on **Settings › Connections** lists GitLab as **Linked**, and **Open** shows **Signed in as**, **Method** (**Approved in the browser** or **Personal token**) and, for OAuth, **Access: Renews when used**. A token link shows its expiry and **Expires soon** in its last week.

**To hear about a merge request**, tick **A pull request is ready for review** in **Settings › Notifications**: GitLab mails nobody when an agent opens one ([Hear about it](../how-to/review-an-agent-pr.md#hear-about-it)).

**To send work back**, press **Send back** on the Work Item in Unfold and say what is missing. When the Team sets `forgeFollowUps.reworkOnChangesRequested`, a GitLab review does the same: write your comments with **Start a review**, choose **Your review** and submit it with **Comment** or **Request changes**. An agent starts by itself, and GitLab asks you to look again when it is finished. A comment outside a review starts nobody, unless it begins with `/ploeg` ([Send it back](../how-to/review-an-agent-pr.md#send-it-back)).

**When it fails**, see the table below. **Unlink GitLab** on the card forgets your tokens and asks GitLab to revoke them; a pasted token stays valid at GitLab until you revoke it there.

## Product owner: follow the merge request

1. Open the Work Item in Unfold. While it is ready for review, the box **Ready for your review** links **Open merge request !N in GitLab**.
2. Sign-off follows the merge: once a developer merges it on GitLab, Ploeg moves the Work Item to `done` and comments on the ticket ([After you merge or close](../how-to/review-an-agent-pr.md#after-you-merge-or-close)).

## When something goes wrong

| What you see | Why | What to do |
| --- | --- | --- |
| "The provider refused the exchange. For GitLab that means the application is marked Confidential…" | The OAuth application is confidential; Unfold sends no client secret | Admin: edit the application in GitLab, untick **Confidential**; then link again |
| "The link attempt expired or was started elsewhere. Start it again from this page." | More than ten minutes passed, or you finished in another browser | Choose **Link GitLab** again in the same browser |
| "You cannot approve Unfold here yet" | This GitLab does not know the application, or its **Device authorization grant** is off | Admin: check `links.gitlab.clientId` and that box ([A GitLab of your own](#a-gitlab-of-your-own)). Until then the page takes a token |
| "GitLab did not let Unfold make an account there…" | The plan of that group has no service accounts, or GitLab still asks you to verify your identity | Do what GitLab asks and choose **Try again**, or connect with a service account you made |
| "GitLab did not let Unfold make an account for this repository…" | You are not Maintainer of it, or this GitLab is older than 18.11 | Ask an Owner for the role, or ask an Owner to connect the whole group |
| "You declined the authorization at GitLab." | You chose not to authorize | Link again and authorize |
| "GitLab refused the linked account lookup with HTTP 401." | The pasted token is wrong, expired or lacks `read_api` | Choose **Make a token in GitLab** again and save the new one |
| "Unfold cannot see what you maintain in GitLab" | Your token expired, was revoked, or may not read projects | Choose **Link GitLab again** |
| "Only an administrator, or a Maintainer of the repository…" | GitLab does not give you Maintainer or Owner on it now, or this installation keeps connecting with administrators | Ask an Owner of the GitLab group for the role, or an administrator to add it |
| "Unfold clones *repository* with your own *host* link, and your account has none…" (`link_required`) | You have no GitLab link, and the repository is cloned with it | Link GitLab under **Settings › Connections**, then start again |
| A failed session whose **What to do** says "Your *host* link exists but the clone was refused. Unlink and link *host* again…" | Your link no longer works for that repository | Unlink and link GitLab again, then try again |
| "The GitLab link expired and cannot be refreshed. Link GitLab again." | The OAuth link has no refresh token left | Link GitLab again |
| "Unfold cannot give each agent its own GitLab access through this connection…" | Ploeg does not mint per-Run GitLab tokens through this connection: a Ploeg older than 0.2.0-rc.131, or a token without `api` or Maintainer reach | Connect the repository with **Connect more of GitLab**, also when an earlier try failed: Unfold uses the account it already made. Or make the account Maintainer. On an older Ploeg, configure the projects in Ploeg's chart ([Connect GitLab](../how-to/connect-gitlab.md)) |
| "The token lacks the api scope. Create it again with api ticked." | The service account's token has the wrong scope | Create a token with `api` and connect again |

The `link_required` refusal and the git output kept on a failed Kubernetes clone are on the development line and arrive with the next Unfold release; until then a session without a link fails after starting with "The workspace could not be prepared."
