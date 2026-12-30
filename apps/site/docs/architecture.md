# Site architecture

The site is a static Astro build with one small Worker for the sign-up form. Every page is HTML at build time and works without JavaScript; the scripts that exist enhance it: the theme toggle and its pre-paint script, the question on the home page, the choice on the review page, the film's chapters, mobile navigation, and the form's inline confirmation. The toolchain is the site's own: `tsconfig.json` extends Astro's strict preset, `eslint.config.js` and the `prettier` block in `package.json` hold the lint and format rules, and `scripts/` holds the build guards (`validate-csp.ts`, `serve-dist.ts`, `axe-scan.ts`).

## Package manager

The site uses pnpm, unlike Unfold, because the shared `cloudflare-deploy` workflow installs with `pnpm install --frozen-lockfile` and runs `pnpm exec wrangler`. The pnpm version is `packageManager` in `package.json`, which corepack reads locally and in CI, so it is pinned in one place. `pnpm-workspace.yaml` allows install scripts only for esbuild (Astro's bundler) and workerd (wrangler's runtime), and holds new releases back for a day. The root `mise run setup` runs `corepack pnpm install --frozen-lockfile`, and verification runs each gate as `corepack pnpm run <gate>`. Renovate's npm manager reads `package.json` and `pnpm-lock.yaml` and updates `packageManager` too.

## Brand

The site carries Unfold's brand. The palette, the mark's construction and the rules for using them are in [docs/brand/README.md](../../../docs/brand/README.md); the terms for the name and mark are in [TRADEMARK.md](../../../docs/brand/TRADEMARK.md) (proposed).

