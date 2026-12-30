---
type: how-to
audience: [owner, operator, contributor]
owner: unfold
last_verified: 2026-12-26
verified_by: "On 2026-12-26 the page was rewritten with the smaller flag system (ADR 0091): src/flags.ts, src/http.ts and public/views/labs.js; test/flags.test.ts, test/api-flags.test.ts, npm run check and the flags browser flow passed."
---

# Feature flags

A feature flag lets Unfold ship a change switched off, then turn it on without a release for everyone, for some Teams, or for the people who choose it. A flag is on or off, nothing in between ([ADR 0091](../adrs/0091-feature-flags-are-on-or-off-for-everyone-or-per-team.md)). Unfold evaluates it on the server. Its settings use the format of a [flagd](https://flagd.dev/reference/flag-definitions/) document and a small part of its rules.

## The flags in this version

| Key | Kind | Default | Labs | Remove by | What it does |
| --- | --- | --- | --- | --- | --- |
| `work.clear-page` | release | off | yes | 2027-03-26 | **Clear Work Item page** (`public/live/clear-page.js` `clearPage`): the Work Item page built around two questions, what waits for you and is this good ([ADR 0087](../adrs/0087-the-work-item-page-answers-what-waits-for-you-and-whether-it-is-good.md)). One sentence with the button that fits, a row of steps as wide as the time they took for every attempt (`public/live/step-row.js`), what was asked next to what was delivered with what the checks, the agent reviewer, the course and the merge say (`public/core/review-proof.js`), what it took in plain words, and one log with clock times where a failed command stands open (`public/live/work-log.js`). The same records, buttons and boxes as the other page. `#session/<id>` opens the session's Work Item. Tracks the `work.clear-page` exposure |
| `now.clear-page` | release | off | yes | 2027-03-26 | **Clear Now page** (`public/live/clear-now.js` `clearNowMarkup`): Now built around one question, what waits for you ([ADR 0088](../adrs/0088-now-is-one-list-of-what-waits-for-you.md)). One sentence with the number the Now badge shows, then one list with each thing once and the first five open: a sentence that says what is needed, one button, and the rest behind the arrow of the row. Work Items that stopped on one shared cause are one row. **At work** lists what agents have in hand without anything to do. **Up next** and **Finished lately** stay folded until opened, and a fold a person opens stays open for them. There is no spend on the page. Snooze, dismiss, held-back new rows and `j`, `k`, `o` and `h` work as on the desk. Tracks the `now.clear-page` exposure |
| `cards.health.judge` | permission | off | no | — | Lets a model judge, while a Run runs, whether it is still working on its Work Item ([RFC-0007](../../../../docs/design/rfc-0007-run-health.md), [ADR 0046](../adrs/0046-a-running-runs-health-is-computed-from-its-own-facts-and-a-judge-only-advises.md)). Each judgement is a Ploeg Ask paid from the Team's Ask Allowance, on the models `runHealth.judgeModels` lists (Hetzner's free EU-hosted inference by default) and never another. Shadow only: the verdict can raise the Run's health badge, never lower it, and it never stops, requeues, steers or grades a Run. Evaluated on the server with the Run's `team` in the context, so target it per Team, for example `"targeting": {"if": [{"in": [{"var": "team"}, ["bronze"]]}, "on", null]}`. A viewer's read never starts a judgement, and the demo never judges |
| `mcp.tasks` | permission | off | no | — | Lets `unfold-mcp` over HTTPS answer a confirmed `unfold_hand_off` or `unfold_start_work` with an MCP task ([Tasks extension 2026-07-28](https://github.com/modelcontextprotocol/ext-tasks/blob/main/specification/2026-07-28/tasks.md), `src/mcp-tasks.ts`) to a client that declares `io.modelcontextprotocol/tasks` on that request. Claude Code then follows the work in its tasks panel: `working` with why it waits, the agent's questions to answer there, and the pull request or the end as the result ([Follow a hand-off as a task](../../../../docs/how-to/ask-from-an-ai-client.md#follow-a-hand-off-as-a-task)). Cancelling the task only stops following; the Work Item keeps running. `server/discover` advertises the extension and `tasks/get`, `tasks/update` and `tasks/cancel` answer only while it is on. Evaluated per person on the server. Stdio and 2025 clients always get the synchronous result |
| `runs.tripwire` | permission | off | no | — | Lets the decider tripwire screen every new tool call of the Team's running Runs ([RFC-0008](../../../../docs/design/rfc-0008-decision-models.md), [ADR-0042](../../../../docs/adr/adr-0042-a-self-hosted-decider-reads-what-agents-do-and-starts-as-a-shadow-tripwire.md)): five checks scored 0 to 3 by the configured `decider`, off the Run's path. Hits scoring 2 or more show in the Run's Tripwire list and the clear Work Item page's warning, with Right and Wrong controls. Shadow only: it never stops, cancels, steers or notes a Run. Needs a `decider` block ([live operation](live.md#decider-tripwire)); without one the route says `no_decider`. Evaluated on the server by the reader, for no person, with only the Run's `team` in the context, so target it per Team: `"targeting": {"if": [{"in": [{"var": "team"}, ["bronze"]]}, "on", null]}`. The demo never screens |
| `runs.progress-checks` | permission | off | no | — | Lets the decider read what the Team's running agents write ([RFC-0009](../../../../docs/design/rfc-0009-judging-a-run-by-its-kind-of-work.md)): three checks scored 0 to 3 on each thought or message (already done, asks for a person, off the brief), and a Work Kind guessed from the title of a Run no rule recognises. Hits scoring 2 or more list under Progress checks in the Run's Decider list with Right and Wrong; a 3 raises the Run's health to Watch for ten minutes at most and pulls its course down ([ADR 0080](../adrs/0080-the-plane-flies-as-high-as-a-run-is-on-course-and-the-flight-stays.md)). The decider reads the title, the first 700 characters of the task and what a person asked for since next to what the agent writes. Same `decider` block, key and rate as the tripwire; never stops, cancels, steers or notes a Run. Evaluated on the server by the reader with only the Run's `team` in the context. The demo never reads |
| `projects.task-order` | release | off | no | 2027-03-30 | **Order of tasks** (`src/task-order/desk.ts`, `public/core/task-order-view.js`): on the page of a project, a person has the open tasks of a List compared and sets in the tracker which one waits on which ([ADR 0104](../adrs/0104-a-person-has-the-open-tasks-of-a-list-compared-and-sets-their-order-in-the-tracker.md)). It needs the model that Refine reads with and the person's own linked account, and shows nothing without a model. Nothing is read until a person asks. Evaluated on the server for the person, so an administrator switches it on for everyone or for the people of a Team. It stays off until it was tried on a real List. |

`npm run check` fails when this table misses a registered flag.

## Where a flag's rule comes from

Each layer changes only the fields it names, and later layers win:

1. **Code:** [`src/flag-registry.json`](../../src/flag-registry.json) defines every flag in full, with its metadata: `kind`, `owner`, `created`, `expires`, `title`, `description`, `client` (its value goes to the browser) and `labs` (people may opt in or out).
2. **Configuration file:** `flags` in the JSON configuration, as a flagd document.
3. **Flag file:** the flagd document named by `UNFOLD_FLAGS_FILE`, polled every 5 seconds. The Helm chart mounts the `featureFlags` value there as its own ConfigMap, so a change applies in about a minute without a restart. An invalid file is logged as `flag.file_invalid`, and the previous rules stay in force.
4. **Override:** an administrator's choice under Settings › Labs, for everyone or for the Teams they name, stored by Unfold and recorded in the audit trail.

A deployment may change a known flag's `state`, `variants`, `defaultVariant` and `targeting`, never its metadata. A flag this version does not know is logged as `flag.unknown` and ignored, so a deployment can name a flag before the release that adds it.

## Rolling a flag out on a deployment

Set `featureFlags` in the deployment's HelmRelease values. For the staging cluster that is the operator's cluster repository, changed by a pull request there. These examples use the clear Work Item page.

Everyone, while each person can still opt out under Labs:

```yaml
featureFlags:
  flags:
    work.clear-page:
      defaultVariant: "on"
```

One Team, keeping each person's Labs choice. `labs-choice` returns `off` or `on` for a person who chose, and nothing otherwise:

```yaml
featureFlags:
  flags:
    work.clear-page:
      targeting:
        or:
          - $ref: labs-choice
          - if: [{ in: [bronze, { var: teams }] }, "on", null]
```

Administrators only:

```yaml
featureFlags:
  flags:
    work.clear-page:
      targeting:
        if: [{ "==": [{ var: role }, admin] }, "on", null]
```

Switched off for everyone, whatever people chose:

```yaml
featureFlags:
  flags:
    work.clear-page:
      state: DISABLED
```

Targeting reads `targetingKey` and `userId` (the user id), `role` (`admin`, `operator` or `viewer`), `teams` (from `ploeg.userTeams` and `ploeg.sharedTeams`), `tenantId`, `mode` (`live` or `demo`), `labs` and `labsOff`, plus `$flagd.flagKey`. A flag that Unfold asks about one Team, such as `runs.tripwire`, reads that Team as `team`. The operators are `var`, `if`, `==`, `===`, `!=`, `!==`, `!`, `!!`, `and`, `or` and `in`. Shared rules go under `$evaluators` and are used with `$ref`. Any other operator, such as flagd's `fractional`, makes the flag resolve to its code default and logs `flag.evaluation_failed` once.

## Labs and overrides

Settings › Labs lists every flag marked `labs`. Each person picks on, off or default, and the choice follows their account to every device. Administrators also see every flag with:

* its effective rule and the layer it came from;
* its removal date, marked when it has passed;
* its value for them, with the reason;
* how often each variant was served since the process started.

Under **Change who gets it**, an administrator chooses with a reason:

| Choice | What it does |
| --- | --- |
| Follow the settings | The flag follows the code, the configuration file and the flag file |
| On for everyone, off for everyone | Wins over every rule and every person's choice. Off is the kill switch |
| On for the Teams below | On for the ticked Teams. People in them can still opt out of a Labs flag, and everybody else follows the settings |

Every change is recorded with who, when and why.

## Adding a flag

Add one only while somebody still has to choose: a trial that waits for a judgement, or a part not yet proven on a live installation. A part that does nothing until it is configured needs no flag ([ADR 0089](../adrs/0089-a-feature-flag-exists-only-while-somebody-still-has-to-choose.md)).

1. Add it to `src/flag-registry.json`. Name the key `area.feature-name` in lowercase, and give it a `kind` (`release` for unfinished work or a trial, `ops` for a kill switch, `permission` for something only some people get), your name as `owner`, today as `created` and, for a release flag, an `expires` date at most three months out. Ship it off.
2. Read it where the behaviour forks. In the browser use `enabled('area.feature-name')` or `flag(key, fallback)` from [`public/core/flags.js`](../../public/core/flags.js), or pass `flagValues()` into a view model and read `model.flags?.['area.feature-name']`. On the server use `flags.enabled(key, context)`, with the context from `flagContext(user)` in `src/http.ts`. Set `client: true` only when the browser needs the value.
3. Test both paths: one test with the flag on and one with it off.
4. Add a row to the table above.

## Removing a flag

When a release flag has been on everywhere long enough, or its removal date is near, delete the losing path, the registry entry and the table row in one change. `npm run check` fails once `expires` has passed, when a registered flag is read nowhere, and when code reads a flag the registry does not have. To keep a flag longer, move its date in a commit that says why. The [weekly CI overview](../../../../docs/operations/ci.md#the-weekly-ci-overview) lists a flag from 30 days before its date, because from the day after nothing merges.

## Seeing what flags do

* The server logs these as JSON lines:
  * `flag.choice`
  * `flag.override_set` and `flag.override_cleared`
  * `flag.file_reloaded`, `flag.file_invalid` and `flag.unknown`
  * `flag.rollout_ignored`, for a rollout an earlier version stored and this one no longer applies
  * `flag.evaluation_failed`, with `feature_flag.key` and `error.type`
* Administrators see each release flag that served one variant at least fifty times since the last restart marked "ready to remove".
