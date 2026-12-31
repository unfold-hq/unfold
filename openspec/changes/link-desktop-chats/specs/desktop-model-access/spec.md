## ADDED Requirements

### Requirement: Choose an Unfold model beside existing providers

The signed-in owner SHALL be able to select a Team and a LiteLLM model offered for that Team in a new Desktop chat. Browsing choices MUST incur no admission or spend. Existing provider accounts, defaults and chats SHALL remain usable. Unfold MUST keep gateway credentials off Desktop and out of the browser.

#### Scenario: Choose a model other than the first
- **WHEN** a person chooses the second offered model and sends a message authorized for it
- **THEN** Unfold uses that exact model for the turn and shows the selection on both surfaces without asking for a personal key

#### Scenario: No usable gateway
- **WHEN** the server lacks the capability, the person signs out or the Team offers no models
- **THEN** the picker explains why managed choices are unavailable and other provider choices remain unchanged

### Requirement: Each managed message respects Ploeg authority

The server MUST verify the current Team, configured selection and [Ploeg admission](../../../../../apps/ploeg/docs/contracts/README.md#L246) before inference. It SHALL reconcile every admission, including failed or cancelled turns. It MUST NOT substitute a model, bypass refusal, repeat paid work on retry or restart, or start a Shift from a chat message.

#### Scenario: Selection becomes stale
- **WHEN** the selected model is no longer authorized when a queued message reaches Desktop
- **THEN** the owner sees the refusal, no inference runs and any acquired admission is finished

#### Scenario: Budget is exhausted
- **WHEN** Ploeg refuses a managed turn or cannot be reached
- **THEN** the message shows the failure without switching to personal credentials or automatically trying again

#### Scenario: Timeout after admission
- **WHEN** the server restarts or the owner cancels after admission and the outcome is uncertain
- **THEN** the server reconciles the recorded admission without another inference or a second charge attempt
- **AND** cancellation stays terminal for dispatch and unsettled cost remains visibly pending

#### Scenario: A deterministic demonstration
- **WHEN** someone opens the picker or sends a demonstration message in demo mode
- **THEN** the interface identifies the demo and records no fabricated model calls, tokens or spend
