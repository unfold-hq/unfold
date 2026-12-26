---
type: how-to
audience: [owner, operator, contributor]
owner: unfold
last_verified: 2026-12-26
verified_by: "Written with the implementation: src/estimate/ (calibration.ts, estimate.ts, desk.ts, routes.ts, store.ts) and the estimate block in src/http.ts; test/estimate.test.ts and test/estimate-api.test.ts passed."
---

# Estimate what approved Stories cost

Unfold turns the approved Stories of a refined prototype into an amount for the client: a low, an expected and a high figure, with the assumptions under it. The hours come from the agency's own finished work. No model names hours or money, and Unfold ships no figures, so there is no amount until an administrator set how the agency estimates.

## What an amount is made of

1. Each Story has a kind (such as `crud`, `sync` or `external-write`) and a size next to the other Stories (`small`, `normal` or `large`). A model proposes both and a person can change them.
2. A Story takes the average hours that finished work of its kind took, times what its size does to them. When a person gives hours for a Story, those count instead, until the text of the Story changes.
3. Surcharges, such as project management and testing with the client, are a share of the building hours. Fixed hours, such as going live, are added once.
4. The hours times the hourly rate make the amount. A budget never moves the hours; the estimate only says how far it is over.

A Story that waits for an important question stays outside the expected amount and inside the high one. Answering the question moves it in and can narrow the range. Groundwork, such as setting up, hosting and signing in, is the exception: it is always needed, so it counts also while it is unclear.

## What the range means

The range is meant to hold about eight in ten comparable projects. It has two parts: the error a whole project has in common, which does not shrink with more Stories, and the error of single Stories, which evens out. Both are measured on finished work: every client is estimated from the work of the other clients only, and the result is compared with the hours really spent. The outcome of that check is kept as `proof` and shown next to the amount. It says how the method did before, not how likely one project is to end inside its range.

Hours a developer gave are usually closer than hours from kind and size. The estimate says how many Stories nobody confirmed yet.

The number of acceptance criteria is only a check. How many there are depends on who or what wrote them, so they never set the hours.

## Make the range smaller

The estimate names what helps most: up to three open questions in the order to answer them, and up to five Stories whose hours a developer had best confirm first, each with how much closer low and high come. The figures assume that the answer or the developer leaves the work and the hours as they are.

It also points out Stories that name an outside system but count as ordinary work. Connecting to a system or writing to it usually takes longer, so a person checks the kind.

## Set how the agency estimates

An administrator sends finished work, the rate and the step an offer is rounded to:

```json
{
  "work": [
    { "title": "Orders: overview", "kind": "crud", "size": "normal", "group": "client-a", "startedAt": "2026-03-01", "estimated": 4, "spent": 5 }
  ],
  "rateCents": 10000,
  "roundToCents": 100000,
  "fixed": [{ "name": "Going live", "hours": 8 }],
  "excludes": ["Hosting"]
}
```

`PUT /api/estimate-rules/<tenant>` measures the work and keeps the outcome, not the work itself. It needs at least 60 finished pieces with estimated and spent hours, from at least two groups with 40 pieces outside each, such as clients. `size` may be left out; then size changes nothing. Finished work already includes only what was booked on it, so meetings and testing booked elsewhere belong in the surcharges.

A `calibration` measured elsewhere can be sent instead of `work`. That is also how surcharges, hours per acceptance criterion and the comparable pieces a person sees with a Story are set. The [API contract](../contracts/api.md#estimates) lists the fields.

## Who sees what

People who may change the refinement see the hours, the rate, the comparable work and the client's side. Viewers see the client's side only: one range, what it buys, what it assumes, which questions are open and what it leaves out.

What the client earns with it is never guessed. The payback time appears only after someone recorded what the client said it is worth per year.
