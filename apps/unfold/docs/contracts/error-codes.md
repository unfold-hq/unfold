# Error codes

*Generated from [`src/error-catalogue.ts`](../../src/error-catalogue.ts) by `mise run error-codes`. Do not edit by hand; change the catalogue and regenerate.*

Every error Unfold gives a person carries a stable code. The HTTP API answers `{"error":{"code":"...","message":"..."}}` ([HTTP contract](api.md)), the browser shows the message, and an `unfold-mcp` tool error carries the code in `_meta["dev.unfold/error"].code`. The message names the specifics; this page says what each code means and what to do next. A fault inside Unfold always reaches people as `internal_error`, never as exception text, an address or a stack trace.

Codes Ploeg sends that Unfold does not name here pass through with Ploeg's own message. [`test/error-catalogue.test.ts`](../../test/error-catalogue.test.ts) fails when Unfold raises a code this page does not list.

## Requests

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `internal_error` | 500 | Unfold hit a fault of its own and did not finish the request. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |
| `request_failed` | 400, 401, 403, 404, 409, 422, 429 | Unfold refused the request without naming a more specific reason. | Check what you sent against the API reference at /api/openapi.yaml, then try again. |
| `not_found` | 404 | What the address names does not exist, or it is outside what your account may see. | Check the address or identifier. Reload the list you came from; the item may have been removed. |
| `method` | 405 | The address exists but does not take this HTTP method. | Use a method the message or the API reference at /api/openapi.yaml lists for the address. |
| `forbidden` | 403 | Your account may not do this here. | Ask an administrator for an Access Role that allows it, or ask someone who holds one to do it. |
| `unauthenticated` | 401 | The request carried no valid sign-in. | Sign in to the workbench again, then repeat what you did. |
| `csrf` | 403 | A change arrived without the X-Unfold-Request header that every change must carry. | Reload the page. A script must send X-Unfold-Request: 1 with every change. |
| `origin` | 403 | A change came from another website or from an address Unfold does not know. | Make the change from the Unfold page itself, not from another site or an embedded frame. |
| `content_type` | 415 | The body was sent with a content type this address does not read. | Send the content type the message names, such as application/json. |
| `invalid_json` | 400 | The body is not a JSON object. | Send a JSON object, such as {}. |
| `body_too_large` | 413 | The request body is larger than this address accepts. | Send less at once, or split it into several requests. |
| `invalid_input` | 400 | A field is missing or holds a value Unfold does not accept. | Correct the value the message names and send it again. |
| `invalid_request` | 400 | The request does not have the shape this action needs. | Correct the value the message names and send it again. |
| `invalid_state` | 409 | The thing you acted on is no longer in a state that allows this action. | Reload the page to see where it stands now, then decide again. |
| `rate_limited` | 429 | Too many requests of this kind arrived in a short time. | Wait the time the message names, then try again. |
| `page` | 400 | The page number is outside 1 to 1000. | Choose a page between 1 and 1000. |
| `outcome` | 400 | The outcome filter holds a value Unfold does not know. | Filter by done, refused or failed. |
| `period` | 400 | The period of a list of actions is not two ISO times in order. | Give from and to as ISO times, such as 2026-06-01T00:00:00Z, the earlier one first. |
| `streams` | 429 | Unfold already sends live updates to as many pages as it can. | Close Unfold tabs you no longer watch, then reload this one. |
| `shutting_down` | 503 | The workbench is restarting and refuses new work until it is back. | Wait a minute, reload, and do it again. |
| `insight_batch_too_large` | 413 | A batch of product events is larger than Unfold takes at once. | Send fewer events per batch. |
| `agent_host_disabled` | 404 | This workbench does not serve an agent host, so VS Code cannot connect to it. | Ask an administrator to turn on the agent host, or use Unfold in the browser. |
| `invalid_editor_window` | 400 | The editor did not name its protocol and window. | Update the Unfold extension; it sends the protocol and window id itself. |
| `team_conflict` | 400 | The request names two different Teams in its two Team fields. | Send teamId only. |
| `job_kind` | 400 | The job kind filter is not a job kind name. | Name a job kind such as outbound.delivery, or leave the filter out. |

## Sign-in and accounts

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `invalid_credentials` | 401 | The name or password is not right. | Type them again. Ask an administrator to reset the password if you forgot it. |
| `account_disabled` | 403 | An administrator turned this account off. | Ask an administrator of this workbench to turn it on again. |
| `local_login_off` | 404 | Signing in with a name and password is turned off on this workbench. | Use the single sign-on button instead. |
| `browser_only` | 403 | This can only be done in Unfold in a browser, not from an editor or a token. | Open the workbench in your browser and do it there. |
| `reader_route` | 403 | A cost export reader's service account token reaches only GET /api/ploeg/cost-export, and this request asked for something else. | Call GET /api/ploeg/cost-export with the reader's token, or sign in as a person for anything else. |
| `editor_login_unknown` | 404 | The editor sign-in is unknown or expired. | Start signing in again from your editor. |
| `editor_login_decided` | 409 | Someone already approved or denied this editor sign-in. | Start signing in again from your editor if it is still not signed in. |
| `editor_login_denied` | 403 | The editor sign-in was denied in the browser. | Start signing in again from your editor and approve it this time. |
| `editor_credential_reused` | 401 | An editor presented a credential that was already replaced, so Unfold signed out every credential from the same approval. | Sign the editor in again. If you did not expect this, someone may hold a copy of the old credential: check your apps under Settings › Connections. |
| `exchange_off` | 404 | This workbench does not let editors sign in with an identity-provider token. | Sign the editor in through the browser, or ask an administrator to set auth.oidc.exchange. |
| `exchange_unknown_person` | 403 | The identity-provider token names nobody with an Unfold account. | Sign in to Unfold in the browser once, then try again. |
| `unsupported_grant_type` | 400 | The token exchange asked for a grant Unfold does not offer. | Send grant_type urn:ietf:params:oauth:grant-type:token-exchange. |
| `invalid_grant` | 400 | Unfold refused the identity-provider token: another issuer or audience, expired, too long-lived or not validly signed. | Get a fresh token from the identity provider Unfold uses, for an audience the administrator listed. |
| `slow_down` | 429 | The editor asked whether its sign-in was approved too often. | Wait; the extension slows down by itself. Update it if this repeats. |
| `oidc_unconfigured` | 404 | Single sign-on is not set up on this workbench. | Sign in with a name and password, or ask an administrator to set up single sign-on. |
| `oidc_busy` | 429 | Too many sign-ins are waiting to finish at once. | Wait a few minutes, then sign in again. |
| `oidc_state` | 400 | The sign-in finished in a different browser than it started in, or took too long. | Start signing in again from this browser. |
| `oidc_issuer` | 400 | The sign-in answer came from another identity provider than the one it started at. | Start signing in again. If it repeats, an administrator must check the identity provider settings. |
| `oidc_code` | 400 | The identity provider sent back a sign-in code Unfold could not use. | Start signing in again. |
| `oidc_not_entitled` | 403 | You signed in, but your account is in none of the groups this workbench admits. | Ask an administrator to add you to a group the workbench admits. |
| `oidc_discovery` | 502 | Unfold could not read the identity provider's settings. | Try again in a minute. If it keeps failing, an administrator must check the identity provider address. |
| `oidc_exchange` | 502 | The identity provider did not finish the sign-in. | Try again in a minute. If it keeps failing, an administrator must check the client id and secret. |
| `oidc_keys` | 502 | Unfold could not read the identity provider's signing keys. | Try again in a minute. If it keeps failing, an administrator must check the identity provider. |
| `oidc_token` | 502 | The identity provider sent an identity token Unfold cannot trust. | Start signing in again. If it repeats, an administrator must check the identity provider settings and the server clock. |
| `oidc_refresh` | 400, 401, 502 | Unfold could not renew your sign-in with the identity provider. | Sign in again. |
| `link_unknown` | 404 | This workbench links no such provider. | Choose an account under Settings › Connections. |
| `link_unconfigured` | 409 | This provider has no OAuth application on this workbench. | Paste a personal token instead, or ask an administrator to add the OAuth application. |
| `link_state` | 400 | The link attempt finished in a different browser, or took too long. | Start linking again from this browser. |
| `link_code` | 400 | The provider sent back an authorization code Unfold could not use. | Start linking again. |
| `link_token` | 400 | The pasted token does not look like a token of this provider. | Copy the token again exactly as the provider shows it. |
| `link_busy` | 429 | Too many link attempts are waiting to finish. | Wait a few minutes, then link again. |
| `link_profile` | 502 | The provider did not confirm which account the link belongs to. | Try again in a minute. If it keeps failing, check the token's permissions. |
| `link_rejected` | 409 | The provider no longer accepts the link to your account. | Link the account again under Settings › Connections. |
| `link_scope` | 409 | The token of your linked account may not read this. | Link the account again with a token that has the permissions the page names. |
| `link_unreachable` | 503 | The provider did not answer Unfold. | Try again in a minute. |
| `link_required` | 409 | The repository is cloned with your own forge link, and your account has none. | Link the forge under Settings › Connections, then start again. |
| `source_read_by_ploeg` | 409 | Ploeg holds this task connection, so Unfold has no token for its tracker and does not import its tasks. | Assign the task in its tracker to the member the Tasks page names; Ploeg then takes it in. |
| `source_unlinked` | 409 | This task connection needs your own tracker account, and you have not linked one. | Link the tracker under Settings › Connections, then try again. |

