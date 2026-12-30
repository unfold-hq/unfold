---
title: How often parallel pull requests conflict, counted in 618 of ours
description: One in seven had a merge conflict. Below four changed files there was none, and nearly a third of the conflicts was only in documentation.
published: 2026-12-30
moment: what-needs-you
counted:
  hit: 85
  of: 618
  caption: '85 of 618 pull requests had a merge conflict'
---

If you let several AI agents work at the same time, they change the same files. We counted how often that went wrong in December, in our two public projects. Of 618 merged pull requests, nearly all written by agents, 85 had a merge conflict. That is 14%.

A shared file is much more common than a conflict: 384 of the 618 changed a file that another pull request, open at the same time, changed as well. Most of the time Git puts the two together by itself.

## Large pull requests conflict far more often

| Changed files | Pull requests | With a conflict | Share |
| ------------- | ------------- | --------------- | ----- |
| Up to 3       | 64            | 0               | 0%    |
| 4 to 10       | 214           | 10              | 5%    |
| 11 to 25      | 235           | 35              | 15%   |
| 26 or more    | 105           | 40              | 38%   |

A large change usually takes longer too, so the number of files is not the only cause. For planning, the outcome is the same: split a ticket that touches 30 files.

## Nearly a third was only about documentation

In 27 of the 85 pull requests the conflict was only in Markdown files. These are mostly pages where everybody adds a line, such as a list of features or an index of decisions. The most frequent one was a single page that describes our whole interface, with 20 conflicts.

What helps is one file per subject, with an index that a script makes. For a plain list you can also tell Git to keep the lines of both sides, in `.gitattributes`:

```text
docs/features.md merge=union
```

We merged our 85 conflicts again with this rule for all Markdown files, and 58 were left. Use it only for lists. Git no longer warns you, so when two people rewrite the same sentence, you get both versions below each other. We tried this with Git itself, not with the merge button of GitHub or GitLab.

## See whether two branches conflict before you review them

```sh
git fetch origin
git merge-tree --write-tree --name-only origin/feature-a origin/feature-b
```

Git merges the two branches in memory and leaves your files alone. If they conflict, it names the files and ends with exit code 1. You need Git 2.38 or newer. If you know this before the review, you choose which one goes first, and the other gets its conflict solved while the work is still fresh.

## Count it in your own project

This lists the merge commits since 1 December where somebody had to solve a conflict:

```sh
git rev-list --merges --parents --since=2026-12-01 HEAD |
  while read -r merge ours theirs; do
    git merge-tree --write-tree "$ours" "$theirs" > /dev/null || echo "$merge"
  done
```

It does every merge again and shows the ones Git can't do alone. We counted the same way, per pull request, over everything merged from 1 December 2026 up to the morning of 30 December in [Unfold](https://github.com/unfold-hq/unfold) and [Ploeg](https://github.com/ploeg-hq/ploeg). Dependency updates and other pull requests made by bots are left out.

The real number is higher. If you solve a conflict during a rebase, no merge commit is left to count. And two changes that don't conflict in Git can still break each other, so run your tests on the merged result.