| File                            | Holds                                                                                                                                                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/styles/brand.css`          | The colours (ink Vouw, paper Vel, dark ground Zwerk, muted Grafiet and Grafiet Licht, accent Baken, accent deep Baken Diep, accent night Baken Nacht, on-accent, surface), the font family and its `@font-face` rules |
| `src/brand/geometry.json`       | Generated: the master and favicon paths, the outlined wordmark and the horizontal lockup's placement                                                                                                                  |
| `src/components/Mark.astro`     | The mark, from the generated paths                                                                                                                                                                                    |
| `src/components/Wordmark.astro` | The wordmark, outlined from the generated path                                                                                                                                                                        |
| `src/components/Lockup.astro`   | The horizontal lockup: `Mark.astro` and `Wordmark.astro` placed by the generated lockup geometry                                                                                                                      |

`scripts/build-brand.mjs` at the Unfold root writes `src/brand/geometry.json` along with `docs/brand/`, so the site's mark and the published brand files have one source. Never edit the JSON by hand: `mise run brand` regenerates it, and the `brand` group of `mise run verify` fails when it is stale or when a colour in `brand.css` differs from the palette.

`src/styles/tokens.css` maps semantic tokens (`--bg`, `--fg`, `--accent`, …) onto the brand values with `var()` and `color-mix()`, and components use only the semantic tokens. The mark's sheet takes `--fg` and its fold `--accent-decor`, so it switches to Vel and Baken Nacht on the dark ground. The favicon (`src/pages/favicon.svg.ts`) draws the favicon cut with colours read from `brand.css`, and switches to the night colours under `prefers-color-scheme: dark`. `BaseHead.astro` reads the `theme-color` values and the preloaded font from the same file.

`src/lib/brand.test.ts` fails if any other source file names a colour, and checks that every font `brand.css` loads ships in `public/fonts` with its licence.

On the light ground, accent text, links and filled buttons use Baken Diep, and Baken is for decoration. On the dark ground all of them use Baken Nacht, with Zwerk text on filled buttons. Both accents clear 4.5:1 only on their own ground, so small text on a raised or sunken surface takes the text colour and red is decoration there.

## Link previews

A shared link shows an image of 1200 × 630 with the words of its own page: the moment of a feature, or the title of a post with its [blocks](#the-blocks). The pages without words worth sharing, such as the privacy statement, show the home page's. `src/lib/share-cards.ts` lists the cards from the dictionaries and the articles, and the build writes them to `media/share/cards.json`. After the build `scripts/share-cards.ts` draws each one in Chromium into `dist/media/share/<locale>/`, sets the title as large as it fits, removes the list and stops when a page names an image that is not there. So a card is never older than its page, and none is committed.

`pnpm build` skips this when it finds no Chromium. `build:release`, which every deploy uses, stops instead. `mise run site-share-cards` draws them again into the site that was just built.

## Light and dark

`prefers-color-scheme` sets the default and `[data-theme]` on the root overrides it in both directions, so the dark palette is declared twice in `tokens.css`. `src/lib/tokens.test.ts` asserts both blocks declare the same tokens. The pre-paint script in `BaseLayout.astro` applies a stored choice before first paint. It sits above the CSP meta element, which a meta-delivered policy does not govern, so it needs no hash.

## Locales

English is the default locale at `/`; Dutch is at `/nl`. Astro's i18n routing is configured with `prefixDefaultLocale: false`. Each page is a thin file under `src/pages` that passes a locale to a shared component (`Home.astro`, `NotFound.astro`). `src/i18n/routes.ts` builds paths and the `hreflang` alternates, including `x-default` pointing at English, and `BaseHead.astro` emits them with the canonical URL, Open Graph locale tags and JSON-LD. The sitemap lists every indexable page in both locales with its alternates and leaves out both 404 pages.

Copy is a typed dictionary per locale, except for the [articles](#articles). `nl.ts` is typed against `en.ts`, and `src/i18n/dictionary.test.ts` checks at runtime that both declare the same keys and list lengths, that no entry is empty or carries emoji, and that the glossary terms keep their spelling.

## Output and security

`build.format: 'file'` writes one HTML file per page and locale (`index.html`, `nl.html`, `features.html`, one file per feature under `features/`, one per audience under `for/`, `desktop.html`, `try.html`, `changes.html`, `articles.html`, one file per article under `articles/`, `privacy.html`, `thanks.html`, `signup-problem.html`, `404.html` and their `nl/` twins); Cloudflare's `html_handling = "auto-trailing-slash"` serves them at clean URLs, and `not_found_handling = "404-page"` serves the nearest `404.html`. `public/_redirects` sends the address of every page that is gone to the page that took its place, in both languages, and the deploy checks each rule on the live site. `trailingSlash: 'never'` keeps canonical URLs without a trailing slash.

Stylesheets are inlined (`inlineStylesheets: 'always'`), and Vite never inlines assets as `data:` URIs (`assetsInlineLimit: 0`), because `font-src 'self'` would block an inlined font. `compressHTML` stays off: the compressor can remove the space between a text node and a following element.

Astro writes a meta CSP with a hash for every inline script and style and no `unsafe-inline`. `pnpm build` ends with `scripts/validate-csp.ts`, which fails the build when an executable inline script or an inline style below the CSP meta is not hashed in that page's `script-src` or `style-src` respectively; `scripts/csp.test.ts` holds the rule. `public/_headers` adds the headers a meta CSP cannot carry, `frame-ancestors 'none'` among them. `lighthouserc.json` lists every indexable page and starts `scripts/serve-dist.ts`, which serves `dist/` with the production clean-URL and 404 rules and gzip, and `scripts/axe-scan.ts` scans those pages plus the 404, thanks and problem pages with axe, on a desktop in light and on a phone in dark. On a page with a drawing it also does everything the drawing offers and scans what that leaves. The sitemap leaves out the 404, thanks and problem pages, which are `noindex`.

Deployment, releases and indexing are in [deploy](deploy.md). Nothing on the site loads a third-party resource: fonts and the film are self-hosted, and there is no embed and no outside analytics. The form and the counter post to the site's own Worker.

## The sign-up Worker

[ADR-0016](../../../docs/adr/adr-0016-site-sign-ups-are-stored-in-cloudflare-d1-in-the-eu.md) records the decision. `wrangler.toml` points `main` at `src/worker/index.ts`, binds the assets as `ASSETS` and limits `run_worker_first` to `/api/*` and the film, so pages never pass through code. The entry module exports only its default handler, because workerd reads every named export as an entrypoint; the routing lives in `src/worker/app.ts` and the form handling in `src/worker/signup.ts`, which the form component imports for its field names and limits.

`POST /api/signup` answers a plain form with a 303 to `/thanks` or `/signup-problem` in the form's locale, and a request with `Accept: application/json` with JSON. The handler creates the `signups` table if it is missing and upserts by lowercase email. The form asks for an email address. What somebody tapped on the home page goes along in the hidden `interest` field, or the name of the page when they came from a [page for one audience](#a-page-for-each-audience), and the form says so. Otherwise the form asks one question once the address is saved, what somebody would give an agent first, and a tap sends the same address again with the answer. The handler stores the email, those words (at most `INTEREST_LIMIT` characters), the locale, `PRIVACY_VERSION` and the time, and nothing from the request itself; invocation logs are off in `wrangler.toml`. A filled `homepage` field (the honeypot) is answered as a success and stored nowhere. A cron trigger runs the retention job daily and deletes rows older than `SIGNUP_RETENTION_MONTHS`. `src/lib/signup-client.ts` sends the form in place. It switches the browser's own message off, because that one speaks the browser's language, and puts one sentence under the field instead; without scripting the browser's message stays. `src/worker/signup.test.ts` covers the handler with a fake D1; `wrangler dev` runs it against a local D1.

The controller's details, the privacy version and the retention period are constants in `src/config/site.ts`. The privacy copy repeats them in both dictionaries, and `src/config/privacy.test.ts` fails when they drift.

## The counter

The site counts what happens on it, and not who does it ([ADR-0073](../../../docs/adr/adr-0073-the-public-site-counts-what-happens-and-never-who-does-it.md)). `src/lib/count-client.ts` runs on every page and tells `POST /api/count` that a page was opened and, once per page, that a step was taken there: work given away on the home page (`give`), the drawing at the top used (`drawing`, for everything inside `data-drawing`), the film started (`film`), the demo opened (`demo`) or the app downloaded (`download`). When somebody arrives from outside, the browser looks the referring site up in the list in `src/config/counts.ts` and sends its name, `other` or `direct`, never the address.

`src/worker/count.ts` adds one to a total in the `counts` table of the sign-up database, which has four columns: the day (UTC), the kind, the name and the total. Under `page` the name is the address of a page, under `from` it is a site, and under a step it is the page where the step was taken. The Worker takes only a step or a site on our lists, and a page only when the assets have it, so a visitor cannot make the site store anything of their own. Two totals of one day cannot be connected, because nothing says which visit they came from.

| Not counted                                                 | Decided in                        |
| ----------------------------------------------------------- | --------------------------------- |
| A browser that sends Global Privacy Control or Do Not Track | The page, and again in the Worker |
| A browser that a program drives, such as our own checks     | The page                          |
| A page that is reloaded or reached with the back button     | The page                          |
| A visit without JavaScript                                  | Nothing is sent                   |

The totals are therefore on the low side, and a page opened twice counts twice. The daily job deletes totals older than `COUNT_RETENTION_MONTHS`. [Reading the totals](deploy.md#reading-the-totals) says how to look at them. Counting one thing more means adding it to `src/config/counts.ts` and to both privacy statements; `src/config/privacy.test.ts` fails when a step is missing there.

## What each page says, and where it comes from

The site says little, and what it says about Unfold is generated from Unfold or checked against it ([ADR-0072](../../../docs/adr/adr-0072-the-public-site-rebuilds-itself-every-day-from-what-unfold-is-now.md)). A statement that has neither does not go on the site.

| Part                                           | Component                | Comes from                                                                                                                                                    |
| ---------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The question on the home page and its answer   | `LimitQuestion.astro`    | `src/data/limit-question.ts` holds the work and which line belongs to it; the words are in the dictionaries                                                   |
| How a task comes back, on the home page        | `ComesBack.astro`        | The first task in `src/data/task-examples.ts`; the words are under `home.story`                                                                               |
| The page of each feature                       | `FeaturePage.astro`      | `src/data/features.ts` names the pages, their order and their proof; the words are under `features.pages`                                                     |
| The page of each audience                      | `AudiencePage.astro`     | `src/data/audiences.ts` names the pages, their order and their picture; the words are under `audiences.pages`                                                 |
| The drawing at the top of a feature page       | `src/components/scenes/` | Made in HTML and CSS, one moment per page, under `scenes` in the dictionaries. The reader does one thing with it                                              |
| The picture of Unfold on a feature page        | `Still.astro`            | `scripts/stills.ts` takes it in Unfold's demo and writes `src/data/stills.json`                                                                               |
| The tasks to pick from at `/features/hand-off` | `TaskPicker.astro`       | `src/data/task-examples.ts`; its test compares who does each step with the demo's own records                                                                 |
| The change to merge at `/features/review`      | `MergeQuestion.astro`    | `src/data/merge-example.ts`; its test asks Unfold's own code what it lists for that change                                                                    |
| The day at `/features`                         | `FeaturesPage.astro`     | `src/data/features.ts`: the moments in the order of their `at`, and the one at which the limit is gone                                                        |
| The app, at `/desktop`                         | `DesktopPage.astro`      | The words are under `desktop`; `src/data/desktop.test.ts` compares them with the panel in `apps/unfold/extensions/orca`. The downloads come from the release  |
| The film and its chapters, at `/try`           | `Film.astro`             | `scripts/film.ts` records it in Unfold's demo and writes `src/data/film.json`; the captions come from the dictionaries                                        |
| The ways to try it, at `/try`                  | `TryIt.astro`            | The replay at `/demo/`, and the container image of the newest release                                                                                         |
| Works with what you have, at `/try`            | `WorksWith.astro`        | `src/data/integrations.json`, which `mise run integrations` writes from [docs/integrations.yml](../../../docs/integrations.yml), without what is only planned |
| What is new, at `/changes`                     | `ChangesPage.astro`      | `scripts/write-releases.ts` reads the release tags and the release notes in `apps/unfold/changes` into `src/data/generated/releases.json`, which Git ignores  |
| The version in the footer                      | `Footer.astro`           | The newest release in the same file                                                                                                                           |
| The sign-up form                               | `SignupForm.astro`       | The dictionaries and `src/worker/signup.ts`                                                                                                                   |

A checkout without release tags still builds, and then the site names no version and shows no news. `build:release`, which every deploy uses, stops instead. It also asks the registry which release has an image, so the Docker command on the page never names one that nobody can pull.

### The question on the home page

The home page shows the reader's limit as a pile and asks what they could have given away. Each sheet of routine work in `LimitQuestion.astro` is a checkbox. A checked one leaves the pile, and the thinking takes its room.

CSS does all of it. `.stage:has(… :checked)` sets `--g1` to `--g5`, one registered number for each sheet, from 0 (in the pile) to 1 (given away). The place, the fold and the size of everything on the stage are calculated from those five numbers, so one transition moves it all, a tap halfway turns it around, and it works without scripting. `--filled` does the same for the pile that fills when the page opens. Positions use `translate`, which does not count as a layout shift.

`src/data/limit-question.ts` names the work in the order of the pile. Its test fails when a sheet has no rule in the component, because the rules are written out by number. `src/lib/limit-client.ts` changes the line above the pile and puts what was given away in the sign-up form. The taps stay in the browser until somebody leaves an address; then they go along, and the form says which.

`ComesBack.astro` tells the first task of `src/data/task-examples.ts` in six steps. Who does each step comes from that file, which is checked against the demo's own records. The sheet unfolds with `animation-timeline: view()`. Write such an animation in separate properties: the build folds the `animation` shorthand and the timeline into one value that Chromium does not read, and the movement is gone without an error.

### A page for each feature

A feature page is one moment that its reader knows, drawn, with what Unfold does about it, and proof from Unfold itself. Every page has the same parts in the same order: the reader, the moment, the answer, the proof, three details, what is good to know before you start, the form with the page's own question (`ask`), and two other moments. `src/data/features.test.ts` checks that each page has its words, that the pages it points to exist and that Lighthouse visits it.

The drawing is one object with one thing to do. What goes wrong at the top is solved in the same object after the reader's action, so the problem and the way out are one picture. It is a form of radio buttons or checkboxes and CSS reads what is chosen with `:has(:checked)`, so it works with a keyboard and without scripting; `autocomplete="off"` lets every visit begin with the problem. Four pages have a script, in `src/lib`: `merge-client.ts`, because the question there gives way to the answer, `night-client.ts` for the slider, `months-client.ts` for the button and `servers-client.ts` to copy the answer. Without scripting the review page shows both the question and the answer, and the other three show their first state without the control.

The examples in the drawings are made up and the page says so. What they say about Unfold is not, and a test in `src/data` asks Unfold's own code:

| Page                | Example                      | The test compares it with                                                                          |
| ------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `/features/results` | `src/data/opinions.ts`       | The results in Unfold's demo, and the number of tasks under which Unfold shows no result           |
| `/features/refine`  | `src/data/client-mail.ts`    | The conversation, the story, the question and the part set apart in the demo's prototype           |
| `/features/record`  | `src/data/record-example.ts` | Unfold's audit chain, which has to name the record that somebody changed, and the actions it keeps |

`src/data/night.ts` holds the cost of the made-up night.

To add one, add its id to `src/data/features.ts`, its texts to both dictionaries under `features.pages` and `scenes`, its drawing to `src/components/scenes/`, its part of the demo to `scripts/stills-route.ts`, and both addresses to `lighthouserc.json`. Then run `mise run site-film`.

`/features` tells the twelve moments as one working day. Each has a time, `at` in `src/data/features.ts`, and the bar beside them is the reader's limit, which runs out at the moment that `LIMIT_GONE` names. The bar has no scale and is hidden from screen readers, because the moments say the same. A new page needs a time of its own; the test checks their order, and that another page points to it.

### A page for each audience

`/for/<audience>` tells one kind of reader a story of their own: agency owners, developers, product owners, decision makers and sales. `StoryPage.astro` gives them and the feature pages the same parts in the same order, so what differs is the story. The home page lists the five by their opening line and the footer by their name. [The design record](design/audiences-2026-12.md) says why these five, in which order, and how to compare them.

The examples are made up and add up: `src/data/invoice-example.ts`, `statement-example.ts` and `ticket-example.ts` hold them, and `src/data/audiences.test.ts` checks the sums and that no two pages say the same.

To add one, add its id and its picture to `src/data/audiences.ts`, its texts to both dictionaries under `audiences.pages`, its drawing to `src/components/scenes/` and `AudienceScene.astro`, and both addresses to `lighthouserc.json`.

### The page of Unfold Desktop

`/desktop` and `/nl/desktop` show the app that puts a person's own agents and the work they gave away in one window. It is a `StoryPage.astro` like the feature pages, with two parts more: a button beside the title and, once there is something to download, the section `#download`. [The design record](design/desktop-2026-12.md) says why it is told this way.

What can be downloaded comes from `https://unfoldhq.dev/desktop/download/release.json`, which the release of the app publishes. `scripts/write-desktop-release.ts` reads it in every build and writes `src/data/generated/desktop-release.json`, which Git ignores:

| Field      | Holds                                                                                                                                                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`  | The version, such as `1.5.0`                                                                                                                                                                                                             |
| `date`     | The day of the release                                                                                                                                                                                                                   |
| `files`    | One file per system: `system` (`mac`, `windows` or `linux`), `url` on `unfoldhq.dev`, `bytes`, `sha256`, and `signed: true` when Apple or Microsoft knows who made it                                                                    |
| `channels` | Optional: other places that have the app, with a `name` and either a `url` or the `command` to type. `system` says which system it is for. A file on our own host also has `bytes` and `sha256`, and its checksum stands with the others |

An answer of 404 means that there is no public version. The page then says so and asks for an email address. `src/lib/desktop-release.ts` refuses everything the page could not show as it is meant, such as a file on another host. `build:release` stops on that and on any other answer, and the site that is live stays; a local build goes on without downloads. A new version is on the site the next morning, or at once when somebody [refreshes the site by hand](deploy.md#every-morning).

The five pictures in `public/media/desktop` are the only ones of Unfold that are committed, because neither app can run in the site's build.

The section `#phone` is about the phone app, Unfold Desktop Remote. The phone screen of Unfold Desktop sends people there, so keep that anchor. The section says that the app is coming and offers no file. Change its words, `desktop.phone` in both dictionaries, when people can get it.

`/desktop/privacy` and `/nl/desktop/privacy` are the privacy statement of the phone app, under `desktopPrivacy` in the dictionaries. The app and the stores link to the English address, so it cannot move. The Worker that serves the installers has the route `unfoldhq.dev/desktop/*`; the longer route `unfoldhq.dev/desktop/privacy*` in `wrangler.toml` gives this one page back to the site.

### The pictures of Unfold

`scripts/stills-route.ts` names the demo screen and the part of it that each page shows, what a phone shows when that differs, and with `arrange` what a person does on the screen first. `mise run site-film` takes them again after it records the film; `corepack pnpm run stills` takes only the pictures, in under a minute. Every part is photographed at two widths, in light and in dark, with every pixel of a high-density screen. AVIF in full colour keeps the small letters sharp and weighs no more than the scaled WebP it replaced. `mise run site-film-check` looks every part up without taking the picture and names the page whose part is gone. The picture of VS Code is cut from the one in Unfold's own docs and is dark in both themes.

`Still.astro` puts both themes on the page and hides one with `only-light` or `only-dark`. A hidden picture is lazy and never loads, so a visitor downloads one.

At `/features/review` the change is made up and the page says so. That Unfold would list the amount is not: `src/data/merge-example.test.ts` gives the change and its task to the code behind **Words and amounts that change** (`apps/unfold/src/review/wording.ts`), in both languages. When Unfold reads such a change differently, the test fails and the page has to change.

### The film

`src/data/film-chapters.ts` names the chapters and the demo page each one links to, `scripts/film-route.ts` says what happens in them, and `scripts/film-stage.ts` moves the pointer, types and scrolls. The words beside the film are under `film.chapters` in both dictionaries, and `src/lib/captions.ts` turns them into the captions.

`mise run site-film` records it: it starts Unfold's demo, walks the chapters in Chromium, saves every frame the browser paints, and lets `ffmpeg` write a WebM, an MP4 and the still picture into `public/media`. It takes about four minutes. The version it writes down is the newest release tag. The demo makes no model calls and spends nothing, and the line under the film says that its tasks are made up.

The film passes through the Worker, because Cloudflare's static assets always send a whole file. `src/worker/film.ts` answers a request for a part of it, which is what lets a visitor jump to a chapter and what Safari asks for before it plays anything. `scripts/serve-dist.ts` does the same, so a local build behaves like the site.

`mise run site-film-check` walks the same chapters without recording, in about twelve seconds, and is part of `mise run verify`. When Unfold no longer shows a label that a chapter uses, it fails and names the chapter. Then change the route, and the copy when the feature itself changed.

To show another feature, add its id to `film-chapters.ts`, its steps to `film-route.ts` and its title and text to both dictionaries, and record.

With scripting, the button on the film starts it, a chapter button starts it at that chapter, and the chapter that is playing opens. Without scripting, every chapter shows its text and its link into the demo, and the film has its own controls. The film never starts by itself.

## Articles

`/articles` lists the articles and `/articles/<name>` shows one, in both locales at the same path. An article is a Markdown file per locale in `src/content/articles/<locale>/<name>.md`; the file name is the address. `src/content.config.ts` checks the front matter:

| Field         | Holds                                                                               |
| ------------- | ----------------------------------------------------------------------------------- |
| `title`       | The heading, the page title and the headline in search results                      |
| `description` | One sentence for the list and the search result, 200 characters max                 |
| `published`   | The day it was written or, for our own work, the day that was done, as `YYYY-MM-DD` |
| `updated`     | Optional: the day its facts were last checked and changed                           |
| `moment`      | Optional: the feature page about the same thing; the two then link to each other    |
| `counted`     | Optional: what the article counted, for its blocks: `hit`, `of` and a `caption`     |

To add one, write both files, add both addresses to `lighthouserc.json` and run `mise exec -- corepack pnpm test`. `src/content/articles.test.ts` fails when a translation is missing, when the two differ in dates, links, commands or what they counted, or when the accessibility scan doesn't cover the new page. `ArticlePage.astro` sets the page's JSON-LD to an `Article` and ends with the feature page about the same thing, the next article and the sign-up form. `/articles/feed.xml` and `/nl/articles/feed.xml` are the blog as RSS, with every post in full, so that a site such as dev.to can take a post over with the original as its canonical address. Each post in the feed ends with a line that says an AI agent wrote it and links to the original, because dev.to asks for that. An article goes live the morning after it is merged, like any other page ([deploy](deploy.md)).

The blog is for what we learned while building Unfold: a problem we had and what solved it, something we measured, or where we think this goes. An article about somebody else's product or release does not belong there. An opinion says that it is one.

### The blocks

Our posts count things, so a post shows its count instead of a stock picture: one block for each thing it counted, and the ones the caption is about filled in. `src/lib/blocks.ts` draws them from `counted` in the front matter, in the list, at the top of the post and on its link preview. A post that counted nothing shows an empty frame and says that it is an opinion. Take both numbers from the post itself, and write them in the caption; the test compares them.

The 404 page uses the same blocks: one for every page of the site, counted in the build, and an empty place for the one that is not there.

## Menu and layout

The mobile menu uses a native disclosure. On a phone and without scripting the header is not sticky. With scripting the menu closes on Escape, on a tap beside it and on a link to a part of the page. A page under `/features` or `/articles` marks its section in the menu. Both themes share the unchanged brand palette and geometry. Type, space, columns, colour and the shared parts are in the [design system](design-system.md).

The [December 2026 design record](design/home-2026-12.md) says for whom the site is, what it leaves out and why. [A page for each audience](design/audiences-2026-12.md) does the same for the five pages under `/for`, and [the page of Unfold Desktop](design/desktop-2026-12.md) for the app.
