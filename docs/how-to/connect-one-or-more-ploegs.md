---
type: how-to
audience: [operator, integrator]
owner: unfold
last_verified: 2026-12-30
verified_by: "Read apps/unfold/src/ploegs.ts, src/ploeg-connections.ts, src/ploeg-fleet.ts, src/ploeg-ids.ts and public/views/ploegs.js; ran test/ploeg-fleet.test.ts, test/ploeg-connections.test.ts and test/live-without-ploeg.test.ts. Walked through the screen in a browser with none, one and two connected, and with one that did not answer. Not run on a cluster with two Ploegs."
---

# Connect one or more Ploegs

[Ploeg](../../apps/ploeg/docs/index.md) runs the agents, and Unfold is where people see and steer that work. One Unfold connects to as many Ploegs as you have: none yet, the one from the chart, or several, such as your own beside one a client runs. Each keeps its own release, and you upgrade each when it suits you ([which releases work together](../operations/compatibility.md#which-ploegs-unfold-works-with)).

## Before you start

You need two things from whoever runs the Ploeg:

- An address that Unfold's server reaches. An address inside your network is fine; the browser never uses it.
- An operator token. Ploeg knows Unfold as a consumer with its own Teams, spending limit and token. [Managed execution](../workflows/managed-execution.md#configure-the-services) shows how to make one. Ask for `execute: true` when people start work from Unfold.

## Connect one on the screen

1. Sign in as an administrator and open **Settings › Ploegs**.
2. Give it a name people recognise, such as the place where it runs, and fill in the address and the token.
3. Choose **Connect**. Unfold asks the Ploeg which release it is and shows the answer.
4. Under **Teams everybody may use**, choose the Teams people who are not administrators may see and use, and save.

Nothing restarts. Unfold stores the token encrypted with [the store key](../../apps/unfold/docs/operations/storage.md#the-store-key) and never shows it again. When you change the address, you paste the token again, so that it only goes to a Ploeg you chose.

**Disconnect** forgets the address and the token. The Ploeg and its agents go on. Connect the same address again and its work comes back under the same numbers.

## Or put them in the settings

Use this when your installation lives in Git. One Ploeg stays under `ploeg`, as before. For more, use `ploegs` in its place:

```yaml
config:
  ploegs:
    - id: office
      name: Office
      url: http://ploeg.ploeg.svc:8080
      tokenEnv: PLOEG_OFFICE_TOKEN
      sharedTeams: [delivery]
    - id: client
      name: Client
      url: https://ploeg.client.example
      tokenEnv: PLOEG_CLIENT_TOKEN
      sharedTeams: [maintenance]
```

Each `tokenEnv` names a variable in `credentialsSecret`. Keep the `id` of a Ploeg as it is: Unfold finds its place by it. When you go from `ploeg` to `ploegs`, the Ploeg you already had keeps its numbers because it has the same address. The screen shows a Ploeg from the settings and does not change it.

## Start without one

Unfold starts without any Ploeg. People can sign in and prepare projects, and every screen that needs a Ploeg says that none is connected. With the Helm chart, set `ploeg.enabled: false` and leave `config.ploeg` out. The chart refuses to install a Ploeg that Unfold is not connected to, because that is a mistake more often than a wish.

## What changes with more than one

- **You choose a Team, not a Ploeg.** Unfold sends work to the Ploeg that has the Team. When two Ploegs have a Team of the same name, the one you connected first keeps it, and **Settings › Ploegs** says which Team the other one is missing. Rename one of the two.
- **Numbers.** Work in the first Ploeg keeps the numbers it had. Work in the second is written as `2-109`, in the third as `3-109`. Search takes them as they are written.
- **New connections go to the first Ploeg.** Connecting GitHub, GitLab or ClickUp in Unfold does that in the Ploeg you connected first. Connect them in another Ploeg with [its own guide](../../apps/ploeg/docs/how-to/let-operators-connect-trackers-and-forges.md). Unfold shows what every Ploeg has connected.

## When one does not answer

The others go on, and so do the agents of the Ploeg that Unfold cannot reach. Lists show the work of the Ploegs that answer. The top of every page and a line on **Now** name the one that is missing. Unfold asks again every minute and picks it up by itself.

**Settings › Ploegs** says for each what is wrong:

| It says | What to do |
| --- | --- |
| No answer | Check that the Ploeg runs and that Unfold's server reaches the address |
| Refuses Unfold | Give both the same token. A Ploeg reads its token at start |
| Does not fit | Update the older of the two; the message names both releases |
| It is too old for some features | Nothing has to happen. Everything else works, and the list names the release that adds each |

## Related

- [ADR-0074](../adr/adr-0074-unfold-and-ploeg-release-on-their-own-and-one-unfold-connects-to-any-number-of-ploegs.md), why the two release on their own
- [Managed execution](../workflows/managed-execution.md), how Unfold and one Ploeg work together
- [The `/api/ploegs` calls](../../apps/unfold/docs/contracts/api.md), for scripts
