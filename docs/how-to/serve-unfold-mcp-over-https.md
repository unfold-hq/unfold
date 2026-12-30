---
type: how-to
audience: [operator, owner]
owner: unfold
last_verified: 2026-11-20
verified_by: "Read against apps/unfold/src/mcp.ts, mcp-http.ts and mcp-auth.ts and the MCP 2026-07-28 changelog, authorization, client registration, versioning, Streamable HTTP and MRTR pages; ran apps/unfold/test/mcp-http.test.ts and mcp.test.ts. The Authentik steps were last run end to end with apps/unfold/test/e2e/mcp-over-https.e2e.ts on 2026-10-17 against Authentik 2026.5.2 with the official MCP TypeScript client 2.3.1, before UNFOLD_MCP_TOKEN_AUDIENCE existed. Not checked against Claude Code, VS Code or Cursor themselves, or the staging cluster. The Tasks section was read against apps/unfold/src/mcp.ts and mcp-tasks.ts, the Tasks extension 2026-07-28 and Claude Code's MCP tasks pages, and apps/unfold/test/mcp-tasks.test.ts passed; no real client was tried. The 2025 stream confirmation was read against apps/unfold/src/mcp-http.ts and the 2025-11-25 Streamable HTTP page, and apps/unfold/test/mcp-http.test.ts passed on 2026-11-19; not tried in VS Code 1.147 itself or behind a reverse proxy. The 2025-11-25 tasks section was read against apps/unfold/src/mcp.ts, the 2025-11-25 Tasks page and VS Code 1.147.0's mcpServer.ts and mcpServerRequestHandler.ts on 2026-11-19, and apps/unfold/test/mcp-tasks.test.ts and mcp-http.test.ts passed; not tried in a running VS Code. The Open WebUI section was read against Open WebUI v0.13.4's utils/mcp/client.py, utils/oauth.py, utils/tools.py and routers/tools.py and the MCP Python SDK 2.3.0 on 2026-11-20, and the MCP Python SDK 2.3.0 client, built as Open WebUI builds it, confirmed and declined an approve against a local live Unfold (docs/research/evidence/2026-11-20-chat-surfaces/5-probe.md); Open WebUI itself and its OAuth 2.1 (Static) sign-in were not run."
---

# Serve Unfold's MCP tools over HTTPS with a browser sign-in

**Goal:** people connect Claude Code, VS Code, Cursor or a shared Open WebUI to one HTTPS URL, sign in once in the browser, and use Unfold's `unfold_*` tools as themselves, with no local checkout, `vle_…` credential or port-forward ([ADR-0032, entry of 2026-10-16](../adr/adr-0032-unfold-also-serves-its-own-read-only-mcp-tools-next-to-ploeg-mcp.md#more-information)). The stdio server in [Ask Unfold and Ploeg from an AI client](ask-from-an-ai-client.md) keeps working unchanged.

The Unfold server itself serves the MCP endpoint on its own path, off until you configure it. It is a stateless Streamable HTTP endpoint that speaks MCP 2026-07-28 and still serves 2025-11-25, 2025-06-18 and 2025-03-26 clients, and an OAuth resource server: it checks that the person's access token from Authentik was issued for this endpoint, finds the Unfold account the same person has from single sign-on, and runs every tool as that account. The person's token never goes further than the endpoint. Ploeg's twin is [Serve Ploeg's MCP tools over HTTPS](../../apps/ploeg/docs/how-to/serve-ploeg-mcp-over-https.md).

Before you start, Unfold must run in live mode with single sign-on (`auth.oidc`) configured, and each person must have signed in to Unfold in the browser once, so their account exists.

## 1. Register a client at the identity provider

Create one public client (no secret, authorization code with PKCE S256) whose access tokens are signed JWTs. The steps use Authentik's names.

1. Application and provider: client id `unfold-mcp`, client type public. Keep it separate from Unfold's own browser client, so a token for one is never accepted by the other. A client that signs in with a Client ID Metadata Document instead uses its own HTTPS URL as client id, and needs no registration here when your provider fetches those documents (it advertises `client_id_metadata_document_supported`). Dynamic Client Registration is deprecated in MCP 2026-07-28; Unfold never needs it.
2. Redirect URIs, one per client you support:

   | Client | Redirect URI |
   | --- | --- |
   | Claude Code | `http://localhost:<port>/callback` and `http://127.0.0.1:<port>/callback`, any port, or the port you pass as `--callback-port` |
   | VS Code | `http://127.0.0.1:33418` and `https://vscode.dev/redirect` |
   | Cursor | `http://localhost:8787/callback` |
   | Claude (claude.ai, desktop, phone, Claude Code in the cloud) | `https://claude.ai/api/mcp/auth_callback` |

   In Authentik, a regular-expression redirect such as `^http://(localhost|127\.0\.0\.1):[0-9]+/callback$` covers Claude Code's changing port.
