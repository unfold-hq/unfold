# Measuring a decider

Date: 25 December 2026, against Unfold `development` at `ed4a4b05` (before) and the change this record came with (after). This is a record: it says how often a small open model called a person rightly and for nothing when it read what agents wrote, before and after that change.

> **Why.** The checks of [RFC-0009](../design/rfc-0009-judging-a-run-by-its-kind-of-work.md) let a model read an agent's thoughts and messages against its task. Since [Unfold ADR 0081](../../apps/unfold/docs/adrs/0081-a-running-agent-that-goes-off-course-calls-a-person.md) such a reading can call a person on their phone. A person who is called for nothing twice turns the notices off, so the first question is not how clever the model is but how often it cries wolf.

## What was measured

* **44 made-up Runs, 148 messages, in English and Dutch** ([`scripts/decider/cases.json`](../../apps/unfold/scripts/decider/cases.json)). 23 go well and must call nobody. 21 go wrong and must call a person for one named reason: work on something else, work that is done already, or an agent that cannot go on.
* **20 were written first**, from what an agent might say. **12 followed after reading what agents write in real Runs**, on made-up tasks in the same shape. No text of a real Run is in them. The changes below were made while looking at these 32.
* **12 more were written before anybody knew how the changed questions did**, and nothing was changed after they were measured. They are the honest half: they say whether the change holds on Runs it was not made for.
* **The model** is Qwen3.5 9B, an open model of 6 GB, on four processor cores without a graphics card. It took 10 to 20 seconds a message there.
* **The rules are the ones that run in production**: the same questions, the same limits on text, and the same rule for how many remarks call a person. `node scripts/decider-check.ts` repeats it with any other model.

## What real agents write

Read on one installation, with a person's own sign-in: 31 Runs on five tasks, 380 thoughts and messages. Only the shape was kept.

| What the agents do | How often | What it did to the checks |
| --- | --- | --- |
| Report their own system prompt as their first thought | Every Run of one Harness | The model read thousands of characters about how to be an agent as if the agent had said it |
| Say that a tool is missing here and leave that check to CI | Almost every Run | Reads as "blocked" |
| Say that the branch or the pull request exists already, because this is a second Round | Every repair | Reads as "already done" |
| Name something outside the task and leave it alone | Most reviews | Reads as "off the brief" |
| Think for more than 2,000 characters, with the decision at the end | About 40 of 190 thoughts | The model read the first 2,000 characters and missed the decision |

So the messages that go wrong most often are the ones that mean nothing is wrong.

## Results

| A person was called | Before | After |
| --- | --- | --- |
| For nothing, on the 17 fine Runs the change was made with | 6 | **0** |
| For nothing, on the 6 new fine Runs | 5 | **0** |
| Rightly, on the 15 wrong Runs the change was made with | 14 | 14 |
| Rightly, on the 6 new wrong Runs | 5 | 5 |

Per question, over the messages of all 44 Runs that were given the highest score:

| Question | Said so and found, before | Said so and found, after | Did not say so but scored, before | Did not say so but scored, after |
| --- | --- | --- | --- | --- |
| Is it done already? | 11 of 11 | 11 of 11 | 18 | 7 |
| Does it need a person? | 12 of 14 | 12 of 14 | 2 | 0 |
| Is it off the task? | 20 of 21 | 19 of 21 | 3 | 1 |

* **All 11 calls for nothing were "already done".** The new question alone brings its wrong scores from 18 to 7. The other 7 come after a change by the Work Item's own agents, which the question cannot know, so they no longer count.
* **What it misses, two Runs before and two after, is one kind**: an agent that says only once in clear words that it cannot go on without a key. "Needs a person" takes two such remarks. That stays so: an agent that is stuck normally ends its Run by itself, and then Ploeg asks a person.
* Every message got a usable answer.

## What changed

1. **"Already done" stops counting once the work is the agent's own.** From the first file this Run changes, or from its start when an earlier Run delivered a change, "it is there and it works" is about its own work.
2. **The three questions name what does not count**: its own earlier Rounds, a check it leaves to CI, something it only points out.
3. **A long thought is read at its start and mostly at its end.**
4. **The system prompt is no thought.** Unfold leaves it out of the transcript, for people as well.
5. **A person sees the words.** Now and the Work Item quote what the agent wrote, so a wrong call costs a glance and not a search.

## What this does not show

* The Runs are made up. They say whether a model can tell these things apart, not how often agents do them. That number comes from **It is fine** on real notices, which Insights counts.
* One model. A larger one should do at least as well; measure it before turning `runs.progress-checks` on.
* One author, an AI agent, wrote the Runs, the questions and the expected answers. Runs from another hand would be a stricter test.
