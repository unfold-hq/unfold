---
type: how-to
audience: [owner, operator]
owner: unfold
last_verified: 2026-12-25
verified_by: "On 2026-12-25 the notices that do not arrive with src/notify/arrival.ts and public/core/silent-notices.js: test/silent-notices.test.ts passed, and in a lab with a real ntfy 2.39.0 server that was stopped a person's Now, their Notifications page and an administrator's Now and Status said so within a minute; after it started again and a test notice arrived, the notice that waited followed in the same second and every message was gone. On 2026-12-25 the notices about reports written with the implementation (src/notify/report-notices.ts, src/notify/service.ts, src/reports.ts, public/views/report.js); test/notify-reports.test.ts passed, and a real ntfy 2.39.0 server received the notice to the administrator and the one to the reporter from a running Unfold, whose link opened that report. A Web Push notice about a report was not received on a real phone. The same day the notices about the platform and Web Push without configuration were written with src/notify/platform.ts: test/notify-platform.test.ts passed, and on a kind cluster with a real GitLab and a real ntfy 2.17 server a test notice and the notices about the platform arrived. No notice went through a real browser push service, because that lab has no route to one. The same day the re-check of a held notice, the summary after quiet hours, the two levels of urgency and the Team in a notice written with the implementation: src/notify/ (service.ts, triggers.ts, channels.ts, store.ts, teams.ts) and public/views/notifications.js; test/notifications.test.ts, test/notify-*.test.ts passed, and a real ntfy server received a working day's notices. On 2026-11-20 the default, the phone offer and the links rewritten with the implementation on branch feat/phone-notifications-open-the-decision: src/flag-registry.json, src/notify/triggers.ts, src/notify/channels.ts, public/sw.js, public/core/push-offer.js and public/views/now.js; test/api-notifications.test.ts, test/notifications.test.ts, test/push-offer.test.mjs and test/service-worker.test.mjs passed. The offer was not opened on a real phone and no notice went through a real push service. Before that, written with the implementation: src/notify/ (settings.ts, channels.ts, web-push.ts, slack.ts, teams.ts, service.ts, store.ts, triggers.ts, preferences.ts, handed-off.ts), public/sw.js and public/views/notifications.js. test/notify-web-push.test.ts reproduced the RFC 8291 section 5 message and verified the RFC 8292 section 2.4 token; test/notify-handed-off.test.ts covers notices about handed-off work and their dedupe; test/notifications.test.ts published to a local HTTP server standing in for ntfy; test/notify-slack-teams.test.ts drove local HTTP servers standing in for the Slack Web API and a Teams workflow. Slack and Teams request shapes were checked against docs.slack.dev and learn.microsoft.com on 2026-10-30. Not checked: a real ntfy server, delivery through a real browser push service, a real Slack workspace and a real Teams workflow."
---

# Get notified (ntfy, Web Push, Slack and Microsoft Teams)

