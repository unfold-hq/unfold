---
type: explanation
audience: [owner, operator, developer, product-owner, contributor, agent]
owner: unfold
last_verified: 2026-12-30
verified_by: "Built the map with mise run process-map against Ploeg 0.2.0-rc.296, opened the overview and the new process at desktop width, and ran mise run process-map-check: 22 processes, 352 steps and 945 ways in. Read the steps of six processes again: start, build, review, decide, steer and parallel work"
---

# How Unfold works, step by step

The [process map](https://docs.unfoldhq.dev/processes/map/) shows every process in Unfold and [Ploeg](../reference/glossary.md): how a ticket becomes a pull request, how somebody signs in, how money is reserved, how a release is made. Each step says who does it, where it happens, and which line of code or test shows it.

## What you can open

| Page | What it is for |
| --- | --- |
| [Overview](https://docs.unfoldhq.dev/processes/map/) | Pick a process, and see what stands out across all of them |
| [Walkthrough](https://docs.unfoldhq.dev/processes/map/walkthrough.html) | Go through the drawings one by one, on your own or in a meeting |
| [C4 drawings](https://docs.unfoldhq.dev/processes/map/c4.html) | See the systems around Unfold, its programs, and what is inside each one |
| [Every way in](https://docs.unfoldhq.dev/processes/map/ways-in.html) | Look up a screen, API call, job, workflow, flag or guide and find its step |
| [Not mapped yet](https://docs.unfoldhq.dev/processes/map/not-mapped.html) | See what is missing, and which questions are open |

## How sure a step is

| Word | Meaning |
| --- | --- |
| A test shows it | An automated test does this step. The step links to it. |
| The code does it | The step links to the code. No test on the map does it. |
| A page says so | Only a written guide says it, for example because a person does it by hand. |
| Not confirmed | Somebody assumes it. The step carries the question to answer. |

A test or a line of code shows that a step exists. It does not say how often the step goes right.

## Why it stays true

The drawings are text files next to this page, written in [LikeC4](https://likec4.dev/). A check reads them in every pull request. It fails when a file, a function or a test behind a step is gone. It also fails when Unfold gets a new screen, API call, job, workflow, flag or guide that belongs to no step.

Ploeg changes in its own repository, so the map names the Ploeg version it was checked against. The [weekly run](../operations/ci.md) checks it against the version Unfold uses, and opens an issue when they differ.

The check cannot read whether a sentence is still right. That stays with the person who changes the step: see [Change the process map](change-the-map.md).
