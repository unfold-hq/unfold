---
type: how-to
audience: [operator, owner]
owner: unfold
last_verified: 2026-12-24
verified_by: "Ran apps/unfold/test/e2e/sign-in-zitadel.e2e.ts on 2026-12-24: Zitadel 4.23.2, Ploeg 0.2.0-rc.163 and this Unfold in Docker Compose, signed in through a real browser up to GitHub's own form, with the token renewed, a role taken away, and configure.mjs run a second time. Provoked each fault in the table of step 5 on that setup. Those containers got their settings from the settings on this page through the code behind scripts/install-values.ts; apps/unfold/test/zitadel-sign-in.test.ts renders the chart with them and compares the two, and compares values.yaml with them. Read the console's screens for steps 1 and 4 on that Zitadel. Not run on a Kubernetes cluster, against Zitadel Cloud or against GitHub itself."
---

# Set up sign-in with Zitadel

Use this when you want people to sign in to Unfold through [Zitadel](https://zitadel.com), and to connect GitHub, GitLab or ClickUp from Unfold's own screens. Connecting needs more than a sign-in: Ploeg accepts it only with proof of who asks, a short-lived token that Zitadel issues for that person ([Proving people to Ploeg](../../apps/unfold/docs/operations/live.md#proving-people-to-ploeg)). Result: one sign-in at Zitadel gives a person their role in Unfold, and Ploeg records what they change as *proven*.

A script does the work in Zitadel and writes the matching settings for your installation. You can try the whole setup on your own machine first.

You need:

- Zitadel 4.23.2 or later. Earlier 4.x releases have [published security holes](https://github.com/zitadel/zitadel/security/advisories) that let one account reach another.
- Docker with Compose for the trial, Node.js 22 or later for the script.
- A checkout of the Unfold release you install:

```sh
version=<version>
git clone --depth 1 --branch "unfold-v$version" https://github.com/unfold-hq/unfold
cd unfold/apps/unfold/ops/zitadel
```

## Try it on your own machine

Two commands start Zitadel, Ploeg and Unfold together, set up by the same script you run later:

```sh
UNFOLD_VERSION="$version" docker compose run --rm configure
docker compose up --wait
```

1. Open `https://unfold.localhost:8443` in Chrome, Edge or Firefox. The example makes its own certificate, so the browser warns twice: once for Unfold and once for Zitadel.
2. Choose **Continue with Zitadel** and sign in as `ada@example.com` with password `Example-only-1`.
3. Open **Settings › Connections › Connect GitHub**, choose **Continue to GitHub**, and choose it again on the page that follows. GitHub's own form opens with the App filled in. Stop there: this example has no secret store to keep the App's key in, and no address GitHub can reach.
4. See that Ploeg recorded who asked:

    ```sh
    docker compose exec ploeg-database psql -U postgres ploeg -c "select actor, action, detail->'attribution'->>'proof' as proof from audit_log"
    ```

    The row says `connection.flow_started` and `proven`.

Zitadel's console is at `https://auth.localhost:8443/ui/console`, with the same account. `docker compose --profile "*" down -v` removes everything. The passwords in this example are public, so never expose it.

## 1. Give the script access to Zitadel

In Zitadel's console, signed in to the organisation your people are in:

1. Under **Users › Service Accounts**, make a service account, for example `unfold-setup`, and give it a personal access token that expires tomorrow.
2. Under **Default settings**, choose the **+** next to the administrators and give the account the role **Iam Owner**. The script needs it to read and set the token lifetime, which Zitadel keeps for the whole instance.

You delete this account in step 3.

## 2. Run the script

```sh
read -rs ZITADEL_TOKEN && export ZITADEL_TOKEN
node configure.mjs --zitadel https://auth.example.com --unfold https://unfold.example.com --admin you@example.com
```

`--unfold` is the address people open Unfold at. `--admin` is the Zitadel login name of the first administrator, who must have an account there already. Add `--team` when your Ploeg Team is not called `delivery`. The script:

- makes a project `Unfold` with the roles below, and a project `Ploeg` whose id is the audience of the proof;
- makes one application, `Unfold workbench`, that signs people in, renews their sign-in and exchanges it for the proof;
- adds an action that puts a person's roles in the Unfold project in their tokens as `groups`;
- gives the administrator their roles.

It stops when Zitadel's access tokens live longer than five minutes, because Ploeg refuses a longer proof. Zitadel's default is twelve hours, and one setting covers every application on the instance: with five minutes, an application that does not renew its tokens sends people back to Zitadel sooner. Add `--set-token-lifetime` to change it.

Running the script again finds what is there and adds what is missing. It keeps the client secret unless you add `--new-secret`.

### Keep staging and production separate

When both installations use one Zitadel organisation, give each its own application name and output directory. Replace the example organisation id with the one from Zitadel's console.

```sh
node configure.mjs --zitadel https://auth.example.com --organization-id 405387701412495364 \
  --unfold https://staging.example.com --application-name "Unfold staging" --out sign-in/staging
node configure.mjs --zitadel https://auth.example.com --organization-id 405387701412495364 \
  --unfold https://unfold.example.com --application-name "Unfold production" --out sign-in/production
```

`--organization-id` makes the script stop before any change if the service account belongs to a different organisation. `--application-name` gives each installation its own client id and secret. If the named application already exists, its only redirect must be the `--unfold` address followed by `/api/auth/oidc/callback`. Otherwise the script stops before any change, even with `--new-secret`.

Keep using the same options on each run. Without `--application-name`, the script adds missing redirects to the shared `Unfold workbench` application as before. The two applications still share the projects, roles and token lifetime. Use the files from the matching directory for each installation in step 3.

## 3. Use the result

The script writes three files in `sign-in/`.

**`credentials.env`** holds the application's client secret. Put it in the Secret `unfold-credentials` under `UNFOLD_EXCHANGE_CLIENT_SECRET`, through your secret mechanism, and delete the file.

**`installation.yaml`** is the `signIn` part of the settings file in [Install from one settings file](install-from-one-settings-file.md). Put it in place of the one there and carry on with that page. It looks like this, with your address and ids. Keep the quotes around the ids:

```yaml
signIn:
  issuer: "https://auth.example.com"
  clientId: "405387701412495364"
  name: Zitadel
  scopes:
    - openid
    - email
    - profile
    - offline_access
    - "urn:zitadel:iam:org:project:id:405387701211103236:aud"
  tokenExchange:
    url: "https://auth.example.com/oauth/v2/token"
    clientId: "405387701412495364"
    audience: "405387701211103236"
```

**`values.yaml`** is for an installation whose [Helm values you write by hand](self-host-the-whole-stack.md#4-write-the-values), such as one with code on Forgejo. Leave it out when you use the settings file, which becomes the same values. Pass it to Helm after your own: `-f values.live.local.yaml -f sign-in/values.yaml`.

- Helm replaces a list whole, so its entry under `ploeg.operator.consumers` replaces yours. If yours has another budget or another Secret, change that here.
- It says who may connect. What they may connect to and where Ploeg keeps the credentials stay your own settings: [Let operators connect trackers and forges](../../apps/ploeg/docs/how-to/let-operators-connect-trackers-and-forges.md) and [Configure a connection secret store](../../apps/ploeg/docs/how-to/configure-a-connection-secret-store.md).

Then delete the service account from step 1 in Zitadel.

## 4. Give other people a role

In Zitadel's console, under **Role Assignments**, choose **New**, the person, the project `Unfold`, and one role from each row:

| Role | Meaning |
| --- | --- |
| `unfold-admins`, `unfold-operators` or `unfold-viewers` | What they may do in Unfold. Without one they cannot sign in. Only `unfold-admins` can connect a forge or a tracker |
| `unfold/default/admin`, `unfold/default/member` or `unfold/default/viewer` | Their membership of the default [Tenant](../reference/glossary.md#tenant) |

A person who is not an administrator also needs a Ploeg Team: one everybody shares in `config.ploeg.sharedTeams`, or their own in `config.ploeg.userTeams` ([Managed execution](../workflows/managed-execution.md#configure-the-services)).

Ploeg reads the roles from the proof itself. When you take `unfold-admins` away, Ploeg refuses that person's next connection within five minutes, even while their Unfold session is still open.

## 5. Check that it works

Sign in as the administrator, open **Settings › Connections** and start connecting GitHub. Then open **Status**, which says "Ploeg records what you do here as proven by your sign-in."

| What you see | Cause |
| --- | --- |
| "No access yet?" after signing in at Zitadel | The person has none of the three `unfold-` roles in the project `Unfold` |
| Back at Unfold's sign-in page, with `login_error=oidc_exchange` in the address for a moment | The client secret in `unfold-credentials` is not the application's |
| "Ploeg needs proof it is you", and Unfold's log says `person_proof.degraded` with `gap` `refused` | `config.auth.oidc.scopes` lacks the scope that ends in `:aud` |
| The same, minutes after signing in, with `gap` `expired` | `config.auth.oidc.scopes` lacks `offline_access`, so Unfold cannot renew the sign-in |
| "Ploeg did not accept Unfold's proof", followed by Ploeg's reason | That reason: for example, the token lives longer than five minutes, or its issuer is not `ploeg.operator.personTokens.issuer` |

## Limits

- The `groups` claim comes from Zitadel Actions v1, which Zitadel plans to remove in version 5. Version 5 has no release date. Its replacement, Actions v2, calls a service you host.
- The action covers people of the organisation it is made in. For several organisations, make it in each.
- Zitadel answers a plain token exchange with a token Ploeg cannot read. Unfold asks for the right one since the release that added this page.

The same example runs every night, with the changes of that day, in [the end-to-end suite](../operations/ci.md).
