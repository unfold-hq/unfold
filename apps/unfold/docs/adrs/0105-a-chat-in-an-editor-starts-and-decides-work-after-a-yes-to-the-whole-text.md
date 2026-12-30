---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# A chat in an editor starts and decides work after a yes to the whole text

## Context and Problem Statement

[ADR 0058](0058-an-acp-editor-uses-unfold-as-the-agent-unfold-which-follows-one-work-item.md) made Unfold an agent people can chat with in PhpStorm, Zed, Orca and T3 Code. It let a chat answer, steer and hand off work, but not start it: its fifth point waited for Ploeg to hold a delegation as a proposal, so `/propose` only wrote a draft nobody kept. Since then `unfold-mcp` and the Orca plugin start work after a person confirms it. On 2026-12-30 the owner asked for everything to be possible from the app somebody works in. May a chat in an editor start work, and decide about it?

## Decision Drivers

* A person reads the whole of a change and what it may spend before it happens (system ADR-0037).
* Orca and T3 Code answer an agent's permission requests themselves when a person gives agents full access.
* Every client says the same about the same change.
* The agent needs nothing but Node.js, and people start it from its own directory.

## Considered Options

* **The chat starts and decides work after a yes, with the plans `unfold-mcp` uses**
* Keep `/propose` until Ploeg offers an admission that waits for a person
* Send the person to Unfold with a prepared start, as a client that cannot ask does

## Decision Outcome

Chosen option: "**the chat starts and decides work after a yes**", because the person who would approve a proposal is the one who types the command.

1. **Starting.** `/start` takes a title, a brief and, if the person names it, a project or repository. Otherwise the Git remotes of the chat's folder say which repository. With a client that shows forms, a start that misses something is asked for in one. The chat then follows the Work Item.
2. **Deciding.** `/approve`, `/reject`, `/retry`, `/takeover`, `/handback` and `/stop` do to the followed Work Item what the same buttons do in Unfold.
3. **A yes that no program gives.** Each change is asked for in an ACP form when the client shows forms, because only a permission request is answered by full access. The form or the permission request holds the whole text, and the action record keeps its hash.
4. **The same rules, copied.** The agent uses `src/start-plan.ts` and `src/work-plans.ts`. `scripts/shared-modules.mjs` writes them as JavaScript to `extensions/acp-agent/shared`, as it copies them for the Orca plugin. Node.js reads no TypeScript from an installed package. A test fails when a copy differs.
5. **No proposal from a chat.** `/propose` is gone. This replaces point 5 of ADR 0058.
6. **A chat keeps what it follows.** Editors stop an agent between messages and start it again for the same chat. The agent therefore keeps the id of the followed Work Item on the person's machine, and no text.
7. **Your own work.** `/myself` records that the person does the work themselves ([ADR 0106](0106-a-person-does-a-work-item-themselves-and-it-counts-as-any-other.md)): the followed Work Item, a tracker task or something new. The chat gives the branch and the Git command, and changes nothing in the clone. `/pr`, `/review` and `/done` go on with it, and `/handback` gives it to the agents, as it does after a take-over.

### Consequences

* Good, because somebody who works in an editor or in Orca needs no browser to start, decide or stop work.
* Good, because the chat had its own copy of the rules for answers and notes, and now has none.
* Bad, because a client that shows no forms and answers permission requests by itself would start work unseen. Neither Orca nor T3 Code is such a client.
* Bad, because a change to a shared module reaches people only with a new version of the agent.

### Confirmation

`apps/unfold/test/acp-agent.test.ts` starts work from a clone, from a form and with a named place, refuses without a yes, and approves, rejects and stops a Work Item against a stand-in Unfold. It also stops the agent and opens the chat again. `sharedDrift` in the same file compares the copies. `apps/unfold/test/acp-own-work.test.ts` takes on, starts, names, has read, hands over and finishes own work against the real server with a stand-in Ploeg.

## Pros and Cons of the Options

### Keep `/propose`

* Good, because a second person could decide.
* Bad, because Ploeg has no such admission, so people got a text to copy.

### A prepared start in Unfold

* Good, because it works with a client that cannot ask.
* Bad, because every ACP client can ask, so it only adds a trip to the browser.

## More Information

The how-to is [Use Unfold from PhpStorm and other ACP editors](../../../../docs/how-to/use-unfold-from-an-acp-editor.md).

* 2026-12-30: Proposed with its implementation.
* 2026-12-30: Point 7 added with `/myself`.
