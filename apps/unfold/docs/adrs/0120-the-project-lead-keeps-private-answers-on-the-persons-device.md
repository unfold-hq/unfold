---
status: proposed
date: 2026-12-31
review-by: 2027-03-31
---

# The project lead keeps private answers on the person's device

## Context and Problem Statement

A developer may ask a project question that needs evidence from an unticketed desktop chat. A colleague may see the same Work Item while lacking access to that chat. A summary can disclose the same private information as a transcript. How can the lead bring answers together and still respect who may read each one?

## Decision Drivers

* A person can ask once, inspect the source and return to it.
* Project membership does not imply access to someone's desktop chats.
* A server can be unavailable, or two servers can have a project of the same name.
* A person can tell what will be shared before it leaves their private view.

## Considered Options

* Compose private answers on the person's device beside the project conversation
* Copy replies into the stored project conversation
* Give a project agent access to all linked chats

## Decision Outcome

Chosen option: “Compose private answers on the person's device beside the project conversation”, because that device can apply both local exclusions and current project permissions before combining evidence.

The project lead would add a private view to [ADR 0107](0107-a-project-is-a-conversation-that-puts-work-ready.md). A chat reference is bound to the connection, account, project, original host and chat generation. Check access before routing and again before displaying a result. Exclusion removes derived local excerpts and pending contact. An account switch hides the previous account's view. The personal overview would combine permitted status rows locally without submitting them to a common model.

The [conversation relay](../contracts/api.md) remains owner-only. Forwarding to a different chat requires an authorized destination and a question limited to that destination. Sharing a decision requires approval of the exact text and audience. This decision adds no transcript store and grants no right to execute work.

### Consequences

* Good, because a person can consult a local chat without publishing its answer to the project.
* Good, because a shared note has an identifiable author and an explicit audience.
* Bad, because a second device may lack evidence. It must show that gap.
* Bad, because the desktop must invalidate derived results as well as hide the original source.

### Confirmation

Before acceptance, run a two-account desktop journey with matching project names and a unique phrase in one private chat. Inspect the other account's rendered view, model inputs, outgoing requests, search and logs. None may contain the phrase. Revoke access while a reply is in flight and repeat after restart. Approve a one-sentence note and assert only its exact text reaches shared context. A failing case blocks enabling the feature.

## Pros and Cons of the Options

### Copy replies into the stored project conversation

* Good, because the conversation follows the person between devices.
* Bad, because it silently extends retention and a later exclusion cannot reliably withdraw derived text.

### Give a project agent access to all linked chats

* Good, because routing can happen while the desktop is asleep.
* Bad, because linking a chat would expand the audience and create a second authority over personal work.

## More Information

* 2026-12-31 — Proposed alongside the project lead design. The existing [coordinator](0086-a-coordinator-lets-the-agents-of-a-project-work-together.md) continues to serve managed work.
