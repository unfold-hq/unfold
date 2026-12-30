---
type: how-to
audience: [developer, operator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Walked on 2026-12-30 in Chromium, at desktop and phone width, with a real Ploeg (its ADR-0227), Gitea 1.25 and Vikunja, two people, and a stand-in for the agents: a ticket taken on, the pull request found by its branch, read, sent back, read again and merged; work without a ticket; a pull request named by its number; work given to agents and taken back; work finished without a pull request; a refusal for the second person. test/own-work.test.ts, test/own-work-view.test.mjs and test/mcp-own-work.test.ts cover the API, the screens and the tools for an AI app. Not walked: GitHub and GitLab, with which Ploeg is tested against stand-ins."
---

# Do a Work Item yourself

Use this when you do a task yourself, by hand or with your own agent in Orca, T3 Code, an editor or a terminal, and want it to count like the work of agents: one Work Item, one page, your own pull request, a review by the Team's reader if you want one, and Done when it is merged. No agent starts, and nothing is spent until you ask for a review.

You need a Ploeg with its ADR-0227, a Developer or Admin account and a repository Ploeg knows. The repository need not be ready for agents.

To let the Team's own agent do the building step on your computer, read [Run a step on your own computer](do-a-task-on-your-own-computer.md) instead.

## Take it on

| You do | Choose **I’ll do this myself** |
| --- | --- |
| A ticket on your board | On the ticket, on **Tasks** |
| Something nobody wrote a ticket for | In **Start work**, below what you typed |
| Work that agents stopped on | On its Work Item, under **Go on yourself** |

Unfold gives you a branch and says that you are on it, on the Work Item and on **Now**. When agents worked on it before, you go on with their branch. Type a branch name of your own if you already have one.

In [Orca](use-unfold-in-orca.md#8-do-a-whole-task-yourself) you do all of this in Unfold's panel, and the branch opens there by itself. In a chat with [Unfold as an agent](use-unfold-from-an-acp-editor.md#do-work-yourself), in T3 Code or an editor, it is `/myself`.

**Go on yourself** on the page opens the branch in the app you work in. See [Open work in your own app](open-work-in-your-own-app.md).

## Open a pull request

Push the branch to the repository itself, not to a fork, and open a pull request from it. Unfold shows it within ten minutes, and at once when your forge tells Ploeg about pull requests. If it comes from another branch, choose **Name the pull request** and give its number.

## Have it read

Choose **Have Ploeg read it**, or tick **Have Ploeg read my pull request when I open it** when you take the work on. The agents of your Team that review do so, with the same instructions as for the work of agents. The findings come as a comment on your pull request. When your repository [shows a change before review](https://github.com/ploeg-hq/ploeg/blob/development/docs/how-to/show-a-change-before-review.md), the film and the result per requirement are made for your pull request too. A review uses the Team's model budget.

When the reader asks for changes, the Work Item says **Your turn** and you get a notice. Nobody else does. Push to the same branch and choose **Have it read again**.

## Finish it

- **Merge the pull request.** The Work Item is Done, and so is the ticket if Ploeg closes your tickets.
- **Choose It is done** when the work needed no pull request, such as a setting.
- **Choose Let agents finish it** to give it to your Team. With a pull request they go on from your branch, so push first. Without one they start on a branch of their own.

## From your own agent

An AI app that is [connected to Unfold](ask-from-an-ai-client.md) can do the same for you, after you say yes. Ask it "I do ticket 184 myself, give me the branch", and later "have my pull request read". It uses `unfold_do_myself` and `unfold_own_work`.

## What others see

Your colleagues read on the Work Item that you are on it. Your open pull request is on their **Now**, because somebody must merge it. Nothing else of it asks them anything. Only you can have it read, give it away or finish it. To go on without you, somebody assigns the ticket to Ploeg or cancels the Work Item.

In **Insights**, work people did is a number of its own, without a name or a Team, and it is not in the figures about agents. Unfold never bills it.

## When it does not work

| It says | Do this |
| --- | --- |
| Agents work on this Work Item or are about to | Choose **Take control** on its page first, or cancel it. |
| An agent's pull request waits for a person | Review that one, or ask for changes on it. |
| Somebody else does this themselves | Ask them. Assigning the ticket to Ploeg ends it. |
| Ploeg sees no open pull request of this work yet | Open one from the branch, or name its number. |
| That pull request comes from a fork | Push the branch to the repository itself. |
| Nothing happens after you opened it as a draft | A draft is not read. Mark it ready for review. |
| This Team has nobody who reads a pull request | Whoever set up the Team adds a reviewing step. |
| This Ploeg version cannot record that a person does the work | Update Ploeg. |
