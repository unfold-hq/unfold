---
type: how-to
audience: [operator, integrator]
owner: unfold
last_verified: 2026-12-30
verified_by: "On 2026-12-30 written again for an Unfold that runs no agents itself (Unfold ADR 0118): each named setting read in apps/unfold/src/config.ts, config/live.example.json and Ploeg's configuration reference at the pinned release, and mise run integration run with PostgreSQL 16. The screens in Use it were read in apps/unfold/public"
---

# Connect Unfold to Ploeg

Every agent runs in Ploeg. Unfold is where people start that work, follow it, answer it and review it, and it does so over Ploeg's operator API ([ADR-0002](../adr/adr-0002-ploeg-is-the-only-engine.md)). A live Unfold that is not connected to a Ploeg starts no work.

This guide connects one Ploeg. For several, or to connect one on the screen, see [Connect one or more Ploegs](../how-to/connect-one-or-more-ploegs.md).

To see the two together on your own computer first, with a real Ploeg, a temporary PostgreSQL and no model, run `mise run demo-unified` ([local demonstration](local-demo.md)).

## Configure the services

Start with one Team, one repository and a small budget. The published Unfold chart carries the Ploeg release it was tested with, so installing it gives you a matching pair ([ADR-0043](../adr/adr-0043-an-unfold-release-is-one-chart-that-carries-the-ploeg-it-was-tested-with.md)). An Unfold and a Ploeg that release apart work together as long as Ploeg serves the contracts Unfold needs, which `GET /healthz` reports as `ploegContract` ([ADR-0074](../adr/adr-0074-unfold-and-ploeg-release-on-their-own-and-one-unfold-connects-to-any-number-of-ploegs.md)).

1. **Give Unfold an account at Ploeg.** Configure an operator consumer with the Teams it may read. Reading alone lets people follow work. Add `execute: true` and `maxBudgetUsd` so they can start, steer and cancel it. In Ploeg's chart this is `operator.consumers[]`, with the token in a Secret named by `tokenSecret`.
2. **Point Unfold at it.** `ploeg.url` is Ploeg's internal API and `ploeg.tokenEnv` names the environment variable with that consumer's token. Do not route the operator API through the public webhook address.
3. **Say who may use which Team.** `ploeg.sharedTeams` lists the Teams everyone may use. `ploeg.userTeams` maps an Unfold user id to Teams and wins for the people it names. Somebody without a Team is refused, unless they are an administrator, and an administrator still reaches only what Ploeg allows the consumer.
4. **Give the Team its models and budget in Ploeg.** Each Role's inference policy names the models it may call, a budget and a lifetime ([managed workers](../../apps/ploeg/docs/ops/managed-workers.md#configure-the-controller)). The key of a Run is capped by what the Run was authorized for.
5. **Tell Unfold where the model gateway is.** `litellm.baseUrl` is used to say on Status whether the gateway answers. Unfold does not need the gateway's master key.

[`config/live.example.json`](../../apps/unfold/config/live.example.json) holds these settings for Unfold. Ploeg reads its consumers from `PLOEG_OPERATOR_CONSUMERS`, which the chart writes:

```json
[
  {
    "name": "unfold",
    "tokenEnv": "PLOEG_OPERATOR_UNFOLD_TOKEN",
    "teams": ["delivery"],
    "execute": true,
    "maxBudgetUsd": 1
  }
]
```

Both sides read the same token, each from its own environment. Ploeg refuses a short one, and a consumer without `teams` reads nothing. Ploeg reads its consumers at start-up, so restart it after you change the token. Unfold never sends the token to a browser, an editor or an agent. Which providers and regions may answer is set in the model gateway, for every Run ([keeping inference where policy allows](../../apps/unfold/docs/operations/live.md#keeping-inference-where-policy-allows)).

## Who holds which credential

| Credential | Held by |
|---|---|
| The Operator Consumer token, and the person's exchanged token | Unfold, to call Ploeg's operator API |
| Sign-in (OpenID Connect) | Unfold |
| Tracker and forge connections: tokens, App keys, webhook secrets, per-Run forge credentials | Ploeg ([ADR-0060](../adr/adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md)) |
| Inference keys for a Run | Ploeg mints them per Run |

Not all of [ADR-0060](../adr/adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md) is built. Unfold still reads configured task sources with its own tracker adapters and their `tokenEnv`, and keeps the sealed token of a tracker connection saved on the screen. A person's own linked GitLab or ClickUp account stays in Unfold: it shows that person what they may see there.

## Use it

Choose **Start work** in the browser, describe the result, and choose a Team. Nothing runs until you confirm. In a tracker Ploeg listens to, assigning a task to the Team's user starts work too. The work then shows under **Work**, on **Now** when it needs a person, and in the **Ploeg** view of VS Code.

A Work Item's page says what the agents made and why, why it waits and what to do about it, and shows its Rounds, the reviewer's findings and what it cost. From there people answer questions, steer the running agent, take the work over, ask for changes, try again or cancel. [Live operation](../../apps/unfold/docs/operations/live.md#routine-intervention-and-recovery) says what each does while an agent runs.

## When something fails

| Situation | What happens |
| --- | --- |
| The answer to a start gets lost | Sending it again gives Ploeg's first answer; no second Work Item starts |
| A browser closes, or Unfold restarts | The agents go on in Ploeg; the page shows what happened when you return |
| Ploeg cannot be reached | The page keeps the last data it read and says how old it is; a change is refused with the reason and nothing is queued |
| The versions do not fit | Unfold sends nothing to Ploeg and says so on Status; its own pages keep working |
| The gateway has not billed yet | Spend shows as unknown or provisional, never as zero |
| Ploeg refuses a change for want of proof who asks | The person signs in again; nothing is sent a second time ([when Ploeg refuses changes without proof](../../apps/unfold/docs/operations/live.md#when-ploeg-refuses-changes-without-proof)) |

## Prove it

`mise run integration` starts the pinned Ploeg with a temporary PostgreSQL and a stand-in agent, starts work through Unfold, follows it to the end and cancels a second piece of work. It needs no credentials, calls no model and spends nothing, so it proves the connection and not the model gateway, the cluster or the sandbox. The first real Run does that: give it one small task, [follow it to its final cost](../../apps/unfold/docs/operations/live.md#first-managed-work-item), and raise the number of Runs after that.
