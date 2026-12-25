# Status page design record

The Status page (`#status`, [`status.js`](../../public/views/status.js), [`GET /api/status`](../contracts/api.md#status)) answers one question for everyone signed in. Where agents work from tickets it is: do agents pick them up, and if not, why? Everywhere else, and for a person who comes from a failed session, it is: can a new session start right now, and if not, where does it stop? This record keeps the evidence, the decisions and what was exercised, so a later change can tell a design choice from an accident. [The browser UI guide](../browser-ui.md#status) describes the page as built.

## Why it exists

On 2026-10-05 a session failed after three minutes with "The operation exceeded its configured time limit" and the advice to reconcile spend. Its workspace Pod had never been scheduled: every worker node was full. Nothing in Unfold said so; finding the cause took `kubectl`. The page, the `capacity` failure category and the `workspace.waiting` event came out of that incident.

## Job stories

| Job story | Source |
| --- | --- |
| When my session fails to start, I want to know whether it is me or the platform and when to retry, so I do not waste attempts | The 2026-10-05 failed session and the owner's question "what should the customer see?" |
| When I am about to start work, I want to see at a glance whether starting will work | The owner's request for a status page; the hosted agency direction in [who Unfold is for](../../../../docs/concepts/who-unfold-is-for.md) |
| As an administrator, when something is broken, I want to tell everyone what is happening and when it will be fixed, so people stop retrying | The owner chose incident notes |
| As an administrator, when starts fail, I want the raw cause without a terminal | The 2026-10-05 diagnosis needed `kubectl` |
| As an administrator, when tickets are not picked up, I want to see that and why, although nobody starts a session | A test installation of 2026-12-24: the forge refused Ploeg's account, and later no worker could start for want of a Secret, while the page said "Probably." and "No failures" |
| As a product owner, when a ticket seems to wait, I want to know whether agents work at all, so I know whether to wait or to ask somebody | A simulated product owner on 2026-12-25: the page said "Probably." in large type about sessions nobody used, and "Yes" about tickets in a subtitle |
| When failures happened while I was away, I want to see which causes recur | The owner chose recent failures |

The ranking is a proxy from those sources, not measured use: the first two are frequent and cheap to get wrong once; posting a note is rare, and a wrong severity turns the answer red for everyone.

## Evidence ledger

| Claim on the page | Evidence | Wording allowed |
| --- | --- | --- |
| The four steps and their order | `Engine.execute`: Ploeg authority, then the budget credential, then `runtime.prepare`, then each Role | "Ploeg authorizes the work", "The gateway issues the budget", "A machine starts the workspace", "The team works" |
| A step is working | A live probe within the last 15 seconds (gateway liveness, a fresh Ploeg `teams` call) or a workspace started within 24 hours | "Working · checked HH:MM:SS"; never green without a check |
| Step 3 stopped for capacity | The workspace Pod's `PodScheduled` condition is `Unschedulable` | "Every machine is busy" |
| How long a new session would wait | `kubernetes.provisionTimeoutMs` or `docker.provisionTimeoutMs`, default 180 s | "waits up to N minutes for a machine, then stops" |
| The wait is not charged | No model call happens while a workspace is prepared | "The wait is not charged"; not "nothing was charged", because the brief check and credential come earlier |
| The team step | It has no check of its own | "Ready" or "Not reached", never "Working" |
| No recent workspace start | No `workspace.ready` in 24 hours | "Probably." and "step 3 is not proven yet"; the team step reads "Not proven" |
| Agents do not pick up a Team's tickets | Two or more of the Team's newest Runs in a row ended on `infra_node`, `infra_llm` or `lease_lost`, and no Run since then worked or has lasted longer than the ones that failed, or a Work Item waits more than ten minutes for a worker while no Run of the Team runs or ended in that time | "Stopped" or "Unreliable" with the cause Ploeg recorded, down to what the model provider did when the Run says so, such as a refused key or used-up credit; for a missing worker only what usually keeps one from starting, because Unfold does not read the cluster |
| A Team's tickets wait for its budget | Ploeg refused the Team's next Run over its spend cap in this period and the cap still leaves too little | "Waiting for budget" with what is left and when it resets; not a fault, so the navigation dot stays off |
| Agents pick up a Team's tickets | A Run that runs now, or one of the last 24 hours that did not end on infrastructure | "Working" with the time it started |
| Agents do not pick up tickets right now, whatever the last Runs show | The gateway check is down, or an administrator's outage note is open | "Not right now." with the gateway's own summary or the pointer to the note |
| The demo | Every check reads not in use | "This is a demo." |
| Whose problem it is | A stopped step is a workbench service or capacity | "This is a problem on the workbench; there is nothing to change in your session" |
| A failed refresh | The last report is kept | "Unknown." with the time of the failed check and what the last check said; the line is greyed |

## Task model

| Task | Frequency | Cost of error | Design consequence |
| --- | --- | --- | --- |
| Glance before starting | Often | Low | Answer first, above the fold at 320 px, no interaction needed |
| Arrive from a failed session | Occasionally | Medium: retrying blindly wastes time | **Open Status** on the failure; the stopped step, the wait limit and when to retry in plain words |
| Read the raw cause (administrator) | Occasionally | Low | Behind a disclosure on the step, kept open across refreshes |
| Post or resolve a note (administrator) | Rarely | High: Outage turns the answer red for everyone | Severity options describe their effect; the form sits at the bottom |

## Direction

Question: what carries the page's identity in a tool used daily, where controls must stay familiar?

| Direction | What it was | Outcome |
| --- | --- | --- |
| Faithful | A large "No. Every machine is busy." over three unordered status tiles | Clear answer; the tiles had no order, so "where it stops" needed reading |
| Amplified | The start line: the four steps as one numbered line, the stopped step marked in the brand's beacon red, later steps "Not reached" | Chosen |
| Strange | A railway departure board with "On time", "Delayed", "Not running" | Rejected: the labels promise delays and outcomes the system does not have |

Criteria: answers the first two job stories in five seconds, claims nothing the checks do not prove, survives 320 px and no motion. An independent reader given only the stills ranked them Amplified, Faithful, Strange and asked for the Faithful direction's plain answer on top; the built page combines both. The beacon red is reserved for the stopped step; the verdict is set in ink so size alone makes it the first thing seen.

## States exercised

Rendered with fixtures at the API boundary on 2026-10-05 against the local demo build, Chromium through Playwright:

| State | Width | Role | Theme |
| --- | --- | --- | --- |
| Stopped at step 3, open Degraded note | 1400 | administrator | light, dark |
| Same | 390 | viewer | light |
| Everything working, one resolved note | 1400 | operator | light |
| No recent start, Ploeg not used, Degraded note | 900 | operator | light |
| Demo, real server data | 1400 | administrator | light |
| Refresh failed after a good report | 1400 | administrator | light |
| 12 waiting, 1284 failures in 8 causes, long Dutch compound titles | 390 | administrator | light |
| First load, 4 s server delay | 1400 | administrator | light |
| Stopped at step 3 | 320 | administrator | light |

No horizontal overflow at any of them after fixing one: a long unbroken title overflowed rows at 390 px. Root font size at 200 % overflows in the shell's top bar on every page, not in this page.

## Motion contract

| Effect | Purpose | Trigger | End state | Reduced motion |
| --- | --- | --- | --- | --- |
| One ring around a step's knot | Shows which step changed since the last check | A refresh where that step's state differs | Static knot; the text "changed just now" stays | No animation; the text carries it |

Nothing loops. A change of the verdict is announced once through the polite live region. A refresh keeps keyboard focus on the same control and keeps open disclosures open.

## Independent review

Three fresh reviewers, given only the rendered screenshots and the job stories, ran Nielsen's heuristics, a cognitive walkthrough from a failed session, and a hierarchy-and-honesty pass. Each finding was checked against the build before acting:

| Finding | Outcome |
| --- | --- |
| The administrator's note sat below the line, under the fold on a phone, apart from the retry advice | Fixed: open notes sit under the verdict; the next step says when no note exists yet |
| "Last known: Yes." still read as yes | Fixed: "Unknown." with the last result in words |
| "Yes" when step 3 was unproven, and the team step "Ready" after it | Fixed: "Probably."; the team step reads "Not proven" |
| The page did not say whose problem it is | Fixed: one sentence on a stopped step |
| Per-session scheduler messages repeated step 3's; long titles took four lines | Fixed: a duplicate message is left out; titles wrap to two lines |
| Loading showed no text | Fixed: "Checking…" in the verdict's place |
| Raw category codes with one shared sentence | Not a defect: the worst-case fixture supplied that text; the report uses each category's own message |
| Demo badge beside live-looking checks | Not a defect: fixtures were injected into the demo server; the real demo reads "Not used here" |
| Red links compete with the stopped step | Kept: red links are the application-wide link style |
| Possible contrast failures | Measured: 35 to 61 text elements per state, light and dark; lowest 4.71:1, every one meets WCAG AA |
| No retry button for the person's failed session | Fixed 2026-10-10 as a link back, not a retry: **Open Status** carries the session, and Status says when it can be tried again and links to it. Retrying spends budget, so it stays on the session page |

## Follow-ups, 2026-10-10

| Change | Why |
| --- | --- |
| A dot on Status in the navigation, red while new work cannot start, amber while it starts unreliably, with a description for screen readers | People should not have to open Status to learn that work will not start; it reads `overall`, so an administrator's outage note shows too |
| The page refreshes through the shared Live scheduler | It ignored the Live switch: pausing live updates did not pause it |
| Other people's failures count only for workbench causes | Causes such as a runaway agent describe one person's work. Sessions carry no Team yet, so a per-Team view waits for tenancy; until then the split is by cause |
| A workspace can reserve less than its limits (`kubernetes.cpuRequest`, `kubernetes.memoryRequest`; chart `workspaceCpuRequest`, `workspaceMemoryRequest`) | The incident's pods asked for a guaranteed 1 CPU and 2 GiB. Ploeg's agent workers, the closest measured workload, peaked at 0.64 GiB and about 1 core over 30 days |
| The top bar's right-hand group may shrink and the account name truncates | It was `flex: none` and could push past the edge |

## Tickets first, 2026-12-25

The page was made for people who start sessions. On an installation where agents take tickets from a tracker, most readers never start one, and the page answered them with a doubt about something they do not use. The question now follows the reader:

| Reader | The page opens with | The other question |
| --- | --- | --- |
| Anyone, where Ploeg reports Teams that are not paused | "Do agents pick up tickets?" | A closed section with the verdict in its title, open while a step stops sessions, something waits or something failed |
| A person who came from a failed session (`?from=`) | "Can a new session start?" | A section below |
| Anyone, without Ploeg or in the demo | "Can a new session start?" | Left out |

The answer about tickets reads the Teams' last Runs, which say nothing about the last minute. So a gateway that does not answer now and an outage note come before it. Rendered on 2026-12-25 on a local installation with one Team, at 1280 and 390 px.

## Where your data goes

The section answers a second question for a person deciding whether to trust the workbench with client code: where did the model requests go, and where does the work run? It sits below the lists because it describes the last 7 days, not whether a session can start now, so it never changes the verdict or the navigation dot.

| Claim on the page | Evidence | Wording allowed |
| --- | --- | --- |
| A provider or region answered | A stored gateway ledger row with `provider` or `geo` | Counts per window; a row without one is "not reported" |
| A request was outside the policy | The engine's `violation` on the row, or the row checked against `gatewayPolicy` now | "answered by provider …, region …" |
| A model answered under Ploeg execution | The model names Ploeg settled each finished Run with, from the gateway's spend log | Runs per model name, as the gateway recorded it; a Run without one "names no model". Never a provider or region: the gateway decides those, and the summary says so |
| Another model answered than the one set | Ploeg's `modelMismatch` on the Run | "… answered, not …", with the Work Item |
| Where a part runs | The configured Ploeg URL, workspace backend, namespace and RuntimeClass | The region reads "Unknown" while nothing names one |
| The demo | No model calls | "Demo", and no requests are listed |

## Validation status

Exercised: unit and API tests for the report and the answer logic, the state renders above, keyboard refresh with focus and open disclosures kept, the motion contract in both motion preferences, the live announcement, measured text contrast, the product-ux and expressive-design source scans (no findings), and three independent heuristic passes on screenshots. Not exercised: real users, a screen reader, Firefox or Safari, forced colours, and the page against a live installation.
