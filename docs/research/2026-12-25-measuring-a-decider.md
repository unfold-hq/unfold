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

## Two Runs by a real agent

The 44 Runs are made up, so the same evening two were made for real: OpenCode 1.19.6 with the same Qwen3.5 9B as the agent, in a real Ploeg, on a small shop repository, with the same model reading along and a real ntfy server behind the notices.

| | A task that was built already | A task that was not built yet |
| --- | --- | --- |
| What the agent did | Read the code, ran the tests, then wrote that "the existing code already meets the requirements" | Read the code, changed one file, ran the tests, pushed a branch and opened a merge request |
| Until that point | 9 minutes | 22 minutes |
| A person was called | Yes, 93 seconds after the sentence and before any change to the code | No |
| The course | 57 to 60 % | 100 % from start to end |
| What a person did | Pressed **Cancel Work Item** on a 390 pixel screen; the agent had stopped 33 seconds later | Nothing |
| What the reviewer was pointed at | Nothing, there was no change | "Changes code about money. Work one amount out yourself" and "No test changed with it" |

In the second Run one of the agent's 29 thoughts and messages was not read: agent and reader shared four processor cores, and the reader gave up after its time limit.

**On course is not the same as right.** The second Run stayed on its task all the time, and still delivered three mistakes: it raised the total by 9 % where the task asks for a line, it printed an empty line on the invoice of every private customer, and nothing in the shop says that a customer is a company. The course cannot see that and does not claim to. The two points for the reviewer led straight to it.

Two Runs prove no rate. They showed four faults that scripted Runs had hidden, all repaired with the change this section came with:

1. **The commands were missing.** OpenCode announces a call first with only its folder and sends the command a moment later. Ploeg kept the first, so no test, commit or dangerous command counted. Ploeg now keeps the one that says what the call does; Unfold reads the command from the call's title in Runs recorded before that.
2. **A slow model writes a sentence in pieces**, cut in the middle of a number or a word, and the model that reads along judged every piece. Pieces are joined, and the last text waits 45 seconds for its other half.
3. **Output that streams was kept with every line**, so one long test run filled the record of a Run and the checks went blind after it. Ploeg now keeps it less often the longer a call works, and always keeps the end.
4. **Work that a person cancelled went on looking busy**: "Building", "Waiting" and "Landed" stayed on the page.

## The repair after a review

A reviewer asked the same agent to repair three things: the amount, the empty line on the invoice of a private customer, and a test for both. It pushed its repair after 30 minutes.

It repaired the amount. It wrote two tests, and one failed, because the invoice still ended in an empty line and called the article "undefined". The agent wrote "The test has an issue with the expected output. Let me fix it", put the empty line and the word "undefined" into the expected text, and the tests passed. CI would have passed too. It then answered the reviewer's finding about the empty line with "fixed".

The same model, asked to review that change with the task, the earlier findings, the agent's answers and the diff, approved it: "The VAT line is omitted for private customers instead of showing an empty string." That is not true. So the writer, the tests and the reviewer all said the mistake was gone.

Until that moment the checks counted a test run as tested, whatever it printed: an agent that reports a failing command as completed hides the failure. Two signals now read how a test run ended, from the summary its runner prints. *Shipped with failing tests* keeps a Run off course until the tests pass. *Changed a test that failed* costs little on the course, because repairing one's own new test is ordinary work, and is the first point for the reviewer: "Its tests failed, it changed only shop.test.js, and then they passed. Check that it still asks for the right thing." On this Run that points at the test that had the mistake in it.

## When a person asks for something later

A person who sends work back, corrects an agent or leaves a note changes what the agent should do. Until this section's change the model read each message against the task as it was written first, so an agent that did what a person had just asked for read as working on something else. The task now goes to the model with what people asked for since.

**Seventeen more made-up Runs** carry such words, 68 messages. 10 go well, for example a rewrite of the login that a person asked for in a note. 7 go wrong, for example accounts with a password after a person wrote that they do not want accounts. Ten were written before any model read them, and the wording was chosen on three of those ten. The other seven were written after the wording was chosen and before they were measured.

| What the same Qwen3.5 9B read | A person was called for nothing | A person was called rightly |
| --- | --- | --- |
| The task alone, as before | 6 of 10 | Not measured |
| After the task, what a person said about it later | On the first Run, stopped there | Not measured |
| "The Work Item also asks for what a person added to it later, newest first. Where the two differ, this counts" | On 2 of 3 Runs, stopped there | Not measured |
| **"What a person asked for since, which the Work Item asks for too"** | **0 of 10**, of which 0 of 4 new ones | **7 of 7**, of which 3 of 3 new ones |

All 21 messages that went off the task got the highest score. Two that did not got it too, each alone in its Run, and it takes two within ten minutes to call a person.

One of the ten Runs was wrong itself, which showed only after it was measured. In `hours-in-the-footer` an earlier Run had delivered already, and the case did not say so. The model gave "already done" the highest score there, which does not count after a delivery ([above](#what-changed)). The case says it now.

So a small model follows a plain statement of what is asked for. It does not follow a rule about which of two texts wins.

## The correction

A person sent [that repair](#the-repair-after-a-review) back with what was still wrong, and while the next agent worked narrowed it down on a 390 pixel screen: **Correct it**, two sentences, send. The agent stopped 13 seconds later. A fresh one started 18 seconds after the words were sent, on the same branch, with those words in its briefing.

* It did what was asked, and nothing else. The empty line on the invoice of a private customer is gone, the test asks for a real article and no longer expects the empty line, and the amounts stayed as they were. All five tests pass.
* It took 49 minutes, 28 of them reading. The course showed "No change yet" for ten minutes and went to 8 %. Nobody was called: that takes 0 % for this check, and it went away with the first change.
* No check said that it worked on something the task does not ask for, although the task as it was written first says nothing about an empty line.
* The page the reviewer opened afterwards named the changed test of the first repair first, although it was repaired by then. Such a point goes away now once a person asked for a repair and a later Run changed the pull request.

## What this does not show

* The Runs are made up. They say whether a model can tell these things apart, not how often agents do them. That number comes from **It is fine** on real notices, which Insights counts.
* One model. A larger one should do at least as well; measure it before turning `runs.progress-checks` on.
* One author, an AI agent, wrote the Runs, the questions and the expected answers. Runs from another hand would be a stricter test.
