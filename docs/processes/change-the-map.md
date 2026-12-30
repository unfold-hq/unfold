---
type: how-to
audience: [contributor, developer, agent]
owner: unfold
last_verified: 2026-12-24
verified_by: "Ran mise run process-map and mise run process-map-check, and the tests in scripts/process-map, which break each rule below once and read the message"
---

# Change the process map

Use this when a check says that the [process map](index.md) no longer fits, or when a process changes. Result: the map describes what the code does, and `mise run process-map-check` passes.

## See what is wrong

```sh
mise run process-map-check
```

Each line names the step and what to do. The common ones:

| Message | What to do |
| --- | --- |
| `… does not contain …` or `… does not exist` | The code moved or got another name. Read the new code, correct the text of the step when it says something else now, and point `source` or `test` at the new place. |
| `… belongs to no step. Add it to entries.json` | There is a new way in. Add a line to [entries.json](entries.json) with the step it belongs to. When no step fits, add a step. |
| `the rule … matches nothing any more` | That way in is gone. Remove the line, and the step too when nothing else does it. |
| `flag …: no step says what it changes` | Name the flag on a step: `behind` when the step does nothing without it, `changes-with` when the step only does more with it. |
| `connections.c4 has no …` | A step uses a system that the C4 drawings do not connect. Add the arrow to [connections.c4](model/connections.c4). |

## Change a step

Each process has one file in [model](model/), such as `start.c4`. A step looks like this:

```likec4
refuse = step 'Say on the ticket why not' {
  description 'Nothing is queued and nothing is spent.'
  metadata {
    certainty 'observed'
    source 'ploeg:pkg/httpapi/server.go#refuseRoute'
    test 'ploeg:pkg/httpapi/server_test.go#TestRefuse'
  }
}
```

1. Write what happens, in at most 40 words, for somebody who does not read code. Put a trap after `**Watch out:**` and something nobody knows after `**Question:**`, each in its own paragraph.
2. Point `source` at the code: `unfold:` or `ploeg:`, the path, and a name after `#`. Use `#"some words"` when there is no name to point at.
3. Set `certainty` to `observed` with a `test`, `implemented` with only code, `documented` with only a page, or `assumed` with a question.
4. Say who does it and what they use, in the relationships at the end of the file: one `does`, and at most one `uses`.
5. Put the step in the `dynamic view` of its part, in the order it happens. The note `[[start.intake.refuse]]` links the arrow to the step.
6. Set `checked` of the process to today when you read the whole process again.

A part has two to seven steps and a process has one to five parts. Split it when it gets longer.

## Look at the result

```sh
mise run process-map
```

This writes the pages to `.build/process-map/site`. Serve that folder over HTTP to see the drawings, for example with `python3 -m http.server --directory .build/process-map/site`. After the merge, the [docs workflow](../operations/docs-publishing.md) puts them on the docs site.

## Move the map to a newer Ploeg

Do this when the weekly run opens an issue about it. Set `ref` under `repositories` in [process-map.json](process-map.json) to the version in [ploeg-release.json](../../apps/unfold/ploeg-release.json), run the check, and work through what it says.