## Sessions

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `already_running` | 409 | The session is already starting or running. | Wait for it, or stop it before starting it again. |
| `already_reviewed` | 409 | Someone already accepted or rejected this session's result. | Reload to read their decision. |
| `session_finished` | 409 | The session has finished and takes no more changes. | Start a new session for further work. |
| `session_stranded` | 409 | The session lost its link to Ploeg and cannot go on by itself. | Follow the steps the message names: reconnect it, or cancel it and start again. |
| `capacity` | 409 | The workbench runs as many sessions at once as it may. | Wait until one finishes, or ask an administrator to raise the limit. |
| `budget` | 400 | The budget is zero, negative or above what this workbench allows. | Choose an amount greater than zero and within the limit the message names. |
| `invalid_budget` | 400 | The budget is outside what this workbench allows. | Choose an amount within the limit the message names. |
| `budget_exhausted` | 409 | The session or attempt spent all the budget it was given. | Add budget if an administrator allows it, or start again with a larger budget. |
| `authority_budget` | 409 | Ploeg holds this session's budget, so the workbench cannot raise it. | Raise the Team's budget in Ploeg, or start again with a larger Size. |
| `pause_required` | 409 | A running session keeps the budget its model key was issued with. | Pause the session, add budget, then resume it; the new key carries the increase. |
| `submission_unconfirmed` | 409 | Unfold cannot tell whether the agent received the first prompt of the failed attempt, so trying again could do the same work and spend twice. | Read the session's Activity to see what the agent did. Start a new session if the work still needs doing. |
| `spend_unresolved` | 409 | Unfold does not yet know what the previous attempt spent, so its budget stays held. | Wait a few minutes for the spend to settle, then try again. |
| `broker_required` | 503 | Paid work needs a credential broker, and none is configured. | Ask an administrator of this workbench to fix its configuration. |
| `authority_required` | 503 | Ploeg manages this session and cannot be reached, so Unfold will not run it alone. | Wait until Ploeg is reachable again, or cancel the session. |
| `new_authorization_required` | 409 | A session Ploeg ran and failed cannot start again. | Start a new session for the same work. |
| `execution_generation` | 409 | Another copy of Unfold took over this session. | Reload the page to see where it stands now, then decide again. |
| `execution_not_running` | 409 | Ploeg no longer runs this session, so it did not take the command. | Reload the page to see where it stands now, then decide again. |
| `execution_scope` | 403 | Your account may not run work for this Team in Ploeg. | Ask an administrator to give you access to the Team. |
| `execution_unconfirmed` | 409, 503 | Ploeg did not confirm the change, so Unfold holds the session where it is. | Wait until Ploeg answers again, reload, and check the session before you continue. |
| `inference_blocked` | 409 | The session's model key was locked when it stopped, so it cannot continue. | Duplicate it as a new session to try again, or cancel it. |
| `inference_unresolved` | 409 | No model key can be recovered for this session, and Unfold will not pay twice. | Wait for the previous attempt to settle, then start a new session. |
| `interrupt_unconfirmed` | 409 | The agent has not confirmed that it stopped its last step. | Wait a moment and try again; the agent confirms when it stops. |
| `input_unresolved` | 409 | The agent finished while a question to you was still open. | Reload the session and answer or dismiss the question. |
| `request_expired` | 409 | The question or permission request no longer waits for an answer. | Reload the session to see what it waits for now. |
| `start_superseded` | 409 | A stop or restart came in before this start went through, so nothing started. | Start it again if you still want it to run. |
| `stopping` | 409 | The previous attempt is still stopping. | Wait until it has stopped, then try again. |
| `unsupported` | 409 | This kind of workspace cannot answer questions while it runs. | Use a workspace placement that takes questions, or let the session finish. |
| `runtime_response_failed` | 502 | The workspace did not take your answer. | Send the answer again. If it keeps failing, stop and restart the session. |
| `candidate_unavailable` | 409 | Unfold could not take the change out of the workspace. | Keep the workspace and try again, or follow the recovery steps the session shows. |
| `candidate_format` | 400 | The export format is not one Unfold offers. | Choose bundle, patch, manifest, attestation or trace. |
| `not_capturable` | 409 | Only a session Ploeg runs can be captured this way. | Use Accept on the session page instead. |
| `not_deliverable` | 409 | Only a session Ploeg runs can be delivered this way. | Use Accept on the session page instead. |
| `review_incomplete` | 409 | The reviewer did not approve the change. | Read the review and decide the next step yourself. |
| `note_required` | 400 | A rejection needs a reason. | Say why you reject the result, so the next attempt can use it. |
| `objective_too_thin` | 400 | The brief is too short to work from. | Say what the Team should do and how you will know it is done. |
| `invalid_answer` | 400 | The answer is not one the question offers. | Choose once, always or reject, or answer each question with text. |
| `answers` | 400 | The answers to the agent's questions are not in the expected form. | Send at most 20 lists of texts, each text at most 4000 characters. |
| `permission` | 400 | The answer to a permission request is not once, always or reject. | Answer with once, always or reject. |
| `invalid_approval` | 400 | The approval mode is not manual or auto. | Choose manual or auto. |
| `approval_requires_isolation` | 400 | Automatic approval needs an isolated workspace. | Choose a container or pod placement, or approve by hand. |
| `invalid_decision` | 400 | The decision is not accepted or rejected. | Choose accepted or rejected. |
| `invalid_supervision` | 400 | The supervision mode is not human or background. | Choose human or background. |
| `invalid_model` | 400 | The model is not configured on this workbench. | Choose a model from the list. |
| `invalid_placement` | 400 | The workspace placement is not enabled on this workbench. | Choose a placement from the list. |
| `placement` | 400 | The workspace placement is not enabled on this workbench. | Choose a placement from the list. |
| `invalid_runtime` | 400 | The runtime does not match how this workbench is deployed. | Choose a runtime from the list. |
| `invalid_configuration` | 400 | The repository, Team or runtime is not configured here. | Choose each from the lists. |
| `unknown_profile` | 400 | The repository, Team or runtime is not configured here. | Choose each from the lists. |
| `invalid_team` | 400 | The Team's Roles are not set up the way a session needs. | Give the Team reviewers, optionally after one writer, each with its own id. |
| `invalid_tracker` | 400 | The tracker link does not match the repository's tracker. | Use the tracker link the repository is configured with. |
| `tracker_url` | 400 | The tracker link is not a plain web address. | Use an http or https link without a name or password in it. |
| `policy_provider` | 409 | The model is served by a provider this workbench does not allow. | Choose another model, or ask an administrator to allow the provider. |
| `repository_unavailable` | 409 | The repository is no longer configured on this workbench. | Ask an administrator to configure it again, or choose another repository. |
| `ploeg_owned` | 403 | Ploeg runs the work for this repository or task connection, so it cannot start here. | Assign the task to the Team in its tracker instead. |

