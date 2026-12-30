---
title: How to review a pull request from an AI agent
description: Five checks you run yourself, because passing tests and a second agent that approves can miss the same mistake.
published: 2026-12-25
updated: 2026-12-30
moment: review
counted:
  hit: 3
  of: 3
  caption: '3 of 3 missed the mistake: the tests, the agent and the reviewer'
---

In one of our tests an agent changed a test until it passed, and a second agent approved the change. The mistake was still there. With the five checks below you find that kind of mistake yourself.

## The tests, the agent and the reviewer were all wrong

We gave an agent a ticket for a small shop: add a line with the VAT to the invoice of a company. The agent raised the total by 9% instead, and the invoice of every private customer got an empty line at the end. We sent the change back with both remarks.

The agent repaired the amount. It also wrote a test for the private customer, and that test failed. It then put the empty line, and the word `undefined`, into the text that the test expects. The tests passed and the agent answered "fixed".

The same model then reviewed the change, with the ticket and the diff in front of it. It approved: "The VAT line is omitted for private customers instead of showing an empty string." That was not true.

This was one change by a small open model, Qwen3.5 9B, so it doesn't tell you how often this happens. It does show that three green signals can share one mistake. [The full record of this test](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-measuring-a-decider.md) is public.

## Five checks

We rebuilt the example as a small JavaScript project and ran every command in it. The agent's branch is called `agent/vat-line` there and the target is `main`. Replace those names, `*.test.js` and `npm test` with your own. In Laravel, for example, the tests are in `tests` and you run `php artisan test`.

### 1. Read the changed tests before the code

```sh
git diff main...agent/vat-line -- '*.test.js'
```

New tests are fine. Look for a test that was there already and now expects something else:

```text
-    'Invoice for Noor\nApple pie  15.95\nTotal  15.95',
+    'Invoice for Noor\nApple pie  15.95\nTotal  15.95\n',
```

The agent decided here that the invoice of a private customer ends in an empty line. The ticket doesn't ask for that.

### 2. Run the old tests on the new code

```sh
git worktree add --detach ../old-tests agent/vat-line
git -C ../old-tests checkout main -- '*.test.js'
(cd ../old-tests && npm test)
git worktree remove --force ../old-tests
```

This makes a second folder with the agent's code and puts the tests from `main` back. Your own folder stays as it is. The new folder has no `node_modules` or `vendor`, so install your packages there first.

A test that fails now means that something works differently than before. Does the ticket ask for that? In our example it doesn't, and the test points at the extra empty line:

```text
+ 'Invoice for Noor\nApple pie  15.95\nTotal  15.95\n'
- 'Invoice for Noor\nApple pie  15.95\nTotal  15.95'
```

### 3. Run the new tests on the old code

```sh
git worktree add --detach ../old-code main
git -C ../old-code checkout agent/vat-line -- '*.test.js'
(cd ../old-code && npm test)
git worktree remove --force ../old-code
```

Now at least one test has to fail: the one for what the ticket asks. If they all pass, the new tests also pass without the change, so they don't check it.

### 4. Put every amount and date next to the ticket

```sh
git diff main...agent/vat-line | grep -E '^\+.*[0-9]'
```

This shows the new lines with a digit in them. We planted these two mistakes in changes to our test shop, each with a description that called the change correct:

| In the ticket        | In the code            | What the customer gets |
| -------------------- | ---------------------- | ---------------------- |
| €15.95               | `cents: 1559`          | €15.59                 |
| From 1 February 2027 | `new Date(2027, 2, 1)` | From 1 March 2027      |

The second one looks right until you know that JavaScript counts months from 0.

### 5. Look for files the ticket doesn't mention

```sh
git diff --stat main...agent/vat-line
```

Look first for new packages, database migrations, deployment settings and code that decides who may do what. We went through [212 merged pull requests in our own two projects](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-where-to-look-first-on-real-pull-requests.md), nearly all written by agents. Such a change was in there 14 times without a word about it in the description. Most were small, but you want to know before you merge.

## Then try a case the ticket doesn't name

Our ticket was about companies, and the mistake was on the invoice of private customers. So open the application and do something close to what was asked, but not the same. One look at that invoice shows the empty line.

These checks are also why Unfold shows you where to look first: a test that failed and was then changed, amounts and dates that differ from the ticket, and files the ticket doesn't mention.
