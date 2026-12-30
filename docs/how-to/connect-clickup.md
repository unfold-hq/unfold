---
type: how-to
audience: [owner, operator]
owner: unfold
last_verified: 2026-12-24
verified_by: "Read apps/unfold/src/clickup-onboarding.ts, src/ploeg-connection-api.ts, src/ploeg-steps.json, src/task-providers/clickup.ts (the member guide) and public/views/connect-clickup.js; read the pinned Ploeg's pkg/connection/config.go, pkg/connection/service.go (the handOverAgent refusal), pkg/provider/clickup/connect.go and docs/how-to/let-operators-connect-trackers-and-forges.md. Not run against a live ClickUp Workspace or a deployed Ploeg. On 2026-11-24 the handOverAgent note was reread against the pinned 0.2.0-rc.134 bundle (cmd/ploegd/runtime_connections.go, cmd/ploegd/tracker_bindings.go) and Unfold PR #195; not run live. On 2026-12-24 the hand-over note was rewritten against Ploeg ADR-0205, ADR-0207 and the how-to in the pinned 0.2.0-rc.163 bundle; not run live. On 2026-12-24 the steps on the page were rewritten with public/core/clickup.js and clicked through against stubbed routes (scripts/browser/connect-clickup.mjs); not run live."
---

# Connect ClickUp

Use this when your agency plans its work in ClickUp and you want Ploeg to take tasks from it. Result: Ploeg holds the token of a ClickUp member called Unfold, and the ClickUp Lists you bind send their tasks to a Team. Unfold keeps no ClickUp credential: it relays the token to Ploeg once ([ADR-0060](../adr/adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md)).

!!! note "Assigning the Unfold member hands work over"
    On a List bound through this connection, Ploeg takes in the tasks assigned to the Unfold member. Assigning a person, yourself included, starts nothing. There is nothing to switch on ([Hand work over by assigning the connection's own account](../../apps/ploeg/docs/how-to/let-operators-connect-trackers-and-forges.md#hand-work-over-by-assigning-the-connections-own-account)).

## Before you start

- You are an administrator of the Tenant in Unfold.
- Ploeg's operator lets Unfold connect ClickUp at runtime. In Ploeg's configuration, `connections.enabled` is on, `connections.allow` has an entry with `port: tracker`, `kind: clickup`, `instance: clickup` and `methods: [token]`, a connection secret store is configured, and Unfold's consumer may read tracker connections. [Let operators connect trackers and forges](../../apps/ploeg/docs/how-to/let-operators-connect-trackers-and-forges.md) explains each part.
- The `clickup` instance has no OAuth application. With one, Ploeg refuses a pasted token (`oauth_required`); the page then shows **Sign in to ClickUp**, which sends you to ClickUp and relays the code to Ploeg.

## 1. Open Connect ClickUp

In Unfold, open **Projects › New project** and choose **Connect ClickUp** when it asks where the tasks come from. Or open **Settings › Connections** and choose **ClickUp** (the address is `#settings/connect-clickup`). The page shows how to connect while nothing is connected, then your Lists.

## 2. Make the member Unfold works as

ClickUp has no bot accounts, and a token always acts as the person who created it. Unfold therefore works in ClickUp as a normal member called Unfold, which takes one seat on a paid plan. Using your own account would make Unfold's comments look like yours and stop its webhook when you leave.

1. Invite an address your agency controls, such as `unfold@your-agency.example`, to your ClickUp Workspace as a Member, not a guest or an admin, and give it the Spaces or Lists Unfold should work in.
2. Open the invitation in a private browser window and finish signing up as that member.
3. In that window, open the avatar menu, then **Settings › Apps**, choose **Generate** under **API Token** and copy the token. It starts with `pk_`.

## 3. Connect

Paste the token into **API token of the new member** and choose **Connect**. Unfold checks that it looks like a ClickUp token and hands it to Ploeg once. Ploeg checks it with ClickUp and keeps it in its own secret store; Unfold keeps no copy.

On an installation with a ClickUp OAuth application the page shows **Sign in to ClickUp** instead. Open the page in the private window where you are signed in as the new member, and choose it there. Unfold learns which of the two an installation takes the first time Ploeg refuses the other.

## 4. Choose the List on a project

A List belongs to a project, which says which repository and Team its tasks go to.

1. Choose **New project** on the page, or open **Projects**. When you came from a new project, Unfold brings you back to it.
2. Choose the repository. After that, open the Space and Folder and choose the **List**. Unfold opens a level with one container by itself. **Paste a link instead** takes the link that ClickUp's **Copy link** gives.
3. Give the project a name, and choose the **Team** when your installation has more than one that can take work. Choose **Create project**. When something is in the way, the page names it and makes nothing.
4. When the repository is not ready for agents yet, the page of the project says how to get it ready. Choose **Start taking tasks** after that.

To take tasks from another List too, choose **Add a List** on the page of the project. A List says **Works** once Ploeg reports it active. To start work, assign a task in that List to the Unfold member.

### Where the tasks move to

When Unfold links a List, it looks in it for four statuses by name and says which ones it found. From then on a task moves by itself:

| When | To the first of these the List has |
| --- | --- |
| Agents start on it | In progress, Doing |
| Its pull request waits for a person | In review, Review, For review |
| Agents need a person | Blocked, On hold |
| Its pull request is merged | Complete, Done |

A status the List does not have leaves the task where it is; the comments on the task still say what happened. After you rename a status, remove the List and add it again. Do the same for a List you added before Unfold did this.

## Keep it working

| What the page says | What to do |
| --- | --- |
| Lists stopped, because Unfold cannot reach their repository | Open the forge's connection from the message and repair it. The Lists start working again by themselves. |
| ClickUp no longer accepts Unfold's token | Make a new token as the Unfold member and paste it into the same message. Your Lists stay as they are. |
| **Waiting for ClickUp** | ClickUp does not tell Unfold about tasks yet. Choose **Check again** in a few minutes. If it stays, ClickUp cannot reach the installation. |

The bin beside a List, or the cross beside it on its project, removes it here and in Ploeg; the tasks stay in ClickUp. **Disconnect** removes the Lists and then the connection. The member and its token stay in ClickUp until you delete them there.

## Configure ClickUp in Ploeg instead

An installation that sets ClickUp in Ploeg's configuration needs no step in Unfold. Ploeg reads `trackers.clickup` with the Unfold member's token from the environment and the member in `trackers.clickup.agents`; in Ploeg's chart the same settings are `tracker.clickup`, with the token in `tracker.clickup.tokenSecret`. The [configuration reference](../../apps/ploeg/docs/reference/configuration.md) lists every key. Unfold's checklist then shows **Connect ClickUp** as configured by the installation, and the connection cannot be removed from Unfold.

## Related

- [Integrations](../reference/integrations.md#port-trackers): what Ploeg and Unfold do with ClickUp, and how it connects.
- [Connect GitLab](connect-gitlab.md), the same pattern for a forge.
