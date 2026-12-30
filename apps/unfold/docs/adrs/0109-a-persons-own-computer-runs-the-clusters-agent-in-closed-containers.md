---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# A person's own computer runs the cluster's agent in closed containers

## Context and Problem Statement

[ADR 0102](0102-a-person-can-be-the-agent-of-the-step-that-changes-code.md) let a person do the step that changes code with their own agent, in Orca, T3 Code or a checkout. That agent has everything the person can reach on that computer: their files, their sign-ins, their forge account and every tool they connected. It was never switched on anywhere.

On 2026-12-30 the owner said what it should be. Their computer is one of the places where the agents of a task run, seen from their cockpit, and an agent there can never do anything it could not do on the cluster. It has to be completely sandboxed.

Ploeg now hands out the Run pod the cluster would start, with a ticket that opens its credential gateway for that one Run (Ploeg ADR-0232). What does Unfold do between that pod and a person's computer?

## Decision Drivers

* The agent reaches what it reaches on the cluster, and nothing of the computer.
* What cannot be closed off does not start.
* It works with any cockpit, and without one.
* The person starts it, follows it and stops it. Unfold can start nothing on a computer.
* A person's computer needs no route into the cluster.

## Considered Options

* The plugin on the computer builds the sandbox from Ploeg's pod, and Unfold relays its requests to the credential gateway
* The person's own agent, in a sandbox
* A small Kubernetes on the computer that joins the cluster

## Decision Outcome

Chosen option: **the plugin builds the sandbox and Unfold relays**, because the agent, its limits and its credentials then stay the cluster's own, and there is no second set of rules to keep the same.

* **Where it is chosen.** In **Start work**, as a box under the agents: **Run Builder on my own computer**. It says where the step runs, not who does it, so harness and model stay a choice of their own. It is offered only when Ploeg lets that step and harness run there, only for one version, and never ticked beforehand.
* **The sandbox** (`extensions/claude-code/scripts/computer-sandbox.mjs`). Docker runs the containers of the pod as ordinary users without capabilities, on a network that has no way out. One more container, the tunnel, holds the ticket and answers on that network as the credential gateway. No folder, socket, device, port or variable of the computer goes in.
* **It refuses what it does not know.** Every field of the pod is read by name. One that this version does not know, or a privilege, starts nothing. After Docker made a container the plugin reads back how Docker made it, because a setting of the computer can add a mount nobody asked for, and takes everything away when it is open.
* **The relay** (`src/computer-relay.ts`). `/api/ploeg/computer/{ploegd,forge,model,mcp}/…` on Unfold's own address passes requests to the computer listener of the gateway (`ploeg.computerGateway`), byte for byte. It has no sign-in: the gateway knows the Run by the ticket and refuses one without. No cookie or header of Unfold goes along, and nothing else inside the cluster is within reach.
* **The routes.** `POST /api/ploeg/work-items/:id/computer-run` answers the pod and the ticket to the person the Run acts for. Unfold keeps neither, and an AI client gets a 403. `/computer-run/to-cluster` gives the step to the cluster. `take`, `hand-in` and `give-back` are gone.
* **In the cockpit.** The Orca plugin and `/unfold:work` use the same sandbox. The panel shows what the agent does, step by step, from the transcript Ploeg keeps, as it does for a Run on the cluster. Notes, questions and take-over work as for any Run. After a person's yes, later Rounds of that Work Item start by themselves while the app is open, until they stop it or give it to the cluster.
* **T3 Code** no longer gets a thread for a step. A person's own agent does a whole Work Item instead ([ADR 0106](0106-a-person-does-a-work-item-themselves-and-it-counts-as-any-other.md)).

### Consequences

* Good, because the model, the budget, the branch fence and the figures are those of any Run. Nothing about agents has an exception for a computer any more.
* Good, because a client's code goes to the model the installation chose, also from a person's computer.
* Bad, because the person can open the containers on their own computer. They can read what the agent reads and change what it reports. They hold no more than that one Run, and the next steps check the change as they check any other.
* Bad, because the first start gets images of several gigabytes, and a computer that sleeps loses the Run. What was pushed stays, and the step waits again.
* Bad, because the tunnel's container does have a network, which it needs to reach Unfold. It runs Ploeg's own program from the image the installation names, so a person trusts their Unfold and Ploeg as they already do for the code those deliver.
* Neutral, because only Docker is supported, from version 28.

### Confirmation

* `test/computer-sandbox.test.ts` covers the containers, every refusal and the cleaning up, with the pod of Ploeg's own golden file.
* `test/computer-relay.test.ts` covers the relay: what goes along, the four doors, streaming and a computer that goes away.
* `test/own-computer.test.ts`, `test/start-work.test.ts` and `test/own-computer-view.test.mjs` cover the routes, the choice and the page.
* `test/orca-computer.test.ts` and `test/claude-code-work.test.ts` cover the panel's worker and the script.

## Pros and Cons of the Options

### The person's own agent, in a sandbox

* Good, because it could use the person's subscription and the app's own chat.
* Bad, because it needs their sign-in inside the sandbox, and its tools, its model and its limits would not be the cluster's.

### A small Kubernetes on the computer that joins the cluster

* Good, because the pod would run without any translation.
* Bad, because the computer would hold a credential of the cluster and a route into its network, which is more reach than a Run has.

## More Information

* Replaces [ADR 0102](0102-a-person-can-be-the-agent-of-the-step-that-changes-code.md). Ploeg's side is Ploeg ADR-0232.
* What a person sees and types is in [Run a step on your own computer](../../../../docs/how-to/do-a-task-on-your-own-computer.md).
* On 2026-12-30 a program inside the agent's container tried to get out, on Linux with Docker 29 and the images of Ploeg 0.2.0-rc.297: no capability, no Docker socket, no ticket in any process, and only the four ports of the tunnel answered. The internet, the other networks, the host and DNS did not.
* Look at this again when a cockpit can show a terminal of a container, or when a person asks for an engine other than Docker.