3. A scope `unfold:mcp` whose mapping returns the person's groups, so the access token carries them. Unfold decides the role from them with the same `auth.oidc.roles` map as browser sign-in, refuses a token that entitles no role, and acts at the lower of that role and the stored one:

   ```python
   return {"groups": [group.name for group in request.user.ak_groups.all()]}
   ```

   Authentik 2026.5 logs `ak_groups` as deprecated in favour of `groups`; the expression still works there.

   If your browser provider puts a role claim (`auth.oidc.roleClaim`) in its tokens instead, return the same claim here. Also attach `openid` and `offline_access`, so clients get a refresh token and do not open the browser every time a token expires.
4. Audience. Unfold accepts a token whose `aud` is its exact resource URL, `UNFOLD_MCP_RESOURCE`, as RFC 8707 and RFC 9728 require: clients send that URL as the `resource` parameter. A provider that ignores the `resource` parameter puts the client id in `aud` instead. Authentik 2026.5.2 does, as the end-to-end suite asserts, so with Authentik set `UNFOLD_MCP_TOKEN_AUDIENCE=client-id` in step 2.
5. Access token validity: 10 minutes. Unfold refuses a token that lives longer, unless you raise `UNFOLD_MCP_MAX_TOKEN_LIFETIME`.
6. Subject mode: exactly the same as Unfold's own browser provider. Unfold finds a person's account by the token's `sub` alone, under the browser issuer (or `auth.oidc.subjectNamespace`), and never by email or name, so both providers must give one person the same subject. Authentik's default, "Based on the User's hashed ID", gives one person the same subject in every provider of one Authentik; the end-to-end suite checks this on each run.
7. Bind the application to the same groups that may sign in to Unfold.

## 2. Configure the Unfold server

Set these variables on the existing Unfold Deployment. There are no default domains.

