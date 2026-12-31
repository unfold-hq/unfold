---
type: reference
audience: [operator, contributor]
owner: unfold
last_verified: 2026-12-24
verified_by: "Written on 2026-12-24 against every secrets.* reference in .github/workflows, scripts/github-workflow-policy.test.cjs, the site deploy guide, the documentation publishing page and ADR-0065. The end dates of the Cloudflare tokens come from the configuration of the jobs that make them, and the missing DNS write token from the last run of the apply job: no value or setting in GitHub or Cloudflare was opened for this page."
---

# Credentials

Every secret that Unfold's workflows read has one section here. It says what stops without the secret, who can replace it, when it ends and how to replace it. No value is ever in this repository.

Two checks keep the page true. [The workflow policy test](../../scripts/github-workflow-policy.test.cjs) fails when a workflow reads a secret that has no section, when a section names a secret that no workflow reads, or when a section misses a line. [The weekly CI overview](ci.md#the-weekly-ci-overview) lists a secret from 30 days before its end date, and every week while its end date is `unknown`. `never` means the provider gives the value no end date, and `not set` means nobody has set the secret yet.

Before you add a secret, use the first of these that works:

1. **No secret.** The workflow proves who it is through GitHub's OIDC, as signing and both extension marketplaces already do.
2. **A GitHub App of the organisation**, whose installation token lives one hour.
3. **A stored secret**, with the narrowest permissions, an end date, and a GitHub environment when one job reads it.

Never use a token that belongs to a person's own account. In Cloudflare, that means an [account-owned API token](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/) instead of a user token.

Today the Cloudflare account itself is the maintainer's. It [moves once](move-cloudflare-account.md), when an organisation can hold it ([ADR-0068](../adr/adr-0068-unfolds-credentials-belong-to-the-project-and-its-cloudflare-account-moves-once-to-an-organisation.md)); until then nobody else can replace a Cloudflare token.

The values of `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_DNS_READ_TOKEN` still come from the maintainer's own cluster, although [ADR-0065](../adr/adr-0065-unfold-delivery-depends-on-github-ghcr-and-cloudflare-and-on-no-operator-cluster.md) ended that on paper. That cluster replaces the first on the first day of each month and the third 30 days before it ends, sets them here, and applies the DNS config every hour. While it does, a value you set by hand can be overwritten, and when it stops, the old value ends on the date below. Setting new tokens by hand and then stopping those jobs is still to be done.

What the project holds besides these secrets, such as the domain and the marketplace accounts, is in [GOVERNANCE.md](../../GOVERNANCE.md#what-the-project-holds).

## Replace a secret

1. Make the new value at the provider the section names, with the permissions it names. Give it an end date of at most one year from today when the provider allows one.
2. Set it with the section's `gh secret set` command. The command asks for the value, so the value never reaches your shell history.
3. Run the section's check, and wait until it is green.
4. Revoke the old value at the provider.
5. Change the section's **Ends** line in a pull request: the new date, or `never` when the provider gives none.

After a leak, revoke the old value first, and accept that its job fails until step 3.

## The secrets

### `CLOUDFLARE_API_TOKEN`

- **For:** deploying the site and the documentation, and putting the page of a filmed change online, in the `site-deploy-*` jobs of `on_release_published.yml`, the `refresh` job of `on_site_refresh.yml`, the `deploy` job of `on_docs_change.yml` and the `page` job of `on_change_film.yml`.
- **Without it:** the published site and documentation stay up, and no change to them goes live. A filmed change links to its artifacts instead of a page online.
- **Issued by:** Cloudflare, under Manage Account, Account API Tokens. Account: Workers Scripts Edit, Account Settings Read, D1 Edit. Zone `unfoldhq.dev`: Workers Routes Edit.
- **Who can replace it:** an owner of `unfold-hq` who can sign in to the Cloudflare account. One person today.
- **Ends:** 2027-01-01
- **Set it:** `gh secret set CLOUDFLARE_API_TOKEN --repo unfold-hq/unfold`
- **Check it:** `gh workflow run on_docs_change.yml --repo unfold-hq/unfold --ref development`

### `CLOUDFLARE_ACCOUNT_ID`

- **For:** telling the Cloudflare jobs which account to use. It is an identifier and gives no access.
- **Without it:** the same jobs stop as without `CLOUDFLARE_API_TOKEN`, and so do the DNS jobs.
- **Issued by:** Cloudflare, on the account's overview page.
- **Who can replace it:** an owner of `unfold-hq`. One person today.
- **Ends:** never
- **Set it:** `gh secret set CLOUDFLARE_ACCOUNT_ID --repo unfold-hq/unfold`
- **Check it:** `gh workflow run on_docs_change.yml --repo unfold-hq/unfold --ref development`

### `CLOUDFLARE_DNS_READ_TOKEN`

- **For:** previewing the DNS records and the daily drift check, in the `dns` job of `on_dns_change.yml`.
- **Without it:** the daily check fails and opens its issue, and a DNS change is not applied, because `apply` waits for `dns`.
- **Issued by:** Cloudflare, under Manage Account, Account API Tokens. Zone `unfoldhq.dev`: Zone Read, DNS Read, Dynamic URL Redirects Read.
- **Who can replace it:** an owner of `unfold-hq` who can sign in to the Cloudflare account. One person today.
- **Ends:** 2027-03-04
- **Set it:** `gh secret set CLOUDFLARE_DNS_READ_TOKEN --repo unfold-hq/unfold`
- **Check it:** `gh workflow run on_dns_change.yml --repo unfold-hq/unfold --ref development`

### `CLOUDFLARE_DNS_WRITE_TOKEN`

- **For:** applying a merged DNS change, in the `apply` job of `on_dns_change.yml`. It is a secret of the `dns` environment, so no other job can read it.
- **Without it:** `apply` says so and passes, and the zone keeps its old records until someone changes them in Cloudflare.
- **Issued by:** Cloudflare, under Manage Account, Account API Tokens. Zone `unfoldhq.dev`: Zone Read, DNS Edit, Dynamic URL Redirects Edit.
- **Who can replace it:** an owner of `unfold-hq` who can sign in to the Cloudflare account. One person today.
- **Ends:** not set
- **Set it:** `gh secret set CLOUDFLARE_DNS_WRITE_TOKEN --env dns --repo unfold-hq/unfold`
- **Check it:** the `apply` job of the next push that changes `apps/site/ops/dns/`. It has no manual run.

### `PLOEG_PIN_APP_CLIENT_ID`

- **For:** Identifying the installed GitHub App that queues Ploeg pins.
- **Without it:** Ploeg pins need manual queue entry.
- **Issued by:** GitHub, in the App settings.
- **Who can replace it:** An owner of `unfold-hq`.
- **Ends:** never
- **Set it:** `gh secret set PLOEG_PIN_APP_CLIENT_ID --repo unfold-hq/unfold`
- **Check it:** Check the token step in the next On Ploeg Pin run.

### `PLOEG_PIN_APP_PRIVATE_KEY`

- **For:** Signing the request for a repository token with Contents and Pull requests write. Rotate the key each January and revoke the previous key after verification.
- **Without it:** Ploeg pins need manual queue entry.
- **Issued by:** GitHub, in the App settings.
- **Who can replace it:** An owner of `unfold-hq`.
- **Ends:** never
- **Set it:** `gh secret set PLOEG_PIN_APP_PRIVATE_KEY --repo unfold-hq/unfold < key.pem`
- **Check it:** Check the token step in the next On Ploeg Pin run.

### `RENOVATE_APP_ID`

- **For:** naming the GitHub App that `on_renovate.yml` signs in as. It is an identifier and gives no access.
- **Without it:** Renovate fails, and no dependency update arrives.
- **Issued by:** GitHub, on the settings page of the organisation's Renovate App.
- **Who can replace it:** an owner of `unfold-hq`. One person today.
- **Ends:** never
- **Set it:** `gh secret set RENOVATE_APP_ID --repo unfold-hq/unfold`
- **Check it:** `gh workflow run on_renovate.yml --repo unfold-hq/unfold --ref development`

### `RENOVATE_APP_PRIVATE_KEY`

- **For:** signing in as that App. `on_renovate.yml` trades it for a token that reaches this repository only and lives one hour.
- **Without it:** Renovate fails, and no dependency update arrives.
- **Issued by:** GitHub, under Private keys on the App's settings page. GitHub gives an App key no end date, so replace it every January with the yearly check in GOVERNANCE.md.
- **Who can replace it:** an owner of `unfold-hq`. One person today.
- **Ends:** never
- **Set it:** `gh secret set RENOVATE_APP_PRIVATE_KEY --repo unfold-hq/unfold < key.pem`, with the file GitHub downloaded. Delete the file afterwards.
- **Check it:** `gh workflow run on_renovate.yml --repo unfold-hq/unfold --ref development`

### `AGENT_STANDARDS_MODEL_KEY`

- **For:** the optional model comparison in `on_agent_standards.yml`, which runs only while the variable `AGENT_STANDARDS_SURVEY_ENABLED` is on.
- **Without it:** the survey runs without a model.
- **Issued by:** the model provider behind the variable `AGENT_STANDARDS_MODEL_URL`, as a key with its own small budget.
- **Who can replace it:** an owner of `unfold-hq` who can sign in at that provider. One person today.
- **Ends:** not set
- **Set it:** `gh secret set AGENT_STANDARDS_MODEL_KEY --repo unfold-hq/unfold`
- **Check it:** `gh workflow run on_agent_standards.yml --repo unfold-hq/unfold --ref development`, with the variable on.
