---
title: Two agents changed the same file, and warning them did nothing
description: Told that another agent was changing the same file, ours carried on in 4 of 4 tries. Shown that agent's patch, it adapted in 4 of 4.
published: 2026-12-30
moment: hand-off
counted:
  hit: 4
  of: 12
  caption: '4 of 12 answers adapted, the four that had seen the patch'
---

Two agents worked on a small shop at the same time. One built the command `order`, which saves an order. The other built `total`, which says what an order costs. Both needed a file that stores orders, and both started writing `shop/orders.py`.

We wanted to know what makes one agent take the other into account. The agent was Pi with Qwen3.5 9B, an open model that runs on your own computer. We tried three things, and only the last one worked.

## They didn't talk

We gave the agents a way to leave each other a message. In five Runs of 50 to 95 minutes none of them used it.

In two of those Runs we asked, right after the first change, whether the other agent should know something. One noted that the other might need its format and went on with its tests. The other ignored the question.

## A warning sent them searching

Next we told both agents that another one was changing the same file. Both went looking for that version with `git fetch`, `git rebase` and `git log`. They found nothing, because the other agent hadn't pushed anything yet.

So both carried on. We ended up with two files called `shop/orders.py`: one kept the items of every order in `orders.dat`, the other kept a total for every order in `orders.json`.

## The patch worked

We then went back to the moment right after the `total` agent had written its own version, and asked it twelve times for its next step:

| What the agent is told                      | Keeps its own format | Moves to the other's format |
| ------------------------------------------- | -------------------- | --------------------------- |
| Nothing                                     | 4 of 4               | 0 of 4                      |
| Another agent is changing the same file     | 4 of 4               | 0 of 4                      |
| The same, with the patch of the other agent | 0 of 4               | 4 of 4                      |

With the patch, two answers rewrote the file at once. The other two said they would, and opened their own file first.

## Do this with your own agents

Say you have two agents in two Git worktrees, `../agent-order` and `../agent-total`. This prints every file that both have changed, new files included:

```sh
for tree in ../agent-order ../agent-total; do
  git -C "$tree" add --intent-to-add .
  git -C "$tree" diff --name-only main
done | sort | uniq -d
```

`--intent-to-add` makes `git diff` show new files too. It commits nothing.

Then give one agent the patch of the other:

```sh
git -C ../agent-order diff main -- shop/orders.py
```

Ploeg can do this by itself. Every 30 seconds it looks which files each agent has changed. When two of them change the same file, each gets the other's patch before its next step. This is off by default, because we don't know yet what it costs and how much better the two pull requests fit in the end.

## What we don't know

This was one small model, an invented shop and twelve answers. A larger model may start talking by itself. [The full record of this test](https://github.com/ploeg-hq/ploeg/blob/development/docs/research/2026-12-29-another-agent-changes-the-same-file.md) is public.

If both pull requests are open already, you don't need an agent to see whether they clash. We explain that in [how often parallel pull requests conflict](/articles/how-often-parallel-pull-requests-conflict).