## Ploeg and Work Items

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `ploeg_unconfigured` | 503 | This workbench is not connected to Ploeg. | Ask an administrator of this workbench to fix its configuration. |
| `ploeg_unavailable` | 503 | Ploeg could not be reached or sent incomplete data, so nothing was changed. | Try again in a minute. |
| `ploeg_credential` | 503 | Unfold's credential for Ploeg is missing. | Ask an administrator of this workbench to fix its configuration. |
| `ploeg_credential_refused` | 503 | Ploeg answered, but refuses Unfold's operator credential, so nothing was changed. | An administrator must give Unfold and Ploeg the same token, then restart both. |
| `ploeg_credential_changed` | 503 | Unfold's credential for Ploeg changed while it read the data. | Reload to read it with the current credential. |
| `change_proof_gone` | 404 | There is no such film or picture of the change, or the forge removed it: it keeps what a CI job made for a while. | Open the change on the forge, or let the agents work on it again to get a new film. |
| `change_proof_too_large` | 502 | The film or picture of the change is larger than the 50 MiB Unfold shows. | Open the CI job that made it, and make the film shorter. |
| `ploeg_scope` | 403 | Your account has access to no Team in Ploeg. | Ask an administrator to give you access to a Team. |
| `ploeg_actor` | 400, 403 | Ploeg cannot record your account as the person who did this. | Ask an administrator to check your account's identity in Ploeg. |
| `ploeg_id` | 400 | The Work Item, Run or Shift id is not one Ploeg uses. | Use the id as Unfold shows it, such as 42. |
| `ploeg_not_found` | 404 | Ploeg has no such Work Item, Run or Team in the Teams you can see. | Check the id, or ask for access to the Team that holds it. |
| `ploeg_filter` | 400 | A filter holds a value Ploeg does not take. | Choose a value the message names. |
| `ploeg_response` | 502 | Ploeg answered in a form this Unfold cannot read. | An administrator should check that Unfold and Ploeg are versions that work together. |
| `ploeg_response_size` | 502 | Ploeg sent more data than Unfold reads at once. | Narrow the view with a filter, or ask an administrator to check Ploeg. |
| `ploeg_facts_invalid` | 502 | Ploeg sent delivery facts this Unfold cannot read. | An administrator should check that Unfold and Ploeg are versions that work together. |
| `ploeg_transcript_invalid` | 502 | Ploeg sent a Run transcript this Unfold cannot read. | An administrator should check that Unfold and Ploeg are versions that work together. |
| `ploeg_unsupported` | 501 | The connected Ploeg version does not offer this yet. | Ask an administrator to update Ploeg. |
| `ploeg_step_unavailable` | 503 | The connected Ploeg does not serve this onboarding step yet, so Unfold sent it nothing. The message names the Ploeg release or record that adds it. | Use the configuration entry the Connections page shows for the step, or ask whoever installed Ploeg to upgrade it. |
| `budget_missing` | 409 | Ploeg reports no spend cap for the Team, so Unfold starts no readiness work for it and binds no List to it during onboarding. It sent Ploeg nothing. Hand-off from configured task sources is not affected. | Ask whoever installed Ploeg to set the Team's spend cap: executor.spendCap or the Team's own spendCap (the chart default is USD 20 a day), then check again on Settings → Connections. |
| `spend_cap_unconfirmed` | 409 | No Admin has confirmed the spend cap Ploeg reports now for the Team, so Unfold starts no readiness work for it and sent Ploeg nothing. | Confirm the cap on Settings → Connections, on the step that gets a repository ready or the Budget line under All checks, then try again. |
| `connection_token_personal` | 400 | The pasted ClickUp token or the ClickUp sign-in belongs to your own ClickUp account, so Ploeg removed the connection again and Unfold kept nothing. | Create the dedicated ClickUp member called Unfold, as Connect ClickUp explains, and paste that member's token or sign in as that member. |
| `source_bound` | 409 | Ploeg still routes this List to a Team through a binding, so the saved source is not removed. | Remove the List on Settings → Connections → Connect ClickUp, which removes the source too. |
| `tracker_unavailable` | 502 | Ploeg could not read the tracker for this connection just now, so the list of Lists could not be shown. | Try again in a minute. Ploeg keeps a failed read for ten seconds, so an immediate retry answers the same. |
| `capability_missing` | 422 | The tracker Ploeg reaches through this connection cannot list its containers or be connected this way. | Type the List id instead, or ask the person who installed Ploeg for a Ploeg release whose adapter offers it. |
| `unknown_connection` | 404 | Ploeg knows no tracker connection by this id that Unfold may read. | Ask the person who installed Ploeg to name the connection in readTrackers on Unfold's consumer, or reconnect ClickUp. |
| `connection_recorded` | 409 | Unfold has recorded this ClickUp connection, so it is removed together with the Lists that use it. | Choose Disconnect on Connect ClickUp. |
| `connection_held_by_ploeg` | 409 | Ploeg holds this tracker connection and its token, so it is not replaced or removed on Connect a tracker. | Replace or remove it on Settings → Connect ClickUp, which asks Ploeg. |
| `connection_not_ploeg` | 409 | This tracker connection is kept by Unfold, not by Ploeg. | Remove it on Connect a tracker instead. |
| `onboarding_state_invalid` | 400 | The ClickUp sign-in or the return from GitHub that came back was not started by you in this browser sign-in in the last ten minutes, or was already used, so Unfold relayed nothing to Ploeg. | Start Sign in to ClickUp or Connect GitHub again from Settings → Connections. |
| `onboarding_code_invalid` | 400 | ClickUp sent back no usable code, so Unfold relayed nothing to Ploeg. | Start Sign in to ClickUp again from Connect ClickUp. |
| `onboarding_base_url_missing` | 409 | Unfold does not know its own public address, so ClickUp could not send you back after signing in. | Ask an administrator to set baseUrl in the server configuration. |
| `repository_not_ready` | 409 | One of the repositories you chose is not ready for agents yet, so the List was not added. | Merge the repository's readiness pull request, or choose a ready repository, then add the List again. |
| `binding_not_found` | 404 | No repository is linked to this List, so there is nothing to check. | Add the List again on Connect ClickUp and choose its repository. |
| `binding_limit` | 409 | The Team takes tasks from as many Lists as its trackerBindings.max allows. | Choose another Team, or take a List off this one. |
| `binding_exists` | 409 | This List is already added for this Team with another repository. | Remove the List on Connect ClickUp first, then add it again. |
| `conflicts_with_static` | 409 | The installation's configuration already routes this List, so Ploeg made no binding and Unfold stored none. The message names the configured entry. | Nothing to do: the configuration wins. To manage the List from the screen, the person who installed Ploeg removes it from the configuration first. |
| `probe_failed` | 422 | Ploeg checked the ClickUp token or the List and a check failed, so nothing was stored. The answer lists each check. | Fix the failed check, for example share the List with the Unfold member, then try again. |
| `oauth_required` | 409 | This installation has a ClickUp OAuth application, so Ploeg takes no pasted token. | Use Sign in to ClickUp as the Unfold member on Connect ClickUp. |
| `method_not_allowed` | 409 | The installation does not allow this way of connecting ClickUp or GitLab: Ploeg's connections.allow does not list the method for the instance. | Use the other way the page offers, or ask the person who installed Ploeg to allow the method. |
| `already_connected` | 409 | Ploeg already holds a connection for this ClickUp account. | Use the connection that is there; Connect ClickUp lists it. |
| `connections_not_accepted` | 422 | Ploeg serves connections from the screen, but the installation has not opted in. | Hand the install value the message names to the person who installed Ploeg; the Installation line of Settings → Connections shows it. |
| `bindings_not_accepted` | 422 | Ploeg serves List bindings, but the Team does not accept them from the screen. | Hand the install value the message names to the person who installed Ploeg; the Installation line of Settings → Connections shows it. |
| `permission_required` | 403 | Ploeg refused because Unfold's consumer lacks the permission this step needs. | Hand the install value the message names to the person who installed Ploeg. |
| `person_claim_required` | 403 | Ploeg refused because your sign-in lacks a claim the installation asks for this step. | Ask the person who runs the identity provider to issue the claim the message names to you. |
| `person_token_required` | 403 | Ploeg connects an account, registers a repository or binds a List only for a person it can prove, and this Unfold has no single sign-on with a token exchange for Ploeg. | Ask the person who installed Unfold to set auth.oidc and ploeg.personTokens. Signing in with a password is not enough. |
| `ploeg_refused` | 400, 409, 422 | Ploeg refused the onboarding step without a code Unfold knows. | Read the message, which is Ploeg's own, and try again or ask whoever installed Ploeg. |
| `prepare_unavailable` | 409 | Ploeg does not report the repository as missing only its AGENTS.md (prepareAvailable is not true), so Unfold asked for no readiness pull request. An archived repository, a mirror or another readiness reason is not fixed by one. | Read the repository's readiness reason on Settings → Connections and fix that on the forge, or add an AGENTS.md by hand. |
| `prepare_in_progress` | 409 | Ploeg already has an open readiness Work Item or an open readiness pull request for the repository, so it admitted no second one. | Review and merge that pull request, or close it on the forge, then prepare the repository again. |
| `prepare_not_running` | 409 | No readiness Work Item runs for the repository, so there was nothing to cancel. | Check again on Settings → Connections to see where the repository stands. |
| `target_already_ready` | 409 | The repository is ready already: its base branch has an AGENTS.md, so there is nothing to prepare. | Bind a List to the repository instead. |
| `second_forge_unsupported` | 409 | This installation already pushes to another forge, and the Ploeg Unfold is built against is older than the release that serves repositories on several forges from one installation (Ploeg ADR-0192). Unfold sent Ploeg nothing. | Upgrade to an Unfold built against the Ploeg release the message names, or keep working with the forge the installation already uses. |
| `registration_not_accepted` | 422 | Ploeg serves runtime repository registration, but the installation has not opted in, so Ploeg registered nothing. | Hand the install value the message names to whoever installed Ploeg: targetRegistration.enabled with its connections and requireClaims. |
| `github_flow_refused` | 409, 410, 422, 429 | Ploeg refused to start or finish the GitHub connection. The message names Ploeg's reason, such as an expired attempt, a name already used, or an installation Ploeg already holds. | Do what the message says, then start Connect GitHub again. |
| `forge_address_refused` | 409 | The GitLab this installation names has an address Unfold adds no repository from: without HTTPS, on a port of its own, an IP address, or a name only a private network knows. Unfold sent Ploeg nothing. | Ask whoever installed Unfold to add the repositories in the configuration, or to give GitLab a public host name with HTTPS. |
| `approval_unavailable` | 409 | The GitLab this installation names does not let people approve Unfold: it has no application for it, or the application does not allow the device authorization grant or lacks a scope. | Connect with a token instead, or ask whoever installed Unfold to set the application up as Connect GitLab describes. |
| `approval_over` | 409 | Nobody approved Unfold in GitLab yet, or the approval ran out, was used or was withdrawn. | Choose Continue to GitLab and approve again. |
| `approval_unreachable` | 502, 503 | GitLab did not answer while Unfold asked for an approval, or read which groups the person who approved owns. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |
| `gitlab_flow_refused` | 409 | Ploeg refused to start or finish the GitLab connection. The message names Ploeg's reason, such as a token GitLab refused, a token without the api scope, or an instance Ploeg does not know. | Do what the message says, then connect GitLab again with a new token. |
| `connection_unavailable` | 503 | Ploeg's secret store or GitHub did not answer, so Ploeg stored nothing. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |
| `target_refused` | 422 | Ploeg refused to register the repository, so Unfold stored nothing. The message names Ploeg's reason. | Fix what the message names at the forge, then choose the repository again. |
| `routines_not_accepted` | 422 | This installation does not start Runs through a person's own Claude routine, so Ploeg changed nothing. | Ask whoever installed Ploeg to turn on PLOEG_CLAUDE_ROUTINES with the credential gateway (Ploeg ADR-0197), or work through the Team's other Roles. |
| `credential_gateway_required` | 409 | Ploeg starts a Run through a Claude routine only behind its credential gateway, which is not configured, so nothing started and the Run keeps waiting. | Ask whoever installed Ploeg to configure the credential gateway, then start the Work Item again. |
| `no_routine_team` | 409 | No Role of this Team starts its Runs through a Claude routine, so there is nothing to connect for it. | Connect your routine only for a Team whose Role starts Runs through one. |
| `routine_not_registered` | 404, 409 | You have no Claude routine connected for this Team, so Ploeg started nothing or had nothing to remove. | Connect your routine under Settings › Connections, then start the Work Item again. |
| `routine_rate_limited` | 429 | Your routine was started as often this hour as Anthropic allows, with some room Ploeg keeps below that, so nothing started. | Try again in the next hour. |
| `routine_token_refused` | 409 | Anthropic refused your routine's token because it was rotated or the API trigger was deleted, so the Run ended stuck. | Paste the current fire URL and token under Settings › Connections, then start the Work Item again. |
| `routine_not_found` | 409 | Anthropic has no routine or API trigger at the fire URL you connected, so the Run ended stuck. | Check the routine in claude.ai, connect its current fire URL under Settings › Connections, then start the Work Item again. |
| `routines_unavailable` | 503 | Anthropic's routines service could not start the session, so the Run ended stuck. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |
| `routine_fire_unrecorded` | 503 | Your routine started a session, but Ploeg could not record the start, so the session is never tied to the Run and the Run ended stuck. | Stop that session in claude.ai, then start the Work Item again. |
| `routine_session_unrecorded` | 503 | Your routine started a session, but Ploeg could not record it on the Run, so the Run ended stuck. | Stop that session in claude.ai, then start the Work Item again. |
| `invalid_fire_url` | 400 | The fire URL is not the address of a routine's API trigger, so nothing was sent or Ploeg stored nothing. | Copy the fire URL from the routine's API trigger in claude.ai; it ends in /v1/claude_code/routines/trig_…/fire. |
| `invalid_token` | 400 | The token is not one line of 16 to 512 printable characters, so nothing was sent or Ploeg stored nothing. | Paste the token claude.ai showed when you added the API trigger, or add a new trigger to get a new one. |
| `secret_store_unavailable` | 503 | Ploeg's secret store did not answer, so Ploeg could not keep or read the routine's token and nothing changed. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |
| `credential_gateway_team` | 409 | Ploeg does not let a person's own client or routine start this Team's Runs, because the Team runs behind its credential gateway, so nothing started and the Run keeps waiting. | Ask whoever installed Ploeg how this Team's Runs start. |
| `forge_unavailable` | 409, 503 | Ploeg cannot use the Work Item's repository host for this now, so nothing changed. With 409 it cannot let a session started outside it push there; with 503 it could not open the pull request for work you handed in. | Ask whoever installed Ploeg to check the forge for Claude sessions. |
| `team_without_sponsor` | 409 | The Team has no sponsor, the person its Runs act for, so Ploeg runs nothing for it. | Ask whoever installed Ploeg to name the Team's sponsor. |
| `spend_cap_reached` | 409 | Starting the Run would take the Team over its spend cap for this period, so nothing started. | Try again in the next period, or ask whoever installed Ploeg to raise the cap. |
| `unavailable` | 503 | Ploeg could not read or record what the request needs, so nothing changed. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |
| `execution_forbidden` | 403 | Unfold's consumer may not start Runs in this Ploeg, so it cannot connect or start a Claude routine. | Ask whoever installed Ploeg to give Unfold's consumer execute. |
| `spend_cap_changed` | 409 | The spend cap you confirmed is not the one Ploeg reports now for the Team, so nothing was recorded. | Reload Settings → Connections, read the cap Ploeg reports now and confirm that one. |
| `ploeg_admission_unsupported` | 501 | The connected Ploeg version cannot take Work Items from Unfold. | Ask an administrator to update Ploeg. |
| `ploeg_notes_unsupported` | 501 | The connected Ploeg version cannot take notes for running work. | Ask an administrator to update Ploeg. |
| `ploeg_answers_unsupported` | 501 | The connected Ploeg version cannot store answers to questions. | Ask an administrator to update Ploeg. |
| `ploeg_demo` | 409 | The deterministic demo runs no agents, so this action has nothing to act on. | Connect a real Ploeg to do this. |
| `ploeg_command` | 400 | The command id is missing or malformed. | Send the action again from the Unfold page; it adds the command id. |
| `ploeg_decision` | 400 | A rejection needs a reason of at most 4096 characters. | Write a shorter reason, or add one. |
| `ploeg_decision_conflict` | 409 | The Work Item is not in a state this decision applies to. | Reload the page to see where it stands now, then decide again. |
| `ploeg_decision_forbidden` | 403 | Unfold's credential for Ploeg may not admit this kind of work. | Ask an administrator to give Unfold's Ploeg credential execute permission. |
| `ploeg_cancel_body` | 400 | The connected Ploeg version takes no reason with a cancel. | Cancel without a reason, or ask an administrator to update Ploeg. |
| `ploeg_requeue` | 400 | The restart does not fit what Ploeg allows. | Restart only a Work Item that needs you, went stale or waits for review, with the values the message names. |
| `ploeg_note` | 400 | Ploeg refused the note. | Write a note of 1 to 4096 characters. |
| `ploeg_answer` | 400 | Ploeg refused the answer. | Write an answer of 1 to 4096 characters. |
| `ploeg_question` | 400 | The question id is not one Ploeg uses. | Answer the question from the Work Item page. |
| `ploeg_question_not_found` | 404 | The Work Item has no open question with this id. | Reload the Work Item; the question may already be answered. |
| `ploeg_forge_login` | 403 | Your forge login is not linked, so Unfold cannot tell which Run Cards are yours. | Link your forge account under Settings › Connections. |
| `team_forbidden` | 403 | You chose a Team you have no access to. | Choose one of your Teams. |
| `team_not_found` | 404 | There is no such Team among your Teams. | Choose a Team from the list. |
| `context_empty` | 400 | The context file is empty. | Choose a file with content. |
| `context_name` | 400 | The context file name is not allowed. | Name the file with 1 to 200 characters, without folders or control characters. |
| `context_note` | 400 | The note on the context file is longer than 500 characters. | Shorten the note. |
| `context_too_large` | 413 | The context file is larger than 20 MiB. | Upload a smaller file. |
| `transcript_cursor` | 400 | The transcript cursor is not one Unfold gave out. | Reload the transcript from the start. |
| `comment_invalid` | 400 | The comment request names no Work Item or comment key. | Send it again from the Work Item page. |
| `judgement_not_found` | 404 | The Run has no judgement with this id. | Reload the Run health panel. |
| `course_alert_not_found` | 404 | Nothing calls a person on this Run any more: the agent found its way back, the Run ended or somebody answered already. | Reload the Work Item. |
| `course_verdict` | 400 | The verdict on the alert is not right or fine. | Say right or fine. |
| `tripwire_hit_not_found` | 404 | The Work Item has no tripwire hit with this id. | Reload the Work Item. |
| `tripwire_verdict` | 400 | The verdict on the tripwire hit is not right or wrong. | Say right or wrong. |
| `run_logs_alias` | 422 | Unfold cannot search the logs of this Run. | Read the Run's logs in your log store directly. |
| `run_logs_cursor` | 400 | The log cursor is not one Unfold gave out. | Reload the logs from the start. |
| `run_logs_too_large` | 502 | The log store sent more than 8 MiB for this Run. | Narrow the time range, or read the logs in your log store. |
| `run_logs_unavailable` | 502, 503 | The log store could not be reached. | Try again in a minute. If it keeps failing, an administrator must check the log store connection. |
| `cards_facts_unavailable` | 503 | Ploeg does not supply the delivery facts Run Cards need. | Ask an administrator to update Ploeg or connect its delivery facts. |
| `invalid_admission` | 400 | Ploeg refused the new Work Item. | Give it a title of at most 200 characters and a brief. |
| `budget_above_limit` | 400, 409 | The budget is above what Unfold may give a Work Item. | Choose a smaller Size or budget. |
| `unknown_target` | 404, 409 | Ploeg has no registered repository with that key. | Choose a repository from Connections. |
| `unknown_agent` | 404 | The Team does not offer the agent you chose. | Choose an agent from the list, or leave the choice to the Team. |
| `harness_not_allowed` | 422 | The Team does not offer the agent you chose any more. | Choose another agent, or leave the choice to the Team. |
| `harness_unqualified` | 422 | The Team allows only agents Ploeg has qualified, and this one is not. | Choose another agent, or leave the choice to the Team. |
| `too_many_versions` | 409 | More agents were chosen than can build one task. | Choose fewer agents. |
| `version_source_not_found` | 422 | The task another agent should build too is not in Ploeg. | Start the work again. |
| `version_mismatch` | 422 | Another agent can only build the same task, for the same Team and repository. | Start the work again. |
| `version_limit` | 409 | The task already has the most versions Ploeg allows. | Compare the versions there are and go on with one. |
| `nothing_to_choose` | 409 | One agent builds this task, so there is no version to choose. | Reload the page to see where it stands now, then decide again. |
| `version_without_pull_request` | 409 | The version you chose has no pull request yet. | Choose it once it has one, or choose another version. |
| `version_merged` | 409 | A version of this task is merged already. | Reload the page to see where it stands now, then decide again. |
| `version_taken_back` | 409 | Somebody took this task back from Ploeg. | Assign the task to the Team again to go on with it. |
| `choice_replaced` | 409 | Somebody chose another version of this task since. | Reload the page to see where it stands now, then decide again. |
| `version_not_opened` | 502 | The forge did not let Ploeg open the pull request of the chosen version again, so nothing changed. | Look at the pull request on the forge, then choose the version once more. |
| `ploeg_choice_unsupported` | 501 | The connected Ploeg version cannot go on with one version before it is merged. | Merge the pull request you want on the forge, or ask an administrator to update Ploeg. |
| `no_answer_to_take` | 409 | The Work Item does not wait on an agent's answer any more. | Reload the page to see where it stands now, then decide again. |
| `ploeg_answer_taken_unsupported` | 501 | The connected Ploeg version cannot finish work on an answer. | Finish the task in its tracker, or cancel the work, and ask an administrator to update Ploeg. |
| `target_not_ready` | 409 | The repository is registered but not ready. | Open Connections to see why and fix it. |
| `team_not_dispatched` | 409 | The Team has no Plan, so Ploeg cannot run work for it. | Ask an administrator to give the Team a Plan in Ploeg. |
| `request_conflict` | 409 | Ploeg already admitted a different Work Item under this request. | Send the form again. |
| `dispatch_unavailable` | 503 | Ploeg's dispatch is off, so it takes no new work. | Try again later, or ask an administrator to turn dispatch on. |
| `pool_above_limit` | 409 | The restart may cost more than Unfold may ask of Ploeg. | Raise maxBudgetUsd of Unfold's consumer in Ploeg, or assign the task to the Team again in the tracker. |
| `not_requeueable` | 409 | Ploeg restarts only a Work Item that needs you, went stale or waits for review, and has no open Shift. | Reload the page to see where it stands now, then decide again. |
| `state_changed` | 409 | The Work Item changed since you looked. | Reload the page to see where it stands now, then decide again. |
| `operator_owned` | 409 | A workbench session drives this Work Item. | Act on that session instead. |
| `command_conflict` | 409 | Ploeg already took a different command under this id. | Reload the page to see where it stands now, then decide again. |
| `question_unanswered` | 409 | Another question of the same Round still waits for an answer. | Answer it too, then resume. |
| `nothing_to_resume` | 409 | Ploeg has no Round to resume for this Work Item. | Start it over instead. |
| `shift_changed` | 409 | Ploeg started a new attempt since you looked, so nothing was changed. | Look again and act on the new attempt if you still want to. |
| `work_item_terminal` | 409 | The Work Item is no longer running, so the note was not saved. | Reload the page to see where it stands now, then decide again. |
| `already_answered` | 409 | Someone already answered this question. | Reload to read their answer. |
| `already_claimed` | 409 | The Run was already started. | Open the Work Item to follow it. |
| `not_your_run` | 403, 409 | This Run waits for another person. | Only the person it acts for can start it, or give it to the agent. |
| `person_unknown` | 409 | Ploeg does not know which person this Run acts for. | An administrator must map the tracker user to a person. |
| `no_client_run` | 404, 409 | No Run of this Work Item waits for your Claude Code. | Open the Work Item to see what it waits for. |
| `no_target` | 409 | The Work Item has no repository yet. | Give it a repository in its tracker, then start it. |
| `team_at_capacity` | 409 | The Team already runs as many Runs as it may. | Try again when one finishes. |
| `snooze_key` | 400 | The snooze names neither a Work Item nor a task. | Snooze from the Now page; it names the item for you. |
| `snooze_kind` | 400 | The snooze kind is not snooze or dismiss. | Choose snooze or dismiss. |
| `snooze_until` | 400 | The snooze length is not 1d, 1w or change. | Choose 1d, 1w or change. |
| `snooze_fingerprint` | 400 | The snooze fingerprint is empty or longer than 200 characters. | Snooze from the Now page; it sends the fingerprint for you. |
| `snooze_dismiss` | 400 | Only a task Ploeg could not start can be dismissed. | Snooze it instead. |

