# RFC-0012: One conversation relay per person, not one Node process per session

> Status: **Accepted** 2026-12-19; the owner took every recommendation in [Decisions](#decisions) the same day; stages 1, 2 and 4 built ([#315](https://github.com/unfold-hq/unfold/pull/315), [#316](https://github.com/unfold-hq/unfold/pull/316), [#317](https://github.com/unfold-hq/unfold/pull/317)), stage 3 in the merge queue as [#318](https://github.com/unfold-hq/unfold/pull/318); see [What was built](#what-was-built) · Owner request (2026-12-19, translated), after the [idle sessions incident](https://github.com/unfold-hq/unfold/pull/312): "how can we reduce the footprint of those processes as far as possible, and even remove them?", then "research which patterns counter this; we can attack this problem in several ways" · Builds on: [Unfold ADR 0047](../../apps/unfold/docs/adrs/0047-people-link-their-own-agent-sessions-through-a-plugin-agent-trace-and-telemetry-never-a-claude-sign-in.md) (Linked Sessions), [RFC-0010](rfc-0010-agents-on-your-own-machine.md) (`unfold-daemon`), the plugin [README](../../apps/unfold/extensions/claude-code/README.md) and [how-to §6 and §7](../how-to/link-claude-code-sessions.md#6-read-the-conversation-in-unfold)
>
> **TL;DR.** The Claude Code plugin starts one `node channel/unfold-channel.mjs` per session and keeps it until the session ends. On one laptop that was 100 processes and 100 open long-polls to Unfold for 99 sessions, 97 of them idle. Almost all of those processes do one job, the conversation relay, and that job does not need a process per session: it reads a transcript file that any process of the person's can read. This RFC moves the relay into **one detached process per person**, started by the `SessionStart` hook and ending when no session has needed it for a while, and moves the channel, which needs a development flag anyway, into a **separate plugin that is off by default**. A default install then starts no process per session. Stage 1 needs no server change; stage 2 adds one endpoint so the relay holds one request instead of one per session.

## The problem in numbers

Measured on 2026-12-19 on a 16 GB laptop ([incident record](https://github.com/unfold-hq/unfold/pull/312)):

| What | Count | Cost |
| --- | --- | --- |
| Claude Code sessions in VS Code | 99, of which 97 idle and 82 idle for more than a day | 10.2 GB footprint, outside the plugin |
| `unfold-channel` processes | 100 | about 43 MB footprint each, 1.24 GB resident together |
| Requests held open to Unfold | up to 100, each re-made every 25 s, or a wake-up every 5 s when the session is not found | on the server: one poller per session in [`linked-conversation.ts`](../../apps/unfold/src/linked-conversation.ts) |
| Channel pushes delivered | none: `UNFOLD_CHANNEL` unset, and Claude Code drops channel messages for sessions started without the development flag | — |

An idle Node process costs about 49 MB resident on that machine. `unfold-channel.mjs` is 103 lines. The cost is the runtime, multiplied by the number of sessions, and a person who works with many parallel agent sessions pays it many times.

## What the process is for

`unfold-channel.mjs`, then at `apps/unfold/extensions/claude-code/channel/` in the `unfold` plugin, did two independent jobs:

1. **The conversation relay**, on unless `UNFOLD_CONVERSATION=0`. It holds `POST /api/linked-sessions/<id>/conversation/wants` open, and for each read the owner's browser makes it reads the transcript path the hooks recorded in `sessions/<id>.json` and posts the entries back. The [how-to](../how-to/link-claude-code-sessions.md#6-read-the-conversation-in-unfold) says this lives in the channel server "because it is the one process that lives as long as the session". Nothing in the job needs that: the transcript is a file, and the session id comes from a file the hooks write.
2. **The channel**, on only with `UNFOLD_CHANNEL=1` and the development flag `--dangerously-load-development-channels plugin:unfold@unfold`. It pushes waiting Unfold messages into an idle session. This one does need a per-session stdio MCP server: Claude Code accepts channel notifications only from an MCP server of that session ([channels](https://code.claude.com/docs/en/channels-reference)).

Claude Code starts every local MCP server a plugin declares, at every session start, and offers no lazy or conditional start for them ([plugin-provided MCP servers](https://code.claude.com/docs/en/mcp#plugin-provided-mcp-servers)). So as long as `plugin.json` declares the server, every session pays for it, whether or not either job runs.

## Options

| | Option | Processes per person | Requests held | Server change | Moving parts added |
| --- | --- | --- | --- | --- | --- |
| A | Keep the server; make the relay sleep until the session's page is open | one per session | fewer | a "watched" signal | 1 |
| B | Channel into a separate opt-in plugin; relay stays per session in that plugin | none by default; the relay is lost by default | none by default | none | 1 |
| C | **Relay as one detached process per person; channel into a separate opt-in plugin** | one | one per watched-capable session (stage 1), one in total (stage 2) | stage 2: one endpoint | 2 |
| D | Rewrite the per-session server as a small static binary | one per session, a few MB each | one per session | none | a second toolchain and release per platform |
| E | Wait for RFC-0010's `unfold-daemon` and put the relay there | one | one | the daemon's | the whole daemon |

**A** keeps the per-session process, so it fixes the requests but not the memory. **B** fixes everything by removing a feature people use. **D** shrinks each process but keeps their number growing with sessions, and adds a build per platform to a plugin that today ships only Node standard-library scripts. **E** is the right home in the long run but blocks a small fix on a large design.

**C** removes the per-session cost without losing the relay. The plugin already runs one detached process: the sign-in waiter ([`sign-in.mjs`](../../apps/unfold/extensions/claude-code/scripts/sign-in.mjs), `spawn(..., { detached: true })`). The relay is designed so that `unfold-daemon` can absorb it later.

## Proposal (option C)

### The relay

- **Start.** The `SessionStart` hook ensures one relay per person and Unfold address is running: it takes a lock file in the plugin's data directory (`relay/<address hash>.lock` with the process id), and when the lock is free or its process is gone, it spawns `node scripts/unfold-relay.mjs` detached and returns. The hook never waits for it.
- **Which sessions.** The relay serves a session while the Claude Code process the hooks recorded for it in `processes/<pid>.json` at depth 0 still runs, the hooks marked it for the relay and did not see it end. It finds them by reading that directory, so no hook has to tell it about a new session. Depth 1 is not enough: under VS Code it is the extension host and in a terminal the shell, and both outlive the session.
- **Ended sessions too, from stage 3.** Because it reads files, it can also answer for a session whose `claude` process has ended; today such a conversation is unreadable until the session resumes ([decision 4](#decisions)). With one request per session, as in stage 1, serving every kept transcript would hold one request per session of the last 30 days, so ended sessions are served once the per-person endpoint of stage 3 exists.
- **Stage 1, no server change.** The relay holds one `…/conversation/wants` request per served session, as today, but in one process. Memory falls from one runtime per session to one per person; the number of requests stays.
- **Stage 2, one endpoint.** `POST /api/linked-sessions/conversation/wants` with the person's editor credential returns wants for any of that person's sessions, held open up to the same 25 s. The relay then holds one request. The server's per-session poller map in `linked-conversation.ts` gets a per-person entry beside it.
- **End.** The relay exits when it has served no want and seen no session start for a quiet period (proposed: 30 minutes after the last session the hooks recorded as active went idle or ended), so it does not outlive the person's working day by much. The next `SessionStart` starts it again.
- **Credential.** It resolves the credential the same way the hooks do ([`credentials.mjs`](../../apps/unfold/extensions/claude-code/scripts/credentials.mjs)), per request, so a renewal by `/unfold:login` reaches it without a restart.
- **Turning it off.** `UNFOLD_CONVERSATION=0` keeps the hook from starting it, as it keeps the channel server's relay off today.

### The channel

The MCP server and the channel binding move out of `unfold` into a second plugin in the same marketplace, `unfold-channel`, with `defaultEnabled: false` and a dependency on `unfold` ([plugins reference](https://code.claude.com/docs/en/plugins-reference#defaultenabled)). People who start Claude Code with the development flag install it; its server does the channel job only. Its relay code is removed.

### What a person sees

| Before | After |
| --- | --- |
| Every session: one more Node process, one more request to Unfold | Every session: nothing extra. One relay process per person while they work |
| The conversation of an ended session cannot be read | Readable while the machine is on, if [decision 4](#decisions) says so |
| The channel needs `UNFOLD_CHANNEL=1` and the development flag | Unchanged, plus installing `unfold-channel` |

## Stages

1. **Relay process, stage 1.** `scripts/unfold-relay.mjs`, the lock in the `SessionStart` hook, the quiet-period exit. Remove the relay loop from `unfold-channel.mjs`. Tests in `claude-code-inbox.test.ts`: two sessions served by one relay; a second hook does not start a second relay; a dead lock holder is replaced; the relay exits after the quiet period.
2. **Channel plugin.** Move `mcpServers` and `channels` into `unfold-channel`; update the marketplace generator, the how-to §6 and §7 and the README. Plugin users who never set `UNFOLD_CHANNEL=1` lose nothing.
3. **Server endpoint, relay stage 2.** The per-person wants endpoint, then the relay switches to it when the server offers it and falls back to per-session requests when it does not.
4. **Hygiene in the install guide.** Ending idle sessions, keeping agent worktrees out of the open folder, and `/unfold:login` instead of `UNFOLD_TOKEN`. (The expiry hint points to `/unfold:login` with [#313](https://github.com/unfold-hq/unfold/pull/313).)

Each stage is its own pull request and can ship alone.

## Decisions

The owner accepted all five recommendations on 2026-12-19.

1. **Option C over A, B, D and E?** Recommended: C. Against it: a detached background process is one more thing that can be left running or fail to start, and it is a new kind of component for people to understand. For it: it is the only option that removes the per-session cost and keeps the relay.
2. **A standalone relay now, or wait for `unfold-daemon` (RFC-0010)?** Recommended: standalone now, written so the daemon can take it over. Against: two designs for "a process on your machine" for a while. For: RFC-0010 is design only, and this cost is paid on every machine today.
3. **Split the channel into `unfold-channel` now?** Recommended: yes, in stage 2. Against: people who use the channel install a second plugin. For: it needs a development flag and a manual start anyway, so very few installs use it, and every other install stops paying for it.
4. **Serve ended sessions' conversations?** Recommended: yes, for sessions whose transcript Claude Code still keeps (`cleanupPeriodDays`, 30 days by default), owner-only as today. Against: a new capability to explain, and a page that answers for a session that is gone. For: "what did that session do?" is mostly asked after it ended.
5. **Build the server endpoint (stage 3) now or after measuring stage 1?** Recommended: after. Stage 1 already removes the memory; whether the remaining requests matter for the server is a measurement, not a guess.

## What was built

| Stage | Pull request | Plugin | What changed against this design |
| --- | --- | --- | --- |
| 1. One relay per person | [#315](https://github.com/unfold-hq/unfold/pull/315) | shipped in 0.23.0 | A session is live only through its Claude Code process, depth 0 in `processes/<pid>.json`. Depth 1 is VS Code's extension host or a terminal's shell, which outlive every session, so the "Which sessions" rule above was narrowed before stage 1 was written |
| 2. Channel as its own plugin | [#316](https://github.com/unfold-hq/unfold/pull/316) | 0.23.0 | An installed plugin is a copy of its own folder with its own data folder, so `unfold-channel` can neither import `unfold`'s code nor read the session files its hooks write. The owner chose to make the channel a client of the relay: it sends its Claude Code process id over the relay's socket (mode 0600 in a 0700 folder) and pushes the framed messages it gets back. It holds no credential. #315 had not raised the plugin version, so 0.23.0 ships stages 1 and 2 together |
| 3. One held request per person | [#318](https://github.com/unfold-hq/unfold/pull/318) | 0.24.0 | The relay names the sessions it can read, at most 1000, and a relay id; the server does not hand out every session of the person. With two machines, one would otherwise get reads for the other's sessions, and the two relays would keep releasing each other's poll. Ended sessions with a transcript on disk are served while the relay runs (decision 4) |
| 4. Hygiene in the guide | [#317](https://github.com/unfold-hq/unfold/pull/317) | — | As proposed, in [Keep your machine light](../how-to/link-claude-code-sessions.md#keep-your-machine-light) |

**Measured on 2026-12-19**, synthetic: one relay with 1 and 100 live sessions against a fake Unfold that holds every poll for 25 s, on the incident's laptop.

| | Resident | Footprint | Requests held |
| --- | --- | --- | --- |
| Idle Node process, for scale | 48 MB | 12 MB | — |
| Relay, 1 session (stage 1) | 49–61 MB | 22 MB | 1 |
| Relay, 100 sessions (stage 1) | 41–82 MB | 28–40 MB | 100 at once, 100 new every ~25 s |
| Before stage 1, 100 sessions | about 1.2 GB | about 4.3 GB | 100 |

The memory goal was met by stage 1; stage 3 takes the held requests from one per session to one per relay.

## Not verified

- Whether the VS Code extension can start sessions with the channel development flag at all.
- The measurements above with real Claude Code sessions on plugin 0.23.0 or later, and stage 3 against a deployed Unfold.
- How macOS, Linux and Windows treat a detached Node process when the editor that started it quits. The sign-in waiter's behaviour suggests it survives, but nobody has checked it for hours of runtime.
