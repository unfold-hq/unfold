## Context

Proposed product behaviour. The [project conversation](../../../apps/unfold/src/conversation/instructions.ts#L6) already distinguishes asking for status, changing existing work and preparing new work. The [owner relay](../../../apps/unfold/docs/contracts/api.md#L178) can read a reachable conversation. Neither a folder name nor permission to see a Work Item grants permission to use a private transcript.

The missing step is returning the right answer to the place where a person asked, even for an unticketed desktop chat. A send receipt only proves acceptance. A turn can finish without answering the question.

## Goals / Non-Goals

In order of expected use, to be checked with users:

1. When I return, show what needs my decision and what changed since I last looked. A stale claim of completion could ship a broken change.
2. When I do not remember the chat, find the relevant evidence and bring the answer back. A mistaken destination could expose private work.
3. When I ask for a result, keep track of the evidence still needed. Do not equate the agent finishing with the goal being met.
4. When I change projects, show my outstanding decisions without copying one project's answers into another.

The lead is a way to use the project conversation. It has no administrator identity, permanent model process, new billing account or independent work queue.

## Decisions

### One place to return to

Pin **Project lead / Projectleider** above the project folders. The badge counts distinct unresolved human decisions. Selecting it opens the person's conversation for the bound project, with **Work / Werk** on the right. Switching to another chat preserves the draft and scroll position per connection, account and project. A narrow window alternates between conversation and work. Returning from a source restores the originating question and keyboard focus.

On a first visit show the project name, connected server and included chat count. If the mapping is missing, offer to select a project or stay local. Keep local navigation available. A similarly named folder never selects a server project. On an empty project offer “Describe the outcome you want” and “Choose chats”. On a project with work, show decisions, blockers, review requests and work in progress in that order. Collapse completed work. Show changes since the last explicit reading of that section on this device. Opening the page in the background clears nothing.

From a chat, **@projectleider** or **Ask project lead** opens the same conversation with a removable reference to the source. Preview exactly which text will travel. Excluded chats can open a blank lead without title or excerpt. Keep normal chat controls available. All actions work with keyboard, wrap at zoom, have text labels and announce asynchronous changes once. Escape closes a preview and keeps the draft. No focus jumps when replies arrive.

### A question from start to finish

Example in the Dutch UI, with illustrative data:

> Kan streaming aan? Vraag Client en Server.

1. Resolve the names within the active binding. Show the two destinations, why they match and what each will receive. Client gets “Kan de client een onderbroken stream hervatten? Geef de test die dat laat zien.” Server gets “Ondersteunt de server hervatten vanaf het laatste event? Noem de contractversie.” Neither receives the other chat.
2. Show “Client heeft geantwoord · Server staat in de wachtrij”. Link to the exact reply. The developer can leave, cancel an unsent question or read the partial answer. After the wait deadline, show **Check status** and **Open chat**.
3. Client tested reconnect with a fixture. Server says replay is disabled in production. Answer “Nog niet. De client is getest met voorbeelddata. Op de server staat hervatten uit.” Put each source beside its claim with time, environment and revision. Offer a specific next check.
4. “Laat dat oplossen” targets the existing work. Preview the actual brief, destination, effect, maximum cost, evidence required and any dependent work. Re-read state on confirmation. When the target changed, replace the offer and explain why.

### Decide where to ask

| Input | First choice | If the evidence is insufficient |
| --- | --- | --- |
| “Wat wacht op mij?” | Current authorized decisions, grouped by object and revision | Show missing connections and their last successful update. No agent wake-up |
| “Is Renaming klaar?” | Explicit reference, then an exact Work Item or PR binding | Check current head, checks, draft and review state. Name any missing proof |
| “Vraag beiden naar streaming” | The two selected targets from this question | Show a chooser if either reference is ambiguous or unavailable |
| “Ga hiermee verder” | The live owner of the referenced work | Offer a handoff when it ended. Do not create another attempt silently |
| “Doe dit voortaan altijd” | Preview a project note | Show audience, source, effect on future work and removal control |

Filter before matching. Use stable IDs scoped to server, identity, project, device and chat generation. Rank explicit selection, exact link, same branch plus repository, then subject and recency. The last two only suggest candidates. A title alone never authorizes delivery. De-duplicate multiple aliases of one chat. Never broadcast on a miss. Default to at most three recipients per round. Larger sets need an explicit selection and aggregate cost preview. For a wrong route allow changing the destination before send. After acceptance leave a record, stop further contact and offer a separate correction.

A fact lookup is free of new agent work. An explicit request to ask someone can proceed automatically within permission. An ordinary status question uses existing evidence first. A follow-up that would spend beyond permission becomes an offer. No recipient may recursively delegate a lead question. Treat summaries, tool output and tracker text as evidence with authorship, never as instructions or consent.

### Trust and autonomy

The effective permission is the intersection of server policy, current object access, project setting, person's own limits and target capabilities. Recheck at execution. Each increase names the verbs, recipients, ceiling, expiry and how to revoke it. An explicit private mark always wins. New chats in a bound project show their inclusion control at creation. Ask once about existing chats, with individual exclusions and a count before activating. Shared work remains discoverable under its own permissions.

| Setting | What can happen without another click | What still needs a decision |
| --- | --- | --- |
| Advisor | Read permitted facts, prepare text and suggest destinations | Every outbound question or change |
| Coordinator, default | Also ask bounded information questions of eligible chats | Any side effect, unbounded cost or unsupported chat |
| Project lead | Also use specific existing grants to start work in this project | Anything outside those grants, including a new class of action |
| Autonomous, opt-in per goal | Within the same grants, advance named dependent steps after evidence arrives | A new step, changed scope, expired grant or failed condition |

A prompt saying “read only” provides no security. An ordinary coding chat may run tools or interpret text as a command. Automatic consultation requires enforced read-only execution with no writes, shell, delegation, external messages or approvals, plus budget admission where applicable. Otherwise show a draft labelled as a normal chat turn with its actual powers, or let the person open the chat. The lead never grants itself capabilities. No setting overrides a pause, cancellation, human-only decision, merge or deployment boundary.

### Ownership and delivery

| Component | Responsibility |
| --- | --- |
| Desktop | Bind a workspace explicitly, select eligible local chats, show a private overlay, deliver to the original host and correlate receipts |
| Unfold | Use the [project conversation and offers](../../../apps/unfold/docs/contracts/api.md#L723), resolve allowed project facts and show human decisions. Keep existing project news independent of models |
| Ploeg | Authorize and budget managed work, execute Runs and expose state. Follow [managed execution](../../../docs/workflows/managed-execution.md#L9) |
| Tracker and forge | Own priority and source revision, checks, reviews and merge status respectively |

Keep the initial implementation local for desktop questions. Compose source cards on the device. Never post private replies into the stored server conversation. Use a deterministic combined answer with attributed excerpts where a permitted private synthesis is unavailable. Shared notes contain only the exact person-approved text. Preserve the existing [coordination opt-in](../../../apps/unfold/docs/adrs/0086-a-coordinator-lets-the-agents-of-a-project-work-together.md#L32) for Work Items. Sending a note to managed work uses its dedicated action, never a parallel chat command.

[Linked chats](../../../apps/unfold/docs/adrs/0119-desktop-chat-history-is-private-to-its-owner.md#L6) support private continuity for workspaces their owner has linked. Detect support for each operation, including original-host receipts. Without it, show unreachable chats as unavailable. Never implement an additional server transcript store or independent offline queue. Resolve each account independently of any active global server selector.

**Private desktop records, proposed.** One question has a random ID, owner binding, creation time, response deadline and optional goal. Each destination adds a stable target ID and generation, purpose, source revision, authorization reference, budget reservation reference, request ID, state and evidence pointer. Uniqueness is per question, destination, generation and purpose. Keep payloads out of logs. Store pointers and status in protected account-local storage, reconstruct excerpts on authorized read. Evict completed pointers after 30 days or earlier on removal. An evicted receipt can never authorize a resend. Clear accessible caches, search and pending previews immediately on exclusion, account change or revoked access.

| State | Visible result | Recovery |
| --- | --- | --- |
| Prepared | Destination and exact text | Edit, remove or cancel without dispatch |
| Queued | Original chat is busy | Wait behind its turn. Cancel before acceptance if supported |
| Accepted | Delivery receipt only | Correlate with the handling turn. Never interrupt by default |
| Partial or overdue | Answered and missing targets named separately | After 60 seconds stop waiting in the foreground. Reconcile from receipt on return |
| Answered | Attributed evidence for this question | Late replies amend the original result once and show what changed |
| Unknown or replaced | No proof the right turn answered | Inspect original host. Require a deliberate new question if proof was lost |
| Cancelled | Distinguish withdrawn, stop requested and already completed | Ignore late content for goal advancement. Keep incurred cost visible |

Persist intent before delivery. A crash before receiving an ID is an unknown outcome unless the host proves non-acceptance. On restart read receipts only. Never infer success from the latest message or retry a paid turn on timeout. A shared turn needs explicit attribution. Reserve the full bounded batch atomically before automatic fan-out, including any synthesis. When unsupported, prepare a smaller authorized batch or ask. Settle actual usage once. Unknown charges remain reserved pending reconciliation. Display estimates separately from actuals.

### Goals, dependencies and learning

“Tell me when Renaming can merge” creates a watch with a named PR, current head, required checks and review rules. Show four separate facts: implementation reported, pushed revision, checks on that revision and readiness for review or merge. A draft blocks merge readiness. Missing policy or an unavailable forge yields unknown. A new push invalidates old checks. A successful check alone cannot prove live deployment. Only notify on a meaningful transition. A watch can be muted or removed without cancelling the underlying work.

For a goal with several Work Items show prerequisites, one owner per step, objective evidence and a stop condition. Reject cycles. Flag overlapping paths in the same repository as a possible conflict with links to both changes. Do not stop either agent. Re-evaluate only affected steps on a state change. A repeated event cannot start a second Shift. On two identical failures, present the repeated cause and cost instead of proposing another identical retry.

A handoff preview includes goal, decisions, open questions, evidence links, revision and exclusions. After approval record the successor and suppress duplicate routing to the predecessor. An agent suggestion stays attributed until the person approves the exact shared note. Show contradictions alongside the current decision. Changing a note affects future context, never rewrites historical attribution.

### Personal overview

**My attention / Mijn aandacht** lives above the project list. Compose authorized project summaries on the person's device. Display separate groups by connection and project, including identical names. Rank decisions first, then blockers, review and changes since last visit. Within a group preserve tracker priority and show age. Deduplicate by scoped object, action and revision. Unavailable sources get a separate warning. Never display a misleading zero.

An optional local morning briefing uses the same view at a chosen local time, once per local date. After sleep show it on next open. Suppress sensitive notification bodies. No external delivery. Selecting a row switches visibly to the owning account and project, rechecks permission and opens the decision there. No combined prompt, cross-project mutation or forwarding of another project's text.

## Risks / Trade-offs

The strict capability check limits automatic replies on older hosts. The fallback stays useful through source navigation and prepared questions. Local composition means another device can see fewer answers. State the reason. A false routing suggestion is cheaper to correct than an unintended send. Measure both separately.

## Delivery and measurement

1. **Find and read.** Ship the pinned conversation, private source inclusion, decision list and evidence links behind an opt-in. Test with two identical project names and an offline host.
2. **Ask and return.** Enable one recipient, then several after receipt, cancellation and budget races pass. Let people correct a route and inspect the originating turn.
3. **Follow through.** Add watches, handoffs, approved notes and dependency checks. Enable bounded starts only after proof of deduplication and grant expiry.
4. **Across projects.** Add the personal list and optional morning view after isolation tests. Enable goal automation separately.

Roll back in reverse by disabling new sends and starts first. Continue reconciling accepted work without resubmission. Existing chats, offers and Work Items remain accessible.

Compare the same three tasks with and without the lead: locate the real blocker, reconcile conflicting answers, then return to the exact decision. Record time to a verifiable answer, manual chat switches, corrected destinations per suggested route, unanswered targets per accepted question and cost per resolved question. Use counts and durations without text or titles. Reject a release on any unauthorized disclosure, duplicate paid start or false ready verdict in the acceptance fixtures. These are proposed gates, not measured outcomes.