## Take-over and hand-off

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `nothing_running` | 409 | Nothing of this Work Item runs now, so there is nothing to take over. | Reload the page to see where it stands now, then decide again. |
| `run_client_carried` | 409 | This Run already runs in its person's own Claude Code. | Ask that person to stop it. |
| `yield_unsupported` | 409 | The Run's harness cannot stop at a safe point. | Cancel the Work Item and start it again instead. |
| `take_over_pending` | 409 | Someone already took this Work Item over. | Reload to see who holds it. |
| `person_forbidden` | 403 | This Work Item acts for another person. | Only they, or an administrator acting for them, can take it over. |
| `taken_over_by_another` | 409 | Another person took this Work Item over. | Only they, or an administrator acting for them, can hand it back or restart it. |
| `correction_note` | 400 | The correction is empty or longer than 4096 characters. | Say in a few words what the agent should do instead. |
| `correction_pending` | 409 | A correction is already on its way to this agent. | Wait until the agent goes on, then correct it again. |
| `cockpit_app` | 400 | The app that asked for work to open is not one Unfold opens work in. | Update the Unfold plugin in that app. |
| `cockpit_machine` | 400 | The app that asked for work to open named its computer in a way Unfold does not take. | Update the Unfold plugin in that app. |
| `cockpit_result` | 400 | The app did not say whether it opened the work. | Update the Unfold plugin in that app. |
| `cockpit_not_listening` | 409 | The app on that computer no longer listens to Unfold. | Open the app on that computer, then press the button again. |
| `cockpit_nothing_to_open` | 409 | The Work Item has no branch to open yet. | Wait until an agent pushed its first change, then open it again. |
| `cockpit_busy` | 429 | As much of your work is already being opened as Unfold takes at once. | Wait a minute, then press the button again. |
| `own_work_input` | 400 | A field of the work you do yourself is missing, too long or not in the form Unfold takes. | Correct the value the message names and send it again. |
| `own_work_nowhere` | 409 | You have no Team yet, or Ploeg knows no repository you can reach. | Ask an administrator for a Team, or connect a repository under Connections. |
| `own_work_target` | 400 | Unfold cannot tell from this task in which repository you work. | Choose the repository and send the form again. |
| `ploeg_own_work_unsupported` | 501 | The connected Ploeg version cannot keep track of work a person does themselves. | Ask an administrator to update Ploeg. |
| `invalid_own_work` | 400 | Ploeg refused the title or the branch name of the work you do yourself. | Use a title of at most 200 characters and a branch name that git takes. |
| `invalid_pull_request` | 400 | The request names no pull request. | Give the number of the pull request, such as 57. |
| `agents_work_on_it` | 409 | Agents work on this Work Item or are about to. | Take control or cancel it first, then do it yourself. |
| `awaits_review` | 409 | An agent's pull request for this Work Item waits for a person. | Review that pull request, or send it back. |
| `another_persons_work` | 409 | Somebody else does this Work Item themselves. | Ask them, or assign the task to Ploeg to go on without them. |
| `not_own_work` | 409 | Nobody does this Work Item themselves any more. | Reload the page to see where it stands now, then decide again. |
| `no_pull_request` | 409 | Ploeg sees no open pull request of this work yet. | Push the branch and open a pull request, or name its number. |
| `review_running` | 409 | Ploeg is reading the pull request now. | Wait until that is done, then try again. |
| `pull_request_taken` | 409 | That pull request belongs to another Work Item. | Name another pull request, or go on from that Work Item. |
| `pull_request_not_open` | 409 | That pull request is merged or closed. | Name an open one. |
| `pull_request_from_fork` | 422 | That pull request comes from a fork, which Ploeg cannot read. | Push the branch to the repository itself and open the pull request from there. |
| `pull_request_not_found` | 404 | The repository has no pull request with that number. | Check the number on the forge. |
| `team_cannot_review` | 422 | This Team has nobody who reads a pull request, so Ploeg cannot review it. | Ask a person to read it, or an administrator to give the Team a reviewer. |
| `own_work` | 409 | A person does this Work Item themselves, so agents do not start on it. | Ask that person to hand it over. |
| `nothing_to_hand_back` | 409 | Nobody holds this Work Item after a take-over. | Reload the page to see where it stands now, then decide again. |
| `ploeg_take_over` | 400 | The take-over named no attempt. | Take it over again from the Work Item page. |
| `ploeg_take_over_unsupported` | 501 | The connected Ploeg version cannot hand a running Run to a person. | Ask an administrator to update Ploeg. |
| `no_computer_run` | 409 | No step of this Work Item waits for your own computer. | Reload the page to see where it stands now, then decide again. |
| `own_computer_not_offered` | 409, 422 | This step cannot run on your own computer: the Team, the step or its harness does not allow it. | Run it on the cluster, or ask the person who installed Ploeg to allow your Team this. |
| `own_computer_versions` | 409 | Several agents build this task, and your own computer runs one. | Choose one agent, or leave the work to the cluster. |
| `own_computer_off` | 409 | This Unfold has no way from your computer to Ploeg. | Ask the person who runs Unfold to set ploeg.computerGateway, or run the step on the cluster. |
| `own_computer_only` | 403 | A step on your own computer is started there. | Press Run it here in the Unfold panel of your cockpit, or type /unfold:work. |
| `already_running` | 409 | This step runs on your computer already. | Stop it there before you start it again. |
| `team_full` | 409 | This Team runs as many agents as it may. | Start this one when another has finished. |
| `ploeg_claim_unsupported` | 501 | The connected Ploeg version cannot hand a Run to your own Claude Code. | Ask an administrator to update Ploeg. |
| `claim_not_found` | 404 | Unfold holds no claim of yours for this Run. | Start it again with /unfold:start. |
| `claude_session_conflict` | 409 | Ploeg already recorded another session for this Run. | Continue in that session, or start the Run again. |
| `claude_session_id` | 400 | The session id is not one Claude Code printed. | Copy the session_… or cse_… id Claude Code printed. |
| `claude_session_refused` | 502, 503 | Ploeg refused to record the session. | Try again in a minute. If it keeps failing, an administrator must check Unfold's Ploeg credential. |
| `run_id` | 400 | The request names no Run. | Name the Run you claimed. |
| `run_not_running` | 409 | The Run stopped, so its session cannot be recorded. | Start the Run again. |
| `start_input` | 400 | A field of the start request is missing or too long. | Correct the value the message names and send it again. |
| `digest_window` | 400 | The digest window is not 7d or 30d. | Use window=7d or window=30d. |
| `uptake_window` | 400 | The window is not 24h, 7d or 30d. | Use window=24h, window=7d or window=30d. |
| `usage_period` | 400 | The usage period is not month or 30d. | Use period=month for this UTC month or period=30d for the last 30 days. |
| `work_item_id` | 400 | The Work Item id is not a whole number. | Use the id as Unfold shows it, such as 42. |
| `handoff_not_linked` | 409 | This session is not linked to that Work Item. | Link it first, then hand it off. |
| `handoff_context` | 400 | The branch or commit ids sent with the hand-off are not in the form Git uses. | Send branch names and full 40-character commit ids, or leave them out. |
| `handoff_unavailable` | 409 | This session cannot be handed off now. | Follow the reason the message names. |
| `handoff_confirmation` | 400 | A fact sent to confirm the hand-off is missing or not in the expected form. | Run /unfold:handoff again from an up-to-date plugin. |
| `handoff_changed` | 409 | Ploeg now names another Team or budget for this Work Item than the preview you confirmed. | Run /unfold:handoff again and confirm the new preview. |
| `confirmation_limit` | 429 | You hold 20 unused hand-off confirmations. | Send one of the previews, or wait 15 minutes for them to expire. |
| `plugin_update_required` | 403 | The hand-off carries a confirmation Unfold did not issue, as Claude Code plugin 0.17.0 and older send. | Update the plugin with /plugin update unfold, then run /unfold:handoff again. |
| `confirmation_unknown` | 403 | Unfold issued no such hand-off confirmation to you. | Run /unfold:handoff again. |
| `confirmation_used` | 403 | This hand-off confirmation was already used. | Run /unfold:handoff again to hand over again. |
| `confirmation_expired` | 403 | This hand-off confirmation is older than 15 minutes. | Run /unfold:handoff again. |
| `confirmation_mismatch` | 403 | What the hand-off sends is not what the preview you confirmed showed. | Run /unfold:handoff again and confirm what it shows. |

