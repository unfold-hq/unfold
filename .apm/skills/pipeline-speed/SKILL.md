---
name: pipeline-speed
description: Speeds up CI pipelines and diagnoses slow pull requests, merge queues and builds. Use when asked to reduce CI duration, hit a time target, find bottlenecks, split tests, improve cache hits or investigate runner queues in GitHub Actions, GitLab CI or similar systems. Dutch triggers include CI versnellen, trage pipeline, wachttijd en onder een minuut.
---

# Speed up a pipeline

**Diagnosis requested?** Measure and rank options. **Implementation requested?** Change the limiting stage, prove correctness, benchmark and reassess. Keep existing approval boundaries for infrastructure, paid capacity and publication.

## Establish the baseline

1. Set the target in seconds and identify the stopping point. Report both time to the last required check and time to workflow completion. Separate time waiting to enter the merge queue.
2. Read the actual workflow, included actions, test commands, cache keys and branch rules. Draw the dependency graph. Identify advisory checks, conditions, retries and cancellation rules.
3. Group comparable runs by trigger, revision, change scope, runner class and cache state. Keep fast PRs, full PRs, merge candidates, pushes and releases separate. Count failures, retries and cancellations separately. Report sample size, median, nearest-rank P95 and fraction strictly below target. Treat small samples as observations.
4. For GitHub Actions run `python3 timings.py OWNER/REPO RUN_ID [RUN_ID ...]` from the skill folder with authenticated `gh`. For other providers collect the same timestamps. Use job creation to start as observed queue delay. Separate dependency waits and checkout, setup, execution, cache transfer and cleanup.
5. Trace backwards from the required gate through the last finishing prerequisite. Compare parallel branches by finish time. Never sum their durations to estimate wall time. If several branches exceed budget, quantify each before promising a target.

## Choose the intervention

- **Queue delay** — reconstruct overlaps across repositories sharing runners. Check actual limits. Combine short jobs with compatible permissions and setup. Preserve independent PR and merge checks. Avoid concurrent duplicate benchmarks.
- **Test skew** — time files, split oversized suites along fixture boundaries, then place longest files first on the least loaded runner. Discover files from disk and assign new files a default weight. Check exact test identities, missing files, duplicates and skips. Repeat suspicious runs without forced process exit.
- **Repeated work** — measure restore cost against work saved. Check cache eligibility before expensive setup. Include commands, inputs, tools, environment, runner and shard in keys. Record only complete successes. Isolate trust domains. Never promote untrusted PR results into a protected gate.
- **Change selection** — include indirect dependencies, generated files and shared configuration. Compare predictions with full runs in shadow mode. Exercise a failing change for every proposed skip boundary. Missing history, unknown inputs or ambiguous coverage require full checks.
- **Containers** — time build, database refresh and scan separately. Overlap independent work. Reuse an image only with proven input identity. Keep vulnerability data fresh and re-evaluate policy when the scanner, database, exceptions or image changes.
- **Slow failures** — move cheap deterministic failures earlier. Preserve mandatory validation and fail closed on missing, cancelled or unexpected skipped jobs.

## Prove the result

- Run repository gates and check a deliberately failing fixture. Verify that every original obligation still has an enforcing check.
- Benchmark serially on the same revision. Measure cold and warm runs separately and verify hits in logs. Change an input to prove invalidation. Do not count duplicate no-ops as fast successes.
- Link baseline and new runs. Give elapsed time, runner consumption, coverage, trade-offs and the new limiting stage. Label estimates and unverified cases. Claim sustained improvement only from representative runs of the requested trigger under normal load.
