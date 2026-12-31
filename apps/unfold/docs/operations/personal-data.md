---
type: how-to
audience: [owner, operator]
owner: unfold
last_verified: 2026-12-25
verified_by: "On 2026-12-25 on a kind cluster with Keycloak, GitLab CE and a year of made-up actions: the copy of one person held 11,116 actions in 4 MB, removing them took 0.4 s and changed 11,113 records, and afterwards a search of every column of the database found the address in 11 audit records only. A search of every text column of Ploeg's database found no address, only the account id. src/identity/personal-data.ts; test/personal-data.test.ts passed."
---

# What Unfold keeps about a person

Somebody asks what you keep about them, or asks you to remove it. This page says what there is, how to give them a copy and what removing them does. Which of the two you owe them, and what you have to keep, follows from your own rules and the law where you are; Unfold does not decide that.

## Give them a copy

1. Open **Settings → People** (`#settings/people`) as an administrator.
2. Under **Somebody asks what you keep about them**, choose the person and press **Download their copy**.
3. Read the file before you give it. A row can name other people too, for example whoever answered a question.

The file is one JSON document: the account, and per kind of record what it is and every row that names the person. It holds no passwords, tokens or keys. The download is an [Action Record](../contracts/api.md) and an [audit record](audit-siem.md), so you can show that you answered.

## Remove them

1. If your identity provider sends people to Unfold with [SCIM](provision-and-deprovision-people.md), remove the person there first. Otherwise it sends the name again, and Unfold refuses until it stopped.
2. Turn the account off under **Settings → People**.
3. Choose the person under **Somebody asks what you keep about them** and press **Remove them**. This cannot be undone.

| What | After removing them |
| --- | --- |
| Settings, notices and where they went, [chats](../features.md), cards, snoozed rows, starts an AI client prepared for them, Labs choices, sign-ins, approved editors, the identity provider's record of them | Deleted |
| Accounts they linked at GitLab or ClickUp | Deleted, and the token is revoked there where the provider can. A token they pasted works until they delete it at the provider |
| Work: sessions, projects, connections, questions, reports, who did what | Stays, under a name such as `Removed person 0cc7b5` that says nothing about them |
| The [audit trail](audit-siem.md) | Stays with the name until each record is as old as `audit.retentionDays`, 400 days by default. Changing it would break the proof that nobody changed it. Unfold says until which day |
| Text people typed: tasks, notes, messages | Stays as it was typed, also where it names the person. Search for the name if you have to change it at the source |

The account id stays, so the account cannot be signed in to again by accident and the numbers per person still add up. An administrator can turn the account on again; the person then gets their name back at their next sign-in, and nothing that was deleted.

A backup from before still holds everything. After you restore one, remove the person again.

## What is kept outside Unfold's database

| Where | What it knows about a person | What to do |
| --- | --- | --- |
| Ploeg | The account id, such as `oidc-4f87…`, with what they started or approved. No name or address | Nothing. Without Unfold's record the id leads to nobody. What Ploeg keeps is in its [data retention](https://github.com/ploeg-hq/ploeg/blob/development/docs/ops/data-retention.md) page |
| Your forge and your task tracker | What the person wrote there, and comments Unfold and Ploeg placed that may name them | Follow the tool's own way to remove a person |
| The model that writes down speech, when [`dictation`](live.md#speaking-instead-of-typing) is set | The recording of a voice, while it writes the words down. Unfold keeps none | Choose a model that keeps none either, and name the place in `dictation.goesTo` |
| The model that reads for [Refine](refine-a-prototype.md) and compares tasks, when `refiner` is set | What the material and the tasks say, with the names in them, while it reads | Choose a model that keeps none of it, and name the place in `refiner.goesTo` |
| Logs, metrics and traces | Account ids, and names in a few messages | They go when your log store's retention ends |
| Your log collector or bucket, when [the audit leaves Unfold](audit-siem.md) | The audit records | Set the retention there |
| Backups | A copy of everything on the day they were made | [Unfold's own](storage.md#backups) go after 30 days, or what `backup.keepDays` says; others when your backup retention ends |

## What goes by itself

| What | Kept |
| --- | --- |
| Audit records | 400 days, or `audit.retentionDays` |
| Notices that were sent | 14 days |
| [Product events](../features.md), which carry a pseudonym and no name | 25 months |
| Who did what, sessions, projects and reports | For as long as the database exists |

## People without an account