Unfold can tell people when something waits for them, while Unfold is closed. It sends from the server over two open channels you can host yourself, [ntfy](https://docs.ntfy.sh/) and Web Push ([RFC 8030](https://www.rfc-editor.org/rfc/rfc8030), encrypted with [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291) and signed with [VAPID, RFC 8292](https://www.rfc-editor.org/rfc/rfc8292)), and over the two chat tools agencies and their clients already use: [Slack](#slack) and [Microsoft Teams](#microsoft-teams). This builds the notifier of [system ADR-0026](../../../../docs/adr/adr-0026-unfold-is-an-installable-web-app-that-notifies-from-the-server.md), which is still proposed.

The `notifications.push` [feature flag](feature-flags.md) is on for everyone by default, so every person can choose how to be told, but nobody gets anything until they choose a channel under **Settings › Notifications** or accept the offer on Now ([below](#the-offer-on-now)). An administrator can still turn the flag off for some or all people. With a channel chosen, notices about work they handed off and about what they reported are on until they turn them off; every other moment is off until they choose it. Slack and Teams each have one more flag, `notifications.slack` and `notifications.teams`, also off for everyone.

The page shows the four moments that ask something of a person already ticked for whoever chose nothing yet: a Work Item needs you, a question or tool permission waits for you, a running agent goes off course, and a pull request is ready for review. An administrator also finds **Agents stop starting, a connection breaks, backups stop, or somebody changed the audit trail** ticked. Saving a channel turns them on; untick what you do not want.

## What tells a person

| Trigger | When | Who is told |
| --- | --- | --- |
| A Work Item needs you; **An agent has an answer for you** when it changed nothing and wrote why, such as on a task that asks a question | Ploeg records `work_item.needs_human` or `work_item.stale` | Everyone who can read the Team and reaches the Work Item's owner |
| The same choice, for whoever corrected a running agent: the words did not arrive | A [correction](live.md#correcting-a-running-agent) ended without a fresh agent going on with it | The person who typed it, once. The moment Ploeg parks the work in between calls nobody |
| A question or tool permission waits for you | `work_item.needs_human` after the Shift closed `question_for_person`, or with a question Ploeg asks before the first Run (its reason starts with `premise check:`); or a tool-permission request waits in a person's own agent session | Readers of the Work Item; the session's owner only |
| A running agent goes off course | Unfold's own look at a running Run finds something a person should correct ([off-course alerts](live.md#off-course-alerts)): one notice per Run, and one more when it crosses a tripwire | Readers of the Work Item |
| A pull request is ready for review, opening with [where to look first](../browser-ui.md#look-here-first) when something stands out | `work_item.awaiting_review` | Readers of the Work Item |
| A Client Sign-off was recorded | A current Client Sign-off is stored | Readers of the Work Item |
| A budget threshold was crossed | After a Run's outcome, the latest Shift's spent and held money reaches 80 % or 100 % of its budget (`notifications.budgetThresholds`) | Readers of the Work Item, once per Shift and share |
| Work that waits longer than a day, once every working day ([below](#work-that-keeps-waiting)) | From nine in the morning, Monday to Friday, in the time zone of the person's quiet hours, or the server's without them | Whoever chose it, about the Teams and Clients they read |
| The past week in short, on Monday morning ([below](#the-week-in-short)) | From eight on Monday morning in the time zone of the person's quiet hours, or the server's without them | Whoever chose it, about the Teams and Clients they read |
| Agents stop starting, a connection breaks, backups stop, or somebody changed the audit trail | [The platform needs an administrator](#when-the-platform-needs-an-administrator) for three minutes, and again when it works | Administrators only, each for the Teams they see |
| Somebody is stuck and reported it, or a report waits longer than a day | In [Report a problem](../../../../docs/design/rfc-0002-report-a-problem.md) without a tracker, a report whose person chose *Blocks me* starts waiting, or a report waits longer than a day | Administrators only, who alone can choose it, never about their own report. The first kind at once; the second in one notice that names all of them, at most once a day |
| Work I handed off (**Notify me about work I started or handed off**, on unless turned off) | A Work Item the person handed off starts needing a person (`work_item.needs_human` or `work_item.stale`) or reaches `work_item.awaiting_review` | The people whose latest hand-off of it, through any channel, still stands and who read it; once per transition |
| What I reported (**Notify me about what I reported**, on unless turned off) | The person's own report gets an answer or a question, the work on it is over and they can check whether it is there now, or somebody closes it | The person who made the report, while they have not seen it in Unfold |

"Readers" means people whose Teams include the Work Item's Team and, while `tenancy.enforce` is on, whose Tenant or Client membership reaches it (system ADR-0017).

Everyone in a Team who chose a moment gets every notice of that moment, so the notice names the Team. The person who handed the work off gets their own headline instead ([below](#work-a-person-handed-off)). Somebody who is in no Team gets no notice about work; their Notifications page says so.

A notice carries a fixed headline, the Work Item's number, its title with secrets masked, its Team, and a link into Unfold when `baseUrl` is set ([where a notice opens](#where-a-notice-opens)). For work a tracker holds it also names the task as its tracker shows it, such as `ClickUp #86c0abc12`, and carries the task's link: a second Slack button and Teams action (**Open in ClickUp**, named after the tracker), and an ntfy view action. A Web Push notice names the task in its body and opens the decision in Unfold. A notice about a report carries only the report's title and its link: not who wrote it, what they wrote or the answer. A notice never carries a price, a spend figure, a Ploeg reason, a note, a question's text or a tool's arguments. A budget notice names the share, not the amount.

## When the platform needs an administrator

The Status page and Settings › Connections show what stopped, but only to someone who looks. Once a minute Unfold reads both as each administrator who ticked **Agents stop starting, a connection breaks, backups stop, or somebody changed the audit trail** sees them, and tells them about:

| Problem | Read from | Opens |
| --- | --- | --- |
| The agents of a Team do not start: its Runs fail one after another, or its tickets wait and no worker starts | "Do agents pick up tickets?" on Status, when it says **Stopped** | Status, with what to check |
| The agents of a Team wait for budget: the Team reached its spend cap | The same row, when it says **Waiting for budget** | Status, with when it starts again |
| Unfold cannot work with Ploeg: it does not answer, refuses Unfold's credential or has another version | Step 1 of Status | Status |
| The model gateway does not answer | Step 2 of Status, when `litellm` is configured | Status |
| New sessions cannot start: every machine is busy, or the workspace image cannot be downloaded | Step 3 of Status | Status |
| GitHub, GitLab or ClickUp is no longer connected, or one of its accounts is not | The connection's state in Ploeg | The page that reconnects it |
| Notices through a channel do not arrive: none did since the last one that failed twice, and it is not one person's own address that was refused | [How notices fare](#when-notices-do-not-arrive). Told on the administrator's other channels | Status |
| Unfold has no recent backup: the newest is 6 hours later than planned, or an hour after the first start there is none | [The backups](storage.md#backups), when the installation has a bucket for them | Settings › Administration, which says why |
| Unfold came back from a backup, because its volume was empty or the settings asked for it | The restore at the start, for a day | Settings › Administration, which says from when it is |
| Somebody changed the audit trail: a record is not what Unfold wrote, or is gone. For a day after a restore it says that the restore cut the trail off | [The daily check of the audit trail](audit-siem.md#how-the-audit-is-kept-and-what-that-guarantees) | Settings › Administration, which checks it again |

* **Only what lasts.** A problem is told after it lasted three minutes, so an upgrade, a restart or one failed check tells nobody. A Team whose tickets wait counts as stopped after ten minutes, so that notice comes after about thirteen.
* **Once, and once when it is over.** The second notice ("The agents of delivery start again") goes only where the first one arrived, and on a device it replaces it. It is sent only when Unfold saw it work: a Team's agents started, Ploeg answered, the connection is active. A problem that ends without such proof, such as a Team that got no new ticket for a day, ends without a notice. So does one that ends before its notice left, for example during quiet hours, and a spend cap that resets.
* **One cause, one notice.** While Ploeg or the gateway is down no Team is reported, and Runs that failed before it came back do not count afterwards. Teams that stop together share one notice.
* **Quiet hours hold it.** What still stands when they end comes as its own notice with its own page, not inside [the summary of work](#how-delivery-behaves). An administrator who wants to be woken sets no quiet hours, or uses [Ploeg's alerts](../../../ploeg/docs/ops/alerts.md).
* **Someone has to be told.** Status tells an administrator when nobody is, and how many are otherwise.

Ploeg finds out that a forge or tracker connection lost its access when it uses it or at its hourly check, so that notice can come up to an hour late.

These notices need Unfold itself. When Unfold or its machine is down, nothing in it can tell you: point an uptime check outside the cluster at `/readyz` of its public address, which needs no sign-in, and turn on [Ploeg's alerts](../../../ploeg/docs/ops/alerts.md) if you run Prometheus.

## Work an AI client prepared

An AI client that cannot show a confirmation leaves work for its person to start ([Prepared starts](../contracts/api.md#prepared-starts)). The conversation gives them the link at once, so Unfold tells them only when that did not work out: one notice, ten minutes after the start was prepared, while it still waits. It goes to the person whose client asked, on the channels they chose, under **Notify me about work I started or handed off**. It names the app, the title and the project and opens `#start/<id>` with **Start work** ready to press. A start that was started or put away before the notice left is not sent.

## Work a person handed off

This follows hand-offs Unfold records, and work a person started in Unfold or let an AI client start for them, including the guide (`AGENTS.md`) they let an agent write for a repository. A task assigned to an agent in the tracker itself is not one of them, so its notices come from the moments a person ticked under **Tell me when**.

Unfold finds who handed a Work Item off in the Action Records ([system ADR-0037](../../../../docs/adr/adr-0037-people-act-on-work-through-either-mcp-server-and-every-action-names-its-person-channel-and-confirmation.md)): a tracker task handed to the Work Item's Team from a task connection of its tracker, or a Linked Session's Work Item handed to Ploeg, from the browser, an editor credential or `unfold-mcp`. A later take-back cancels a person's hand-off. A hand-off made in the tracker itself names no Unfold person, so nobody gets these notices for it.

* **One per transition.** Unfold keeps the last moment it notified about per Work Item: needs you or ready for review. The same moment again, such as `work_item.stale` after `work_item.needs_human`, notifies nobody. A finished Run (`run.finished`), an approval, a new hand-off or `work_item.done` clears it, so needing the person again after the agent ran is a new notice. Each notice is also keyed by its Ploeg event, so reading an event twice queues nothing new.
* **One cause, two notices at most an hour.** A spent shared model budget and a cluster that keeps stopping the agent stop every ticket of a Team. The first Work Item that stops on one is told in full, with the cause. The ones that stop on it within the next hour share one more notice, **More work stopped for the same reason**, which opens Now with all of them.
* **Instead of, not as well as.** The person who handed the Work Item off gets the hand-off notice ("Work you handed off needs you", "… asks you a question", "… has a pull request ready") in place of the general one for that event, also when they chose that trigger.
* **Their choice holds.** Turning **Notify me about work I started or handed off** off drops notices already waiting. Quiet hours, the channel flags and the reader rules apply as for every notice, and the notice carries the same fields: the Work Item's number, its title with secrets masked and cut to 120 characters, and its link.

* **When their project is ready.** Once the guide they asked for is merged (`work_item.done`), they hear "Agents can start in your project", its name and what is left to do: start taking tasks from the Lists that wait, or give the project its first work. It names the project and its Lists, links to the project, comes once, does not wake the screen, and is dropped when the project no longer waits. The merge itself often happens at the forge, by somebody else, so nobody would otherwise come back for the last step.

The person's own view of what they handed off is the **Handed off by you** card on Now, read from `GET /api/handoffs` ([Follow the work you handed off](../../../../docs/how-to/follow-handed-off-work.md)).

## Who hears that the work of a project waits

A notice goes to whoever ticked its moment, so work can wait while everybody thinks a colleague hears it. Most of all with tasks from a tracker: nobody started those in Unfold, so nobody hears about them as [work they handed off](#work-a-person-handed-off).

The page of a project therefore says it above its work, to whoever may edit the project, once there is work:

* **Unfold tells you and Sam when work here waits for a person**, or who else does, with the moments that reach nobody: an agent has a question, an agent stops, a pull request is ready for review.
* **Nobody is told when work here waits**, as a warning with **Set up notifications**.

Somebody counts when their account is on, they may see the work of that Team, they ticked the moment and at least one channel they chose works and [carries their notices](#when-notices-do-not-arrive). When Teams share a project, a moment counts as told only when somebody hears it for each of them. Viewers do not see this, because a viewer can be a client.

## When notices do not arrive

A server that is down, a token that was revoked or a phone that was replaced makes no sound: whoever counts on it believes nothing waits. Unfold therefore says it where people look.

| Who | Where | What it says |
| --- | --- | --- |
| Somebody none of whose channels works | On top of **Now** and **Status** | **Your notices do not arrive**: which channel, why, since when, how many notices wait, and whom to ask or what to do |
| Somebody of whom one channel works and another does not | **Settings › Notifications** | **Some of your notices do not arrive**, with the same facts |
| An administrator | On top of **Now** and **Status**, and as [a notice about the platform](#when-the-platform-needs-an-administrator) on a channel that does work | **Notices through ntfy do not arrive**: why, what to check, how many people count on it and how many notices wait |
| Whoever may edit a project | The line that says [who hears that its work waits](#who-hears-that-the-work-of-a-project-waits) | Somebody whose channels all fail no longer counts as told |

* A channel counts as failing when a notice was tried twice or given up and none arrived since. One failed try is no news, because the next follows within a minute.
* It counts as failing for one person when nothing of theirs is connected to it any more, such as a browser subscription that expired, or when this installation stopped offering it.
* One person's address that is refused, such as a deleted Teams workflow, is told to that person and not to administrators.
* The message goes away once a notice arrives. **Send a test notice** under Settings › Notifications tries at once, and when it arrives the person's waiting notices follow it instead of after the rest of their retry wait.

With a single channel for everybody, only Now and Status can tell that it is down. Give at least one administrator a second one, such as Web Push next to ntfy.

## How delivery behaves

* Every notice is written to an outbox in Unfold's store first, so a restart loses nothing. One trigger occurrence becomes at most one notice per person, channel and target, even when Unfold reads the same Ploeg event twice.
* Unfold starts at Ploeg's newest event, so turning the flag on sends no history.
* Notifications name Ploeg's events with the same types as [outbound webhooks](outbound-events.md) (`work_item.needs_you`, `work_item.ready_for_review`, `run.finished`), but read them with their own cursor. The webhook outbox is written only while an administrator has an active subscription, and is pruned once delivered, so it cannot carry notices for people when no webhook is set up.
* A send that fails with a network error, 408, 429 or 5xx is retried after 30 seconds, 2 minutes, 10 minutes, 30 minutes, 2 hours and 6 hours, or later when the receiver sends `Retry-After`. Any other 4xx is final. A notice older than 24 hours is given up.
* When a push service answers 404 or 410, the subscription has expired: Unfold deletes it, drops its waiting notices and [tells the person](#when-notices-do-not-arrive).
* Quiet hours hold a notice until they end, in the person's time zone. Changing them or turning them off counts at once, also for the notices they hold. The test notice ignores them.
* A notice that waited for a minute or more, for quiet hours or for a retry, is checked once more before it goes out. When the Work Item no longer waits for that (its pull request was merged, its question answered) or the tool prompt was answered, the agent is back on course or done, or the report was answered or its reporter already read the news, Unfold drops the notice, and the page shows **Handled before it was sent**. Of several notices about one Work Item only the newest is sent. When Ploeg does not answer, Unfold sends the notice.
* When more than two notices of one night still wait, the person gets one message instead: how many of each, then the first five, those that stopped agents on top. It opens **Now**, which lists them all.

### When a colleague was first

Everyone who chose a moment gets the notice, so the first to answer leaves the others with one that asks for nothing. Unfold takes such a notice back, without a sound, as soon as nothing in it waits any more: the question was answered, the pull request was merged or closed, the agent is back on course, the tool prompt or the report was dealt with. It also takes back an older notice when a newer one about the same Work Item arrives. News that waits for nobody, such as a Client Sign-off or a budget threshold, stays.

| Channel | What the person sees |
| --- | --- |
| ntfy, server 2.16 or later | The notice leaves the notifications of an Android phone and of the web app. ntfy's own list of a topic keeps it, as read. The iPhone app keeps showing it, because ntfy's [clearing](https://docs.ntfy.sh/publish/#clearing-notifications) does not reach it. An older server answers 404 and keeps the notice. |
| Web Push | The browser closes it when the next notice arrives. A push of its own would need something to show: browsers warn the person about, or stop, a site whose pushes show nothing. |
| Slack | The message now starts with "Dealt with", and only its links are left. |
| Microsoft Teams | It stays. A workflow URL can only add messages. |

* Unfold looks at a Work Item again only when Ploeg reports something about it, and at all of them once after a start, so what was dealt with while Unfold was down goes away too. That takes up to 15 seconds.
* After quiet hours, the one message for several notices goes away once all of them were dealt with.
* A channel that cannot be reached is tried 20 times, 15 seconds apart. After that the notice stays.
* ntfy counts taking a notice back as one more message, which matters only on a server with a daily limit.

### When a person is away

Under **When you are away** on **Settings › Notifications** a person gives their first day back. The card shows once they chose a channel.

* **Nothing is sent until then.** No notice is made for them, and one that waited for the end of their quiet hours is dropped as **You were away**. The test notice still comes. Their choices stay as they are.
* **The card says who hears meanwhile**, before they go: the colleagues who are told when work of each of their Teams waits, and the moments that then reach nobody. Where nobody is told, it says so and advises to ask a colleague. A colleague who is away as well does not count, here and on [the page of a project](#who-hears-that-the-work-of-a-project-waits). A viewer does not see names, because a viewer can be a client.
* **One notice on the first morning back**, from eight, on every channel they chose and whatever moments they ticked: how many pieces of work wait, the five that wait longest with for how long and for what, and how many answers their own reports got. The reminder about late work leaves that day out. When Ploeg cannot be read, Unfold tries again until the day is over.
* **Back early?** Now says until when they are away, with **I am back**. That sends nothing: Now shows what waits.
* Unfold keeps the day and the time zone of the browser that set it (`away` in the person's preferences) and forgets both when the time is over.

### What interrupts

Three moments mean agents stopped until somebody acts: a Work Item needs you, a question or tool permission waits for you, and the platform needs an administrator. A fourth means an agent spends its time on the wrong thing: it goes off course. A fifth means a colleague stopped: somebody is stuck and reported it. Those, and a summary that holds one, go out with high urgency: ntfy priority 4 and Web Push urgency `high`, which may sound and wake the screen. A pull request to review, a budget threshold, a Client Sign-off, work that waits longer than a day, the past week in short, the news that the platform works again, every other notice about a report and the test notice use the normal level: ntfy priority 3 and urgency `normal`. Slack and Teams know no urgency.

A task that somebody marked urgent in its tracker (ClickUp's **Urgent**, Vikunja's **urgent** and **do now**) changes this for the notices that wait for a person: the headline starts with "Urgent:", as in "Urgent: a pull request is ready for review", and a review goes out with high urgency too. Unfold reads the priority from Ploeg when it writes the notice; when that read fails, the notice goes out as usual.
* The demo follows nothing and sends nothing; the page says so.

## Configure the channels

Web Push needs no configuration: once `baseUrl` is an https address, which browsers ask for, Unfold makes a VAPID key pair, keeps it encrypted in its store and names `baseUrl` as its contact. The other channels, your own VAPID keys and the budget shares go in a `notifications` block of the configuration file. Each value that is a secret is named by an environment variable, never written in the file.

```json
{
  "baseUrl": "https://unfold.example.org",
  "notifications": {
    "ntfy": { "server": "https://ntfy.example.org", "tokenEnv": "UNFOLD_NTFY_TOKEN" },
    "webPush": { "subject": "mailto:ops@example.org", "publicKeyEnv": "UNFOLD_VAPID_PUBLIC_KEY", "privateKeyEnv": "UNFOLD_VAPID_PRIVATE_KEY" },
    "budgetThresholds": [0.8, 1]
  }
}
```

| Key | Meaning |
| --- | --- |
| `ntfy.server` | The ntfy server's base URL, http or https, without credentials |
| `ntfy.tokenEnv` | Optional. The variable holding an ntfy access token (`tk_…`) that may publish to the topics. While it is named but empty, ntfy is unavailable |
| `ntfy.topicPrefix` | Optional, default `unfold-`. Unfold appends 128 random bits per person |
| `webPush` | Optional. Leave it out for the defaults above, or set `false` to offer no Web Push |
| `webPush.subject` | Your contact for push services, `mailto:` or `https:`. On its own it replaces `baseUrl` as the contact and turns Web Push on without an https `baseUrl` |
| `webPush.publicKeyEnv`, `webPush.privateKeyEnv` | Optional, together. The variables holding your own VAPID key pair, base64url: the 65-byte public point and the 32-byte private scalar. A scalar written without its leading zero bytes, as `ECDH.getPrivateKey()` returns about one key in 256, is read as the same key. A pair whose halves do not match keeps Web Push off and logs `notify.vapid_invalid` |
| `budgetThresholds` | Up to five shares above 0 and at most 1 |

A browser subscription belongs to the key pair it was made with. When Unfold's own pair is gone, such as after its store key was lost, it makes a new one and forgets the old subscriptions; each person presses **Subscribe this browser** again. The same goes for people when you change your own pair, or move between your own and Unfold's.

Bring your own pair only when it must outlive Unfold's store. Generate it once and keep it:

```sh
node -e "const e=require('node:crypto').createECDH('prime256v1');e.generateKeys();console.log('UNFOLD_VAPID_PUBLIC_KEY='+e.getPublicKey('base64url'));console.log('UNFOLD_VAPID_PRIVATE_KEY='+Buffer.from(e.getPrivateKey('hex').padStart(64,'0'),'hex').toString('base64url'))"
```

In Kubernetes put both keys and the ntfy token in a Secret and pass them with the chart's `extraEnv`:

```yaml
extraEnv:
  - name: UNFOLD_VAPID_PUBLIC_KEY
    valueFrom: { secretKeyRef: { name: unfold-notifications, key: vapid-public } }
  - name: UNFOLD_VAPID_PRIVATE_KEY
    valueFrom: { secretKeyRef: { name: unfold-notifications, key: vapid-private } }
  - name: UNFOLD_NTFY_TOKEN
    valueFrom: { secretKeyRef: { name: unfold-notifications, key: ntfy-token } }
```

Unfold masks the ntfy token and the VAPID private key wherever it masks its other configured secrets.

The flag is on for everyone by default. To keep notifications to some people, target it, for example `{"flags": {"notifications.push": {"targeting": {"if": [{"in": [{"var": "role"}, ["admin", "operator"]]}, "on", "off"]}}}}`, or set its `defaultVariant` to `off` to turn it off for everyone.

## Self-host ntfy

ntfy is one Go binary or container (`binwiederhier/ntfy`, command `serve`). Behind your reverse proxy, a `server.yml` that keeps topics private looks like this:

```yaml
base-url: "https://ntfy.example.org"
listen-http: ":80"
behind-proxy: true
cache-file: "/var/cache/ntfy/cache.db"
auth-file: "/var/lib/ntfy/user.db"
auth-default-access: "deny-all"
upstream-base-url: "https://ntfy.sh"
```

* `auth-default-access: deny-all` means nobody reads or writes without an account. Create one publisher for Unfold, let it write the Unfold topics, and give it a token: `ntfy user add unfold`, `ntfy access unfold 'unfold-*' write-only`, `ntfy token add unfold`. Put that token in `UNFOLD_NTFY_TOKEN`.
* Give each person an ntfy account that may read only their own topic, `ntfy access ann unfold-<their topic> read-only`; they see the topic on their Notifications page. On a server that allows anonymous reads, the random topic name is the only protection, so a person who leaked it gets a new one with **Get a new topic**.
* `upstream-base-url` lets the ntfy iOS app get instant notices through ntfy.sh's relay, which sees only a message id, not the content. Leave it out if no one uses iOS; Android and the web app do not need it.
* On **Settings › Notifications**, **Open in the ntfy app** subscribes the ntfy app on Android to the person's topic (an [`ntfy://` link](https://docs.ntfy.sh/subscribe/phone/#ntfy-links)), and **Open in the browser** opens the topic in ntfy's web app. The iPhone app has no such link: copy the server and the topic into it.
* Phones off your network reach ntfy only where you publish it; the staging cluster reaches a phone over your VPN or a published hostname.

## Web Push in the browser

**Subscribe this browser** registers `/sw.js`, asks the browser's permission, sends the subscription to Unfold and turns Web Push on for the person, with the proposed moments when they chose nothing yet. The browser's push service (Google, Mozilla, Microsoft or Apple) carries the message; it sees only ciphertext. Unfold sends to the address the browser gave, over HTTPS on port 443, so a cluster that limits what Unfold's pod may reach has to allow the push services of the browsers people use. On iPhone and iPad, Safari delivers Web Push only to Unfold added to the Home Screen. `sw.js` shows the notice and opens its link in Unfold on a click; it caches nothing of Unfold.

### The offer on Now

Now offers notifications once in each browser, as a card on the page and never as a browser prompt or dialog, for work that needs you or asks you a question, an agent that goes off course and a pull request ready for your review ([`push-offer.js`](../../public/core/push-offer.js)). It shows only while the flag is on for the person, outside the demo, while they have chosen no channel, while the server has a channel configured and while the browser has not refused notifications.

* **On a phone**, a screen narrower than 720 px: at once, as "Get told on this phone when something waits for you".
* **On a computer**: once an agent of the person's Teams works or is about to, as "You need not wait here: get told when it is your turn", or once something waits for them, as "Get told when it is your turn". Before that there is nothing to be told about, and [people refuse a question they see no reason for](../../../../docs/research/2026-12-25-in-product-help.md#asking-to-send-notices).

The card stands on top while nothing waits for the person, and below everything that does otherwise.

* **Turn on** asks the browser's permission, which the browser shows only after that press, subscribes this browser and adds Web Push and the moments **A Work Item needs you**, **A question or tool permission waits for you**, **A running agent goes off course** and **A pull request is ready for review**, for an administrator also **Agents stop starting, a connection breaks, backups stop, or somebody changed the audit trail** and **Somebody is stuck and reported it, or a report waits longer than a day**, to the person's choices, keeping what they chose before. Then it sends the test notice, so the person sees at once whether notices arrive: a computer can hold back a browser's notices in its own settings without the browser knowing.
* Where this browser cannot subscribe (Safari outside the Home Screen, or Web Push not configured but ntfy is), the button reads **Choose how** and opens **Settings › Notifications**.
* **Not now** removes the card and sends nothing.

Either answer is remembered in this browser (the `pushOffer` preference), so the card does not come back there.

### The offer after a report

Whoever just sent a report, or opens **Your reports**, and chose no channel yet is offered a message when it is answered or done. **Tell me here** subscribes this browser and turns on no other moment; where the browser cannot subscribe the button reads **Choose how** and opens **Settings › Notifications**.

### Work that keeps waiting

A notice that a pull request is ready or that an agent has a question is sent once. When nobody acts on it that day, one notice in the morning names what still waits, the longest wait first:

> **4 pieces of work wait longer than a day**
> Say what free delivery still takes: 5 days for a review
> Cart total one cent off: 4 days because agents kept failing
> Pick-up on Sunday: 1 day for an answer or a decision
> and 1 more

It comes at most once a day and not at the weekend, uses the [normal level](#what-interrupts), and stops when somebody acts. The days are counted from the Work Item's last change. A pull request that agents repaired or rebased is one piece of work, as on Now. One piece of work opens its own page, several open Now. It is among the moments ticked for a person who has not chosen any yet; whoever saved a choice before it existed ticks it under **Settings › Notifications**.

### The week in short

The person who pays for the work or plans it seldom opens Unfold, so the first sentences of [Insights](../browser-ui.md) can come to them:

> **7 pieces of work were merged in the past week**
> Typically agents worked 12 min on one and it waited 5 h 5 min for a person. Waiting now: 8 for a review, 3 for an answer or a decision and 1 because agents kept failing.

When some of it was undone later, the text starts with that: "1 of them was undone later." It counts what that person may read, names no amount like every other notice, and opens Insights, which has the cost. Nothing is sent after a week in which nothing was merged while nothing waits. When Unfold or Ploeg is down on Monday morning, the notice follows later that Monday; on Tuesday it is not sent any more.

### Where a notice opens

A notice opens the page that holds its decision, the deepest route the workbench has for it:

| Notice | Opens |
| --- | --- |
| Work an AI client prepared and nobody started for ten minutes | `#start/<id>`, the Start work sheet with what the client wrote, or its Work Item once it started |
| More work stopped for the same reason | `#now`, which lists the Work Items under that reason with **Try all again** |
| A Work Item needs you, a question waits, an agent goes off course, a pull request is ready for review, a budget threshold, a Client Sign-off, and the hand-off notices | `#work/<id>`, the Work Item page, whose decision box holds the question with **Answer**, why it needs you with its budget meter, or **Look here first** and the **Before you merge** checklist |
| A tool permission waits for you | `#linked-session/<id>`, the session page that lists the prompt with **Approve** and **Deny** |
| Agents stop starting, a spend cap, Ploeg, the gateway or the workspaces | `#status` |
| A connection broke | Its page under Settings › Connections, which reconnects it |
| Somebody is stuck and reported it, or one report waits longer than a day | That report on the Reports page, `#reports/<id>`; `#reports` when several wait |
| Your own report | **Your reports** on top of Now with that report in view, `#your-reports/<id>`, where its answer and a reply box are |
| The summary after quiet hours | `#now`, everything that waits |
| Work that waits longer than a day | `#work/<id>` for one, `#now` for several |
| The past week in short | `#insights`, with the same seven days |
| The test notice | `#settings/notifications` |

ntfy, Slack and Teams carry the absolute link, so they need `baseUrl`. A Web Push notice carries the route itself, `/#work/<id>`, which the service worker opens on the origin the browser subscribed from, so it lands on the decision without `baseUrl` and behind another host name too. A click moves an open Unfold window there; when the browser does not let the worker move that window, it opens a new one. Unfold sends no notice when a Work Item is proposed, so no notice opens the **Approve** of a proposal yet.

The link also names the moment, such as `#work/12?notice=question`. Unfold counts that the notice was opened and takes the mark out of the address. An administrator reads on Insights, under **Help and notices**, how many notices of each moment arrived and were opened, without names and only once five people get them. With `UNFOLD_INSIGHT_EVENTS=off` links carry no mark and nothing is counted.

## Personal data

Preferences, the ntfy topic, Web Push subscriptions, the Slack link and Teams workflows are a person's personal data, and **Turn everything off** deletes them after the person confirms it. Colleagues who may edit a project see the name of whoever hears about its work, not on which channel. The Tenant export carries the preferences and the Slack link (workspace and member id); topics, subscriptions, Slack direct-message targets and Teams workflow URLs are secrets and stay out. The VAPID keys, also the pair Unfold made, the ntfy token, the Slack bot token and the Slack signing secret are deployment secrets and are never exported.

## Slack

Each person gets their notices as direct messages from an Unfold Slack app. A message is Block Kit: the headline and the Work Item's number and masked title as plain text, so a title cannot inject Slack formatting, and an **Open in Unfold** button (**Answer in Unfold** for a question) that links to the page, plus an **Open in** button for the tracker task when the Work Item came from one. It carries nothing more than the other channels: no price, spend, note or question text.

### Create the Slack app

At [api.slack.com/apps](https://api.slack.com/apps), choose **Create New App › From an app manifest**, pick the workspace and paste this, with your own host in the request URL. The fields follow Slack's [app manifest reference](https://docs.slack.dev/reference/app-manifest).

```yaml
display_information:
  name: Unfold
  description: Tells you when a Work Item, a review or a question waits for you.
features:
  app_home:
    home_tab_enabled: false
    messages_tab_enabled: true
    messages_tab_read_only_enabled: true
  bot_user:
    display_name: unfold
    always_online: false
oauth_config:
  scopes:
    bot:
      - chat:write
      - im:write
      - users:read.email
settings:
  org_deploy_enabled: false
  socket_mode_enabled: false
  token_rotation_enabled: false
  interactivity:
    is_enabled: true
    request_url: https://unfold.example.org/api/notifications/channels/slack/interactions
```

What each scope is for, per Slack's method reference:

| Scope | Method | Why |
| --- | --- | --- |
| `users:read.email` | [`users.lookupByEmail`](https://docs.slack.dev/reference/methods/users.lookupByEmail) | Find the Slack account of the email address a person gives when they link |
| `im:write` | [`conversations.open`](https://docs.slack.dev/reference/methods/conversations.open) | Open the direct message with that account |
| `chat:write` | [`chat.postMessage`](https://docs.slack.dev/reference/methods/chat.postMessage) | Post the link request and the notices |

[`views.open`](https://docs.slack.dev/reference/methods/views.open) and [`views.update`](https://docs.slack.dev/reference/methods/views.update), used to review a tool prompt, need no scope.

Then **Install to Workspace**. Installing runs Slack's OAuth v2 flow for you and shows the **Bot User OAuth Token** (`xoxb-…`) under **OAuth & Permissions**; copy it. Copy the **Signing Secret** from **Basic Information › App Credentials**. Unfold serves one workspace this way; it runs no install flow of its own for other workspaces.

### Configure Slack in Unfold

```json
{
  "notifications": {
    "slack": {
      "tokenEnv": "UNFOLD_SLACK_BOT_TOKEN",
      "signingSecretEnv": "UNFOLD_SLACK_SIGNING_SECRET",
      "teamId": "T012AB3C4",
      "permissionAnswers": false
    }
  }
}
```

| Key | Meaning |
| --- | --- |
| `slack.tokenEnv` | The variable holding the bot token |
| `slack.signingSecretEnv` | The variable holding the signing secret. Slack is unavailable while either variable is empty, because linking needs a signed confirmation |
| `slack.teamId` | Optional. The one workspace Unfold accepts links and button presses from |
| `slack.permissionAnswers` | Optional, default `false`. See [Answering a tool prompt from Slack](#answering-a-tool-prompt-from-slack) |
| `slack.apiUrl` | Optional, default `https://slack.com/api`. Only tests change it |

Put both values in the `unfold-notifications` Secret next to the others and pass them with `extraEnv`, as above. Unfold masks the bot token and the signing secret wherever it masks its other secrets. The demo refuses a `notifications.slack` block, because every demo visitor is an administrator.

Turn `notifications.slack` on for the people who may use it, the same way as `notifications.push`.

### Link a Slack account

On **Settings › Notifications** a person gives the email address of their Slack account and presses **Link Slack**. Unfold looks the account up, opens a direct message with it and posts **Link to Unfold** there. The link exists only when that same Slack account presses the button within 15 minutes: Unfold checks the request signature, that the presser is the account it asked, and that the one-time code (kept only as a hash) matches. A Slack account links to one Unfold person. **Unlink** removes it.

### Button presses

Slack sends every button press to the request URL as a signed, form-encoded `payload` ([handling user interaction](https://docs.slack.dev/interactivity/handling-user-interaction)); a link button sends one too ([button element](https://docs.slack.dev/reference/block-kit/block-elements/button-element)). Unfold checks the [request signature](https://docs.slack.dev/authentication/verifying-requests-from-slack) before it reads anything: the hex HMAC-SHA256, keyed with the signing secret, of `v0:<X-Slack-Request-Timestamp>:<raw body>`, prefixed `v0=` and compared in constant time with `X-Slack-Signature`. A timestamp more than five minutes from Unfold's clock is refused as stale. Unfold acts on these `action_id`s and no others:

| Action | What it does |
| --- | --- |
| `unfold.open` | Nothing; the browser opens Unfold |
| `unfold.link.confirm` | Confirms a link request, as above |
| `unfold.permission.review` | Opens the review of a tool prompt, when `permissionAnswers` is on |
| `unfold.permission.allow`, `unfold.permission.deny` | Answers that prompt from the review, when `permissionAnswers` is on |

Every other action is refused with a short reply only the presser sees, sent to the payload's `response_url` when that is on `hooks.slack.com`. Nothing that spends money (retrying, approving, raising a budget, asking a model) is ever a button in Slack: a person opens Unfold for that.

### Answering a tool prompt from Slack

With `permissionAnswers: true`, the notice for a tool-permission prompt in a person's own Linked Session gets a second button, **Review and answer**. It works only for the Slack account linked to the session's owner, only while the session turned on remote approval, and only while the prompt waits. It opens a Slack modal, visible to that person alone, with the tool and the summary the plugin wrote (redacted again by Unfold) and two buttons, **Allow once** and **Deny**. Each asks for a confirmation in Slack before it acts, so the person reads the prompt and confirms it, as `unfold_answer_permission` asks of unfold-mcp. Unfold answers once, never "always allow", and records the answer as the person's. The notice itself never carries the tool or its summary; only the modal does. Leave `permissionAnswers` off if tool summaries should never reach Slack.

Unfold sends the modal as a JSON object in a JSON body. Slack's method pages describe `view` as "a JSON-encoded string"; that a JSON body may carry it as an object is **not verified** against a real workspace.

### Slack delivery

Unfold treats an HTTP 429 or Slack's `ratelimited` error as retry-later and honours `Retry-After` ([rate limits](https://docs.slack.dev/apis/web-api/rate-limits)); Slack's `internal_error`, `fatal_error`, `service_unavailable` and `request_timeout` are retried too. `channel_not_found`, `is_archived`, `user_disabled`, `user_not_found` and `cannot_dm_bot` mean the direct message is gone: Unfold deletes the target and the person links again. Any other error, such as `invalid_auth` or `token_revoked`, gives the notice up.

## Microsoft Teams

Office 365 Connectors in Teams, including connector-based Incoming Webhooks, were retired in May 2026; Microsoft's replacement is a webhook in the Teams **Workflows** app, powered by Power Automate ([Create an Incoming Webhook](https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook), checked 2026-10-30). Unfold posts to such a workflow. It needs no Azure registration and no bot.

A notice is an Adaptive Card in a `message` with one `application/vnd.microsoft.card.adaptive` attachment, the body the [Teams webhook trigger](https://learn.microsoft.com/en-us/connectors/teams/#microsoft-teams-webhook) expects. The headline and the Work Item's number and masked title are `TextRun`s in `RichTextBlock`s, which [render no Markdown](https://learn.microsoft.com/en-us/adaptive-cards/authoring-cards/text-features), so a title cannot add a link; the only action is `Action.OpenUrl` into Unfold. The cards carry nothing Unfold answers.

### Add a workflow

1. In Teams, open the chat or channel that should get the notices, choose **Workflows** and pick the template **Send webhook alerts to a chat** or **Send webhook alerts to a channel**. A personal chat suits one person; a channel suits a team, and everyone who reads it sees the notices.
2. Let **Anyone** trigger the flow. Unfold sends no Microsoft sign-in token, and the trigger refuses a request without one under the other two choices.
3. Save and copy the webhook URL.
4. On **Settings › Notifications**, paste it under **Microsoft Teams**, give it a name and press **Add workflow**, then **Send a test notice**.

The URL is the only secret: whoever holds it can post to that chat or channel. Unfold keeps it in its target table, never shows it back (only its host), never exports it, and posts to it only over HTTPS to a public address. A person keeps up to five.

### Configure Teams in Unfold

```json
{
  "notifications": {
    "teams": { "allowedHosts": ["logic.azure.com", "api.powerplatform.com"] }
  }
}
```

`teams.allowedHosts` (optional, the default shown) lists the host suffixes a workflow URL may end in. Microsoft's connector reference shows `https://xxxxx.logic.azure.com:443/…`; newer workflows use `…environment.api.powerplatform.com`, which is **not verified** against a Microsoft document. Turn `notifications.teams` on for the people who may use it.

### Teams delivery

Unfold treats 2xx as delivered, 404 and 410 as a deleted workflow whose target goes (**not verified**: which status a deleted or turned-off workflow answers), and 408, 429 and 5xx as retry-later. Microsoft documents throttling above four requests a second per webhook and a 28 KB message limit; one notice is far below it.

### Interactive cards: a follow-up

Buttons that answer from Teams need a Teams app with a bot: a Microsoft Entra app registration and an Azure Bot resource, the Bot Framework or Microsoft 365 Agents SDK to receive `Action.Execute` invokes with a validated Bot Framework token, and Microsoft Graph or a proactive message to reach a person. That is an Azure registration per installation and a token check of its own, so phase 1 offers Open links only. When it is built it keeps the Slack rules: only the linked owner, a review and a confirmation, nothing that spends money.

## Adding a channel

Channels are adapters in one registry (`NotificationChannel` in `src/notify/channels.ts`). An adapter registers its own id and optional flag, stores each person's target (an ntfy topic, a push subscription, a Slack direct message, a Teams workflow URL) through the same target table, sends through the same outbox, retries, quiet hours and recipient scoping, and serves its routes under `/api/me/notifications/channels/<id>/`. A route its provider calls without an Unfold sign-in, such as Slack's interactions, goes under `/api/notifications/channels/<id>/` and verifies the provider itself.
