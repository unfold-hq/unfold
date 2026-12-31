## ADDED Requirements

### Requirement: One private link per Desktop chat

Unfold SHALL link every chat in a linked Desktop workspace regardless of provider or Work Item. The link SHALL survive tab changes, restarts and provider changes within the same chat. A fork MUST have a distinct identity. The owner SHALL be able to navigate in both directions.

#### Scenario: An existing workspace enables linking
- **WHEN** the owner confirms the disclosed sync scope for an existing workspace containing two chats without tickets and one with a Work Item
- **THEN** all three appear once under the owner's linked workspace with their original associations and separate return links
- **AND** no chat in a neighbouring unlinked workspace appears or sends data

#### Scenario: Two tabs and a hook report the same conversation
- **WHEN** Desktop reopens a chat already reported by a verified provider hook for this owner
- **THEN** the owner sees one conversation, even after restart, and a later fork opens separately

### Requirement: Read history while Desktop is unreachable

Unfold SHALL show the owner the last acknowledged, encrypted copy of prompts and replies with secrets masked and tool activity reduced to safe summaries. It MUST show freshness, gaps and truncation. It MUST exclude raw tool inputs and outputs, attachments, hidden reasoning and file payloads. Sync SHALL resume after interruption without duplicates or resurrecting deleted entries.

#### Scenario: The laptop sleeps halfway through a reply
- **WHEN** the owner opens Unfold while Desktop is offline
- **THEN** the owner sees the last synced entries, the sync time and that the reply is incomplete
- **AND** a repeated or out-of-order upload on reconnect produces one ordered, complete reply once the missing entries arrive

#### Scenario: No copy exists
- **WHEN** the owner opens a chat before its first successful sync
- **THEN** Unfold reports that history is unavailable and never presents the chat as empty or current

### Requirement: Control stays with the owner

Unfold MUST authorize discovery, history, sending, cancellation and device delivery against the current owner, tenant, workspace link and device binding. It SHALL encrypt messages and history at rest and exclude their text from action records, diagnostics and analytics. The owner SHALL be able to erase the copy and unlink without deleting the local chat.

#### Scenario: A colleague can read the Work Item
- **WHEN** a colleague, another tenant or an administrator tries to read or steer the chat, including through legacy routes or exports
- **THEN** they receive neither private data nor authority to send, claim or cancel messages

#### Scenario: Access ends during disconnection
- **WHEN** the owner unlinks or deletes the copy or loses workspace access
- **THEN** outstanding delivery rights expire, waiting messages stop, private access closes and stale sync requests cannot restore the copy
- **AND** the configured purge policy applies independently of the local transcript

### Requirement: Continue on the original Desktop

Unfold SHALL accept an owner's follow-up while Desktop is offline and show it as waiting. Only the original authorized host MAY accept it for the original session in order. A queued send SHALL preserve local permissions, require no new Work Item and spend nothing before delivery. An unavailable or incompatible agent MUST never trigger a replacement or cloud fallback.

#### Scenario: Reconnect after two corrections
- **WHEN** the owner queues two messages while offline and the same session reconnects ready
- **THEN** Desktop accepts them in order and Unfold distinguishes waiting, accepted, running and terminal outcomes
- **AND** replies sync into that same conversation

#### Scenario: A receipt is lost
- **WHEN** either end restarts after the host may have accepted a message
- **THEN** Unfold reconciles the original message ID, shows uncertainty if necessary and never blindly resends a paid turn

#### Scenario: Cancellation races acceptance
- **WHEN** the owner cancels a waiting message
- **THEN** a winning cancellation prevents acceptance after reconnect
- **AND** if acceptance already won, Unfold shows the actual state and offers a supported stop without promising a refund or retrying

#### Scenario: Session changed while disconnected
- **WHEN** the target is paused, ended, missing, has diverged locally or cannot resume safely
- **THEN** delivery stops with a reason and requires the owner to resolve it before any new execution