## Asks and chat

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `ask_question` | 400 | The question is empty or too long. | Type a question within the length the message names. |
| `ask_request` | 400 | The Ask chose both to ask a model and to read only the record. | Choose askModel or recordOnly, not both. |
| `ask_needs_model` | 409 | The record does not answer the question, and only a model could. | Ask again and allow a model; it spends from the Ask Allowance. |
| `ask_unavailable` | 503 | Asking needs a connected Ploeg and model gateway, and one of them is not available. | Try again in a minute, or ask an administrator to configure them. |
| `ask_unconfigured` | 409 | Ploeg has no Ask model for this Team. | Ask an administrator to set one in Ploeg. |
| `ask_replayed` | 409 | Ploeg already issued a key for this Ask. | Ask again. |
| `dictation_off` | 404 | This workbench has no model that writes down speech. | Type it instead, or ask an administrator to set dictation in the configuration. |
| `dictation_silent` | 422 | The recording holds no words the model could hear. | Check that the right microphone is on and try once more, or type it. |
| `dictation_failed` | 502 | The model that writes down speech did not answer, refused or gave something Unfold cannot read. | Try once more, or type it. An administrator finds the reason in the log line dictation.failed. |
| `dictation_timeout` | 504 | Writing down the recording took longer than this workbench allows. | Say it in shorter pieces, or type it. |
| `chat_message` | 400 | Ploeg refused the chat message. | Keep it under 4,000 characters. |
| `chat_unconfigured` | 409 | Ploeg has no chat model for this Team. | Ask an administrator to set one in Ploeg. |
| `chat_conflict` | 409 | Ploeg already holds a different message under this chat id. | Send it again as a new message. |
| `chat_replayed` | 409 | Ploeg already issued a key for this chat message. | Send it again as a new message. |
| `chat_unavailable` | 503 | Ploeg's model gateway is not available, so the message was not sent. | Try again in a minute. |
| `chat_block_unconfirmed` | 503 | Ploeg could not confirm that the message's model key is blocked. | Try again in a minute before you send more. |

## Tasks and trackers

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `source_not_found` | 404 | There is no such task connection. | Choose a connection from the Tasks page. |
| `source_unavailable` | 409 | The task connection is no longer configured for this repository. | Ask an administrator to configure it again. |
| `source_owner_unavailable` | 403 | The person who imported the task no longer has tracker access. | Import the task again under your own linked account. |
| `ticket_invalid` | 400 | The ticket has no title, or its title or text is too long. | Correct what the message names. |
| `ticket_unsupported` | 422 | Unfold cannot make tickets in this tracker yet. | Make the ticket in the tracker, or choose a List in another one. |
| `ticket_refused` | 502 | The tracker did not make the ticket. | Read the message: it names what the tracker asks for. |
| `task_not_found` | 404 | The tracker has no such task, or the workbench token cannot see it. | Check the task id, or give the token access to the project. |
| `task_id_invalid` | 400 | The task id is not in the tracker's own form. | Use the tracker's own task id or issue number. |
| `task_page_invalid` | 400 | The task page is outside 1 to 1000. | Choose a page between 1 and 1000. |
| `task_page_expired` | 409 | Jira pages through results in order, and the page you asked for is too far from the last one Unfold read. | Start again from the first page of the task list. |
| `task_page_missing` | 404 | Jira has no page that far into the task list. | Start again from the first page of the task list. |
| `task_site_unknown` | 502 | Unfold has not yet read the address of this Jira site. | Open the task list first, then open the task again. |
| `task_outside_source` | 404 | The task is outside the project or list this connection reads. | Choose a task from the configured project. |
| `task_is_pull_request` | 422 | The number names a pull request, not an issue. | Choose an issue. |
| `task_changed` | 409 | The task changed after you opened it. | Reload the task and review the current version. |
| `task_moved` | 409 | Jira answered with a different issue key: the issue moved to another project or was renamed. | Open the task again from the task list. |
| `task_closed` | 409 | The task is closed. | Reopen it in the tracker, or choose an open task. |
| `task_in_use` | 409 | A session already works on this task. | Open that session, or finish it first. |
| `tracked_task` | 409 | A task from a tracker runs again only after a fresh import. | Import the task again from its tracker. |
| `tracked_execution_binding` | 409 | The task's link to Ploeg is out of date. | Reload the task before importing or starting it. |
| `task_binding_changed` | 409 | The task or its Ploeg Work Item changed after you looked. | Reload the task and review it before you start. |
| `task_binding_conflict` | 409 | The Ploeg Work Item for this task changed, is taken, or already ran. | Open the Work Item before you start a new session. |
| `task_binding_missing` | 409 | Ploeg has no Work Item for this task in this connection's scope. | Check the task's assignment in the tracker. |
| `task_binding_unavailable` | 503 | Ploeg could not confirm the task's Work Item. | Reload, then try again. |
| `task_binding_unconfigured` | 409 | This task connection has no registered Ploeg tracker target; for a source saved from the screen, no Ploeg route covers its project. | Ask an administrator of this workbench to fix its configuration. |
| `handoff_active` | 409 | The task is already handed to a Team. | Take it back from that Team first, or follow its work. |
| `handoff_started` | 409 | Ploeg already started on the task. | Cancel it from the Work Item page instead. |
| `handoff_team` | 404 | You cannot hand the task to that Team. | Choose a Team the Tasks page offers. |
| `handoff_unsupported` | 422 | This tracker does not support handing tasks to Ploeg. | Use a tracker the message names. |
| `handoff_unverified` | 503 | Unfold could not check with Ploeg whether the task is already handed off. | Try again in a minute. |
| `handoff_assignee_unknown` | 502 | The tracker has no user the Team can be assigned as. | An administrator must check the Team's tracker user in Ploeg. |
| `task_source_unknown` | 404 | No task connection holds this task. | Open the task from the Tasks page. |
| `lookup_unsupported` | 400 | Unfold cannot look up tasks of this tracker. | Use a tracker the message names. |
| `task_credentials_rejected` | 502 | The tracker refused the workbench's token. | An administrator must renew the token or give it the permissions the message names. |
| `github_app_key_unreadable` | 502 | The GitHub App's private key is missing or is not a PEM RSA private key. | An administrator must mount the App's private key where githubApp.privateKeyEnv or privateKeyFile points. |
| `github_app_rejected` | 502 | GitHub refused the request signed with the GitHub App's key. | An administrator must check githubApp.appId and that the private key belongs to that App and is not revoked. |
| `github_app_not_installed` | 502 | The GitHub App is not installed on the configured repository. | An administrator must install the App on that repository, or correct githubApp.installationId. |
| `github_app_permissions_missing` | 502 | The GitHub App installation lacks a permission Unfold asks for. | An administrator must give the App Issues read and write, Metadata read and Contents read, and accept them on its installation. |
| `github_app_grant_too_wide` | 502 | GitHub granted a token wider than Unfold asked for, so Unfold did not use it. | An administrator must check the App installation; Unfold asks for one repository with Issues write, Metadata read and Contents read. |
| `task_write_forbidden` | 502 | The workbench's tracker token may not change this task. | An administrator must give the token the permissions the message names. |
| `task_write_conflict` | 409 | The tracker refused the change because the task changed meanwhile. | Reload the task and try again. |
| `task_rate_limited` | 503 | The tracker is limiting how often Unfold may ask with this account. | Wait the seconds the message names, then try again. Unfold does not ask the tracker again until then. |
| `setup_unsupported` | 404 | This tracker cannot be set up by name on this workbench. | Ask an administrator of this workbench to fix its configuration. |
| `setup_unlinked` | 409 | Setting up a tracker connection by name needs your own account on that tracker, and you have not linked one. | Link the tracker under Settings › Connections, then come back. |
| `setup_scope_invalid` | 400 | The container named is not one Unfold can look inside. | Choose it again from the list. |
| `connection_invalid` | 400, 409 | A field of the tracker connection or task source is missing, holds a value Unfold does not accept, or goes over a limit. | Correct the value the message names and send it again. |
| `connection_token_invalid` | 400 | The pasted value is not a token of the kind this tracker or forge issues. Unfold sent it nowhere. | Copy the whole token again from the tracker or forge, without spaces, and paste it. |
| `connection_token_rejected` | 400 | The tracker refused the pasted token, so Unfold did not store it. | Generate a new token while signed in to the tracker as the account Unfold acts as, then paste it again. |
| `connection_token_missing` | 409 | No token is stored for this tracker connection, for example after a Tenant import, so a connection check reports it and Unfold cannot hand tasks off with it. | An administrator pastes the token again under Replace token on Connect a tracker. |
| `connection_exists` | 409 | This Tenant already has a connection to this tracker. | Replace the token of the existing connection instead of adding a second one. |
| `connection_not_found` | 404 | There is no such tracker connection, or it is outside what your account may see. | Reload Connect a tracker to see the connections there are. |
| `connection_in_use` | 409 | Task sources still read with this tracker connection, or registered repositories still use this forge connection, so it cannot be removed. | Remove the task sources or repositories the message names first, then remove the connection. |
| `source_exists` | 409 | Another task source already reads this project. | Use the task source the message names, or remove it first. |
| `source_read_only` | 409 | This task source is in the server configuration, so it cannot be changed or removed from the screen. | Ask an administrator to change the server configuration. |
| `repository_invalid` | 400, 409 | A field of the repository is missing, holds a value Unfold does not accept, or goes over a limit. | Correct the value the message names and send it again. |
| `repository_exists` | 409 | This Tenant already has a repository with this forge host and owner/name. | Use the repository that is there, or remove it first. |
| `repository_not_found` | 404 | There is no such repository, or it is outside what your account may see. | Reload the page to see the repositories there are. |
| `repository_read_only` | 409 | This repository is in the server configuration, so it cannot be changed or removed from the screen. | Ask an administrator to change the server configuration. |
| `repository_in_use` | 409 | Lists or other task sources added from the screen still send tasks to this repository, so it cannot be removed. | Remove the ones the message names or point them at another repository first, then remove the repository. |
| `task_timeout` | 504 | The tracker did not answer in time. | Try again in a minute. |
| `task_unreachable` | 502 | The tracker could not be reached. | Try again in a minute. If it keeps failing, an administrator must check its address. |
| `task_redirect_refused` | 502 | The tracker redirected Unfold elsewhere, which Unfold refuses. | An administrator must update the tracker's API address. |
| `task_response_invalid` | 502 | The tracker answered in a form Unfold cannot read. | Try again. If it keeps failing, an administrator must check the tracker's API address. |
| `task_response_too_large` | 502 | The tracker sent more than Unfold reads at once. | Shorten the task, or choose another one. |
| `task_sensitive_response` | 502 | The tracker put a credential in a task link, so Unfold refused to import it. | Remove the credential from the task in the tracker. |
| `task_service_failed` | 502 | The tracker failed to finish the request. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |

