# Three simulated users of Ploeg and Unfold

Date: 24 and 25 December 2026. This is a record: it says how three AI agents used Ploeg and Unfold as a product owner, a developer and an administrator, what they wrote down, and what our product told them when their work stopped.

## Setup

The three were Claude agents, each in its own cloud container, from 24 December 14:59 to 25 December 10:05 UTC. They worked in rounds of one situation each, such as 150 tasks assigned at once, a colleague who leaves, or a model provider without credit.

| Role | Real | Stand-in |
| --- | --- | --- |
| Product owner | ploegd, workers and Unfold | ClickUp, GitLab and the model gateway |
| Developer | ploegd, workers, Unfold, GitLab CE 19.7 with a CI runner, Vikunja, a mailbox | The model |
| Administrator | A Kubernetes cluster with the published charts, GitLab CE, LiteLLM, Keycloak, an S3 bucket, Prometheus | ClickUp with its real rate limit, a model provider that refuses or hangs on command |

A script played the coding agent in most rounds. A few rounds of the product owner used a real model, Qwen3.5 9B. The people, shops and customers were made up.

## What they wrote down

Each finding has the date and role, what the agent did, what it expected, what happened, how to do it again, and what became of it. A few came from reading the code after another finding.

| Severity | Findings |
| --- | --- |
| Stops the work | 50 |
| Wrong result | 132 |
| Confusing | 158 |
| Cosmetic | 28 |
| Together | 368 |

The product owner wrote 150 of them, the administrator 118 and the developer 100. When the rounds stopped, 33 were open. The findings name 194 pull requests that were merged between 24 December 15:44 and 25 December 10:05 UTC. The three agents made 192 of those.

Unfold's test suite ran in the merge queue before and after:

