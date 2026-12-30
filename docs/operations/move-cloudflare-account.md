---
type: how-to
audience: [operator, contributor]
owner: unfold
last_verified: 2026-12-24
verified_by: "Written on 2026-12-24 from the DNS config, both wrangler.toml files, the site deploy guide and Cloudflare's documentation. Nobody has done this move. No setting in Cloudflare was opened, so where the domain is registered and what else the current account holds is not known."
---

# Move Unfold to its own Cloudflare account

**Goal:** `unfoldhq.dev`, the site, the documentation, the sign-ups and `privacy@unfoldhq.dev` run in a Cloudflare account that holds nothing but Unfold and belongs to an organisation. [ADR-0068](../adr/adr-0068-unfolds-credentials-belong-to-the-project-and-its-cloudflare-account-moves-once-to-an-organisation.md) says why, and why it waits until there is such an organisation.

You need Super Administrator rights in both accounts, access to the registrar of `unfoldhq.dev`, ownership of `unfold-hq` on GitHub, and somebody who runs the staging cluster. Images, the chart and the extension do not depend on any of this.

## 1. Prepare, days ahead

1. Look up where `unfoldhq.dev` is registered. If that is Cloudflare, read [moving a registration](https://developers.cloudflare.com/registrar/faq/) first: the registration moves by a separate request, the zone must already exist in the new account, and the domain cannot move again for 30 days.
2. Create the account in the organisation's name, with a mailbox of the organisation. Require a second factor. Add every owner of `unfold-hq` as Super Administrator, and put the recovery codes in the shared vault.
3. List what the old account holds for Unfold that this page does not name, and add it here. Check that nothing outside this repository still sets the Cloudflare secrets or writes the zone: [Credentials](credentials.md) says what does today, and it would put the old account's tokens back after the move.
4. Export the zone's records in the old account, and add `unfoldhq.dev` to the new account with them. It stays pending until step 2.3, and serves nothing yet. The [DNS config](../../apps/site/ops/dns/dnsconfig.js) is the reference; Email Routing's own records are not in it and must not be copied.
5. Create both sign-up databases in the new account, in the EU. The jurisdiction can only be set now ([ADR-0016](../adr/adr-0016-site-sign-ups-are-stored-in-cloudflare-d1-in-the-eu.md)):

    ```sh
    wrangler d1 create unfold-site-signups --jurisdiction eu
    wrangler d1 create unfold-site-signups-staging --jurisdiction eu
    ```

6. Open a pull request that puts the two new ids in [wrangler.toml](../../apps/site/wrangler.toml), and changes the controller on the privacy page when that changes. Do not merge it yet.
7. Make the three tokens in the new account as account-owned tokens, with the permissions in [Credentials](credentials.md#the-secrets) and an end date of at most one year. Keep them in the vault.
8. Verify the mailbox behind `privacy@unfoldhq.dev` as an Email Routing destination, if the new account lets you before the zone is active.
9. Deploy the four Workers to the new account from your own machine, with its token and account id in your shell: the site and the documentation, staging and production, from the tags that are live now and with the new database ids. [The site's guide](../../apps/site/docs/deploy.md#how-a-change-goes-live) and [the documentation's](docs-publishing.md) name the build and the command. If Cloudflare refuses a route because the zone is still pending, do this right after step 2.3.
10. Agree on the moment with whoever runs the staging cluster. Its tunnel only serves names in its own account, and its certificates need a DNS token, so `staging-app.unfoldhq.dev` needs a new tunnel and a new token at the same moment.

## 2. Move, in a quiet hour

1. Stop what deploys: `gh workflow disable on_docs_change.yml --repo unfold-hq/unfold`, the same for `on_dns_change.yml`, `on_site_refresh.yml` and `on_release_train.yml`. Wait for running jobs.
2. In the old account, turn off DNSSEC and any zone hold. If DNSSEC was on, remove the DS record at the registrar and wait until it has expired everywhere.
3. At the registrar, replace the nameservers with the two the new account names. In the new account, choose **Re-check now** and wait until the zone is active. The old zone stops by itself; do not delete it.
4. Turn on Email Routing in the new account, with a rule from `privacy@unfoldhq.dev` to the mailbox. Send it a test mail.
5. Set the new values, each with the command in its section of [Credentials](credentials.md#the-secrets): `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_DNS_READ_TOKEN` and `CLOUDFLARE_DNS_WRITE_TOKEN`.
6. Merge the pull request of step 1.6 and turn the three workflows on again with `gh workflow enable`.
7. Run `on_docs_change.yml` and let the next release candidate deploy staging. Both now use the new tokens.
8. Copy the sign-ups. The old Worker took them until the switch, so export after it, with a session in the old account, and import with a session in the new one:

    ```sh
    wrangler d1 export unfold-site-signups --remote --output signups.sql
    wrangler d1 execute unfold-site-signups --remote --file signups.sql
    ```

    Import before the first sign-up reaches the new database, or remove the `CREATE TABLE` line. The file holds personal data: delete it afterwards.

## 3. Check

1. `gh workflow run on_dns_change.yml --repo unfold-hq/unfold --ref development` passes: the live zone equals the config.
2. `https://unfoldhq.dev`, `https://www.unfoldhq.dev`, `https://staging.unfoldhq.dev`, `https://docs.unfoldhq.dev` and `https://docs-staging.unfoldhq.dev` answer with a valid certificate.
3. The number of sign-ups equals the old database's, and a new one arrives.
4. Mail to `privacy@unfoldhq.dev` arrives.
5. GitHub and the Visual Studio Marketplace still show the domain as verified.
6. `staging-app.unfoldhq.dev` answers.

## 4. Finish

1. Revoke the three old tokens and delete the old Workers and databases. The databases hold personal data, so do not leave them. Cloudflare removes the old zone itself, about two weeks after the switch.
2. In one pull request, fill in the **Ends** lines and "who can replace it" in [Credentials](credentials.md), the Cloudflare row in [GOVERNANCE.md](../../GOVERNANCE.md#what-the-project-holds) and a dated line in ADR-0068.

## When it goes wrong

Before step 2.3, stop and nothing has changed. After it, put the old nameservers back at the registrar: the old account keeps the zone for a week, and the Workers and databases until you delete them. Set the old secret values again, and copy sign-ups made in between.
