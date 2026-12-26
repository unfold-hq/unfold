---
status: proposed
date: 2026-12-25
decision-makers: Ryan Grippeling
review-by: 2027-03-25
---

# The plane flies as high as a Run is on course, and the flight stays

## Context and Problem Statement

The live Work Item page draws every Run as a flight. Until now its height followed the number of tool calls per minute. The owner watched a real Run on 2026-12-25 and asked three things: what the plane's going up and down is based on, why the picture is gone once the work is over, and whether the agent is still working on the right task, "constantly checked, with what the problems are, whether it is drifting off and by how many percent".

Unfold had the answers but not in one place. [ADR 0046](0046-a-running-runs-health-is-computed-from-its-own-facts-and-a-judge-only-advises.md) gives a running Run a health of three words, forgets it when the Run ends, and [RFC-0009](../../../../docs/design/rfc-0009-judging-a-run-by-its-kind-of-work.md) only recorded what the decider finds outside the brief, without showing it. Busy is also not the same as on course: an agent that repeats a failing test flies high on calls per minute.

## Decision Drivers

* One look says whether the agent is on course, by how much, and what pulls it off.
* A percentage must have a definition a person can check, and must not claim a precision nobody has.
* The flight of a finished Run stays, also for Runs that ran before this change.
* No new model call decides anything, and Ploeg does not change.
* What could not be judged is named and never reads as fine.

## Considered Options

* Replay the health checks over the kept transcript, and draw the result as the height
* Store a reading every few seconds while a Run runs
* Ask a model every minute how well the Run is on course
* Keep calls per minute as the height and add a health line under it

## Decision Outcome

Chosen option: **replay the health checks over the kept transcript, and draw the result as the height**, because the checks are a pure function of the Run, its transcript and a moment, so the same answer comes out during and after the Run without storing anything.

1. **The share.** Every signal of a Run's health gets a level: 0 when nothing is wrong, 50 where the signal turns Watch, 100 where it turns Off track, and in between by its own number. The share on course is 100 minus the level of the worst signal. 100 % is "no check has anything to say" and 0 % is "a check calls it Off track"; it is not a chance of success.
2. **The course.** [`run-course.js`](../../public/core/run-course.js) works out that share at evenly spread moments of the Run, at most 90, and lists every problem with its first and last moment, its worst level and, while the Run runs, which way it moves in two minutes.
3. **Two lanes.** *Inside the lines* takes what the decider, the judge and the tripwires say about the task: off the brief, a crossed tripwire. *Moving forward* takes the rest: silence, time, pace, repeats, budget. Each has its own percentage.
4. **The picture.** The plane flies as high as the share, with a red dotted line at 0 %. A dip carries its percentage and, with room, its problem. Under the flight a Course panel says the same in words. After the last Run the flight and the panel stay, with the average over the time that could be judged and the lowest moment.
5. **Off the brief is shown.** The decider now reads the first 700 characters of the task's description next to its title, and `off_brief` moves from `record` to `show`, like the other two progress checks: a score of 3 is Watch. This is the owner's request and overrides the earlier plan to record it for two weeks first. Right and Wrong keep measuring it.
6. **A remark fades.** What the decider said counts in full at first and is gone after ten minutes without a new one, because the agent may have turned back since. A medium tripwire fades the same way. A high one stays until a person says it is fine.
7. **What is for the review stays out of the percentage.** A push without a test run, a push with failing tests, a failing test that was changed until it passed and a review that touched files are facts about the change. The agent is not going the wrong way because of them, and nothing a person says to it now would help. The course lists them as `remarks`, the panel names them in one line while the Run works, and [Look here first](0082-a-reviewer-is-told-where-to-look-first.md) tells the reviewer. They never lower the share.
8. **Nothing acts on it.** The course informs. It never stops, steers or requeues a Run, and it says who is reading: without a decider, or with the progress checks off for the Team, the panel says that nobody reads the work against the task.

### Consequences

* Good, because a finished Run keeps its flight as long as Ploeg keeps its transcript, and Runs from before this change have one too.
* Good, because an agent that is busy with the wrong thing now flies low, where it used to fly high.
* Good, because a changed threshold changes past and present Runs alike, and there is one definition of health.
* Bad, because the percentage is as rough as the thresholds of RFC-0007. It shows direction and size, not a measurement.
* Bad, because opening a Work Item reads the transcript of each of its Runs once: at most 40 Runs, 4 at a time, with finished Runs kept in memory.
* Bad, because budget counts only at the newest moment of a running Run: Ploeg reports what a Run cost, not when.
* Neutral, because the description of the task now goes to the decider, which already reads what the agent writes about it. The same secrets are taken out first.

### Confirmation

* `test/run-course.test.mjs` pins the share, the lanes, the trend, the fading and what stays unknown, against the same fixtures as the health checks.
* `test/run-course-service.test.ts` proves the route's limits, that finished Runs are read once, and that a person without the Work Item gets nothing.
* `test/live-flight.test.mjs` and `test/live-course.test.mjs` pin the height, the dips and the words, also after landing.
* `test/work-kind.test.mjs` pins that a remark for the review never makes a Run Watch, and `test/course-alerts.test.ts` that a tripwire a person called fine no longer counts.
* Reconsider when fewer than half of the "off the brief" remarks are marked Right after 30 of them, or when Ploeg reports a course of its own.

## Pros and Cons of the Options

### Store a reading every few seconds

* Good, because the course is what a person saw at that moment.
* Bad, because it needs a table, a poller for Runs nobody looks at, and has nothing on Runs that already ended.

### Ask a model every minute

* Good, because a model can weigh the work against the task as a whole.
* Bad, because it costs money or a scarce free quota on every Run, and a number from a model cannot be checked. The judge of ADR 0046 still gives its verdict and counts in the course.

### Calls per minute with a health line under it

* Good, because nothing changes for who knows the picture.
* Bad, because the picture then says one thing and the line under it another.

## More Information

**Update, 2026-12-26.** The drawing of the flight and the Course panel left Unfold with the pages they stood on ([ADR 0090](0090-an-unfinished-part-leaves-unfold-with-its-code.md)). The share on course, its problems and the route stay: the off-course alert and the clear Work Item page read them. The judge left too and no longer counts in the course.

[Browser UI](../browser-ui.md) describes the page and the [HTTP contract](../contracts/api.md) the route. ADR 0046 stands: health is still computed on the server and the judge still only advises. This record adds the percentage and the time after the Run.

* 2026-12-25: checked on 14 real Runs ([record](../../../../docs/research/2026-12-25-run-course-on-real-runs.md)). A Run is judged after five tool calls instead of only after a plan or five minutes, an edit no longer counts as a repeated command, and a push without a test run is at most Watch and fades.
* 2026-12-25: the owner read the percentage as "how likely is it on track" and asked why it is always so bad. Replayed on the 49 Runs of five more real tasks ([record](../../../../docs/research/2026-12-25-run-course-on-real-runs.md#the-second-reading-five-more-tasks)), every remark behind it was false or only for the reviewer. Point 7 is the answer, with a pace that waits for the first finished step of a plan and a review that may read for half of its time limit.
