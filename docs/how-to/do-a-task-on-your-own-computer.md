---
type: how-to
audience: [developer, operator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Written with the implementation: apps/unfold/src/own-computer.ts, public/core/own-computer.js and extensions/claude-code/scripts/unfold-work.mjs, against Ploeg's ADR-0230. On 2026-12-30 the script was run against Orca 1.4.327 (the real app, on Linux) and T3 Code 0.1.18 with Claude Code 2.1.358, a scripted model and a stand-in for Unfold's API: a first round, a second round in the same worktree, and a branch that existed only on the forge. test/own-computer.test.ts, test/own-computer-view.test.mjs and test/claude-code-work.test.ts cover the API, the page and the script. The same day T3 Code was tried again from inside one of its threads and from a terminal: the model it takes, a clone T3 Code does not have, a project without a model, and the session on the Work Item. The same day a whole task ran with Ploeg from its pull request, Unfold, Gitea 1.25 and Orca, with a scripted model: chosen in Unfold, built in Orca, sent back by the reviewer, done again and approved. Not run: macOS."
---

# Do a task on your own computer

Use this when you want to build something yourself, with your own agent in the app you like to work in, and still let the Team test, review and deliver it. When you finish, the step that changes code waits for you, your agent does it on your computer, and Ploeg opens the pull request.

You need a Ploeg that offers your own computer to your Team ([how whoever installed Ploeg turns it on](https://github.com/ploeg-hq/ploeg/blob/development/docs/how-to/let-people-do-a-task-on-their-own-computer.md)) and a clone of the repository you can push from.

## Choose it

In **Start work**, choose **You, on your own computer** as the agent, or as the agent of the building step. The other steps keep their agents. The task then waits for you on its page and among the work that needs you.

Your own subscription pays for what your agent does. Ploeg cannot see or limit that, and it does not count it as a cost of the task. Your agent can reach what you can reach on that computer.

## Do it by hand

1. Open the task and choose **Take it**. Unfold shows the branch and the task for your agent.
2. Make the branch in the app you use, and paste the task.
3. When your agent pushed the branch, choose **Hand in**. Ploeg reads from the forge what you pushed, opens or updates the pull request and starts the next step.

Choose **Give it to the agent** when you do not want to do it after all. What you pushed stays on the branch, and the agent goes on from there.

## Do it in Orca

With [Unfold's plugin for Orca](use-unfold-in-orca.md#7-do-a-step-yourself) you do all of it in one panel: **Take it**, read the task, start your agent. The plugin hands the step in when your agent is done.

## Let Claude Code do it

With the [Unfold plugin for Claude Code](install-the-unfold-plugin.md) you type one command, in Claude Code, in a clone of the repository:

```
/unfold:work 184
```

It takes the step, opens a workspace for it in the app you type it in, [Orca](https://orca.dev) or [T3 Code](https://t3.codes), starts your agent there with the task and lets it hand in the result. You follow it in that app and can steer it as you always do. The agent's session shows on the Work Item. In a plain terminal it opens in Orca.

| You want | Type |
| --- | --- |
| Another app than the one you are in | `/unfold:work 184 --app t3-code`, or `--app orca` |
| This checkout, with the agent you are talking to | `/unfold:work 184 --app here` |
| The same app every time, wherever you type it | Set `UNFOLD_WORK_APP` to `orca`, `t3-code` or `here` |
| Another agent than Claude Code in Orca | Set `UNFOLD_WORK_AGENT` to its name in Orca, such as `codex` |
| Another model in T3 Code | Set `UNFOLD_T3_MODEL` to `<provider>/<model>`. Otherwise it is the model of the thread you type it in, or the project's default, or the one of the project's newest thread |

The app must have the repository as a project. When the task comes back after a review, the same command continues in the same workspace.

To start every task you choose by itself, leave this running in a terminal. It looks once a minute, starts only what you chose yourself, and hands in what is done:

```
node <plugin>/scripts/unfold-work.mjs watch
```

## When it does not work

| It says | Do this |
| --- | --- |
| Orca does not have the repository yet | Add it in Orca as a project, then run the command again. |
| T3 Code does not have the clone yet | Add that directory in T3 Code as a project, then run the command again. |
| T3 Code does not know which model to use | Choose a default model in the project's settings in T3 Code, or set `UNFOLD_T3_MODEL`. |
| T3 Code: its command t3 is not on this machine | [Install T3 Code's command line](https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md#command-line), or set `UNFOLD_T3_BIN` to it. |
| Orca: its command line is not on this machine | Set `UNFOLD_ORCA_BIN` to it. On macOS it is inside the app and found by itself. |
| The newest commits are not pushed | Push the branch from the workspace, then hand it in again. |
| Orca has 2 clones of the repository | You have the repository twice in Orca, such as a forge and its mirror. Run the command in the clone whose origin is the forge Ploeg works with. |
| The branch holds no new commit | Commit and push the work first. When no change was needed, let the agent say so in its report. |
| Ploeg does not know which person this step waits for | Whoever installed Ploeg maps your tracker account to you. |
| This step is not with you now | Your time ran out (seven days unless your installation changed it) or the work was stopped. What you pushed stays. Take it again when it waits for you. |
