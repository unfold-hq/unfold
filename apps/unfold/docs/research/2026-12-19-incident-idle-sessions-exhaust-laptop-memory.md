# Incident: idle Claude Code sessions and a language server filled a 16 GB laptop

Date: 2026-12-19 · Plugin: `unfold` 0.21.1 · Claude Code VS Code extension 2.1.346 ·
Format: blameless, evidence first, written for people who run the Unfold Claude Code plugin

The facts below were read on 2026-12-19 between 15:40 and 16:35 UTC on the affected machine:
`top`, `ps`, `vm_stat`, `sysctl vm.swapusage`, `memory_pressure`, `footprint`, `vmmap` and
`lsof` for the processes, Claude Code's session files in `~/.claude/sessions/<pid>.json`, `git
worktree list`, and the plugin's code at 0.21.1. The raw snapshot is not committed, because its
process lists name other repositories on that machine; the aggregates below come from it.
Behaviour this report says the plugin *should* have is labelled **proposed**.

## If you run the plugin: what to check today

1. **Count your sessions.** `pgrep -f 'native-binary/claude' | wc -l` and
   `pgrep -f unfold-channel.mjs | wc -l`. Every live Claude Code session carries one
   `unfold-channel` Node process, and VS Code keeps a session's process alive long after you
   stop looking at it.
2. **End idle sessions.** A session's conversation is kept in its transcript, so ending the
   process loses nothing: you resume it from the session history. `~/.claude/sessions/<pid>.json`
   says whether a session is `idle` or `busy` and when it last changed (`updatedAt`). Leave `busy`
   ones alone.
3. **Remove `UNFOLD_TOKEN` from your settings and run `/unfold:login`.** A token in the `env` of
   `~/.claude/settings.json` wins over the credential the plugin keeps in the macOS Keychain, is
   never renewed, and sits in the environment of every command an agent runs. See
   [factor 4](#4-the-token-sat-in-plain-text-and-the-product-told-people-to-put-it-there).
4. **Keep agent worktrees small in number, or out of the folder VS Code has open.** See
   [factor 3](#3-agent-worktrees-inside-the-workspace-fed-the-typescript-language-server).

## Summary

The laptop (Apple silicon, 12 cores, 16 GB, up 30 days) became slow enough to notice in every
application. It was not short of disk or CPU: it was out of memory and running from swap.

| Measure at 15:42 UTC | Value |
| --- | --- |
| Swap in use | 17.8 GB of 19.5 GB |
| Free physical memory | 3,529 pages of 16 KiB, about 55 MB |
| `memory_pressure` free | 28 % |
| `kernel_task` CPU | 79 %, compressing and paging |
| Load average (1, 5, 15 min) | 3.33, 6.66, 8.54 |

Three things held the memory:

| Holder | Count | Memory | Age |
| --- | --- | --- | --- |
| TypeScript native preview language server (`tsc --lsp`) | 1 | 11.6 GB footprint, 20.7 GB peak | 3 days 7 h |
| Claude Code sessions from the VS Code extension | 99 | 10.2 GB footprint together | 91 older than one day |
| The plugin's `unfold-channel` MCP server, one per session | 100 | about 43 MB footprint each, 1.24 GB resident together | as old as its session |

Footprint counts compressed and swapped memory; resident counts only what sits in RAM at that
moment. On a machine this deep in swap the two differ by a factor of three for the channel
processes, so both are given.

Three findings matter most for plugin users:

- **The plugin's cost grows with every session you ever open, not with the ones you use.** Of 99
  sessions, 97 were idle and 82 had been idle for more than 24 hours. Each still ran its
  `unfold-channel` process and its relay loop. See [factor 2](#2-the-plugin-starts-one-node-process-per-session-and-keeps-it-for-the-sessions-life).
- **In these sessions the channel process could not deliver anything.** Claude Code delivers
  channel messages only to sessions started with `--channels`, and `UNFOLD_CHANNEL` was not set,
  so the inbox poll returned at once. The process existed for the relay loop alone.
- **The server's own hint steers people to the least safe credential.** The expiry notice tells
  people to "replace UNFOLD_TOKEN", while the plugin already signs in through the browser and
  keeps a renewing credential in the Keychain. See [factor 4](#4-the-token-sat-in-plain-text-and-the-product-told-people-to-put-it-there).

## Timeline (UTC, 2026-12-19)

| Time | Event |
| --- | --- |
| 2026-12-14 to 12-19 | Sessions accumulate: on 12-19, 13 are five days old, 19 four, 22 three, 17 two and 20 one; 15 agent worktrees sit under `.claude/worktrees/` |
| 2026-12-16 08:44 | The TypeScript native preview language server starts in a VS Code window on this repository |
| 15:42 | Diagnosis starts from "why is my Mac so slow": swap 17.8 GB, 55 MB free |
| 15:45 to 16:10 | While looking for the plugin's processes, the `UNFOLD_TOKEN` value appears in an agent's tool output: a redaction filter did not match the settings file's `"KEY": "value"` format |
| 16:13 | Evidence snapshot taken |
| 16:14 | The language server is stopped. Swap falls to 16.8 GB at once and to 11.8 GB within about fifteen minutes as pages return |
| 16:32 | 81 sessions that are idle for more than 24 hours are ended. One more is left running because its session file says `busy` |
| 16:34 | Seven merged, clean worktrees are removed: `.claude/worktrees/` shrinks from 11 GB to 5 GB |
| 16:35 | Swap 7.7 GB, `memory_pressure` free 58 %, 18 `claude` and 19 `unfold-channel` processes |

## Contributing factors

### 1. Sessions in the VS Code extension outlive the person's attention

A Claude Code session in VS Code is a `claude` process under the extension host. The 99
processes were between minutes and five days old. Claude Code has no local idle limit for these
processes. `claudeCode.archiveInactiveSessions` (default 14 days) hides a session in the list,
and `cleanupPeriodDays` (default 30) deletes old transcripts, but neither ends a running process
([VS Code settings](https://code.claude.com/docs/en/vs-code-settings#keyboard-and-session-settings),
[cleanupPeriodDays](https://code.claude.com/docs/en/settings-reference#cleanupperioddays)).
Whether closing a session's tab ends its process was **not verified**; 91 processes older than a
day suggest that, in practice, it often does not.

This factor is outside the plugin. It matters here because the plugin's cost multiplies by it.

### 2. The plugin starts one Node process per session and keeps it for the session's life

[`plugin.json`](../../extensions/claude-code/plugin.json) declares an MCP server,
`node ${CLAUDE_PLUGIN_ROOT}/channel/unfold-channel.mjs`, and a channel on it. Claude Code starts a
plugin's local MCP servers when a session starts and cannot start them lazily or on a condition
([plugin-provided MCP servers](https://code.claude.com/docs/en/mcp#plugin-provided-mcp-servers)).
[`unfold-channel.mjs`](https://github.com/unfold-hq/unfold/blob/801c137754284c1ced463a74756153ef1604f930/apps/unfold/extensions/claude-code/channel/unfold-channel.mjs) exits only when
its standard input closes, which is when the session's process ends.

While it lives, it runs two loops:

- **The relay**, always, unless `UNFOLD_CONVERSATION=0`: it asks the server for conversation
  requests with a long-poll of up to 30 seconds, or, when it cannot find its session yet, wakes
  every 5 seconds. With 100 sessions that is 100 open requests to one Unfold server from one
  laptop, for sessions nobody looks at.
- **The inbox poll**, every 20 seconds, which does nothing unless `UNFOLD_CHANNEL=1` and the
  session is idle. On this machine it was off.

An idle Node process costs about 49 MB resident on this machine. The code it runs is 103 lines.
Nearly all of the cost is the runtime, multiplied by the number of sessions.

Claude Code delivers channel notifications only to sessions started with `--channels`, and drops
them elsewhere ([channels](https://code.claude.com/docs/en/channels#enterprise-controls)).
Whether the VS Code extension passes `--channels` was **not verified**.

### 3. Agent worktrees inside the workspace fed the TypeScript language server

The language server was `tsc --lsp` from the VS Code extension *TypeScript Native Preview*
(`typescriptteam.native-preview` 1.0.2), the Go port of TypeScript. Its working directory was
this repository's checkout. That checkout held 15 git worktrees under `.claude/worktrees/`, the
default location for Claude Code's worktrees: 11 GB, each with its own `node_modules`, and 48
`tsconfig.json` projects instead of the 3 of one checkout.

`.gitignore` hides these folders from git, not from the editor. VS Code watches every workspace
folder recursively, and opening a file from a worktree (a diff view, a file an agent opens, a
restored tab) makes the language server load that worktree's whole project, including its type
dependencies. The same pattern is reported upstream for sibling worktrees
([typescript-go#4802](https://github.com/microsoft/typescript-go/issues/4802)), with memory
growth that scales with the number of type-checker threads
([#4201](https://github.com/microsoft/typescript-go/issues/4201)) and leak reports that agents
leave files open ([#2780](https://github.com/microsoft/typescript-go/issues/2780),
[#3032](https://github.com/microsoft/typescript-go/issues/3032)). `vmmap` showed 11.5 GB of the
server's allocations swapped out. Which projects it had loaded was **not verified**.

This factor is outside the plugin too, but it is the cost of the way of working the plugin
supports: many parallel agent sessions, each in its own worktree.

### 4. The token sat in plain text, and the product told people to put it there

The plugin keeps its credential in the macOS Keychain, handed to `security` on standard input,
or in a mode-0600 file elsewhere, and renews it through a browser sign-in
([`credentials.mjs`](../../extensions/claude-code/scripts/credentials.mjs), [the plugin
README](../../extensions/claude-code/README.md)). An `UNFOLD_TOKEN` in the environment wins over
that credential and is never renewed. On this machine it was set in the `env` block of
`~/.claude/settings.json`, so it was readable by any agent that read the file and present in the
environment of every command an agent ran.

The server's session-start notice
([`linked-sessions.ts`](../../src/linked-sessions.ts#L424)) tells the agent to
ask the person to "sign in again and replace UNFOLD_TOKEN". That keeps people on the env path,
and asks them to paste a fresh secret into the same file every 30 days.

During this diagnosis an agent searched the settings file for `UNFOLD_` with a redaction filter
that did not match the file's format, and the value appeared in its output. It went nowhere else,
and the credential was due to expire the next day; the person was asked to sign in through the
browser and have the old value revoked.

## What went well

- Claude Code's session files (`~/.claude/sessions/<pid>.json`) carry `status` and `updatedAt`.
  That made it possible to end only sessions that were idle for more than a day, re-checked per
  process just before ending it, and to skip the one that said `busy`.
- Ending a session cost nothing: transcripts stay, and the plugin's channel processes ended with
  their sessions, as designed.
- Every removed worktree was checked as clean and merged into `origin/development` first; the
  nine with open pull requests were kept.

## What we change

All of these are **proposed**; none is built.

1. **Fix the expiry hint** in [`linked-sessions.ts`](../../src/linked-sessions.ts#L424): tell people to run `/unfold:login`, and to
   remove `UNFOLD_TOKEN` when it is set.
2. **Keep the relay silent until a session is linked** to a Work Item, checked against the
   plugin's local session file instead of a long-poll to the server.
3. **Move the MCP server and the channel into a separate plugin that is off by default**
   (`defaultEnabled: false`, depending on `unfold`;
   [plugins reference](https://code.claude.com/docs/en/plugins-reference#defaultenabled)). A
   default install then starts no process per session; the hooks keep reporting.
4. **If a long-lived process is still needed, run one per person, not one per session**: started
   by the `SessionStart` hook and ending when the last session ends, the way gopls shares one
   daemon between editors ([gopls daemon](https://github.com/golang/tools/blob/master/gopls/doc/daemon.md)).
   Answering several sessions in one request needs a server change.
5. **Document the session and worktree hygiene above** in the plugin's install guide, including
   `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` to keep credential-like variables out of agents'
   commands ([env vars](https://code.claude.com/docs/en/env-vars#what-the-subprocess-environment-scrub-removes)).

## Not verified

- Whether the VS Code extension starts sessions with `--channels`.
- Whether closing or archiving a session's tab in VS Code ends its process.
- Which TypeScript projects the language server had loaded, and whether diff views were what
  opened files from the worktrees.
- Whether the language server grows again in the nine remaining worktrees.
- How much swap and responsiveness came back from each step alone: memory returns lazily, and the
  steps followed each other within 20 minutes.