## Refinements

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `refinement_invalid` | 400 | A field of the refinement, its Epics or its Stories is missing, holds a value Unfold does not accept, or goes over a limit. | Correct the value the message names and send it again. |
| `refinement_not_found` | 404 | There is no such refinement, or it is outside what your account may see. | Reload Refine to see the prototypes there are. |
| `refinement_file_not_found` | 404 | This file is not in the material. | Reload the page to see where it stands now, then decide again. |
| `refinement_question_not_found` | 404 | This question is gone, because everything was read again. | Reload the page to see where it stands now, then decide again. |
| `refinement_entry_not_found` | 404 | This point is gone, because everything was read again. | Reload the page to see where it stands now, then decide again. |
| `refinement_story_not_found` | 404 | This Story is gone, because the work was divided again. | Reload the page to see where it stands now, then decide again. |
| `refinement_wish_not_found` | 404 | A colleague removed this wish, or everything was read again. | Reload the page to see where it stands now, then decide again. |
| `refinement_wish_unfinished` | 409 | The model did not work this wish out yet, so there is nothing to take in. | Have it worked out first. |
| `refinement_wish_taken` | 409 | The Stories of this wish are in the scope. | Take the wish out again first. |
| `refinement_wish_started` | 409 | A Story of this wish has a ticket or work that started, so the wish cannot leave as a whole. | Leave its Stories out one by one. |
| `refinement_wish_kept` | 409 | This point was put back into the first version, so it is no wish on top of it. | Leave it out of the first version first. |
| `refinement_wish_known` | 409 | This point is among the wishes already. | Look at that wish. |
| `refinement_wishes_full` | 409 | The prototype has as many wishes as Unfold keeps. | Remove a wish first. |
| `refinement_working` | 409 | The model is still working on this prototype. | Wait until it is done, or stop it. |
| `refinement_empty` | 409 | There is nothing to read yet. | Drop the prototype in first. |
| `refinement_unread` | 409 | The material has not been read yet. | Have it read first, then make the Stories. |
| `refinement_undivided` | 409 | There are no Epics yet. | Have the Stories made first. |
| `refinement_written` | 409 | Every Story is written already. | Change a Story, or divide the work again. |
| `refinement_fresh` | 409 | Every Story goes by the answers as they are now. | Reload the page to see where it stands now, then decide again. |
| `refinement_paired` | 409 | No two Stories wait for a change: they go together, or the model tried the change already. | Reload the page. Change a Story yourself, or leave both as they are. |
| `refinement_approved` | 409 | Some Stories are approved, and this would replace them. | Take their approval off first. |
| `refinement_story_changed` | 409 | A colleague changed this Story after you opened it. | Reload the page, read what changed, then make your change. |
| `refinement_story_unfinished` | 409 | The Story is not written, has no checks, or rests on an answer that changed, so it cannot be approved. | Write it out or bring it up to date first. |
| `refinement_story_unapproved` | 409 | Work starts on, and tickets are made of, approved Stories only. | Approve the Story first. |
| `refinement_board_invalid` | 400 | The List, the ticket type, a field value or the choice of Stories is missing or does not exist on the tracker any more. | Correct the value the message names and send it again. |
| `refinement_board_archived` | 409 | The chosen List is archived on the tracker. | Choose another List, or bring it back there first. |
| `refinement_board_busy` | 409 | Tickets for these Stories are being made right now. | Wait a moment and look again. |
| `refinement_board_refused` | 502 | The tracker refused to make or change a ticket. The tickets that were made stay. | Read what the message says, ask for access to the List or link another account, and press the button again. |
| `stopped` | 409 | Somebody stopped the model. What it wrote is kept. | Go on when you are ready. |
| `refiner_off` | 409 | No model is set for reading prototypes. | An administrator adds one under refiner in the settings of Unfold. |
| `refinement_file_ended` | 410 | The text of this file from the knowledge source was removed on its end date. | Take it along from the source again. |
| `refiner_not_cleared` | 409 | This model may not read what somebody took along from the knowledge source. | Choose a model that may, or take those files out of the material. |
| `knowledge_invalid` | 400 | The client, the search or the choice of items is missing, unknown or over a limit. | Correct the value the message names and send it again. |
| `knowledge_off` | 409 | No knowledge source is set. | An administrator adds one under knowledge in the settings of Unfold. |
| `knowledge_sign_in` | 409, 502 | Unfold cannot show the knowledge source who you are. | Sign out and sign in again with single sign-on. If that does not help, ask an administrator to check knowledge.personTokens. |
| `knowledge_other_client` | 409 | The material holds knowledge about another client. | Take those files out first, or start another prototype. |
| `knowledge_refused` | 403, 502 | The knowledge source does not let your account in, or could not answer this question. | Read what the message says, or ask whoever runs the source for access. |
| `knowledge_busy` | 429 | You asked the knowledge source more than it allows in a minute. | Wait a minute, then try again. |
| `knowledge_unreachable` | 502 | The knowledge source did not give a usable answer. | Try again in a minute. |
| `refiner_gone` | 409 | The model that read this material is no longer set. | Read the material again with another model. |

## Estimates

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `estimate_changed` | 409 | The amount, the dates or the work changed after you opened the page, so Unfold did not keep that you opened a contract with what they were. | Reload the estimate and open the contract again. |
| `estimate_invalid` | 400 | A field of the estimate, or of how the Tenant estimates, is missing, holds a value Unfold does not accept, or goes over a limit. | Correct the value the message names and send it again. |
| `estimate_rules_not_found` | 404 | There is no such Tenant, or it is outside what your account may see. | Check the Tenant, or ask an administrator to add you to it. |

## Agents

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `agent_invalid` | 400 | A field of the agent, or of the agents on the steps, is missing, holds a value Unfold does not accept, or goes over a limit. | Correct the value the message names and send it again. |
| `line_invalid` | 400 | What other agents do for tickets with a label misses a label or an agent, names a label twice, or goes over a limit. | Correct the value the message names and send it again. |
| `agent_not_found` | 404 | There is no such agent, or it is outside what your account may see, or it may not work in the chosen repository. | Reload Agents to see the agents there are. |
| `agent_name_taken` | 409 | There is already an agent with this name. | Choose another name, or use the agent that is there. |
| `agent_changed` | 409 | A colleague changed the agent after you opened it, so Unfold did not go ahead with what you no longer saw. | Reload the agent, read what changed, then do it again. |
| `trial_gone` | 409 | The trial of this agent is gone, or another agent is on trial on that step. | Start a new trial from the Team page. |
| `agents_full` | 409 | There are as many agents as one Tenant may have. | Remove an agent nobody uses first. |
| `agent_unfit` | 409 | The Team does not offer the harness or the model of the agent for that step. | Choose an agent the step can work with, or leave the step to the Team. |
| `step_shared` | 409 | Several agents build the task, so the step that changes code cannot have one agent of its own. | Let one agent build it, or leave that step to the Team. |

## Projects

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `project_invalid` | 400 | A field of the project is missing, holds a value Unfold does not accept, or goes over a limit. | Correct the value the message names and send it again. |
| `project_not_found` | 404 | There is no such project, or it is outside what your account may see. | Reload Projects to see the projects there are. |
| `project_name_taken` | 409 | There is already a project with this name. | Choose another name, or use the project that is there. |
| `project_changed` | 409 | A colleague changed the project after you opened it, so Unfold did not go ahead with what you no longer saw. | Reload the project, read what changed, then do it again. |
| `project_update_days` | 400 | The period of an update is not a whole number of days Unfold looks back over. | Choose a period of 1 to 31 days. |
| `project_update_unseen` | 404 | The work of this project is done by Teams you are not in, so there is nothing to tell about it. | Ask an administrator to add you to the Team of the project. |
| `project_own_work` | 409 | Own work is where everything without a Client belongs, so it keeps its name and cannot be removed. | Add a project of its own for this work instead. |
| `project_in_use` | 409 | Task sources or repositories still belong to the project, so it cannot be removed. | Remove those task sources and repositories first, then remove the project. |
| `project_tenant` | 409 | Repositories and Lists added from the screen belong to the installation's own Tenant, and the project belongs to another one. | Ask the person who installed Unfold to add them to that Tenant in the configuration. |
| `project_without_team` | 409 | The work of the project's Lists, or the guide an agent would write, needs a Team, and the project has none. | Choose the Team of the project first. |
| `project_without_repository` | 409 | The project's Lists send their tasks to its repositories, and the change would leave none. | Add the new repository first, or take the Lists off the project. |
| `project_lists_full` | 409 | The project takes tasks from as many Lists as one project may. | Take a List off the project, or make another project. |
| `list_in_project` | 409 | The List already sends its tasks to another project, and a List belongs to one. | Take it off the project the message names first, or choose another List. |
| `list_refused` | 422 | Ploeg looked at the List and refused it, so no task in it starts an agent. The message names Ploeg's reason. | Fix what the message names in the tracker, then choose Start taking tasks on the page of the project. |
| `project_target` | 409 | The project names its repositories, and the chosen one is not among them. | Choose one of the project's repositories, or start the work without the project. |
| `project_notes_full` | 409 | The project keeps as many notes as it can. | Remove a note first, or put what belongs together in the brief. |
| `project_note_not_found` | 404 | The project has no such note; somebody may have removed it. | Reload the project. |
| `conversation_empty` | 400 | The message has no words. | Send what you want in `text`. |
| `conversation_long` | 400 | The message is longer than 4,000 characters. | Say it shorter, or put a long text in a file on the project. |
| `conversation_answering` | 409 | Unfold is still answering your last message in this project. | Wait for the answer or stop it, then send this again. |
| `conversation_failed` | none | Unfold could not answer a message in a project; its log says why. | Press **Start** on your own words, or send the message again. |
| `offer_decision` | 400 | The request does not say yes or no. | Send `yes` as true or false. |
| `offer_not_found` | 404 | What Unfold offered is no longer in the conversation. | Reload the project and say again what you want. |
| `offer_settled` | 409 | You already said yes or no to this. | Reload the project to see what came of it. |
| `coordination_mode` | 400 | The request does not say how the coordinator deals with an answer it found. | Send `mode` as `propose` or `answer`. |
| `coordination_words` | 400 | What every agent has to know is empty or too long. | Write one to 1,000 characters. |
| `coordination_decision` | 400 | The request does not say whether the answer is sent. | Send `send` as true or false. |
| `coordination_off` | 409 | The project has no coordinator that is switched on. | Switch it on on the page of the project first. |
| `coordination_message` | 404 | The project has no such message, or it is about work you may not read. | Reload the project. |
| `coordination_settled` | 409 | Somebody already sent this answer or left the question to a person. | Reload the project. |
| `order_off` | 404 | This Unfold does not compare the tasks of a List: no model is configured for it, or it is not switched on for you. | Ask an administrator to switch on the flag `projects.task-order`. |
| `order_list` | 400 | The List is not one of this project, or its tracker cannot hold what a task waits on. | Send the id of a List that the project page offers. |
| `order_busy` | 409 | Unfold is already looking through this List, or already sets these waits. | Wait for it and read the page again. |
| `order_group` | 404 | The proposal is gone: it is kept for a day, and a new look replaces it. | Check the order again. |
| `order_started` | 409 | An agent has started on a task that would have to wait. | Check the order again. |
| `order_turned` | 409 | In the tracker the tasks wait on each other the other way round by now. | Check the order again. |
| `order_refused` | 502 | The tracker refused to put one task after the other with your account. | Read the message: it names what the tracker asks for. |
| `start_permission_invalid` | 400 | A limit of the permission is missing or outside what Unfold allows. | Correct the number or the day the message names. |
| `start_permission_unavailable` | 409 | The project cannot let AI clients start work yet. | Do what the message asks for on the project first. |
| `start_permission_changed` | 409 | The text you agreed to is not what Unfold would store: the project changed meanwhile. | Open it again, read what you allow, then agree. |
| `start_permission_outside` | 409 | The start is for another repository or Team than the person allowed without asking. | Start it with a confirmation, or allow it on the project's page. |
| `start_permission_used_up` | 409 | AI clients started as many jobs today as the person allows in that project without asking. | Call the tool again to be asked to confirm, or wait until 00:00 UTC. |
| `start_permission_not_found` | 404 | The permission was ended, or it ran out. | Reload the project. |
| `prepared_start_not_found` | 404 | The start an AI client prepared was put away, or it waited longer than a week. | Ask the AI client for the work again. |
| `prepared_start_waits` | 409 | An AI client asked how work goes that nobody started yet. | Open the link in the message and press Start work, or put it away there. |
| `project_file_empty` | 400 | The file holds nothing. | Choose a file with content. |
| `project_file_too_large` | 413 | The file is larger than one project file may be. | Shorten it, or keep it in the repository and name its path in the brief. |
| `project_files_full` | 409, 413 | The project holds as many files, or as much together, as Unfold keeps on one project. | Remove a file from the project first. |
| `project_file_not_found` | 404 | The project has no such file; a colleague may have removed or replaced it. | Reload the project to see its files. |

