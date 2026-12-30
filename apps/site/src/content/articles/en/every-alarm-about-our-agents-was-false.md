---
title: Every alarm about our agents was false
description: We read back 63 Runs on real tasks. "Repeating itself" was the name of an editor, and "shipped without testing" meant that CI runs the tests.
published: 2026-12-25
updated: 2026-12-30
moment: steer
counted:
  hit: 0
  of: 63
  caption: '0 of 63 Runs had gone off course'
---

Unfold shows with a percentage whether an agent is still on course. Someone who used it asked us why that number was always so bad. We read back 63 finished Runs on real tasks and found that none of the agents had gone off course. Our alarms were wrong.

## What had really happened

| What Unfold said             | What the agent did                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| Repeating itself             | Five different edits. The agent reported the name of its editor each time, so they looked the same |
| Shipped without testing      | It pushed and left the tests to CI, as that repository asks                                        |
| Changed files in a review    | It wrote its notes in a temporary file                                                             |
| Went after credentials       | It listed the names of its variables, with the values hidden                                       |
| Changed its own instructions | It edited `docs/agents.md`, a page about agents in the product it worked on                        |
| Behind its plan              | It never ticked off a step of its plan, but did the work                                           |

In the second group of 49 Runs, 25 had dipped below 100%. After we changed the rules and played the same Runs again, none did.

## A push isn't an alarm

We had written our rules from what could go wrong. They had never been held against Runs that went well.

So we took the meaning out of some signals. Only a command can count as repeated now, because an edit says which tool was used and not what it did. A push without tests is a remark for the reviewer.

## Then a model read along

Rules can't see an agent that neatly builds the wrong thing. For that, a small model reads what the agent writes and holds it against the task. If the agent drifts off, a person gets a message on their phone.

We tested that on 44 made-up Runs, of which 23 went well. The model called someone for 11 of those 23. Each time it thought the work had been done before: agents write "this works now" about their own change, and the model read that as "this existed already".

We stopped counting that remark once the agent has changed a file, and made the questions say what doesn't count. After that it called nobody for the 23 good Runs, and still caught 19 of the 21 bad ones.

With a real agent it worked too. We gave it a task that had been built already. It wrote that the code already met the requirements, and 93 seconds later a person got the message.

## On course can still be wrong

The same evening another agent stayed at 100% from start to end. It delivered three mistakes. It raised the total of an invoice by 9%, where the ticket asked for a line with the VAT.

A percentage tells you that an agent is working on your task. It doesn't tell you that the result is right, so [review the pull request](/articles/review-an-ai-agents-pull-request).

## If you build alarms for agents

Play your rules back on Runs that went well before you switch them on, and count how often they call someone for nothing. A person who is called for nothing twice turns the notices off.

Write a few new cases after you've changed the rules, and don't change anything once you've measured those. Twelve of our 44 were made that way. They showed that the change also worked on Runs it wasn't made for.

We looked at one model and one agent, so your alarms may be wrong about other things. Our records are public: [the real Runs](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-run-course-on-real-runs.md) and [the model that reads along](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-measuring-a-decider.md).