| Variable | Required | Meaning |
| --- | --- | --- |
| `UNFOLD_MCP_RESOURCE` | yes | The exact public URL clients connect to, such as `https://unfold.example.com/mcp`. Setting it turns the endpoint on; its path, outside `/api/` and `/.well-known/`, is where the endpoint is served |
| `UNFOLD_MCP_ISSUER` | yes | The issuer of the `unfold-mcp` provider, matched byte for byte, such as `https://id.example.com/application/o/unfold-mcp/` |
| `UNFOLD_MCP_CLIENT_IDS` | with `client-id` | Comma-separated client ids whose tokens are accepted, matched against the token's `client_id` or `azp`. An entry may be a Client ID Metadata Document URL (https, with a path, no query or fragment). Empty accepts any client your provider issued a token for this resource |
| `UNFOLD_MCP_TOKEN_AUDIENCE` | no | `resource` (default): `aud` must name `UNFOLD_MCP_RESOURCE`. `client-id`: also accept an `aud` that names one of `UNFOLD_MCP_CLIENT_IDS`, for a provider that ignores the `resource` parameter; a token for the resource is still accepted. The name and value match `ploeg-mcp`'s `PLOEG_MCP_TOKEN_AUDIENCE`. It is a transition setting: Unfold logs a warning at start, and each request it admits on a client id logs `"audience":"client"` on its `mcp.request` line, so you can see when the provider issues resource audiences and switch back to `resource`. Give the endpoint a client no other resource uses, because under `client-id` any token issued to that client is accepted |
| `UNFOLD_MCP_ADDITIONAL_ISSUERS` | no | Comma-separated further issuers on the same origin, whose tokens are accepted on the same terms. Authentik gives every application an issuer of its own, so a second client such as [Open WebUI's](#open-webui) needs its issuer here. Clients are told about `UNFOLD_MCP_ISSUER` only. Cannot be combined with `UNFOLD_MCP_JWKS_URL` |
| `UNFOLD_MCP_ADDITIONAL_RESOURCES` | no | Comma-separated further URLs of the same endpoint, for callers that cannot use the main one, such as [claude.ai when Unfold is on your own network only](#a-second-url-for-claudeai). Each needs a host of its own and the path of `UNFOLD_MCP_RESOURCE`, and may be followed by a space and the issuer its clients are told about; default `UNFOLD_MCP_ISSUER` |
| `UNFOLD_MCP_AUTO_CONNECT_ISSUERS` | no | Comma-separated issuer URLs of the Claude organisations whose members [connect without a sign-in](#connect-everyone-in-a-claude-organisation), such as `https://identity.anthropic.com/issuers/<id>`. Unset leaves Auto-connect off |
| `UNFOLD_MCP_AUTO_CONNECT_DOMAINS` | with `UNFOLD_MCP_AUTO_CONNECT_ISSUERS` | Comma-separated email domains Auto-connect may name |
| `UNFOLD_MCP_AUTO_CONNECT_PEOPLE` | no | Comma-separated email addresses Auto-connect is limited to. Unset connects everyone in the domains |
| `UNFOLD_MCP_AUTO_CONNECT_RESOURCE` | no | The URL where Auto-connect works: `UNFOLD_MCP_RESOURCE` (default) or one of `UNFOLD_MCP_ADDITIONAL_RESOURCES` |
| `UNFOLD_MCP_JWKS_URL` | no | The provider's key set; default is the `jwks_uri` of the issuer's discovery document |
| `UNFOLD_MCP_SCOPE` | no | The scope a token must carry; default `unfold:mcp` |
| `UNFOLD_MCP_REQUEST_SCOPES` | no | Space-separated scopes clients are told to request, such as `openid unfold:mcp offline_access`; the required scope is always added |
| `UNFOLD_MCP_MAX_TOKEN_LIFETIME` | no | Longest accepted `exp` minus `iat`, such as `10m`; default `10m`, at most `24h` |
| `UNFOLD_MCP_SUBJECT_NAMESPACE` | only across origins | The namespace browser accounts were created under. Unfold refuses to start when `UNFOLD_MCP_ISSUER` is on another origin than `auth.oidc.issuer` and this is unset, because subjects from another provider are not the same people |

There is no listen variable: the endpoint shares the Unfold server's port. Unfold refuses to start when an `UNFOLD_MCP_*` variable is set without `UNFOLD_MCP_RESOURCE`, outside live mode, or without `auth.oidc`.

```yaml
env:
  - {name: UNFOLD_MCP_RESOURCE, value: "https://unfold.example.com/mcp"}
  - {name: UNFOLD_MCP_ISSUER, value: "https://id.example.com/application/o/unfold-mcp/"}
  - {name: UNFOLD_MCP_CLIENT_IDS, value: unfold-mcp}
  - {name: UNFOLD_MCP_TOKEN_AUDIENCE, value: client-id}  # Authentik puts the client id in aud
  - {name: UNFOLD_MCP_REQUEST_SCOPES, value: "openid unfold:mcp offline_access"}
```

The pod needs egress to the provider's discovery and key URLs. Route `/mcp`, `/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp` on Unfold's host to the Service without stripping the `Authorization` header and without authentication at the gateway: Unfold answers the 401 that starts the client's sign-in. claude.ai and ChatGPT connectors call from their own cloud, so they cannot use it while Unfold or the provider is reachable on the LAN and VPN only. Anthropic publishes [the addresses it calls from](https://platform.claude.com/docs/en/api/ip-addresses), so a gateway can admit those and nobody else.

### A second URL for claude.ai

When people open Unfold on the LAN or VPN and the public name of that host must keep pointing there, give claude.ai a host of its own instead of publishing Unfold's:

```yaml
env:
  - {name: UNFOLD_MCP_ADDITIONAL_RESOURCES, value: "https://unfold-mcp.example.com/mcp https://id.example.com/application/o/unfold-mcp/"}
```

Route only `/mcp` and `/.well-known/oauth-protected-resource` on that host to Unfold, admit only Anthropic's addresses, and keep the request's `Host` header: Unfold uses it to tell a client the URL and the issuer that belong to the address it called. The issuer is one Unfold accepts already, from `UNFOLD_MCP_ISSUER` or `UNFOLD_MCP_ADDITIONAL_ISSUERS`. The provider must be reachable from Anthropic too. Links in answers still open `baseUrl`, so a person follows them on the LAN or VPN.

### Connect everyone in a Claude organisation

With [Auto-connect](https://claude.com/docs/connectors/building/enterprise-managed-auth) an owner of a Claude Team or Enterprise organisation turns Unfold on once, and members have it without pressing **Connect** or signing in. Claude signs a short statement of who the member is, and Unfold exchanges it for a one-hour token of the account with the same email address ([ADR-0032, entry of 2026-12-26](../adr/adr-0032-unfold-also-serves-its-own-read-only-mcp-tools-next-to-ploeg-mcp.md#more-information)). It has worked with Claude itself since 2026-12-27: **Test connection** passed and a member was connected without a sign-in.

1. Give Claude [a URL of its own](#a-second-url-for-claudeai) if other clients sign in through a browser. At the Auto-connect URL Unfold is the authorization server, so nobody can sign in through a browser there any more. Pressing **Connect** there opens Unfold: signing in gives the account Auto-connect needs, but does not finish that window. On that host, also route `/mcp/token` and `/.well-known/oauth-authorization-server` to Unfold.
2. In Claude, open **Organization settings > Connectors**, choose the Unfold connector, then **Auto-connect > Set up > Claude-issued**, and copy the issuer URL.
3. Set the variables on the Unfold Deployment:

   ```yaml
   env:
     - {name: UNFOLD_MCP_AUTO_CONNECT_ISSUERS, value: "https://identity.anthropic.com/issuers/<id>"}
     - {name: UNFOLD_MCP_AUTO_CONNECT_DOMAINS, value: "example.com"}
     - {name: UNFOLD_MCP_AUTO_CONNECT_RESOURCE, value: "https://unfold-mcp.example.com/mcp"}
   ```

   List only domains where your identity provider decides who holds an address. If people can change their own email address there, one of them could take a colleague's address and Unfold account name.
4. Back in Claude, press **Test connection**, choose the roles that get Unfold, and save.

If the test fails with `unsupported_grant_type` at your identity provider, Claude still holds the provider it found when the connector was added. Loading the page again does not refresh that. Remove the connector and add it again with the same URL and client id while Unfold is running; whoever had connected through it loses that connection.

To try it with a few people first, list their addresses in `UNFOLD_MCP_AUTO_CONNECT_PEOPLE`. A Claude Team plan offers Auto-connect for all built-in roles together, so Claude may still ask for the others; Unfold refuses them and connects nobody who is not on the list. Remove the variable to connect everyone in the domains.

A member needs an Unfold account that single sign-on created, whose name is that email address, and whose access the identity provider confirmed in the last 90 days, by a browser sign-in or a SCIM update. Unfold never creates one from Claude's statement; the test and the member read where to sign in first. The member acts with the role and memberships of that last confirmation. Removing somebody from a group at the identity provider therefore reaches Claude at their next Unfold sign-in or SCIM update; to end access at once, turn the account off in Unfold or remove the person from the Claude organisation, which leaves at most one hour.

A change Ploeg must be able to prove uses the person's kept browser sign-in. Without a live one, Ploeg records the change as named by Unfold or, when it requires proof, refuses it and asks the person to sign in.

## 3. Connect a client

Each client finds the provider through `/.well-known/oauth-protected-resource/mcp`, opens the browser for sign-in, and stores and refreshes the token itself. The metadata names the provider's exact issuer: an MCP 2026-07-28 client records it, compares the `iss` of the authorization response to it before it redeems the code (RFC 9207), sends `resource` with the endpoint's URL, and keeps its client credentials per issuer. A client that asks for `offline_access` with `prompt=consent`, as the official MCP SDK does, gets Authentik's consent page ("Access to request new tokens without interaction") even under the implicit-consent flow; the person chooses **Continue** once. Name the pre-registered client id, because Authentik neither fetches Client ID Metadata Documents nor accepts dynamic registration.

Claude Code:

```sh
claude mcp add --scope user --transport http --client-id unfold-mcp unfold https://unfold.example.com/mcp
```

When `UNFOLD_MCP_ISSUER` is another client's issuer, point Claude Code at its own: add `"authServerMetadataUrl": "https://id.example.com/application/o/unfold-mcp/.well-known/openid-configuration"` to the server's `oauth` object ([Claude Code](https://code.claude.com/docs/en/mcp)).

Then run `/mcp` in Claude Code, choose `unfold` and **Authenticate**. If the provider lists exact redirect ports only, add `--callback-port <port>` and register `http://localhost:<port>/callback`.

VS Code, in the user `mcp.json` (command **MCP: Open User Configuration**):

```json
{
  "servers": {
    "unfold": {
      "type": "http",
      "url": "https://unfold.example.com/mcp",
      "oauth": { "clientId": "unfold-mcp" }
    }
  }
}
```

Cursor, in `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "unfold": {
      "url": "https://unfold.example.com/mcp",
      "auth": { "CLIENT_ID": "unfold-mcp" }
    }
  }
}
```

### Claude, and a Claude project

Add Unfold once to your Claude account and every conversation can use it: a chat, a [Claude Code session in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web) and a project. In a project, the project's own conversation can then start jobs in Ploeg and follow them, while the work itself runs in Ploeg's workers.

1. Register the redirect URI for Claude from [step 1](#1-register-a-client-at-the-identity-provider), and make sure Anthropic's addresses reach `/mcp`, its metadata and the provider ([step 2](#2-configure-the-unfold-server)).
2. In claude.ai, open **Settings → Connectors**, choose **Add custom connector** and enter `https://unfold.example.com/mcp`, or [the URL you made for claude.ai](#a-second-url-for-claudeai). Choose **OAuth** with **Your own OAuth client** and enter the client id `unfold-mcp`; there is no secret. On a Team or Enterprise plan an Owner adds it for the organisation first ([custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)).
3. Choose **Connect** and sign in at your provider as yourself.
4. Tell the project how to use it, in its instructions, for example:

   ```text
   Start work for agents with unfold_start_work, from the project's own conversation and not in a thread. Look the project up with unfold_projects first. When you check on the work, call unfold_my_work with this project's name, and report what needs me, the pull requests, what they cost, and any question an agent asks. Say nothing when nothing changed.
   ```

What to expect:

* Starting work spends money, so Unfold asks you to confirm each start with a form. Where your client cannot show one, Unfold keeps the start ready and Claude gives you a link ([below](#start-work-from-a-client-that-cannot-ask-you)). Claude's documentation names forms for Claude Code; whether each Claude app shows them is not confirmed here.
* To let a project start work while you are away, [allow it on the project's page](#let-your-ai-clients-start-work-without-asking).
* With the `mcp.tasks` flag on, a client that follows MCP tasks gets the outcome by itself ([below](#follow-a-hand-off-as-a-task)). Unfold does not wake a conversation by itself. In a Claude project, ask for a scheduled task that calls `unfold_my_work`, such as every hour on working days. For your phone, turn on [notifications](follow-handed-off-work.md#get-notified-on-your-phone): work your AI clients started for you counts as yours, so you hear when it needs you and when its pull request is ready.
* Unfold cannot tell a project's own conversation from one of its threads: both use your connector. The tool's description and the project's instructions say which one starts work.

#### Start work from a client that cannot ask you

1. Ask for the work in the conversation. The answer says that nothing started yet and gives a link to Unfold.
2. Open the link, on your phone or your computer. **Start work** shows what the client wrote: the project, the text, the Team, the repository and what it may spend. Change what you want.
3. Press **Start work**, or **Put it away** when you do not want it.

Nothing runs and nothing is spent before you press **Start work**. Until then the start also stands on Now, for a week. If you have not acted after ten minutes and [notifications](follow-handed-off-work.md#get-notified-on-your-phone) reach you, you get one notice that opens it. The conversation sees with `unfold_my_work` that it waits for you, and afterwards the Work Item it became, named after the client that prepared it and with the link you got. `unfold_get_work` takes that link too: ask "how is it going?" in the same conversation, and Claude finds its own job among your other work. Asking for the same work again gives the same link. 

When an agent asks something, answer in the conversation too. The client gives you a link that opens the answer form with your words filled in, next to the question and what continuing costs. Nothing is sent before you send it there. An answer that is too long for a link you paste yourself. The other actions are still refused in such a client, with a link to do them in Unfold.

#### Let your AI clients start work without asking

1. In Unfold, open the project and choose **Start without asking** under **AI clients**. The project needs a Team and a repository that is ready.
2. Set how many jobs may start a day, the most for one attempt, and the last day.
3. Read what you allow and choose **Allow this**.

From then on `unfold_start_work` starts work in that project at once, for every AI client you signed in to Unfold over HTTPS, and only for you. It keeps asking when the day's jobs are used up, for another repository or Team than the text names, and for every other action. The same title and brief start once a day, so a client that repeats itself starts nothing twice. The project's page shows what each person allowed, how many started today and whether you get a notice when their work needs you; **Stop** ends it at once, and an administrator can stop anyone's. Each start leaves an Action Record that names the permission and the text you agreed to ([why it works this way](../adr/adr-0070-a-person-lets-the-ai-clients-they-connected-start-work-in-one-project-within-limits-they-set.md)).

### Open WebUI

Open WebUI is a shared chat front end: an administrator adds Unfold once, and each person who may use it signs in to the provider as themselves. It calls Unfold from its own server, not from the browser, so the Unfold endpoint must be reachable from Open WebUI's backend. Open WebUI 0.12.4 or later speaks MCP 2026-07-28 and shows Unfold's confirmations as a form in the chat; 0.13.0 or later also shows the Work Item card ([fit record](../research/2026-11-20-chat-surfaces-fit.md)).

1. At the provider, create a separate **confidential** client for Open WebUI, such as `unfold-mcp-open-webui`, because Open WebUI's OAuth 2.1 (Static) mode sends a client secret and supports no public client. Give it the `unfold:mcp` scope mapping from step 1 above, `openid` and `offline_access`, the same subject mode, and the redirect URI `<WEBUI_URL>/oauth/clients/mcp:<connection id>/callback`, with the literal colon. `<connection id>` is the ID you give the connection in the next step; it must not change afterwards.
2. Add the client id to `UNFOLD_MCP_CLIENT_IDS` and, with Authentik, the issuer of the new application, such as `https://id.example.com/application/o/unfold-mcp-open-webui/`, to `UNFOLD_MCP_ADDITIONAL_ISSUERS`. Set `UNFOLD_MCP_REQUEST_SCOPES` to `openid unfold:mcp offline_access`. Open WebUI requests the scopes the protected resource metadata lists when the connection names none, and asks for no refresh token unless `offline_access` is among them. With Authentik, keep `UNFOLD_MCP_TOKEN_AUDIENCE=client-id`.
3. In Open WebUI, as an administrator: **Admin Settings → Integrations → Manage Tool Servers → +**, type **MCP (Streamable HTTP)**, URL `https://unfold.example.com/mcp`, authentication **OAuth 2.1 (Static)** with the client id and secret, and the connection ID from step 1. Leave the scopes empty. Under **Access Control**, grant the groups whose members may use Unfold; without a grant only administrators see it.
4. Each person enables **Unfold** once under **+ → Tools** in a chat. Open WebUI sends them to the provider, and keeps the grant for their account only. Their first use still needs the browser sign-in to Unfold described above.

Do not use the **OAuth** mode, which forwards the token of the person's Open WebUI sign-in: that token is issued to Open WebUI's own client, so Unfold would have to accept every token issued to it. Do not use **Bearer** or **Session**: Unfold accepts only a person's access token from its provider.

What changes with Open WebUI:

* A confirmation appears only while the chat is open in a browser tab, and waits at most 120 seconds by default (`WEBSOCKET_EVENT_CALLER_TIMEOUT`); otherwise Open WebUI cancels it and nothing changes. Automations and Open WebUI's API cannot confirm.
* Open WebUI names no client, so its actions are recorded with the channel `mcp:mcp 0.1.0`, the MCP Python SDK's default.
* Open WebUI refreshes a token five minutes before it expires, but does not refresh after a 401, so a refused token means enabling the tool again.
* Open WebUI ignores MCP prompts, so `now`, `handoff` and `takeover` are not offered there.
* Connect Open WebUI to Unfold directly, not through an MCP gateway such as LiteLLM's. Through LiteLLM 1.110 the person's token still arrives, but no confirmation reaches the chat, so every action is refused, and the Work Item card is lost ([probe](../research/evidence/2026-11-20-chat-surfaces/7-litellm-gateway-probe.md)).

## Protocol revisions

The endpoint serves both eras on the same URL and decides per request:

* **2026-07-28.** No handshake and no session: each request carries `_meta["io.modelcontextprotocol/protocolVersion"]` and `_meta["io.modelcontextprotocol/clientCapabilities"]`, and the `MCP-Protocol-Version`, `Mcp-Method` and, for `tools/call`, `Mcp-Name` headers, which must match the body (400 with `-32020` otherwise). `server/discover` lists the supported revisions, an unknown revision gets 400 with `-32022` and that list, and an unknown method, such as `ping`, which this revision removed, gets 404 with `-32601`. Every result carries `resultType` and the server's identity in `_meta`.
* **2025-11-25, 2025-06-18 and 2025-03-26.** The client sends `initialize`, Unfold answers it, mints no `Mcp-Session-Id`, and serves each later request on its own. A request without `MCP-Protocol-Version` is treated as 2025-03-26.

GET and DELETE on the endpoint get 405: there is no standalone server-to-client stream and no session to end. Unfold uses none of the features 2026-07-28 deprecates or moves out of the core (Roots, Sampling, Logging). The one request it sends to a client over HTTP is a 2025 client's confirmation, on the stream of the call that needs it ([below](#what-changes-over-http)). The one extension it serves besides MCP Apps is Tasks, for a hand-off or work it started, behind the `mcp.tasks` flag ([below](#follow-a-hand-off-as-a-task)).

## What changes over HTTP

* `unfold_ask` spends only after the person confirms. A 2026-07-28 client that declares form elicitation gets an `input_required` result with the question, and retries the call with the answer under `inputResponses` and the `requestState` it received. That state is sealed for that person, that question and 10 minutes, and spends at most once. A retry without an answer is asked again. A client that closes the form without an answer (`cancel`) spends nothing and is told to ask in Unfold, with the link. A 2025 client, such as VS Code 1.147, is asked on the stream of its call, as the next item describes.
* The action tools (`unfold_hand_off`, `unfold_start_work`, `unfold_approve_work`, `unfold_reject_work`, `unfold_stop_work`, `unfold_retry_work`, `unfold_answer_question`, `unfold_add_note`, `unfold_take_over`, `unfold_hand_back`, `unfold_do_myself`, `unfold_own_work`, `unfold_steer_session`, `unfold_message_session`, `unfold_answer_permission`) confirm the same way: `input_required` with the exact effect and cost, then one use of the sealed confirmation. They act only if the text the person agreed to is still what the action would do. `unfold_start_work` alone asks nothing for a start the person [allowed on the project's page](#let-your-ai-clients-start-work-without-asking), and alone is [kept ready in Unfold](#start-work-from-a-client-that-cannot-ask-you) when the client cannot ask or the confirmation is lost ([Act on work from an AI client](ask-from-an-ai-client.md#act-on-work)).
* A 2025 client confirms on a stream. When its `initialize` declared form elicitation and a confirming `tools/call` accepts `text/event-stream`, Unfold answers that call with a stream: an `elicitation/create` request with the same text, then the result once the person answers. The client sends its answer as its own POST, which gets 202. Unfold matches the answer to the waiting call by the person, the OAuth client and a random request id, in this process only. An answer from someone else, to a call that already ended, or sent to another process or after a restart, gets 400 and changes nothing. A call waits at most two minutes, and never past five seconds before its access token expires; then, and when the client closes the stream or Unfold shuts down, it ends with `mcp_confirmation_missing` and the link to the Unfold page, and nothing changes. Unfold remembers the declaration per person, OAuth client and `User-Agent` for 24 hours, in this process. A client that declared no elicitation, a request that does not accept a stream, or a process that did not see the `initialize` is refused with `mcp_confirmation_unsupported` and the link. Every other request stays plain JSON. While it waits, Unfold writes an SSE comment every 15 seconds; a reverse proxy in front of Unfold must still let such a response stream for two minutes without buffering it or capping its total time.
* `unfold_digest` without `since` covers the last 24 hours, because the "since your previous digest" mark is kept per machine by the stdio server.
* Every tool reads with the person's own account and Teams, at the lower of the stored role and the role the token's groups entitle. Its credential reaches only the API calls the tools make; it cannot approve editor sign-ins, manage credentials or reach the agent host.
* Every action is recorded in Unfold's Action Records and at Ploeg with the channel `mcp:<client name and version>` and, for a spend, the hash of the confirmation text the person agreed to ([ADR-0037](../adr/adr-0037-people-act-on-work-through-either-mcp-server-and-every-action-names-its-person-channel-and-confirmation.md)). A 2025 client over HTTP names no client on its calls and shows as `mcp:unnamed client`.
* The confirmation key, its replay ledger and the calls that wait for a 2025 client's answer live in the one Unfold process. A restart, or a second replica, refuses a pending confirmation, so the person is asked again and nothing is spent twice.
* A message is at most 1 MiB, and receiving it may take at most 15 seconds (the server's `requestTimeout`). A larger message is answered with 413 "Message exceeds 1 MiB." once Unfold has read the rest of it, up to 8 MiB more; past that the connection is dropped.

## Follow a hand-off as a task

With the `mcp.tasks` [feature flag](../../apps/unfold/docs/operations/feature-flags.md) on for a person, a confirmed `unfold_hand_off` answers a 2026-07-28 request that declares `io.modelcontextprotocol/tasks` in its `_meta` capabilities with a task ([Tasks extension 2026-07-28](https://github.com/modelcontextprotocol/ext-tasks/blob/main/specification/2026-07-28/tasks.md)) instead of its summary. `server/discover` lists the extension, and `tasks/get`, `tasks/update` and `tasks/cancel` answer, only while the flag is on; otherwise they get 404 with `-32601`. A request that does not declare the extension, a 2025 client without core tasks ([below](#a-2025-11-25-client-such-as-vs-code)) and the stdio server get the synchronous result.

* **Started work too.** A confirmed `unfold_start_work` answers a 2026-07-28 client with a task as well. Its id names the Work Item and the time it started, under a MAC over those and the person, and it is followed from that Work Item directly. What follows about questions, the end and cancelling is the same; a 2025 client gets the summary.
* **Confirm first.** The confirmation round trip finishes before the task is returned, and the task is returned only after Unfold assigned the Team's tracker user, so `tasks/get` answers at once.
* **No task store.** The task id is the tracker task, the Team, the highest Work Item id that existed for that task before the hand-off and the hand-off time, followed by a MAC over those, the person and the Tenant that owns the task connection. The person and Tenant come from each request's own sign-in, so another person, another Tenant, someone who lost the connection, a changed id or an unknown id all get `-32602`. A `tasks/*` request that sends `Mcp-Name` must send the task id there (`-32020` otherwise). The signing keys live in Unfold's encrypted internal state; a new key signs from every 30 days and the previous one still opens, so a task lives at least 30 and at most 60 days.
* **What `tasks/get` says.** It reads the tracker task's Work Items through `GET /api/task-sources/:source/tasks/:id/ploeg` and follows the first one of that Team with a higher id than before the hand-off. Until Ploeg makes it, the task is `working` with "Ploeg has not picked it up yet"; if the Team's tracker user is taken off the task first, it is `completed` with `isError`. Then it is `working` with why the Work Item waits and its fix, as `unfold_now` says it, and the Unfold link; `input_required` while it waits on questions for a person; and `completed` once a pull request waits for review or the Work Item is done, withdrawn or stale, with the pull request, the spend and the link. Withdrawn or stale is `completed` with `isError: true`; `failed` is not used. Every answer carries `statusMessage`, `ttlMs: null` and `pollIntervalMs: 30000`. One answer serves the same person and task for 15 seconds.
* **Questions.** Each waiting question is one form elicitation, at most 16, keyed `<question id>.<8 hex>` from the exact text shown, so a key never names two requests. The form quotes the agent's question as data and says what answering does: wait for the other questions, resume the Round or start over, with what it may spend. An `accept` with an `answer` goes through the same route and checks as `unfold_answer_question`, with the confirmation hash of that form's text. A `decline` or `cancel` records nothing and leaves the question open in Unfold. Keys that are unknown, already answered, or superseded because the effect changed are ignored.
* **Cancel stops following, never the work.** `tasks/cancel` is acknowledged and changes nothing in Unfold or Ploeg; `tasks/get` keeps reporting the Work Item's real state. Stop the Work Item with `unfold_stop_work`, which asks you to confirm.

### A 2025-11-25 client, such as VS Code

A 2025-11-25 client that declares core `tasks` in its `initialize` ([Tasks, 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/utilities/tasks)), as VS Code 1.147 does, follows a hand-off with the protocol's own tasks, behind the same `mcp.tasks` flag. Over HTTP, Unfold remembers that declaration for the same person, client and `User-Agent`, as it remembers MCP Apps and form elicitation.

* **What it offers.** `initialize` answers with `tasks: { cancel: {}, requests: { tools: { call: {} } } }`, and `tools/list` marks `unfold_hand_off`, and no other tool, with `execution: { taskSupport: "optional" }`. VS Code asks for a task only when both are there. `tasks/list` is not offered: without a task store there is nothing to list.
* **One task id, two shapes.** A `tools/call` of `unfold_hand_off` with the `task` parameter confirms as before, then answers `{ task }` with the same sealed task id, status and message as above, as `ttl: null` and `pollInterval: 30000`. The person and Tenant checks are the same, so another person's `tasks/get`, `tasks/result` or `tasks/cancel` gets `-32602`.
* **It ends when Ploeg picks the task up.** `tasks/get` is `working` with "Ploeg has not picked it up yet" until a Work Item exists, then `completed` with "Ploeg picked task … up as Work Item …", its state and the link, also when it waits on a question: a 2025 client is not asked questions through the task. A task taken back before that is `completed` with the reason, and a Work Item that already finished completes as above. `tasks/result` then gives the tool result, with `isError` when it stopped; before that it answers `-32602`.
* **Cancel stops following.** `tasks/cancel` answers the task as `cancelled` with "Stopped following the hand-off. The hand-off stays", and changes nothing in Unfold or Ploeg. Without a store, a later `tasks/get` reports the hand-off's real state again.
* **Status messages need a stream.** VS Code 1.147 shows a `statusMessage` it receives as a `notifications/tasks/status`, not one it reads while polling `tasks/get`, and Unfold sends no notifications. So VS Code waits on the task and shows its result, not the message on the way.

## Verify

```sh
curl -si -X POST https://unfold.example.com/mcp | grep -i www-authenticate
curl -s https://unfold.example.com/.well-known/oauth-protected-resource/mcp
```

The first answers 401 with `resource_metadata` and `scope`; the second names the issuer under `authorization_servers` and the exact URL as `resource`. After signing in, ask the client "what waits for me in Unfold?".

## Test it end to end

`npm run test:mcp-e2e` in `apps/unfold` starts a throwaway Authentik with Docker Compose, provisions both providers as this page says, signs people in on Authentik's own login page in Chromium, and connects the official MCP TypeScript client through the real sign-in. A stand-in Ploeg and inference gateway count every admitted Ask, so nothing reaches a model and nothing is spent. It checks:

* that the access token carries `groups`, `azp`, `scope` and a 10-minute lifetime, and the same `sub` as the browser provider, so a person's MCP sign-in finds their browser account;
* refresh tokens, and that a refreshed token carries the groups Authentik has now: a demoted admin acts as a viewer, and a person in no admitted group gets 403;
* that a person reads only their own Teams' Work Items;
* that one `unfold_ask` confirmation spends exactly once, and that a replayed, tampered, foreign or other-question confirmation spends nothing; a 2025 client never spends;
* that Unfold's browser-client access token, the ID token and the refresh token are refused;
* that the session cookie alone gets 401, another origin cannot send a bearer token, and a wrong `Origin`, method or content type is refused;
* the MCP conformance scenarios `server-initialize`, `ping` and `tools-list`, which are 2025 scenarios;
* that no token, delegated credential or upstream key appears in a tool result or log line.

Set `UNFOLD_E2E_AUTHENTIK_URL` and `UNFOLD_E2E_AUTHENTIK_TOKEN` to run it against an Authentik you already have; each run provisions its own names. The nightly workflow runs it with Authentik as job services.

## Symptom → cause → fix

| Symptom | Cause | Fix |
| --- | --- | --- |
| `/mcp` answers 404 or the Unfold page | `UNFOLD_MCP_RESOURCE` is unset, or its path differs from the routed one | Set it to the exact URL, path included |
| The client never opens a browser | It cannot read the metadata or the provider's discovery | Check both URLs above from the client's machine |
| 401 `the token lives longer than 600s` | The provider issues longer access tokens | Set the access token validity to 10 minutes, or raise `UNFOLD_MCP_MAX_TOKEN_LIFETIME` |
| 401 `the token has no azp or scope` | The client sent an ID token | Use a client that sends the access token |
| 401 `the token is meant for another audience; its aud must be …` | The provider put the client id in `aud`, not the resource URL | Have the provider honour the `resource` parameter, or set `UNFOLD_MCP_TOKEN_AUDIENCE=client-id` and list the client id |
| 401 `the token is meant for another audience` under `client-id` | The token's `aud` names neither the resource nor a listed client id | Pass `unfold-mcp` as the client id, or add the id to `UNFOLD_MCP_CLIENT_IDS` |
| 401 `the token was issued to a client this server does not accept` | `UNFOLD_MCP_CLIENT_IDS` is set and the token's `client_id` or `azp` is not in it | Add the client id or its Client ID Metadata Document URL, or empty the list under `resource` |
| 401 `the token was issued by another issuer` | The token's `iss` differs from `UNFOLD_MCP_ISSUER` by even one character, such as a trailing slash | Copy the issuer exactly from the provider's discovery document |
| 403 `insufficient_scope` | The token lacks `unfold:mcp` | Attach the scope to the provider and sign in again |
| 403 "no Unfold account belongs to this identity" | The person never signed in to Unfold in the browser, or the two providers give different subjects | Sign in to Unfold in the browser once first, then connect again; if it persists, set both providers to the same subject mode |
| 403 "holds none of the groups this workbench admits" | The token carries no admitted group or role | Check the `unfold:mcp` mapping returns groups, and that the person is in an admitted group |
| 503 "signing keys are unavailable" | Unfold cannot reach the provider's key set | Check egress and `UNFOLD_MCP_JWKS_URL` |
| `unfold_ask` or an action tool says the client cannot confirm | The client speaks 2025 over HTTP, or declares no form elicitation | Use it over stdio, or act in Unfold |
| An action says "the confirmation was closed without an answer" and you never saw a question | The client declares elicitation but cancels it unseen; Claude Code's VS Code extension does, within about 50 ms | Open the link it gives and act in Unfold, or use the terminal `claude` |