## Linked Sessions

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `linked_session_id` | 400 | The session id is not a harness session id. | Send the id the harness printed: 8 to 128 letters, digits, - or _. |
| `linked_event` | 400 | The session event is not one Unfold knows. | Send an event the message lists. |
| `linked_harness` | 400, 409 | The harness is unknown, or another harness already reported this session. | Report the session with the harness that runs it. |
| `linked_commit` | 400 | The commit report has no full commit id. | Send commit.sha as the full commit id. |
| `linked_work_items_full` | 409 | The session is linked to as many Work Items as it may be. | Unlink one before linking another. |
| `linked_inbox_full` | 409 | The session has not collected the messages already waiting for it. | Let the session collect its messages, then send more. |
| `linked_message` | 400 | The message is not text or is too long. | Send text within the length the message names. |
| `agent_trace_conflict` | 409 | Another session already recorded an Agent Trace with this id. | Send the record with a new id. |
| `agent_trace_full` | 409 | The session keeps as many Agent Trace records as it may. | Start a new session for further work. |
| `agent_trace_revision` | 400 | The Agent Trace names no full commit id. | Name the commit in vcs.revision as a full commit id. |
| `agent_trace_invalid` | 400 | The Agent Trace record is not valid. | Fix the field the message names and send it again. |
| `conversation_busy` | 429 | The session already has as many conversation reads waiting as it takes. | Wait for those to finish. |
| `relay_invalid` | 400 | The conversation relay did not name itself with an id of 8 to 64 letters, digits, - or _. | Update the Unfold plugin; its relay sends a valid id. |
| `sessions_invalid` | 400 | The conversation relay did not list the sessions it can read. | Update the Unfold plugin; its relay sends the list. |
| `confirmation_required` | 403 | An editor, agent or chat asked for something that needs the person's confirmation, and it carried none. | Confirm when your client asks, or do it in the browser. |
| `permission_decision` | 400 | The answer to the prompt is not allow or deny. | Answer allow or deny. |
| `permission_reason` | 400 | Only a denial carries a reason. | Leave the reason out when you allow. |
| `permission_tool` | 400 | The tool name is not valid. | Name the tool with 1 to 80 letters, digits, _ . : or -. |
| `permission_closed` | 409 | The prompt was already answered or went away. | Nothing more to do here. |
| `permission_expired` | 410 | The prompt no longer waits for an answer from Unfold. | Answer it in your terminal. |
| `permission_requests_full` | 409 | The session has as many prompts waiting as it may. | Answer the waiting prompts first. |
| `remote_approval_off` | 409 | The session did not turn on remote approval. | Start it with UNFOLD_REMOTE_APPROVAL=1. |
| `remote_approval_editor` | 403 | Only the plugin reports a permission prompt. | Report prompts with the plugin's editor credential. |
| `remote_approval_same_credential` | 403 | The credential that reported the prompt cannot also answer it. | Answer in the browser, or give unfold-mcp its own credential. |

## Run Cards

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `card_id` | 400 | The Work Item id is not valid. | Use the id as Unfold shows it, such as 42. |
| `card_not_found` | 404 | The card is not in your Teams. | Choose a card from your collection. |
| `card_copy` | 403 | Only someone who holds a copy of the card can decorate it. | Decorate a card you hold. |
| `card_logins` | 400 | The login list is not valid. | List up to 10 logins, each one word of letters, digits and . _ @ + : -. |
| `card_world` | 400 | The card world holds a value Unfold does not accept. | Correct the value the message names and send it again. |
| `quarter` | 400 | The quarter is not valid or has not started. | Choose a quarter such as 2026-Q4 that has started. |
| `pack_not_found` | 404 | There is no such pack for you. | Choose a pack from your collection. |
| `pack_filling` | 409 | The pack is still filling. | Open it when its period ends. |
| `pack_opened` | 409 | You opened this pack already. | Look at its cards in your collection. |
| `pack_order` | 409 | Packs open in order. | Open your older packs first. |
| `crack_limit` | 409 | A bug cracks at most three cards. | Treat a bug that reaches more cards as a systemic bug. |
| `crack_crack_limit` | 409 | A bug cracks at most three cards. | Treat a bug that reaches more cards as a systemic bug. |
| `already_attributed` | 409 | This card is already attributed to this bug. | Nothing more to do here. |
| `crack_already_attributed` | 409 | This card is already attributed to this bug. | Nothing more to do here. |
| `not_merged` | 409 | The card has no merged play to attribute the bug to. | Choose a card whose play merged. |
| `crack_not_merged` | 409 | The card has no merged play to attribute the bug to. | Choose a card whose play merged. |
| `merged_after_bug` | 409 | The play merged after the bug was raised, so it cannot have caused it. | Choose a play that merged earlier. |
| `crack_merged_after_bug` | 409 | The play merged after the bug was raised, so it cannot have caused it. | Choose a play that merged earlier. |
| `dispute_closed` | 409 | The five working days to dispute this crack have passed. | Nothing more can be done about it. |
| `crack_dispute_closed` | 409 | The five working days to dispute this crack have passed. | Nothing more can be done about it. |
| `concealment_unproven` | 409 | Concealed needs the card's Steward to have merged the bug's fix. | Choose another severity. |
| `crack_concealment_unproven` | 409 | Concealed needs the card's Steward to have merged the bug's fix. | Choose another severity. |
| `forbidden_actor` | 403 | This step on the crack is not yours to take. | Ask the person the message names to take it. |
| `crack_forbidden_actor` | 403 | This step on the crack is not yours to take. | Ask the person the message names to take it. |
| `crack_invalid_request` | 400 | The attribution request is not valid. | Correct the value the message names and send it again. |
| `crack_invalid_state` | 409 | The attribution changed state. | Reload the page to see where it stands now, then decide again. |

## Card themes and art

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `theme_invalid` | 400 | The theme does not follow the theme format. | Correct the value the message names and send it again. |
| `theme_managed` | 409 | The theme comes from the mounted themes folder. | Change its file in that folder instead. |
| `theme_changed` | 409 | Someone saved the theme after you opened it, or deleted it. | Reload the theme and make your change again. |
| `asset_rejected` | 400 | The file is not one a theme can use. | Use a file of the kind and size the message names. |
| `asset_too_large` | 413 | The file is larger than a theme asset may be. | Use a smaller file. |
| `asset_purpose` | 409 | The same file was already uploaded for another purpose. | Upload a separate file for this purpose. |
| `asset_quota` | 507 | Theme assets would take more room than their quota. | Delete unused assets, or ask an administrator to raise cardThemes.assetQuotaMb. |
| `svg_rejected` | 400 | The SVG holds something a set symbol may not. | Remove what the message names and upload it again. |
| `shader_rejected` | 400 | The shader does not compile or breaks a shader rule. | Fix what the message names and upload it again. |
| `art_unconfigured` | 409, 503 | Art generation is not set up on this workbench. | Ask an administrator of this workbench to fix its configuration. |
| `art_master_key` | 503 | The art generation key is the gateway's master key, which Unfold refuses to use. | An administrator must give Unfold its own low-budget key. |
| `art_gateway` | 502 | The art model did not answer, or answered in a form Unfold cannot read. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |

## Reports

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `report_invalid` | 400 | The report could not be read. | Send it again from Report a problem. |
| `report_kind_invalid` | 422 | The report kind is not broken, confusing or idea. | Choose broken, confusing or idea. |
| `report_impact_invalid` | 422 | Only a broken report has an impact. | Choose blocks, slows or minor for a broken report. |
| `report_field_missing` | 422 | A required part of the report is empty. | Fill in what the message names. |
| `report_field_too_long` | 422 | A part of the report is too long. | Shorten it to the length the message names. |
| `report_context_invalid` | 422 | The page context is too large or not JSON. | Send the report again from the page. |
| `report_attachment_invalid` | 422 | An attachment is not valid JSON. | Send the report again without that attachment. |
| `report_attachment_unknown` | 422 | The report carries a file Unfold does not keep. | Attach only the screenshot, console and requests. |
| `report_screenshot_invalid` | 422 | The screenshot is not a PNG of at most 6 MB. | Attach a smaller PNG. |
| `report_too_large` | 413 | The report is larger than Unfold keeps. | Leave out the screenshot or shorten the text. |
| `report_too_many_files` | 413 | The report carries more files than Unfold keeps. | Attach fewer files. |
| `report_duplicate_invalid` | 422 | The report it repeats is not a filed report. | Choose a filed report from the list. |
| `report_work_invalid` | 422 | A report is linked to a Work Item by its number. | Name the Work Item by its number, such as 42. |
| `report_outcome_invalid` | 422 | A report ends as done or declined, or is open again. | Choose done, declined or open. |
| `report_in_tracker` | 409 | A tracker holds this report, so it is answered there. | Open the report in the tracker. |
| `report_target_unset` | 409 | No tracker is set up for reports. | An administrator can name one under reports in the configuration. |
| `report_answered_here` | 409 | Someone answered this report in Unfold or started work on it, so it stays there. | Answer or close it on the Reports page. |
| `report_screenshot_gone` | 404 | The report has no screenshot, or it was deleted. | Nothing to do: Unfold deletes screenshots 90 days after a report was filed or closed. |
| `report_unknown` | 404 | There is no such report of yours. | Open your reports from Report a problem. |
| `report_elsewhere` | 409 | Reports go to another tracker now, and this one stayed in the earlier one. | Reply on the issue itself. |
| `report_not_filed` | 409 | The report is not filed yet. | Add to it once it is filed. |
| `report_provider_unsupported` | 422 | Report a problem cannot file into this tracker. | An administrator must choose a tracker the message names. |
| `report_attachments_unsupported` | 422 | The report tracker takes no file uploads, so the files stay out of the issue. | Nothing to do: the issue names the files that were not attached. |
| `report_target_closed` | 502 | The repository reports go to is archived, or its issues are off. | An administrator must point reports at another project. |
| `report_target_missing` | 404 | The tracker cannot find the project reports go to. | An administrator must check the reports project. |
| `report_write_forbidden` | 502 | The tracker refused the workbench's token. | An administrator must give the token permission to create issues and attachments. |
| `report_tracker_failed` | 502 | The tracker did not file the report. | Nothing is lost: Unfold keeps the report and files it when the tracker answers. |

## Billing

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `billing_unconfigured` | 409 | Billing is not configured. | Add a billing block to the configuration. |
| `billing_demo` | 409 | The demo has no billing. | Use a real workbench for billing. |
| `billing_format` | 400 | The export format is not csv or ubl. | Choose csv or ubl. |
| `billing_owner` | 400, 404 | The Tenant or Client is unknown or not named by id. | Name the Tenant and Client by their ids. |
| `billing_mapping` | 400 | The price mapping is not valid. | Correct the value the message names and send it again. |
| `billing_price` | 400 | The price is not valid. | Correct the value the message names and send it again. |
| `billing_markup` | 400 | The markup is not a percentage Unfold accepts, or its first day is not a date. | Correct the value the message names and send it again. |
| `billing_markup_history` | 409 | The markup would change what an earlier day already billed. | Set a new markup from today or a later day. |
| `billing_priced` | 409 | This line already has its price. | Nothing more to do here. |
| `billing_line_not_found` | 404 | There is no such billing line. | Choose a line from the billing page. |
| `billing_not_failed` | 409 | Only a failed line can be sent again. | Reload the page to see where it stands now, then decide again. |
| `billing_not_uncertain` | 409 | Only a line whose outcome is uncertain can be marked as found. | Reload the page to see where it stands now, then decide again. |
| `billing_check_first` | 409 | The billing tool may already have this line. | Check the tool first, then confirm that the line is missing. |
| `billing_not_reversible` | 409 | Only an accepted Work Item's line can be reversed. | Choose an accepted line. |
| `billing_reversed` | 409 | This line is already reversed. | Nothing more to do here. |
| `billing_reversal_late` | 409 | A Reversal must come within the days after Acceptance the message names. | Raise a Dispute instead. |
| `billing_reason` | 400 | The Reversal names no defect or no valid revert link. | Say which defect the revert fixed and link the revert. |

