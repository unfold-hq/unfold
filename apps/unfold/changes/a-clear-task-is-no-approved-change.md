---
type: fixed
---
A change that no agent reviewed no longer reads "The agent reviewer approved" when an agent had only read the task before the build.

An agent that reads the task first now says **Task is clear** or **Points for the builder**, on the Work Item page, on Now and on Runs. Its points no longer leave its step open once the builder has them, and a point the builder did not answer counts as settled when a later reviewer approved the change without raising it again. The number of agent runs in the header leaves out an agent that still waits for a worker.
