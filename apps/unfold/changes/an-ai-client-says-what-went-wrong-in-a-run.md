---
type: added
---

An AI client can tell you what went wrong in a Run, and how each agent did over the last days.

`unfold_run_steps` lists the steps of a Run that failed or missed a program, with the reason, what was run and what came back, and the skills the agent opened. `unfold_agents` compares agents per version and model: Runs that failed or got stuck, failing tool calls, programs their image lacks, and skills they never open. Both need a Ploeg that keeps tool calls.