## Notifications

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `notifications_off` | 404 | This channel cannot send you notices. | Check your channels under Settings, Notifications. |
| `notify_preferences` | 400 | The preferences are not in the expected form. | Send channels, triggers and quietHours. |
| `notify_channel` | 400 | The channel is not configured here. | Choose a channel the message lists. |
| `notify_trigger` | 400 | The trigger is not one Unfold offers. | Choose triggers from the listed ones. |
| `notify_away` | 400 | The first day back is no day after today, or more than a year ahead. | Choose the first day you are back. |
| `notify_quiet_hours` | 400 | Quiet hours are not two times of day. | Give them as HH:MM to HH:MM. |
| `notify_time_zone` | 400 | The time zone is not one Unfold knows. | Choose a time zone such as Europe/Amsterdam. |
| `notify_handed_off` | 400 | The choice for work you handed off is not true or false. | Send handedOff as true or false. |
| `notify_reports` | 400 | The choice for what you reported is not true or false. | Send reports as true or false. |
| `notify_subscription` | 400 | The push subscription has no usable address. | Allow notifications in the browser again. |
| `notify_unavailable` | 409 | This channel is not configured on the server. | Ask an administrator of this workbench to fix its configuration. |
| `slack_email` | 400 | The Slack email address is missing. | Give the email address of your Slack account. |
| `slack_user_not_found` | 404 | No one in the Slack workspace has that email address. | Use the address of your Slack account. |
| `slack_user_linked` | 409 | That Slack account is linked to someone else in Unfold. | Ask them to unlink it, or use your own account. |
| `slack_workspace` | 403 | That Slack account is in another workspace. | Use your account in the workspace Unfold posts to. |
| `slack_link_wait` | 429 | A link request was sent less than a minute ago. | Confirm it in Slack, or wait a minute. |
| `slack_failed` | 409 | Slack refused the request. | Try again in a minute. If it keeps failing, report a problem from the page and say when it happened. |
| `slack_payload` | 400 | The Slack interaction carried no payload. | Nothing to do; Slack sends it again. |
| `slack_signature` | 401 | The Slack request is not signed with the configured secret, or is too old. | An administrator must check the Slack signing secret and the server clock. |

## Webhooks

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `webhook_url` | 400 | The receiver's URL is missing, too long or not a full https URL. | Give the receiver's full https URL without credentials or a #fragment. |
| `webhook_url_scheme` | 400 | The receiver's URL is not https. | Use an https URL. |
| `webhook_target_private` | 400 | The receiver is on a private address. | Use a public receiver, or ask an administrator to allow the address. |
| `webhook_target_unresolved` | 400 | The receiver's host name does not resolve. | Check the host name. |
| `webhook_types` | 400 | The event types are missing or too many. | Choose between 1 and 50 event types. |
| `webhook_description` | 400 | The description is longer than 200 characters. | Shorten it. |
| `webhook_active` | 400 | active is not true or false. | Send true or false. |
| `webhook_scope` | 400 | The Tenant is not named as an id. | Name the Tenant as lower-case letters, digits and inner hyphens. |
| `webhook_limit` | 409 | The workbench holds as many webhook subscriptions as it may. | Delete one you no longer use. |
| `webhook_not_found` | 404 | There is no such webhook subscription. | Choose one from the list. |
| `webhook_delivery_not_found` | 404 | The webhook has no such delivery. | Choose one from its deliveries. |
| `webhook_delivery_not_dead` | 409 | Only a delivery that gave up can be sent again. | Wait; a pending delivery retries by itself. |

## Audit and export

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `job_kind` | 400 | The background jobs filter names no job kind Unfold could have. | Name a job kind such as outbound.delivery, or leave the filter out. |
| `audit_tenant` | 400 | The request names no Tenant. | Name the Tenant with ?tenant=. |
| `audit_tenant_forbidden` | 403 | You are not an administrator of this Tenant. | Ask one of its administrators. |
| `audit_cursor` | 400 | The cursor is not a record sequence number. | Pass the sequence number of the last record you read. |
| `audit_limit` | 400 | The limit is outside what a page holds. | Choose a limit within the range the message names. |
| `audit_since` | 400 | since is not a UTC time. | Give it as an ISO 8601 UTC time, such as 2026-10-01T00:00:00Z. |
| `job_kind` | 400 | The job kind is not a kind name. | Name a kind GET /api/admin/jobs lists, such as outbound.delivery. |
| `backup_off` | 409 | Unfold has no bucket to back up to. | Set backup.url in the installation's settings. |
| `backup_failed` | 502 | The backup was not made. | Fix what the message names. Unfold also tries again by itself every half hour. |
| `cost_export_filter` | 400 | A cost export filter is not valid. | Fix the parameter the message names. |
| `tenant` | 400 | The Tenant id is not valid. | Use lower-case letters, digits and inner hyphens. |
| `tenant_not_found` | 404 | There is no such Tenant here. | Use the Tenant the message names. |
| `tenant_export_confirm` | 400 | The export was not confirmed. | Type the Tenant id to confirm. |
| `tenant_export_running` | 409 | An export is already running. | Wait for it to finish. |
| `tenant_export_not_ready` | 409 | The export is still running or failed. | Wait for it, or start a new one if it failed. |
| `tenant_export_not_found` | 404 | The export is unknown, expired or not yours. | Start a new export. |
| `person_not_found` | 404 | Unfold has no such account, or you do not administer every Tenant it belongs to. | Reload the People page. |
| `own_account` | 409 | You cannot turn your own account off or on. | Ask another administrator. |
| `last_administrator` | 409 | This is the only administrator whose account is on. | Give somebody else the administrator role first. |
| `already_on` | 409 | This account is already on. | Reload the People page. |
| `provider_decides` | 409 | The identity provider turned this account off. | Turn the person on at the identity provider; the account here follows. |
| `person_still_on` | 409 | The account of this person is still on. | Turn the account off first. |
| `provider_lists_person` | 409 | The identity provider still lists this person. | Remove the person at the identity provider first. |
| `person_has_work` | 409 | An agent still works in a session of this person. | Stop the session or let it finish first. |
| `person_access` | 400 | The request does not say whether the account goes on or off. | Correct the value the message names and send it again. |
| `scim_unconfigured` | 409 | SCIM is not configured on this workbench. | Ask the operator to add an identity.scim block to the configuration. |
| `scim_token_not_found` | 404 | This Tenant has no SCIM token. | Issue one first. |
| `scim_mappings` | 400 | A group mapping is missing a field or not valid. | Correct the value the message names and send it again. |
| `text` | 400 | The status note is empty or too long. | Write the note in 1 to 500 characters. |
| `severity` | 400 | The severity is not info, degraded or outage. | Choose info, degraded or outage. |

## Feature flags

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `flag_not_found` | 404 | There is no such flag here. | Choose a flag from Labs. |
| `flag_choice` | 400 | The choice is not on, off or default. | Choose on, off or default. |
| `flag_variant` | 400 | The variant is not one the flag offers. | Choose a variant the message lists. |
| `flag_teams` | 400 | The Teams are not a list of one to fifty Team ids. | Correct the value the message names and send it again. |
| `git_validation` | 409 | Git did not accept the captured change. | Capture the change again from the workspace. |
| `publication_disabled` | 409 | Publishing pull requests is not turned on here. | Ask an administrator of this workbench to fix its configuration. |
| `publication_binding_required` | 400 | Publishing needs the Work Item's Ploeg binding. | Reload the session and try again. |
| `delivery_authority_rejected` | 409 | Ploeg did not allow this delivery. | Reload the page to see where it stands now, then decide again. |

## MCP

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `mcp_argument` | 400 | A tool argument is missing or not valid. | Call the tool again with the value the message names. |
| `mcp_sign_in_required` | 401 | unfold-mcp has no sign-in for Unfold. | Run npm run mcp -- login and set UNFOLD_TOKEN. |
| `mcp_token_refused` | 401 | Unfold refused UNFOLD_TOKEN; it expired or was revoked. | Run npm run mcp -- login again. |
| `unfold_timeout` | 504 | Unfold did not answer in time. | Try again in a minute. |
| `unfold_unreachable` | 502 | Unfold could not be reached at UNFOLD_URL. | Check UNFOLD_URL and your connection. |
| `mcp_confirmation_unsupported` | 409 | This client cannot ask you to confirm, so nothing was changed. | Do it in Unfold in the browser instead. |
| `mcp_confirmation_missing` | 409 | Your confirmation did not come back, so nothing was changed. | Call the tool again. |
| `mcp_confirmation_invalid` | 409 | The confirmation is expired, already used, for another action or not one this server issued, so nothing was changed. | Call the tool again and confirm the new request. |
| `person_only` | 403 | An AI client asked for something that stays with a person: the notes of a project and your conversation in it. | Do it yourself on the page of the project in Unfold. |
| `mcp_plan_changed` | 409 | What the tool would do changed after you confirmed, so nothing was changed. | Call it again to see what it would do now. |
| `mcp_asks_off` | 409 | Asking a model is not enabled for this Work Item's Team. | Ask an administrator to set an Ask model for the Team. |
| `mcp_work_item_state` | 409 | The Work Item is not in a state this tool acts on, so nothing was changed. | Call unfold_get_work to see where it stands. |
| `mcp_handoff_refused` | 409 | The task cannot be handed to that Team, so nothing was changed. | Choose a Team the message lists. |
| `mcp_start_refused` | 409 | The project, repository or Team named for the work is not one you can start in, so nothing was started. | Call the tool again with a name the message lists. |

## Browser

| Code | HTTP | What happened | What to do next |
| --- | --- | --- | --- |
| `network_unreachable` | none | The browser could not reach Unfold. | Check your connection, then try again. |
| `gateway_unavailable` | 502, 503, 504 | The proxy in front of Unfold answered instead of Unfold. | Unfold may be restarting. Try again in a minute. |

## Ask outcomes

An Ask that fails is stored with one of these codes and shown with its message ([`src/ask/service.ts`](../../src/ask/service.ts)). "Ask again" says whether asking again may help.

| Code | Result | Message | Ask again |
| --- | --- | --- | --- |
| `allowance_used_up` | refused | Your Team's Ask Allowance is used up, so nothing was asked or charged. | no |
| `not_admitted` | failed | Ploeg did not admit the question. | no |
| `ploeg_unavailable` | failed | Ploeg did not admit the question: it could not be reached or failed. Try again in a minute. | yes |
| `no_model` | failed | This Team has no model for Asks, so nothing was asked. An administrator must set one in Ploeg. | no |
| `gateway_unreachable` | failed | The model did not answer: the model gateway could not be reached. Try again in a minute. | yes |
| `key_rejected` | failed | The model gateway refused the key Ploeg issued for this question, so nothing was answered. An administrator must check the Ask settings in Ploeg and the gateway. | no |
| `budget_exceeded` | failed | Answering needed more than the per-Ask Budget, so the model was stopped. Ask a shorter, narrower question. | yes |
| `spend_limit_reached` | failed | The model gateway's spending limit for this Team or its people is used up, so nothing was answered. An administrator must raise it in the gateway, or wait until it resets. | no |
| `model_unavailable` | failed | The model gateway does not offer this Team's Ask model to the key Ploeg issued, so nothing was answered. An administrator must check the Team's Ask model in Ploeg and the gateway. | no |
| `too_long` | failed | This Work Item's record and the question are more than the model can read at once, so nothing was answered. An administrator can choose an Ask model with a larger context window. | no |
| `rate_limited` | failed | The model provider is busy right now. Try again in a minute. | yes |
| `provider_error` | failed | The model provider failed to answer. Try again in a minute; if it keeps failing, tell an administrator. | yes |
| `bad_response` | failed | The model gateway sent a reply Unfold could not read, so there is no answer. An administrator should check the gateway. | yes |
| `timeout` | failed | The model took longer than a minute, so Unfold stopped waiting. Try again; a shorter question helps. | yes |
| `cut_off` | failed | The model used all its room thinking and wrote no answer. Try again, or ask a narrower question. | yes |
| `filtered` | failed | The model provider withheld the answer under its content rules. | no |
| `empty` | failed | The model returned an empty answer. Try again. | yes |
| `interrupted` | failed | Unfold restarted while this question was being answered, so the answer was lost. Ask again. | yes |
