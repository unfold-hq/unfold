---
status: proposed
date: 2026-12-25
decision-makers: Ryan Grippeling
review-by: 2027-03-25
---

# A running agent that goes off course calls a person

## Context and Problem Statement

[ADR 0080](0080-the-plane-flies-as-high-as-a-run-is-on-course-and-the-flight-stays.md) draws how far a Run is on course. A person sees that only with the Work Item open, and a Run works for minutes to an hour while the person who handed it off does something else. The owner put it as a question on 2026-12-25: think about who is going to look at it, does anybody look at it at all, or is it just alerts.

Who is there, and what they need:

| Person | Looks at a running flight? | Needs |
| --- | --- | --- |
| Whoever filed the task | No, they are in the tracker | That it started, that it is done, that it needs them |
| Whoever handed it to a Team | Rarely, and only the first few times | One call when the agent goes wrong, with the reason and what to do |
| Whoever reviews the change | After the Run | Where to look harder |
| Whoever leads the Team | Never | How often a call was right |

So the alert is the product, and the flight is the explanation behind it. How does Unfold decide that a person must be called?

## Decision Drivers

* A false alarm costs more than a late one: a person who is called for nothing twice turns the calls off.
* Something must be wrong that a person can change now. A fact that is only interesting stays in the course.
* It works while nobody has a page open.
* Ploeg does not change, and nothing stops or steers a Run by itself.

## Considered Options

* Call on named problems, each with its own bar
* Call when the percentage falls below a line
* Call on every change to Off track
* No call, a better page

## Decision Outcome

Chosen option: **call on named problems, each with its own bar**, because a percentage does not say what a person should do, and the sentence that does is per problem.

1. **What calls.** [`course-alert.js`](../../public/core/course-alert.js) lists nine problems in the order a person should hear them, each with one sentence on what is wrong and one on what to do:

    | Problem | Bar |
    | --- | --- |
    | A crossed tripwire | At Off track |
    | The agent thinks the work is already done | One remark scoring 3 in ten minutes |
    | It works on something the task does not ask for | Two remarks scoring 3 in ten minutes |
    | The AI judge calls it off the task | At Off track |
    | It says it is stuck or needs a person | Two remarks scoring 3 in ten minutes |
    | The same command again and again | At Off track for three minutes |
    | Going round in circles | At Off track |
    | Nothing changed yet | At Off track |
    | Keeps reading without doing anything | At Off track |

2. **What never calls.** Silence, pace, time and budget end in Ploeg's own stop, which already asks for a person. A push without a test run, and a reviewer that changes files, are for whoever reviews the work.
3. **A loop on the server.** [`run-health/alerts.ts`](../../src/run-health/alerts.ts) reads the course of every running Run once a minute for no viewer, like the tripwire reader. It writes nothing to Ploeg.
4. **One call.** An alert is one problem on one Run. It ends when the agent finds its way back or the Run ends, and the same problem on the same Run opens the same alert again. A person gets one notice per Run, and a second only for a crossed tripwire.
5. **Where.** A card at the top of Now that is not there when nothing is wrong, the box at the top of the Work Item, the counts and the desktop notification that Now already feeds, and the moment **A running agent goes off course** on ntfy, Web Push, Slack and Teams. Whoever handed the work off gets it first, in place of the general notice. Now and the Work Item quote the words the decider called for, so a person can judge without looking for them; a notice carries none. Both say how many people were told. An alert that told nobody says that too, with the way to be told next time, and Insights counts those, because a call nobody hears looks the same as an agent that does well.
6. **A person answers in one tap.** **It is fine** ends the alert for the rest of that Run and marks the decider's remarks behind it wrong, so the course climbs back as well. The answer is kept, and it is how the bars are measured.
7. **On by default.** The flag `runs.course-alerts` is per Team. The rules raise nothing on the 14 real Runs of the [record](../../../../docs/research/2026-12-25-run-course-on-real-runs.md), none of which strayed. A notice still needs a person who chose a channel and the moment.

### Consequences

* Good, because a person can close the page, which is what they do anyway.
* Good, because every call says what to do, and saying "it is fine" costs one tap.
* Good, because the alerts and their answers give a number to judge the rules by.
* Bad, because Unfold now reads the transcript of every running Run of such a Team once a minute.
* Bad, because the two most useful problems, off the brief and already done, need a configured decider. Without one the calls are about repeats, circles and no progress.
* Neutral, because an alert up to a minute late is early next to the 25 minutes of silence after which Ploeg stops a Run.

### Confirmation

* `test/course-alert.test.mjs` pins each bar on both sides of it, the order, and what never calls.
* `test/course-alerts.test.ts` drives the loop: raise, end, reopen, answer, a Team with the flag off, and Ploeg out of reach.
* `test/off-course-notices.test.ts` pins one notice per Run, who gets it, and that it carries no text of the agent.
* Reconsider a problem's bar when a person said **It is fine** to more than a third of its alerts after twenty of them.

## Pros and Cons of the Options

### Below a line

* Good, because it is one number.
* Bad, because 40 % can mean a slow start or a crossed tripwire, and only one of them needs a person.

### Every change to Off track

* Good, because Run health already announces it on an open page.
* Bad, because time, pace and silence turn Off track shortly before Ploeg's own stop calls the same person.

### A better page

* Good, because there is nothing new to turn off.
* Bad, because it helps only whoever happens to look.

## More Information

**Update, 2026-12-26.** The AI judge left Unfold ([ADR 0090](0090-an-unfinished-part-leaves-unfold-with-its-code.md)), so it calls nobody any more.

[Notifications](../operations/notifications.md) lists the moments, [live operation](../operations/live.md#off-course-alerts) the loop, and the [HTTP contract](../contracts/api.md) the answers. ADR 0046 stands: nothing here acts on a Run.
