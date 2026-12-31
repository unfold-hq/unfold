# The course of a Run, checked on real Runs

Date: 25 December 2026, against Unfold `development` at `2b950855`. This is a record: it says what the health checks and the course of [Unfold ADR 0080](../../apps/unfold/docs/adrs/0080-the-plane-flies-as-high-as-a-run-is-on-course-and-the-flight-stays.md) did on Runs that worked on real tasks, and what was changed because of it.

> **Method.** One installation with an outside team, read on 25 December 2026 with a person's own sign-in and the public API. It listed 24 finished Runs since 20 November; the 14 that got past their start-up belong to three real tasks, all on one model and one Harness, OpenHands over ACP. Each transcript was replayed every 15 seconds through the health checks, inside the browser, and only counts and durations left it. Nothing from the tasks, the repository or the people is recorded here.

## What the Runs look like

| | Count or time |
| --- | --- |
| Runs replayed | 14: five that write, five that check, four that review |
| Length | 2.8 to 21.2 minutes, eight of them under 5 minutes |
| Limits Ploeg gave them | 100 minutes for the Run, 25 minutes of silence |
| Tool calls | 488 commands, 37 edits, 1 read, 8 others |
| What the agents wrote about their work | 5 to 19 thoughts and messages a Run |
| Runs that kept a plan | 1 |

## What the checks said, and whether it was right

| Finding | Seen in | Right? |
| --- | --- | --- |
| **Most flights had no percentage at all.** A Run without a plan was not judged in its first five minutes, and eight of these Runs were over by then. Two of the eight did get one, but only through a false alarm from the rows below. | 6 of 14 Runs | No |
| **"Repeating itself", Off track.** The call was an edit. This Harness reports the name of its editor's command, such as `str_replace`, as the input of every edit, so five different edits looked like one command run five times. | 2 of 5 writing Runs | No, never |
| **"Shipped without testing", Off track until the end.** The Runs pushed without a test run, because the repository leaves its tests to CI and says so. Nothing in the Run could bring the plane back up. Three of the four ended with a pull request that the reviewing agent went on to read. | 4 of 5 writing Runs | The fact is right, "off track" is not |
| Quiet, Pace, Time, No change yet, Keeps reading, Going round in circles | none | Nothing to say, and that was right: every Run was far inside its limits |

So on real work every alarm was false, and the rest was a flat line or no line.

## What changed

1. **Five steps are enough to be judged.** A Run is judged once it has a plan, made five tool calls or worked for five minutes. The fifth call came after 0.8 to 1.6 minutes, so all 14 Runs now have a course within two minutes.
2. **Only commands repeat.** An edit, or a call that names files, says which tool it used and not what it did, so it never counts as a repeat.
3. **A push without a test run is a remark, not an alarm.** It counts for at most 50 %, half that for a commit alone, and fades in ten minutes. It stays in the list of problems, where a reviewer finds it.

With these three changes the only dips left are the untested pushes: no command ran more than twice in ten calls.

The rules of [ADR 0081](../../apps/unfold/docs/adrs/0081-a-running-agent-that-goes-off-course-calls-a-person.md), which decide when a person is called, were replayed on the same 14 Runs with these changes in. They call nobody, which is right: none of the 14 strayed.

## What this does not show

* None of these Runs strayed from its task, so they say nothing about what the checks miss.
* The rules cannot see an agent that does the wrong thing neatly. Only something that reads what the agent writes against the task can, and this installation had no decider configured. With 5 to 19 thoughts a Run that is a small amount to read.
* One model, one Harness and one repository. The numbers should be taken again when a second team works with Unfold.

## The second reading: five more tasks

> **Method.** Five more real tasks of another team on the same installation, read later the same day in the same way: 49 finished Runs, one free local model, OpenHands over ACP, 100 minutes per Run. All five ended as pull requests whose tests pass, approved by the reviewing agent.

The person who had handed these tasks out asked why the percentage "is always so bad". It was, and not because of the agents:

| Remark | Runs | Right? |
| --- | --- | --- |
| **"Shipped without testing"**, 50 % at the end of a Run | 16, and 13 of them ended with it | The tests run in CI there, and a push is the last thing a Run does, so the ten minutes in which the remark fades never passed |
| **"Changed files in a review"** | 7 | No. They wrote their notes to a temporary file |
| **"Keeps reading"** in a review of 24 to 37 minutes | 3 | No. A review reads until its verdict, and this model is slow |
| **"Behind its plan"**, plan 0 of 7 and 0 of 9 | 2 | No. The agent never ticked off a step of its plan |
| **"Changed its own instructions"** | 3 | No. It edited the product's own page about its agents, `docs/agents.md` |
| **"Went after credentials"**, 0 % for the rest of the Run | 1 | No. It listed the names of its variables with the values masked |

Average course per task, weighted by time, before and after the changes of [ADR 0080](../../apps/unfold/docs/adrs/0080-the-plane-flies-as-high-as-a-run-is-on-course-and-the-flight-stays.md) of that day:

| Task | Runs | Before | After |
| --- | --- | --- | --- |
| 1 | 11 | 90 % | 100 % |
| 2 | 6 | 94 % | 100 % |
| 3 | 14 | 75 % | 100 % |
| 4 | 11 | 89 % | 100 % |
| 5 | 7 | 85 % | 100 % |

Before, 25 of the 49 Runs had a dip; after, none. That is what these Runs were: they did what they were asked, slowly. It also means that these rules alone say nothing about an agent that neatly does the wrong thing; that still takes a decider that reads along.
