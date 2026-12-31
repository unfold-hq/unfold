# Contributing to Unfold

## Licence of what you send

Unfold is [Apache-2.0](LICENSE). Contributions come in under the same terms — **inbound equals
outbound** — which is what section 5 of that licence says by default:

> Unless You explicitly state otherwise, any Contribution intentionally submitted for inclusion in
> the Work by You to the Licensor shall be under the terms and conditions of this License, without
> any additional terms or conditions.

There is **no CLA to sign** and no copyright assignment. You keep the copyright in what you wrote.
What you grant, by opening a pull request, is the Apache-2.0 licence over that contribution —
including its patent grant, which is the clause that lets everyone downstream use your work without
wondering whether a patent claim is coming.

Two things this does not cover:

- **The name and the mark.** Section 6 grants no rights in trade names or marks, deliberately.
  [docs/brand/TRADEMARK.md](../../docs/brand/TRADEMARK.md) at the repository root states what you may do with them.
- **Code you do not have the right to license.** Do not paste in work owned by an employer or
  another project unless its licence permits it and you say which licence and where it came from.

If you need different terms for a contribution, say so in the pull request before it is reviewed
rather than after.

## Before you open a pull request

Follow [How work on Unfold is done](../../docs/contributing/way-of-working.md). `mise run verify` from the repository root runs every gate CI runs, including this application's. Read [AGENTS.md](AGENTS.md) for how this application expects work to be done, and [docs/adrs/](docs/adrs/README.md) for decisions that are already settled: an ADR is the place to argue with one, not a pull request that quietly reverses it.

[`test/fuzz.test.ts`](test/fuzz.test.ts) runs property-based tests ([fast-check](https://fast-check.dev/)) over the parsers that read untrusted input: webhook signatures, inbound mail, SCIM filters, Markdown and transcripts, and every route in the OpenAPI description. Each property runs 200 random cases with a new seed; `UNFOLD_FUZZ_RUNS=5000` runs more, and a failure prints the seed and path that `UNFOLD_FUZZ_SEED` replays.

## Reporting something

Open an issue on [the project forge](https://github.com/unfold-hq/unfold) and choose the
Report a problem template, which asks for the same details Unfold's in-app report files. Report
anything that looks like a security problem privately, as [SECURITY.md](../../SECURITY.md) says, and
never in a public issue.
