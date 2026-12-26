# RFC-0007: Run health on the Run card

> Status: **Proposed** 2026-10-17; steps 2 and 3 built 2026-10-18 on branch `feat/run-judge`, not released (see [Plan](#plan)) · Owner request (2026-10-17): "Are we on track or losing it? I want that clear on the page itself. Are we in the pipe, 5 by 5, or veering off track?" Owner choice the same day: deterministic signals now, a judge model behind a switch that is off by default. Owner decisions 2026-10-18: Unfold's server computes health, the judge is shadow only and runs on Hetzner's free EU-hosted inference with no paid fallback · Decision record: [Unfold ADR 0046](../../apps/unfold/docs/adrs/0046-a-running-runs-health-is-computed-from-its-own-facts-and-a-judge-only-advises.md) (proposed) · Builds on: [Unfold ADR 0045](../../apps/unfold/docs/adrs/0045-unfold-records-the-run-card-rules-it-computes.md) (Run card rules), Ploeg ADR-0082 (Asks), ADR-0090 (transcripts), ADR-0091 (Run configuration), ADR-0096 (a shadow reader never acts)
>
> **Update, 2026-12-26.** The judge below was built, stayed off by default and was removed on 2026-12-26 with its flag `cards.health.judge` ([Unfold ADR 0090](../../apps/unfold/docs/adrs/0090-an-unfinished-part-leaves-unfold-with-its-code.md)). The signals stand.
>
> **TL;DR.** While a Run runs, its card shows a clock, an authorized budget and a plan checklist, but no answer to the one question a person has: will this end in a pull request? Today that answer takes reading the transcript and doing arithmetic the card could do. This RFC adds one health badge to the running Run's card, with a one-line reason: **On track**, **Watch** or **Off track**. Four free signals drive it: time against the Run's limit, quiet time against the idle stop, budget used, and repeated commands. A judge model can add a fifth, "is it still working on the ticket?", as an Ask, behind a Team setting that is off by default. The judge only advises: it never stops, steers or grades a Run. Unfold needs one new fact from Ploeg, each Run's time limits.

## The problem, from one Run

Work Item 190 ([VIK-2049](https://vikunja.webgrip.dev/tasks/2049)) asked bronze to make a CI job finish under 60 minutes. Its Run 305, on 2026-10-17:

| Time (UTC) | What happened | What the card showed |
| --- | --- | --- |
| 08:34 | Run started; read its notes and knowledge; agent started | Running · 0 min |
| 08:37–09:10 | Measured the suites, found two real causes (a 30-second shutdown poll in every suite's fake server, one quadratic distill test) and cut the brain-eval suite from about 53 s to about 20 s | Running |
| 09:11 | Marked step 1 of 6 done; started timing the full distill mutation script, which took about 23 minutes in CI | Running · 37 min · Plan 1 of 6 |
| 09:19 | The ACP idle watchdog stopped the agent: "no protocol activity for 10m0s after 288 events". Nothing was pushed; the measured fix was lost. US$0.22 spent | Failed |

Two facts were enough to see this coming eight minutes before the stop. At 09:11 the plan was 1 of 6 done at 41 % of the 90-minute prompt limit, a pace that ends past the limit. From 09:16 one command had shown no output for 5 minutes, half of the 10-minute idle stop. The card had both inputs on screen (the transcript's last entry time, the plan) or one fact short of them (the limits), and computed neither. The owner asked the question by screenshot, and a person had to answer it by hand.

## Who needs this, and when

Job stories, each from what we have, not from interviews (there are none):

| # | Job story | Source |
| --- | --- | --- |
| J1 | When a Run is running, I want to know at a glance whether it will reach a pull request within its time and budget, so I can leave it alone. | Owner, 2026-10-17 |
| J2 | When a Run is drifting, I want one sentence saying why, so I can decide to stop it, requeue it with a note, or let it finish. | Run 305; owner, 2026-10-17 |
| J3 | When a Run is about to hit a stop (idle, prompt limit, budget), I want to see it before it happens, so its work is not lost silently. | Run 305; ACP watchdog messages in `apps/unfold/public/core/states.js` |
| J4 | When several Runs run at once, I want the ones veering off to stand out from the ones on track, so my attention goes where it is needed. | Proxy: the Now view and the Needs-you list already sort by attention |
| J5 | When a Run has finished, I want to see when it started to drift, so the next ticket or the Team's limits can be fixed. | Proxy; Run 305 post-mortem |

Proxy ranking of the tasks, labelled as a proxy: J1 happens on every look at a running Run and must cost nothing; J2 and J3 are rarer and costlier when missed; J4 matters once more than one Team runs; J5 is review work.

**Frequency and cost.** J1 is frequent, so the badge must be readable without opening anything and must never ask for a click. A wrong "Off track" costs a person's attention; a missed one costs a Run's whole spend and its work. So the badge errs towards **Watch** (look, don't act) and keeps **Off track** for evidence that does not depend on judgement.

**What a person can do about it today.** Cancel the Run, requeue the Work Item with a note for the next Run (Ploeg's `requeue` and `notes` operator routes), or let it run. The badge does not add an action; it points at these. A "nudge the running agent" action is out of scope ([Unfold ADR 0023](../../apps/unfold/docs/adrs/0023-unfold-submits-work-to-ploeg-and-never-executes-it.md) keeps steering to the next Round).

## What the badge says

One badge next to the Run's state badge, plus one reason line in the Run's body. Words follow the screen vocabulary of [system ADR-0036](../adr/adr-0036-ploeg-and-unfold-use-one-vocabulary-with-named-screen-words.md); "in the pipe" stays the owner's phrase, not a label.

| Health | Tone (existing) | Glyph | Example reason line |
| --- | --- | --- | --- |
| **On track** | `success` | check | "Plan 3 of 6 at 38 of 90 min · US$0.31 of US$1.00 · last activity 20 s ago" |
| **Watch** | `attention` | eye | "A command has had no output for 6 min; the idle stop is at 10 min" |
| **Off track** | `danger` | warning | "Plan 1 of 6 at 70 of 90 min: at this pace the time limit comes first" |
| **Not judged yet** | `neutral` | dash | "Starting: health is shown once the agent has a plan, took five steps or worked for 5 min" |
| **Not known** | `neutral` | question mark | "Ploeg did not report this Run's limits" |

Rules that come from the product UX floor, not from taste:

* Never colour alone: every state has a glyph and a word ([docs/browser-ui.md](../../apps/unfold/docs/browser-ui.md), status rule).
* The badge appears only while the Run runs. A finished Run's outcome takes over; the health history (J5) moves into the Run's body.
* Unknown inputs are named, never shown as zero or as "On track". A Run whose limits Ploeg did not report shows **Not known**, not a guess.
* The reason line names the numbers it used, so a person checks the verdict instead of trusting it.
* No toasts, no sound, no confirmation. A change to **Off track** is announced politely to screen readers once, not on every poll.

## The signals

Computed by Unfold's server, plus the Run's limits, from the Run and a tail of its transcript the server reads incrementally from Ploeg; the browser polls the result every 3 seconds while a Run runs (every 30 until 2026-12-24), and a trigger starts no judgement within 30 seconds of the last. One shared pure function ([`public/core/run-health.js`](../../apps/unfold/public/core/run-health.js)) does the arithmetic, so every viewer sees one answer and the judge's triggers do not depend on an open browser (owner decision 2026-10-18; it was "in the browser" when this RFC was written). Free, deterministic and testable with fixtures.

| Signal | Input | Watch when | Off track when |
| --- | --- | --- | --- |
| **Quiet** | Now minus the newest transcript entry's `at`, against the Run's idle limit | ≥ 50 % of the idle limit | ≥ 80 % of the idle limit |
| **Pace** | Plan steps completed (an in-progress step counts half) against the share of the prompt limit used, projected to the end; not judged until a step is completed, because some agents write a plan and never tick it off (2026-12-25) | Projection overruns the limit by any amount, after 25 % of the limit | Projection overruns by ≥ 25 %, after 50 % of the limit |
| **Time** | Elapsed against the prompt limit | ≥ 75 % used | ≥ 90 % used and the plan's last step is not in progress |
| **Budget** | Observed spend against the authorized budget, only when `costStatus` is `observed` or `provisional` | ≥ 70 % | ≥ 90 % |
| **Repeat** | The same command in the last ten tool calls; an edit or a call that names files does not count, because its input is the name of the tool | three repeats | five repeats |
| **Tripwire** | The guard.js tripwires (`apps/unfold/public/core/guard.js`) the Run's tool calls crossed, kept by the server once seen; never makes a Run On track on its own | a medium tripwire, fading in ten minutes since 2026-12-25 | a high tripwire, until a person says it is fine |

The worst signal wins; the reason line shows that signal's numbers and, in a tooltip, all of them. Thresholds live in one place, as named constants in `public/core/run-health.js`, each with a test, so changing one is a reviewed change ([Unfold ADR 0045](../../apps/unfold/docs/adrs/0045-unfold-records-the-run-card-rules-it-computes.md): a rule the card computes has a record).

How the built code reads three cases the table leaves open: only a progress signal (Quiet, Time or Pace) can make a Run On track; Budget, Repeat and Tripwire finding nothing are not evidence of progress, so a Run without limits reads Not known, with every fact it could not judge named once (revised 2026-10-18 from "a judged time or money signal", because until Ploeg serves limits that rule showed every cheap Run as On track); a Run with no plan yet is Not judged yet in its first 5 minutes unless a signal is already Off track; and with no transcript entry yet, Quiet counts from the time the prompt started.

Two things the signals deliberately do not try: they do not read what the agent says (that is the judge's job), and they do not score quality (the Run card's grade does that, after review).

### What Unfold needs from Ploeg

Unfold has `startedAt`, `authorizedUsd`, `costStatus`, `usage.costUsd`, the plan and every entry's time. It does not have the limits that stop a Run: the ACP `promptTimeout` (bronze: 90 min) and `idleTimeout` (10 min) exist only in the worker's configuration, and `expiresAt` on a Run is the heartbeat lease, not a limit. Ploeg ADR-0091 already records each Run's configuration (model, harness, plan); this RFC asks it to record and serve the limits the same way:

```json
"limits": { "promptSeconds": 5400, "idleSeconds": 600, "promptStartedAt": "2026-10-17T08:34:05Z" }
```

on the operator API's Run, set by the worker when the prompt starts. A Run from an older Ploeg has no `limits`; Unfold then shows **Not known** for Time, Pace and Quiet and still judges Budget and Repeat. This is a Ploeg change, proposed separately in ploeg-hq.

## The judge (off by default)

The signals cannot answer "is it still working on the ticket?". Run 305 was on the ticket the whole time; a Run that rewrites an unrelated module while every number looks fine is not. A model can read the ticket's acceptance conditions, the plan and the last stretch of transcript and say which.

**How it runs.** As a Ploeg Ask (ADR-0082): a read-only Run with no Shift, paid from the Team's periodic allowance, with a capped key Ploeg returns to Unfold. Unfold makes the call and finishes the Ask; Ploeg keeps no question. No new path to a model is added, and the judge's spend is never counted as the Work Item's delivery spend. Unfold's server starts a judgement from a health read by a person who is not a viewer; it is shadow only, recording and showing its verdict.

**Which model.** Hetzner's free, EU-hosted experimental inference through the gateway, which stores no content: `runHealth.judgeModels`, by default `hetzner-qwen3-8-27b` then `hetzner-qwen3-6-35b-a3b`. The judge calls the first of them the Ask's key may use. When Ploeg offers none, the Ask is finished unused and the judge shows "Judge off"; it never falls back to a paid model. Hetzner says that service is not for production. That is acceptable because the judge only advises: a missing verdict leaves the signals (owner decision 2026-10-18).

**What it reads.** The Work Item's title and acceptance conditions, the current plan, the last 40 transcript entries cut to 8 KB, and the signals above. Everything but the signals is untrusted text written by a tracker or an agent, and the prompt says so.

**What it may say.** Only a fixed shape: `{"health": "on_track" | "watch" | "off_track", "reason": "<= 160 characters", "evidence": [<transcript seq>, …], "eta_minutes": <0–600> | null}`. Anything else is discarded. `eta_minutes` (added 2026-10-20) is its forecast of when the Run finishes, read from a `<progress>` block: minutes worked against the prompt limit, plan steps done, calls per Activity, the first file change and verify cycles; a reply without it still counts, with no forecast. Unfold escapes the reason, shows the evidence as links to those transcript entries, and labels the line as the judge's.

**When it runs.** When the plan changes, when a signal turns to Watch, and otherwise at most every 10 minutes per Run; never after the Run finishes, never in the demo, and one at a time per Run. At most 9 judgements per Run; an Ask refused because the allowance is spent does not count.

**What it costs.** One judgement is one small model call on a free model, so the model cost is expected to be nothing; the Ask still counts against the Team's allowance like any other, with the per-Ask cap of US$0.02 (the Ask spike measured about US$0.0002 per Ask on a paid Ask model). A 90-minute Run with 9 judgements stays well under US$0.02 even on a paid model. The switch is a Team setting (`cards.health.judge`, a flagd flag per [Unfold ADR 0043](../../apps/unfold/docs/adrs/0043-feature-flags-are-flagd-rules-evaluated-in-process-behind-openfeature-s-interface.md)), off by default, so nothing is spent until the owner turns it on.

**What it may not do.** The judge advises. It never stops, requeues, steers or grades a Run, and it never lowers a signal: when the signals say Off track and the judge says On track, the badge stays Off track and shows both. This is ADR-0096's rule for the shadow reader, applied here. On 2026-10-20 the owner allowed one exception, not built yet: the verdict and its forecast may go into the status line Ploeg proposes to append to a running Run's model requests (Ploeg ADR-0133, [ploeg-hq#212](https://github.com/ploeg-hq/ploeg/pull/212)). The badge combines as: worst of the signals, then raised (never lowered) by the judge.

**Disclosure.** The judge's line carries an "AI" label announced to screen readers, its model name in a tooltip, and a "this was wrong" control that records the disagreement as a product event ([RFC-0001](rfc-0001-product-events-and-confusion-signals.md)), so its precision can be measured before anyone relies on it.

## States the card must handle

| State | Badge | Note |
| --- | --- | --- |
| Pending, not started | none | The state badge says Pending |
| Running, first 5 min, no plan | Not judged yet | Avoids an early false Watch |
| Running, plan and limits known | On track / Watch / Off track | The common case |
| Running, Ploeg sent no `limits` | worst of Budget, Repeat and Tripwire, else Not known | Older Ploeg, and every Ploeg until it serves `limits` |
| Running, transcript still loading, from a harness without one, from the demo, or failing to read | the signals that need no transcript; the others name which of the four it is | Unfold never reads a missing transcript as quiet |
| Running, the Harness reports no steps (any named Harness but `acp`) and the transcript holds only stage lines | Budget, and Time when the Run has a time limit of its own; Tripwire, Quiet, Pace and Repeat say "This agent reports no steps while it works", and no idle stop is named, because model calls also keep the Run alive | `run.harness` and the entry kinds |
| Running, transcript unavailable (Claude Code harness, ADR-0090) | Time and Budget only; Quiet, Pace and Repeat say "no transcript" | `run.transcript.available` is false |
| Running, transcript poll failing | last health, greyed, "health as of 2 min ago" | Never a fresh verdict on stale data |
| Running, cost unknown | Budget not judged | Never treat unknown spend as zero |
| Judge on, Ask refused (allowance spent) | signals only, reason line says "judge paused: this month's allowance is spent" | |
| Judge on, judge failed or timed out | signals only, no judge line | Failure is quiet; signals still work |
| Finished | none; a "Health over time" strip in the Run's body | J5 |
| Demo mode | computed from demo data, labelled as demo | A demo never invents a judge call |

Every one of these is a fixture-driven unit test: the signal rows in `test/run-health.test.mjs`, the judge rows in `test/run-health-judge.test.ts` and `test/run-health-view.test.mjs`. The `health` browser flow checks the badge on a running demo Run at 1440 px in light and at 320 px in dark. At 320 px it checks the Run's row only: the top bar's avatar already runs past a 320 px viewport, which this RFC does not change.

## Options considered

**(a) Signals in the browser, judge as an Ask, off by default (recommended, chosen by the owner; amended 2026-10-18 to compute the signals on Unfold's server).** Free by default, testable, no new service, and the judge's cost and trust are measured before anyone leans on it.

**(b) Signals only.** Cheapest, but cannot tell "slow and on task" from "fast and off task". It stays the fallback when the judge is off.

**(c) Judge always on.** Better answers sooner, but spends without the owner's OK, and trusts a model's verdict before its precision is known.

**(d) Ploeg computes health and acts on it** (for example, lengthens the idle limit while a known-slow command runs, or stops a Run that is off track). That changes what a Run does, which is Ploeg's decision and needs its own ADR. This RFC only shows; the data it collects (judge verdicts against outcomes) is what such a decision would need.

## How we will know it works

* **Early warning:** of Runs that end by a watchdog or the prompt limit, the share whose badge showed Watch or Off track at least 5 minutes before the stop. Target: most of them. Run 305 would have been one.
* **False alarms:** of Runs that ended in a pull request, the share that showed Off track at any point. Target: rare.
* **Judge precision:** "this was wrong" clicks against judgements shown, and the judge's verdicts against Run outcomes, per model.
* **Cost:** judge spend per Team per month against its allowance.

Each comes from product events Unfold already records ([RFC-0001](rfc-0001-product-events-and-confusion-signals.md)) plus two new server-side events: `run.health.changed`, with the old and new health, the deciding signal and the Run id (never transcript text), and `run.health.judge_wrong` for the "this was wrong" control. Both are built.

## Plan

1. **Ploeg:** record and serve `limits` on the operator API Run (ploeg-hq change and ADR, extends ADR-0091).
2. **Unfold, signals (built 2026-10-18, not released):** `runHealth` in `public/core/run-health.js`, run by the server behind `GET /api/ploeg/work-items/:id/runs/:run/health`, the badge and reason line in `runRow`/`runBody`, fixtures and tests, `run.health.changed`. Works without step 1, showing Not known for the time-based signals; Unfold reads `limits` when a Ploeg serves them (ploeg-hq/ploeg#160).
3. **Unfold, judge (built 2026-10-18, not released):** the Ask call on Hetzner's free models with no paid fallback, the verdict shape and its validation, the AI line with "This was wrong", the `cards.health.judge` flag off by default, verdicts stored in Unfold.
4. **Later, separately:** the "Health over time" strip (J5), and a Needs-you entry for Runs that are Off track (J4).

## Open questions for the owner

1. Is **On track / Watch / Off track** the wording, or should the badge borrow the owner's "in the pipe"?
2. Should **Off track** also list the Run in Needs you, or stay on the card until the strip and the list are designed (step 4)?
3. When the judge is turned on, on which Team first: bronze (cheapest model, most Runs) or all Teams at once?
