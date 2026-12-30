---
type: how-to
audience: [developer, operator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Written with the implementation: apps/unfold/extensions/claude-code/scripts/computer-sandbox.mjs, apps/unfold/src/own-computer.ts, apps/unfold/src/computer-relay.ts and apps/unfold/extensions/orca/src/computer.ts, against Ploeg's ADR-0232. On 2026-12-30 the containers ran on Linux with Docker 29 and the images of Ploeg 0.2.0-rc.297: they started in under three seconds, a program in the agent's container found only the four ports of the tunnel open, and stopping left no container, volume or network behind. test/computer-sandbox.test.ts, test/computer-relay.test.ts, test/orca-computer.test.ts and test/claude-code-work.test.ts cover the refusals, the relay, the panel and the script. The same day a whole task ran against Ploeg 0.2.0-rc.298 on a k3s cluster with a real credential gateway, Forgejo and a scripted model: 45 attempts to get out, made by the agent, ended the same way on the computer as in the cluster's Run pod, and a requested change came back to the computer for the next round. scripts/computer-sandbox-check.sh passed all 66 attempts on Linux. On a Mac with an Apple chip and Docker Desktop, engine 29.5, all 69 attempts ended as they should, nothing stayed behind, and opencode and OpenHands started. There Docker held a sign-in ghcr.io refused, which stopped it from getting the images: since then the script asks without it. Not run: a real model, images that need a sign-in, and a whole task on macOS."
---

# Run a step on your own computer

Use this when you want an agent of a task to work on your own computer instead of on the cluster, and follow it from the app you work in. It is the same agent: the same harness, the same model, the same budget and the same rules. It works in closed containers in Docker, and it can do nothing there that it could not do on the cluster.

To use your own agent and your own subscription instead, [do the whole Work Item yourself](do-a-work-item-yourself.md).

You need:

- A Ploeg that lets your Team do this. Whoever installed it [switches it on](#switch-it-on).
- Docker, version 28 or newer, such as Docker Desktop. It must be running.
- Room for the agent. Its images take about six gigabytes, once. On a Mac with an Apple chip the agent starts slower, because they are made for Intel processors.
- [Unfold's plugin for Orca](use-unfold-in-orca.md), or [the one for Claude Code](install-the-unfold-plugin.md).

## Choose it

In **Start work**, tick **Run Build on my own computer** under the agents. The box is there when the step that changes code and its harness may run there, and when one harness builds the task. The other steps stay on the cluster.

The step then waits for you. The page of the task says so, and it stands among the work that needs you.

## Run it from Orca

Open the Work Item in the Unfold panel and choose **Run it here**. The first time takes longer, because Docker gets the images.

The panel then shows what the agent does. You leave it a note, answer its question or take over as you do for an agent on the cluster, and the page of the Work Item shows the same. Orca shows no workspace for it: the agent works in its own copy, and the branch is on the forge.

When you ticked the box in Orca's own start form, the step starts by itself. So do later rounds of the same work, such as after a review, while Orca is open. That ends when you choose **Stop it on this computer** or **Run it on the cluster**.

## Run it from Claude Code or a terminal

In Claude Code:

```
/unfold:work 184
```

| You want | Type |
| --- | --- |
| Stop the agent here | `/unfold:work stop 184` |
| Let the cluster do it after all | `/unfold:work cluster 184` |
| See what runs on this computer | `/unfold:work list` |

To start every step you chose for this computer by itself, leave this running in a terminal. It looks once a minute and starts only what you chose yourself:

```
node <plugin>/scripts/unfold-work.mjs watch
```

## What the agent can reach

| On your computer | It reaches |
| --- | --- |
| Your files, folders and other repositories | No |
| Your sign-ins, keys, environment variables and Docker itself | No |
| Your MCP servers, plugins and settings | No |
| Your network and the internet | No |
| The repository of the task, on the task's own branch | Yes, through Ploeg |
| The model and the tools your Team gave this step | Yes, through Ploeg |

Its containers sit on a network with no way out. One small container beside them passes requests to your Unfold, with a ticket that is good for this one step. Ploeg checks every request, as it does for an agent on the cluster, and adds the keys itself, so no key is on your computer.

To see for yourself that this holds on your computer, run the check in a clone of Unfold, with the images your Ploeg uses. It starts the same containers without a task, tries some sixty ways out from inside, shows that one of them works from an ordinary container,, says what it reached, and takes everything away again:

```
node apps/unfold/scripts/computer-sandbox-check.mjs \
  --agent ghcr.io/ploeg-hq/agent-runner:0.2.0-rc.298 \
  --worker ghcr.io/ploeg-hq/ploeg-worker:0.2.0-rc.298
```

It is your computer, so you can open the containers and read what the agent reads. The next steps check the change as they check any other.

## Good to know

- **Keep the computer awake and online.** When it sleeps, the step ends after a few minutes. What the agent pushed stays on the branch, and the step waits for you again.
- **It counts as any other Run**: in the budget of the task, in its costs and in the limit on how many agents your Team runs at once.
- **When the agent is done** its containers and everything in them are taken away. The images stay, so the next start is quick.

## When it does not work

| It says | Do this |
| --- | --- |
| Docker is not on this computer, or is not running | Install or start Docker, then try again. Set `UNFOLD_DOCKER_BIN` when its command is in an unusual place. |
| Docker cannot close off an agent's network | Update Docker to version 28 or newer. |
| Docker may not read an image | Sign Docker in to that registry once, with the command it shows. A sign-in that ran out only matters for images not everyone may read. |
| The Run asks for something this version of the plugin does not know | Update the plugin. Until then, run the step on the cluster. |
| Docker on this computer does not close the agent off | A setting of your Docker adds something to every container. Take that setting away, or run the step on the cluster. |
| This Team runs as many agents as it may | Wait until one is done. In Orca it starts by itself then. |
| Ploeg does not know which person this step waits for | Whoever installed Ploeg maps your tracker account to you. |
| This Unfold has no way from your computer to Ploeg | Whoever runs Unfold sets `ploeg.computerGateway`, below. |

## Switch it on

For whoever installed Ploeg and Unfold. Ploeg's credential gateway must be on.

1. Name the Teams in Ploeg, and let Unfold's pods reach the gateway ([Ploeg's page](https://github.com/ploeg-hq/ploeg/blob/development/docs/how-to/let-people-do-a-task-on-their-own-computer.md)):

    ```yaml
    executor:
      ownComputer:
        teams: [builders]
        ingressFrom:
          - namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: unfold}}
            podSelector: {matchLabels: {app.kubernetes.io/name: unfold}}
    ```

2. Give Unfold the address of the gateway's computer listener:

    ```yaml
    config:
      ploeg:
        computerGateway: http://ploeg-credential-gateway.ploeg.svc:8085
    ```

3. Look at the route in front of Unfold. The containers talk to `https://<unfold>/api/ploeg/computer/…`. It has no sign-in page, because the ticket is checked by the gateway. A model can think for minutes before it answers, and a push can be large, so a proxy with a short time limit or a small body limit needs an exception for that path.

The box shows in **Start work** when all three are right. `ploeg.computerGateway` is in the [configuration reference](../../apps/unfold/docs/operations/configuration.md).
