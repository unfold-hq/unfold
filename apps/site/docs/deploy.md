# Deploy

The site is a static build served by a Cloudflare Worker whose code handles only `/api/*` (the sign-up form). A release candidate from `development` goes to staging at `https://staging.unfoldhq.dev` (Worker `unfold-site-staging`); production is `https://unfoldhq.dev` (Worker `unfold-site`). Production is rebuilt from `development` every morning, and a stable site release deploys it at once. `development` cuts only candidates. A stable site release comes from `main`: promote `development` to `main` with a merge commit, and the site's release job there cuts `unfold-site-vX.Y.Z` and deploys production. Unfold itself does not release from `main`. It has its own release train and deploys on its own release, outside the Unfold version ([ADR-0012](../../../docs/adr/adr-0012-the-marketing-site-releases-and-deploys-on-its-own.md)).

## Every morning

[`on_site_refresh.yml`](../../../.github/workflows/on_site_refresh.yml) is scheduled for 21:17 UTC on `development` ([ADR-0072](../../../docs/adr/adr-0072-the-public-site-rebuilds-itself-every-day-from-what-unfold-is-now.md)). It records the film and takes the pictures of the feature pages in Unfold as it is now, runs `pnpm run build:release`, deploys to production and checks the live pages, a missing page and every rule in `public/_redirects`. So a change that is merged to `development` is public the next morning, with the newest film, version, news and demo, and the newest version of [Unfold Desktop](architecture.md#the-page-of-unfold-desktop).

The schedule is set to the evening because GitHub starts it hours late. From 17 to 30 December 2026 the daily workflows planned at 02:23 and 05:45 UTC started five to nine hours after their time, so 21:17 UTC gives a new site before the working day begins. Look at the last runs before you move it: `gh run list --workflow on_site_refresh.yml --event schedule`.

When a step fails, the site that is live stays, and the workflow's issue says so ([scheduled runs report themselves](../../../docs/operations/ci.md#scheduled-runs-report-themselves)). The usual cause is a chapter of the film or a part of a picture that Unfold no longer shows; [the film](architecture.md#the-film) and [the pictures](architecture.md#the-pictures-of-unfold) say what to change. A release of Unfold Desktop that the site cannot read stops it too; the step "Build the site" then says what is wrong with it. To refresh the site by hand:

```sh
gh workflow run on_site_refresh.yml --repo unfold-hq/unfold --ref development
```

## How a change goes live

1. A commit scoped `site` (`feat(site): …`, `fix(site): …`) lands on `development`. Unfold's release train ignores it.
2. The site's release job runs semantic-release in `apps/site` with [.releaserc.cjs](../.releaserc.cjs). It counts only commits that touch `apps/site`, tags the commit and publishes a `unfold-site-v<version>` release whose page holds the notes; it commits nothing, so `apps/site/CHANGELOG.md` and `package.json` no longer move. `development` cuts `-rc.N` candidates, starting from the `unfold-site-v0.0.0` seed tag.
3. The published release starts a job that deploys when the tag starts with `unfold-site-v` or is an Unfold release candidate (`unfold-v0.x.y-rc.N`): a site `-rc.N` tag and every Unfold candidate go to staging (`wrangler deploy --env staging`), so staging's `/demo` follows Unfold, and any other site tag goes to production. Each deploy job checks out the tag with its history, because the build reads the release tags, installs Unfold's runtime dependencies (`npm --prefix ../unfold ci --omit=dev`) and the site's (`pnpm install --frozen-lockfile`), and runs `pnpm run build:release`. That first checks that `wrangler.toml` has a real D1 database id and that the commit can reach a release tag, and then runs `pnpm build`, which records the demo replay and assembles `/demo` before Astro builds. The job then runs `pnpm exec wrangler deploy` with the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and the [edge-verify action](../../../.github/actions/edge-verify/action.yml) checks `/`, `/nl`, `/try`, `/changes`, a link preview, `/robots.txt`, `/sitemap-index.xml`, `/favicon.svg`, `/demo/`, `/privacy` and `/nl/privacy` for a 200, a missing path for a real 404 and every rule in `public/_redirects`.

The jobs are `site-release` in `on_release_train.yml`, which runs after Unfold's own `release` job, so a site candidate follows the Unfold candidate of the same train, `site-release` in `on_source_change.yml` for a stable release from `main`, and `site-release-tag`, `site-deploy-staging` and `site-deploy-production` in `on_release_published.yml`. [`scripts/github-workflow-policy.test.cjs`](../../../scripts/github-workflow-policy.test.cjs) holds their routing, the tag rule and the deploy targets.

`site-release-tag` runs on every published release and outputs `channel=prerelease` for an enabled site or Unfold candidate tag, `channel=stable` for an enabled stable site tag and `channel=none` for anything else; the deploy jobs run on that output.

An Unfold release candidate redeploys staging from its own tag; it never deploys production. The site at that commit carries every released site change, plus site commits that do not release, such as `chore(site)` or `docs(site)`. A site release never publishes Unfold's images, charts or extension: Unfold's publication jobs only accept `unfold-v…` tags.

## The domains

| Release                   | Worker                                                     | Address                        | Indexed |
| ------------------------- | ---------------------------------------------------------- | ------------------------------ | ------- |
| `unfold-site-vX.Y.Z-rc.N` | `unfold-site-staging` (`[env.staging]` in `wrangler.toml`) | `https://staging.unfoldhq.dev` | no      |
| `unfold-site-vX.Y.Z`      | `unfold-site` (top level of `wrangler.toml`)               | `https://unfoldhq.dev`         | yes     |

Each deploy job names its address twice: as `UNFOLD_SITE_URL` in the build command and as `apex-url` for the live checks. Each Worker has a route in `wrangler.toml` for its hostname. A route only takes traffic for a hostname that has a proxied DNS record: the apex, `www` and `staging` each get a proxied `AAAA 100::` from the DNS config below. That address goes nowhere, which is fine because the Worker answers first.

Each Worker binds its own sign-up database: production `unfold-site-signups`, which holds the sign-ups staging collected before 2026-10-04, and staging `unfold-site-signups-staging`. Both are in the EU jurisdiction.

`workers_dev = true` stays on, so each Worker also answers on its `workers.dev` hostname. Those pages still canonicalise to the address the build was given.

`SITE_URL` in `src/config/site.ts` reads `UNFOLD_SITE_URL` and falls back to `http://localhost:4321` for local builds and `mise run verify`. Every canonical URL, `hreflang` link, the sitemap, `robots.txt` and the JSON-LD derive from it. A value with a path or a trailing slash fails the build.

## DNS

The `unfoldhq.dev` zone's records live in [ops/dns/dnsconfig.js](../ops/dns/dnsconfig.js) as DNSControl config; account-wide objects live outside this repository. [`on_dns_change.yml`](../../../.github/workflows/on_dns_change.yml) runs DNSControl in two jobs on GitHub Actions, and on no cluster the operator runs ([ADR-0065](../../../docs/adr/adr-0065-unfold-delivery-depends-on-github-ghcr-and-cloudflare-and-on-no-operator-cluster.md)). It installs DNSControl with the [dnscontrol action](../../../.github/actions/dnscontrol/action.yml):

- `dns` only reads. A push to `development` that changes `apps/site/ops/dns/`, the workflow or the action previews the corrections, and so does a manual run. Every day at 05:45 UTC it fails when the live zone differs from the config.
- `apply` runs after `dns` on that push alone, never on the schedule, a manual run or another branch, and applies the config with `dnscontrol push`.

`dns` reads the zone with the repository secret `CLOUDFLARE_DNS_READ_TOKEN`, a Cloudflare token with Zone Read, DNS Read and Dynamic URL Redirects Read on `unfoldhq.dev` alone. `apply` runs in the GitHub environment `dns` and reads that environment's secret `CLOUDFLARE_DNS_WRITE_TOKEN`, a token with Zone Read, DNS Edit and Dynamic URL Redirects Edit on `unfoldhq.dev` alone; no other job can read it, and [the workflow policy test](../../../scripts/github-workflow-policy.test.cjs) fails when another job names it. [Credentials](../../../docs/operations/credentials.md#cloudflare_dns_write_token) says how to replace it. Limit the environment's deployment branches to `development`. While the secret is absent, `apply` says so in a notice and its summary and passes, so the push stays green and the daily drift check fails until the config is applied.

`apply` previews again with the write token and hands the output and the messages of the commits the push brings, from `github.event.before` to the pushed commit, to [scripts/dns-apply-guard.mjs](../../../scripts/dns-apply-guard.mjs). The guard refuses when the preview would create a zone, which means the token cannot see the one the config names, and refuses every deletion that no commit in that range names in a `DNS-Allow-Delete: <name>` line, with the name exactly as DNSControl prints it: a full name such as `old.unfoldhq.dev`, and `unfoldhq.dev` for a record at the apex. One line names one record. A refusal fails the job, and the zone stays as it was. When the preview has no corrections the job stops there; otherwise it pushes and previews once more with `--expect-no-changes`. [scripts/dns-apply-guard.test.mjs](../../../scripts/dns-apply-guard.test.mjs), part of `mise run verify`, holds the cases the guard allows and refuses.

After a refusal, either declare the record again or push a commit that changes `apps/site/ops/dns/` and carries the trailer; a commit that changes nothing under that directory starts no run. Re-running the failed job reads the same range, so it refuses again.

The config declares `staging`, `docs` and `docs-staging` (the [documentation Workers](../../../docs/operations/docs-publishing.md)), a 301 from `www` to the apex, and the SPF record of Cloudflare Email Routing, which forwards `privacy@unfoldhq.dev` to a mailbox the routing rule names: SPF includes `_spf.mx.cloudflare.net`. Email Routing manages its three MX records and its DKIM key `cf2024-1._domainkey` itself. Cloudflare marks them read-only, and DNSControl leaves read-only records out of the zone it reads, so the config does not declare them: a declared copy shows up as a creation in every preview and fails the daily check. Email Routing's own page in the dashboard is where they are seen and changed. Switching Email Routing off removes them; Unfold's DNS config would then have to declare a null MX again. The domain sends no mail of its own, so DMARC stays `p=reject`. `_gh-unfold-hq-o` is the TXT record that verifies `unfoldhq.dev` for the GitHub organization `unfold-hq`; removing it unverifies the domain. `_visual-studio-marketplace-unfold-hq` does the same for the Visual Studio Marketplace publisher `unfold-hq`, which shows `unfoldhq.dev` as its verified domain once the Marketplace has checked it. The apex and `www` carry the same placeholder as `staging`; production's route depends on the apex one, and `www` only needs a proxied record for the redirect. Any other record that Cloudflare holds and the config does not declare appears in the first preview as a deletion. Copy it into the config, or delete it with the trailer.

Two kinds of record belong to someone else, so the config ignores them and neither `apply` nor the daily check touches them: `staging-app`, the proxied CNAME to the Cloudflare Tunnel that the staging cluster's repository creates for Unfold staging, and the `_acme-challenge` TXT records that cert-manager writes and removes for DNS-01 certificates. Add an `IGNORE` for any other record a different repository owns, rather than declaring it twice.

## No indexing outside production

`SITE_INDEXABLE` in `src/config/site.ts` is false while `SITE_URL` ends in `.workers.dev` or `.pages.dev`, starts with `staging.`, or is a local host. Then every page carries `noindex, nofollow` and `robots.txt` answers `Disallow: /`; the sitemap still builds. `src/config/site.test.ts` holds the rule. Only the production build, with `https://unfoldhq.dev`, is indexable.

## The `/demo` replay

`pnpm build` first runs Unfold's [recorder](../../unfold/scripts/record-replay.ts), which writes `replay/` (ignored by Git), then [scripts/build-demo.mjs](../scripts/build-demo.mjs). That copies `apps/unfold/public` from the same checkout and the recording into `public/demo/`, which Git also ignores, and writes `public/demo/index.html` from Unfold's own `index.html` with a meta CSP, `noindex, nofollow` and the replay banner outside `#app` ([ADR-0015](../../../docs/adr/adr-0015-the-hosted-demo-is-a-recorded-replay-of-the-deterministic-demo.md)). Last, [Unfold's own build](../../unfold/scripts/build-hosted-demo.mjs) turns that page and the recording into a few files in `public/demo/assets/`, which browsers keep because each is named after its content. The build needs Unfold's development dependencies, so every job that builds the site installs those too. The deploy job checks out the whole repository, so `../unfold` is there. The recorder fails when Unfold's browser code calls an API path the replay neither answers nor refuses, and the build fails when a file in `apps/unfold/public` no longer matches the sha256 in `replay/manifest.json`. `/demo` is not an Astro page, so it is never in the sitemap.

The site train counts only commits under `apps/site`, so an Unfold change alone never releases the site. Instead, every Unfold release candidate redeploys staging, so staging's `/demo` shows the application from the latest Unfold candidate, and production's `/demo` the application on `development` that morning. The banner names the commit the replay was recorded at.

## Credentials

The deploy uses the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` on `unfold-hq/unfold`, which only the site and documentation deploy jobs and the daily refresh read. [Credentials](../../../docs/operations/credentials.md) says who can replace each one, when it ends and how to set it; no value lives in this repository.

With no route, the token needs Account › Workers Scripts: Edit, Account › Account Settings: Read and Account › D1: Edit. The D1 permission is new with the sign-up form: the upload binds the Worker to the database by id. Cloudflare's own Workers token templates pair D1 with Edit; a narrower Read-only grant has not been tried. Reading the `workers.dev` subdomain is covered by the scripts permission. The routes need Zone › Workers Routes: Edit on the `unfoldhq.dev` zone as well. Without it, wrangler uploads the Worker and then fails to bind the route.

When Cloudflare answers 401 the token itself is rejected, and a 403 on the route means it lacks Workers Routes on the zone: fix either in Cloudflare and set the token again with `gh secret set CLOUDFLARE_API_TOKEN --repo unfold-hq/unfold`, not in this repository.

## The sign-up database

The form writes to a D1 database bound as `SIGNUPS` ([ADR-0016](../../../docs/adr/adr-0016-site-sign-ups-are-stored-in-cloudflare-d1-in-the-eu.md)). A D1 jurisdiction can only be set when a database is created, so it is created once by hand. Until its id is in `wrangler.toml`, `pnpm run build:release` stops the deploy with an instruction and the previous release stays live; local builds, `mise run verify` and pull request checks do not need it.

1. From `apps/site`, with a token or `wrangler login` session that may create D1 databases on the account that holds the zone, create the database in the EU jurisdiction:

   ```sh
   mise exec -- corepack pnpm exec wrangler d1 create unfold-site-signups --jurisdiction eu
   ```

   If wrangler offers to add the binding to `wrangler.toml`, decline: the binding is already there.

2. Copy the `database_id` it prints into `wrangler.toml`, replacing `PASTE-THE-EU-D1-DATABASE-ID-HERE` under `[[d1_databases]]`. This is the only place the id lives. Commit it as `fix(site): set the sign-up database id`.
3. Give the deploy token Account › D1: Edit in Cloudflare, not in this repository. Editing a token's permissions keeps its value; a new token is set as [Credentials](../../../docs/operations/credentials.md#cloudflare_api_token) says.
4. Check the database: Cloudflare's dashboard lists it under Storage & databases › D1 with the EU jurisdiction. The table does not exist until the first sign-up; the Worker creates it.

After the first deploy, sign up on `https://staging.unfoldhq.dev` and read it back:

```sh
mise exec -- corepack pnpm exec wrangler d1 execute unfold-site-signups --remote \
  --command "select email, interest, locale, updated_at from signups order by updated_at desc"
```

To act on a withdrawal or an erasure request, delete the row:

```sh
mise exec -- corepack pnpm exec wrangler d1 execute unfold-site-signups --remote \
  --command "delete from signups where email = 'person@example.nl'"
```

The cron trigger in `wrangler.toml` deletes rows not confirmed for 24 months every night at 03:17 UTC. Locally, `pnpm exec wrangler dev` runs the Worker against a local D1 with the same binding.

## Reading the totals

The [counter](architecture.md#the-counter) writes to the same database, in the table `counts`, which the Worker creates on the first visit. From `apps/site`:

```sh
mise exec -- corepack pnpm exec wrangler d1 execute unfold-site-signups --remote \
  --command "select day, kind, name, total from counts where day >= date('now', '-7 days') order by day desc, kind, total desc"
```

The number of arrivals on a day is the sum of its `from` rows. A step (`give`, `drawing`, `film`, `demo`, `download`) is counted under the page it was taken on, so its total for the site is the sum of its rows. To compare the [pages for each audience](design/audiences-2026-12.md), put their sign-ups beside it:

```sh
mise exec -- corepack pnpm exec wrangler d1 execute unfold-site-signups --remote \
  --command "select interest, count(*) as people from signups group by interest order by people desc"
```

The totals hold no personal data, so they can be shared.

Cloudflare Web Analytics adds a script to every page of the zone. The Content Security Policy blocks it, so on this site it would measure nothing and leave an error in the visitor's console. One configuration rule in the zone (Rules › Configuration Rules, "Disable Real User Monitoring") keeps it off `unfoldhq.dev` and `staging.unfoldhq.dev`. The rules of Web Analytics itself have no effect on the free plan.

## Changing a domain

1. Change the address in the deploy job (`build-command` and `apex-url`) and its expectation in `scripts/workflow-policy.test.cjs`.
2. Change the route in `wrangler.toml`. The top-level `routes` stays **above** the first `[table]` header, or TOML reads it as part of that table. A route needs a proxied DNS record for its hostname. A custom domain (`custom_domain = true`) refuses to be created while such a record exists.
3. Give the deploy token Zone › Workers Routes: Edit on the new zone, and add the record to the DNS config if the zone is new.
4. Only then consider `workers_dev = false`. **`workers_dev = false` without a route is a green deploy and a dead site**: nothing binds a hostname, so every request fails.

## Follow-ups

- Preview deploys for pull requests (`environment: preview`). Left out for now: a preview upload on every pull request, including ones that never touch the site, is cost and noise without a reviewer asking for it.
- A double opt-in mail for sign-ups. The form stores consent but sends nothing; the first mail to the list is written by hand.
- Lighthouse budgets in CI. `lighthouserc.json` exists, but its SEO assertion fails while every page is `noindex`.
