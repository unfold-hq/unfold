# Unfold for Orca and Unfold Desktop

What waits for you in [Unfold](https://unfoldhq.dev), beside your own agents in Orca and in [Unfold Desktop](https://unfoldhq.dev/desktop), which has this plugin inside from the start.

- **See it.** The status bar counts what waits for you. The Unfold panel lists what needs you, what is ready for your review, what is proposed and what runs. Orca notifies you when something starts waiting.
- **Talk in your project.** Say what should change in plain words, read the piece of work Unfold makes of each wish, and press **Start**. All work of the project stands beside it.
- **Start it.** Give agents a task from the workspace you are in. Its repository is filled in.
- **Steer it.** Answer a question, approve, reject, send a pull request back with what is not right, leave a note, take control, hand back, try again or stop. You read the whole change first, and nothing happens before your yes.
- **Work on it.** Open the branch an agent made in a worktree of its own, from here or with **Open in…** in Unfold, with your own agent if you like. Agents you start there report to that Work Item when they have Unfold's plugin.
- **Run a step on your computer.** The building step you chose for your own computer runs there: the same agent as on the cluster, in closed containers in Docker. The panel shows what it does, and you stop it or give it to the cluster when you like.
- **Do a whole task yourself.** Say so on work that stopped or in **Start work**. You get a branch in a worktree, and Unfold follows your pull request, has an agent read it when you ask, and closes the work once it is merged.
- **Work from your tickets, in Unfold Desktop.** Beside the project you selected stand its work, its tickets per List and what every agent reads. A ticket says what it still lacks before agents can start. **I’ll do it** opens its branch with a session on it, **Agents** gives it to a Team, and either way the work stands in the project in Unfold.
- **Hand your session over, in Unfold Desktop.** What you worked out with your own agent becomes the ticket, and Unfold's agents go on from your branch and pull request. **Bring it back** stops them and gives it to you again.
- **Follow several agents, in Unfold Desktop.** Point at an agent to see what it does right now, press it to talk to it with your own session beside it, or say something once to all of them.
- **Walk through a change before it goes in, in Unfold Desktop.** See before and after and what the ticket asked, go past every changed place with the agent's words beside it, and send it back with your remarks or merge it. Several that are ready go in one after another.
- **Say everything at once, in Unfold Desktop.** Talk or type in any order. It falls apart into pieces of work, what belongs to a ticket goes on that ticket, and the rest becomes new ones that agents can start on.
- **Say it where you see it, in Unfold Desktop.** Drag the plane at the edge of your screen to what is wrong, on any page. It becomes a ticket with a picture of that place, or agents start on it at once.

You need Orca 1.4.274 or newer and an account at an Unfold. To look around without one, run the demo with `npm run demo` in [`apps/unfold`](https://github.com/unfold-hq/unfold/tree/development/apps/unfold) and connect to `http://localhost:4080`.

## Start

1. In Orca, install the plugin. Open the Unfold panel in the right sidebar.
2. Enter the address of your Unfold and choose **Connect**.
3. Approve **Orca on your computer** in the browser, only when the page shows the same code as the panel.

[Use Unfold in Orca](https://github.com/unfold-hq/unfold/blob/development/docs/how-to/use-unfold-in-orca.md) has the rest: how to install it, what each part does and what to do when something does not work.

## Working with several servers

For an HTTPS server behind an access gateway, choose **Access gateway headers** beside its address. Enter each header name and masked value separately, then choose **Save header**. Save the same name again to replace its value. Choose **Done** and reconnect. Only names are shown after saving. Values require the system keychain and go only to this server. Remove individual headers here before signing out of the original server. Removing an additional server clears its headers.

Open the Unfold board and choose **Add Unfold server**. Sign in at the second address. Each server keeps its own sign-in and reads its own tracker connections. **Disconnect** removes that server from this computer and signs out there. The original sign-in stays in place.

In Unfold Desktop, choose a local folder and open **Work**. Choose the project under its server address. When several servers are connected, the app asks before matching a folder by name. A project with the same name on another server is a separate choice. The board’s **Start work** form uses the original server. To start from a ticket on another server, use that project’s **Tickets** tab.

## What it can reach

The plugin runs on your computer with your rights, outside Orca's sandbox, as every Orca plugin with a worker does. It uses that for these things:

- It talks to your Unfold, and to nothing else. While you are signed in it keeps one request open there, to hear when you press **Open in Orca**.
- It runs `git` and Orca's own command line to fetch an agent's branch and open it. It never changes a commit or an edit of yours.
- It runs `docker` for a step you chose to run on this computer. The containers get no folder, sign-in, port or setting of your computer, and reach your Unfold's Ploeg and nothing else. The plugin starts nothing it cannot close off, and takes the containers away when the agent is done. Docker gets the images from the registry your Ploeg names.
- It reads `~/.claude/settings.json` once at the start, only to offer the Unfold address your Claude Code already uses.

No part of it uses an Orca account, relay, webhook or other service of Orca's makers. Orca itself does contact its makers while plugins are on, for its list of withdrawn plugins and its news, whatever plugins you have; the plugin works the same with their address blocked. Unfold Desktop contacts none of them.

Your sign-in is kept in Orca's encrypted store. A computer without a key store keeps it in `~/.config/unfold/orca.json`, which only you can read. **Sign out** in the panel ends it at Unfold too, and so does **Settings › Signed-in editors** in Unfold.

## Develop

`src/worker.ts` is the worker and `src/panel.tsx` the panel; `src/contract.ts` is all they say to each other. `shared/` holds copies of Unfold's own modules: change those in Unfold and run `npm run shared:sync` in `apps/unfold`.

```sh
npx tsc --noEmit && node --test test/orca-*.test.ts   # in apps/unfold: the worker, against the real server
orca plugin dev watch extensions/orca --check         # the plugin in your own Orca, reloaded on every save
orca plugin test extensions/orca                      # the panel
```

The last two need Orca on your computer, so CI does not run them. On Linux the command is `orca-ide`.

To release a version:

1. Raise `version` in `orca-plugin.json` and commit.
2. Run `orca plugin release-entry extensions/orca` and put what it prints first under `releases` in [`orca-catalog.json`](../../../../orca-catalog.json).
3. Check it with `orca plugin validate ../../orca-catalog.json` and commit it in the same pull request. The entry names the first commit, so do not rebase that branch afterwards.
