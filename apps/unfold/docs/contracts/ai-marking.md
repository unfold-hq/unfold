# AI output marking

What an AI agent writes in a session you run yourself carries two markings. People read a sentence. Machines read an HTML comment marker, a forge label and git trailers. [`src/ai-marking.ts`](../../src/ai-marking.ts) builds all of them. [`test/ai-marking.test.ts`](../../test/ai-marking.test.ts) checks them. Until 30 December 2026 Unfold also opened pull requests itself and marked those the same way ([ADR 0118](../adrs/0118-the-session-engine-leaves-unfold.md)), so an older pull request can carry the marking with the name of the person who approved it.

## What carries the marking

| Write path | Code | Human-visible | Machine-readable |
| --- | --- | --- | --- |
| Commits and pull requests of a Linked Session | [`linked-sessions.ts`](../../src/linked-sessions.ts) | The session is told to write the sentence | The session is told to write `Assisted-by` and the marker; also `Unfold-Session` and `session=` where [`sessionLinks`](#session-addresses-in-a-repository) is on |

A Linked Session runs in a person's own editor, so Unfold asks it to mark its work. It cannot enforce that. The start-up text the plugin gives the session ([API](api.md)) names the trailers and the two pull request lines. The session page shows which commits carry the `Unfold-Session` trailer.

## Session addresses in a repository

The address of a session page names the host Unfold runs on. A commit keeps it for good, and in a public repository everybody can read it. So a Linked Session writes that address only where you chose it: set `sessionLinks: true` on the [registered repository](../operations/configuration.md).

```yaml
repositories:
  - id: application
    url: https://forge.example.com/organization/application.git
    sessionLinks: true
```

Unfold compares the host and path of the repository the session reports with that `url`. For a repository without the setting, and for one Unfold does not know, the start-up text gives the marking without the address and asks the session to keep the address out of commits, pull requests and comments. For a repository somebody added on screen, an administrator or a Maintainer of it turns on **Link commits to Unfold** under **Connected** on the page of its project.

## The sentence

The first visible line of a marked pull request body is one of:

- *Written by an AI agent and awaiting review by a person.* This is what Unfold asks a Linked Session to write.
- *Written by an AI agent and reviewed by Ann.* Only on pull requests that Unfold opened itself. Ann approved the change. At most three names are listed.

Names are escaped for Markdown, and `@` never mentions anyone.

## The marker

The marker is a single HTML comment. Forges keep it in the stored body and do not show it:

```text
<!-- unfold:ai-generated v=1 subject=pull-request review=approved reviewer=Ann agent-trace=0f6c1c9e-1111-4222-8333-944445555666 session=https://unfold.example/#session/s1 -->
```

| Field | Meaning |
| --- | --- |
| `v` | Format version, `1`. |
| `subject` | What the AI agent wrote: `pull-request` or `commit`. The marker on a comment describes the pull request the comment is on; Unfold's own comment text comes from templates and recorded facts, never from a model. |
| `review` | `approved` or `pending`, as in the sentence. A comment an earlier version wrote can also say `merged`. |
| `reviewer` | Repeated once per named person, percent-encoded. |
| `agent-trace` | Comma-separated [Agent Trace](https://agent-trace.dev/) record ids (UUIDs) that attribute the change's lines, at most 20. Agent Trace 0.1 links a record to a commit through `vcs.revision` and leaves storage open; Unfold stores the records Linked Sessions send and exports them as JSON Lines ([API](api.md)). |
| `session` | The Unfold page of the session that wrote the change. A Linked Session leaves it out unless the repository has [`sessionLinks`](#session-addresses-in-a-repository). |

Every value is percent-encoded, so no value can contain a space or `>` and close the comment early. `readAiMarking` in `src/ai-marking.ts` reads a marker back. To find marked pull requests without code, search for the label, or for `unfold:ai-generated` in bodies and comments.

A pull request that Unfold opened itself also has the older `<!-- unfold-publication: pub-<id> -->` marker on its first line. That marker identified the publication, not the AI marking.

## The label

Unfold put the label `ai-generated` (colour `#7c3aed`, description "Written by an AI agent. A person reviews it before merge.") on each pull request it opened itself. It sets no labels since 30 December 2026.

## Commit trailers

Unfold asks Linked Sessions to write these [git trailers](https://git-scm.com/docs/git-interpret-trailers):

| Trailer | Value | Why this one |
| --- | --- | --- |
| `Assisted-by` | `<agent>` or `<agent>:<model>`, such as `opencode:qwen3-coder` | The Linux kernel's [guidelines for AI coding assistants](https://docs.kernel.org/process/coding-assistants.html) define `Assisted-by` as the tag that records AI involvement in a contribution, and other projects follow them. It is the most widely documented AI trailer. |
| `Agent-Trace-Id` | The Run's trace alias, when the commit has one | Ploeg already asks its workers for this trailer on every commit ([Ploeg contracts](../../../ploeg/docs/contracts/README.md), `run.trace`). |
| `Unfold-Session` | The session's Unfold page; from a Linked Session only with [`sessionLinks`](#session-addresses-in-a-repository) | It leads from a commit to the session that made it ([ADR 0047](../adrs/0047-people-link-their-own-agent-sessions-through-a-plugin-agent-trace-and-telemetry-never-a-claude-sign-in.md)). |

Unfold never asks for `Signed-off-by` or `Co-authored-by` for an agent. The kernel's guidelines say an AI agent must not add `Signed-off-by`, because only a person can certify the Developer Certificate of Origin. GitHub's [`Co-authored-by`](https://docs.github.com/en/pull-requests/committing-changes-to-your-project/creating-and-editing-commits/creating-a-commit-with-multiple-authors) names a person by email address, and an agent run through Unfold has no address of its own. A harness that adds its own `Co-authored-by`, as Claude Code does, keeps it.

List the AI-assisted commits of a repository with:

```sh
git log --format='%h %(trailers:key=Assisted-by,valueonly,separator=%x2C)' | grep -v ' $'
```

## What carries no AI marking

These write paths carry text a person wrote or an action a person took. No agent wrote them, so they are not marked as AI-generated:

- Hand-off and take-back comments on Vikunja and ClickUp tasks ([`task-handoff.ts`](../../src/task-handoff.ts)). They say a person handed the task to a Ploeg team from Unfold.
- Report a problem issues, repeat reports and replies ([`reports.ts`](../../src/reports.ts)). A signed-in person writes them in the browser, and a report never becomes agent work.
- Notes for a Work Item's next Run ([`ploeg.ts`](../../src/ploeg.ts) `note`). They go to Ploeg as input for a Run and are not published.

Ask and chat answers stay inside Unfold and are not written to a forge or tracker.

Commits and pull requests that Ploeg's workers create are written by Ploeg, not Unfold. They carry `Agent-Trace-Id` and the tracker reference that Ploeg's prompt asks for. They carry neither the marker nor the sentence.

## Pointing to it from a transparency notice

[Article 50(2) of the AI Act](https://eur-lex.europa.eu/eli/reg/2024/1689/oj/eng) requires providers of AI systems that generate synthetic audio, image, video or text content to ensure that the outputs are "marked in a machine-readable format and detectable as artificially generated or manipulated". Under Article 113, Article 50 applies from 2 August 2026. Article 111(4), added by [Regulation (EU) 2026/1744](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=OJ:L_202601744), gives providers of such systems placed on the market before 2 August 2026 until 2 December 2026 to comply with Article 50(2). Article 50(5) asks for the information to be given "in a clear and distinguishable manner at the latest at the time of the first interaction or exposure".

An agency that names this marking in its own AI Act transparency notice can point to:

- the sentence at the top of each marked pull request body;
- the marker string `unfold:ai-generated` and its fields above;
- the `Assisted-by` trailer on commits.

Linking to this page from the notice lets readers find the format. This page describes what Unfold asks for and what it wrote. It does not say whether that meets any party's obligations under the AI Act.