| Run | Tests | Failed | Skipped |
| --- | --- | --- | --- |
| [24 December 14:54 UTC](https://github.com/unfold-hq/unfold/actions/runs/51608541427) | 3,291 | 0 | 2 |
| [25 December 10:05 UTC](https://github.com/unfold-hq/unfold/actions/runs/51767258996) | 4,407 | 0 | 2 |

Other work landed in the same hours, so not every new test comes from these findings.

## The fifty that stopped the work

On 30 December one agent read these fifty again and noted what the product had said at that moment. "Quiet" means that it said nothing to the person, or that a screen or a check said that all was well. Where the finding does not record what was said, it counts as not quiet. That makes 25 of 50.

| Nr | Role | What happened | What the product said | Quiet | Repair |
| --- | --- | --- | --- | --- | --- |
| 1 | Developer | A correction on a merge request that was a week old, 60 commits behind `main` | `git merge-base: exit status 1`, and the task came back | no | [ploeg#631](https://github.com/ploeg-hq/ploeg/pull/631) |
| 2 | Administrator | Another model for a team while tasks waited: they never started | "Nothing is needed now" | yes | [ploeg#633](https://github.com/ploeg-hq/ploeg/pull/633) |
| 3 | Administrator | Looked for the backup of Unfold: there was none | "Everything this workbench needs is in place" | yes | [unfold#600](https://github.com/unfold-hq/unfold/pull/600) |
| 4 | Administrator | 150 tasks assigned at once: 733 deliveries refused in 15 seconds, enough for ClickUp to switch the webhook off | Not recorded | no | [ploeg#623](https://github.com/ploeg-hq/ploeg/pull/623) |
| 5 | Administrator | Installed with rights on its own namespaces only | The check and the installation stopped with errors | no | [unfold#612](https://github.com/unfold-hq/unfold/pull/612) |
| 6 | Administrator | A list with eight dropdown fields could not be read | Nothing on a screen; "unexpected end of JSON input" in a log | yes | [ploeg#623](https://github.com/ploeg-hq/ploeg/pull/623) |
| 7 | Administrator | A task with a log of 474 KB in it: Claude Code did not start | "Argument list too long" | no | [ploeg#626](https://github.com/ploeg-hq/ploeg/pull/626) |
| 8 | Product owner | One slash too many in the address stopped the whole application, signed in or not | The process ended | no | [unfold#561](https://github.com/unfold-hq/unfold/pull/561) |
| 9 | Developer | A diff longer than one screen opened a pager in the agent's terminal and swallowed its next command | "reviewer finished without leaving a review" | no | [ploeg#562](https://github.com/ploeg-hq/ploeg/pull/562) |
| 10 | Administrator | A ticket assigned while Ploeg was restarting never arrived | Nothing | yes | [ploeg#536](https://github.com/ploeg-hq/ploeg/pull/536) |
| 11 | Administrator | Stopped Ploeg, the database and the access to GitLab with no screen open | Nothing | yes | [ploeg#595](https://github.com/ploeg-hq/ploeg/pull/595), [unfold#514](https://github.com/unfold-hq/unfold/pull/514) |
| 12 | Administrator | A network rule kept the database or GitLab closed | The check before the installation passed | yes | [unfold#493](https://github.com/unfold-hq/unfold/pull/493) |
| 13 | Administrator | A second team, with one of its six settings forgotten | Environment said that all was in order | yes | [unfold#499](https://github.com/unfold-hq/unfold/pull/499) |
| 14 | Administrator | GitLab refused the key for more than six hours: every waiting task was given up | The task stopped after ten tries | no | [ploeg#606](https://github.com/ploeg-hq/ploeg/pull/606) |
| 15 | Administrator | A task assigned while GitLab refused the key was dropped, or went to a team without workers | Nothing | yes | [ploeg#606](https://github.com/ploeg-hq/ploeg/pull/606) |
| 16 | Product owner | 25 tickets assigned at once: 18 did not arrive | Nothing | yes | [ploeg#556](https://github.com/ploeg-hq/ploeg/pull/556) |
| 17 | Administrator | Interrupted sessions held their budget for ever, until the team could start nothing | Not recorded | no | [ploeg#585](https://github.com/ploeg-hq/ploeg/pull/585) |
| 18 | Administrator | An outage of a few minutes parked every ticket that started in it | "needs human", with an HTTP status as the reason | no | [ploeg#527](https://github.com/ploeg-hq/ploeg/pull/527), [ploeg#546](https://github.com/ploeg-hq/ploeg/pull/546), [ploeg#577](https://github.com/ploeg-hq/ploeg/pull/577) |
| 19 | Administrator | Two installations on one gateway revoked each other's keys | The Run failed; no word on who did it | no | [ploeg#542](https://github.com/ploeg-hq/ploeg/pull/542) |
| 20 | Administrator | An upgrade with a setting missing took Unfold down | The check before the upgrade said that all was in order | yes | [unfold#393](https://github.com/unfold-hq/unfold/pull/393) |
| 21 | Administrator | GitLab allowed keys of at most 14 days: 38 new keys in 30 seconds, then all work stopped | Not recorded | no | [ploeg#609](https://github.com/ploeg-hq/ploeg/pull/609) |
| 22 | Administrator | A team's plan in one of the two places it belongs: its tickets waited for ever | Nothing | yes | [unfold#379](https://github.com/unfold-hq/unfold/pull/379), [ploeg#531](https://github.com/ploeg-hq/ploeg/pull/531) |
| 23 | Administrator | A paused session could never be resumed on Kubernetes | "The workspace could not be prepared" | no | [unfold#407](https://github.com/unfold-hq/unfold/pull/407) |
| 24 | Administrator | Moved the database: new tickets waited for ever | Nothing, not even in a log | yes | [unfold#437](https://github.com/unfold-hq/unfold/pull/437), [ploeg#568](https://github.com/ploeg-hq/ploeg/pull/568) |
| 25 | Administrator | Unfold and Ploeg restarted together: every session with an agent at work failed | The session failed | no | [unfold#466](https://github.com/unfold-hq/unfold/pull/466) |
| 26 | Administrator | Workers through KEDA and a team without a plan: tickets never started | KEDA reported that all was ready | yes | [ploeg#560](https://github.com/ploeg-hq/ploeg/pull/560) |
| 27 | Administrator | A forge with a certificate of a private authority could not be used | `x509: certificate signed by unknown authority` | no | [ploeg#584](https://github.com/ploeg-hq/ploeg/pull/584) |
| 28 | Administrator | Workers in a namespace of their own, without the Secrets they need | The upgrade succeeded and all was green | yes | [ploeg#550](https://github.com/ploeg-hq/ploeg/pull/550), [unfold#406](https://github.com/unfold-hq/unfold/pull/406) |
| 29 | Developer | Ploeg removed the agent's token, and GitLab broke off the CI of the merge request | "The user who created this job is blocked" | no | [ploeg#526](https://github.com/ploeg-hq/ploeg/pull/526) |
| 30 | Product owner | The push command in the agent's instructions failed on every second push | "Ploeg is stuck on this item" | no | [ploeg#524](https://github.com/ploeg-hq/ploeg/pull/524) |
| 31 | Product owner | A correction that was pushed counted as no pull request | "the writer pushed its branch but opened no pull request" | no | [ploeg#524](https://github.com/ploeg-hq/ploeg/pull/524) |
| 32 | Product owner | An answer written in ClickUp did not reach the agent | The agent asked the same question again | no | [ploeg#528](https://github.com/ploeg-hq/ploeg/pull/528) |
| 33 | Product owner | "Request changes" on GitLab did nothing | Nothing | yes | [ploeg#532](https://github.com/ploeg-hq/ploeg/pull/532) |
| 34 | Administrator | Replaced the webhook secret: every ticket was refused | The check of the connection reported nothing | yes | [ploeg#536](https://github.com/ploeg-hq/ploeg/pull/536), [ploeg#578](https://github.com/ploeg-hq/ploeg/pull/578), [unfold#458](https://github.com/unfold-hq/unfold/pull/458) |
| 35 | Product owner | Comments on a ClickUp ticket reached no agent | Nothing | yes | [ploeg#535](https://github.com/ploeg-hq/ploeg/pull/535) |
| 36 | Product owner | Stopped halfway when ClickUp did not wait for the answer | Nothing | yes | [ploeg#535](https://github.com/ploeg-hq/ploeg/pull/535) |
| 37 | Product owner | A ticket handed over in Unfold came straight back | `forge "forgejo" is not configured` | no | [ploeg#544](https://github.com/ploeg-hq/ploeg/pull/544) |
| 38 | Developer | A person's own commit on the agent's branch stopped the ticket | A message about a file nobody had touched | no | [ploeg#547](https://github.com/ploeg-hq/ploeg/pull/547) |
| 39 | Developer | A second "Request changes" on GitLab did nothing | Nothing | yes | [ploeg#554](https://github.com/ploeg-hq/ploeg/pull/554) |
| 40 | Developer | "Request changes" by a second reviewer on GitLab did nothing | Nothing | yes | [ploeg#559](https://github.com/ploeg-hq/ploeg/pull/559) |
| 41 | Administrator | The storage key was lost, and Unfold could not start again | It refused to start | no | [unfold#424](https://github.com/unfold-hq/unfold/pull/424) |
| 42 | Administrator | Without single sign-on nobody's access could be taken away | There was no button or command | no | [unfold#416](https://github.com/unfold-hq/unfold/pull/416) |
| 43 | Product owner | Repositories connected on the screen were missing where work starts | "Ploeg lists no repository yet" | no | [unfold#446](https://github.com/unfold-hq/unfold/pull/446) |
| 44 | Developer | CI on an agent's merge request may not read a second private project | "Insufficient permissions" | no | [ploeg#579](https://github.com/ploeg-hq/ploeg/pull/579) |
| 45 | Developer | On Vikunja a ticket that waits for another one never started | "Ploeg marked the item done", while the task stayed open | yes | [ploeg#583](https://github.com/ploeg-hq/ploeg/pull/583) |
| 46 | Developer | Approved work in a second GitLab group stayed "active" | Nothing | yes | [ploeg#590](https://github.com/ploeg-hq/ploeg/pull/590) |
| 47 | Developer | "Let an agent write it" was always refused | `budget_above_limit` | no | [unfold#487](https://github.com/unfold-hq/unfold/pull/487) |
| 48 | Developer | Revoked the GitLab key while an agent worked | "Works", for up to an hour | yes | [ploeg#598](https://github.com/ploeg-hq/ploeg/pull/598), [ploeg#601](https://github.com/ploeg-hq/ploeg/pull/601) |
| 49 | Developer | Two requests for changes within a second: Ploeg cancelled its own correction | Nothing | yes | [ploeg#596](https://github.com/ploeg-hq/ploeg/pull/596) |
| 50 | Developer | A finished ticket assigned again was withdrawn two seconds after it was ready for review | Nothing; it left the list | yes | [ploeg#624](https://github.com/ploeg-hq/ploeg/pull/624) |

For numbers 27, 28 and 44 the repair is a guide or a message, and the limit itself stayed.

## What this does not show

- How well an agent programs. The coding agent was a script in most rounds.
- How a person experiences the product. No finding questions whether the product is needed.
- How ClickUp itself behaves under 150 assignments. The stand-in keeps ClickUp's documented limits.
- How often these faults happen in daily use. The rounds looked for trouble.
