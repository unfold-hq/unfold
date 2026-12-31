# Unfold site

The public marketing site for [Unfold](../../README.md): a home page with one question, your own answer and a sign-up form, a page for each of the twelve things Unfold does for people, an index that tells them as one working day, a page with a film, the demo and what Unfold works with, a page with what is new, a blog, a privacy page, the form's thanks and problem pages and a 404, in English (`/`) and Dutch (`/nl`). It is a static [Astro](https://astro.build) build for Cloudflare Workers Static Assets with one small Worker that stores sign-ups in D1, released on its own `unfold-site-v…` train and rebuilt from `development` every morning.

```sh
mise install
mise exec -- corepack pnpm install --frozen-lockfile
mise exec -- corepack pnpm dev      # http://localhost:4321
mise exec -- corepack pnpm build    # dist/, with CSP validation
```

The gates are `format:check`, `lint`, `typecheck`, `test` and `build`; `mise run verify` from the Unfold root runs them. The [architecture](docs/architecture.md) explains the layout, the brand and the security headers. [Deploy](docs/deploy.md) explains the release, the deploy, the temporary hostname and what is still missing.

The site is not part of the Unfold version ([ADR-0012](../../docs/adr/adr-0012-the-marketing-site-releases-and-deploys-on-its-own.md)). Scope its commits `site` so they never bump `unfold-v…`.

Code is [Apache-2.0](LICENSE). The bundled Archivo typeface is under the [SIL Open Font License 1.1](public/fonts/OFL.txt); see [NOTICE](NOTICE).
