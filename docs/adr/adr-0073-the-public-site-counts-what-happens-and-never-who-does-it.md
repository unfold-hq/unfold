---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
---

# The public site counts what happens and never who does it

## Context and Problem Statement

The site asks visitors for one thing: try Unfold, or leave an email address. Until 2026-12-30 it measured nothing, and its privacy statement said so. The owner can see how many people sign up, but not whether nobody comes or whether people come and leave again. On that day he asked for a way to know what happens on the site that is ethically responsible.

Cloudflare had meanwhile switched its own Web Analytics on for the domain. Its script was added to every page and blocked by the site's Content Security Policy, so it measured nothing and logged an error for every visitor.

What may the site know about its visits, and who gets to see it?

## Decision Drivers

* A visitor is not followed: nothing is stored that recognises a person or a browser, or that connects two pages.
* The owner can see where people stop: did they come, did they do something, did they sign up.
* No new party sees a visitor, and the Content Security Policy stays `'self'` ([ADR-0016](adr-0016-site-sign-ups-are-stored-in-cloudflare-d1-in-the-eu.md)).
* Somebody who asks not to be tracked is taken at their word.
* No consent banner. Script that sends something back falls under article 11.7a of the Dutch Telecommunicatiewet, with or without cookies. Paragraph 3(b) exempts it when it serves to learn how well a service works and has little or no effect on privacy ([research](../research/2026-10-05-product-insight-tooling.md)).

## Considered Options

* A. Daily totals, kept by the site's own Worker
* B. Allow Cloudflare Web Analytics
* C. A hosted privacy-friendly service, such as Plausible
* D. Cloudflare's own count of requests
* E. Keep measuring nothing

## Decision Outcome

Chosen option: "A. Daily totals, kept by the site's own Worker", because it is the only option that shows the steps towards a sign-up without another party or anything that points to a person.

* A page tells `POST /api/count` that it was opened, and once per page that a step was taken on it: work given away, the drawing used, the film started, the demo opened. A step is counted under that page, so that pages can be compared. An arrival from outside is counted under the name of a site on a fixed list, `other` or `direct`. The browser looks that name up, so the referring address is never sent.
* The Worker adds one to a total in the table `counts` of the EU database of ADR-0016. The table has four columns: day, kind, name and total. There is no row per visit, so there is nothing to connect, to leak or to hand over.
* Only names on our own lists and addresses of our own pages are stored. A visitor cannot put anything of their own in the table, and it cannot grow beyond the pages and names we have.
* A browser that sends Global Privacy Control or Do Not Track is not counted. The page checks it, and the Worker checks it again.
* The Worker reads no IP address, user agent or cookie for this, and request logging stays off.
* Totals are deleted after 24 months, by the job that deletes old sign-ups.
* Both privacy statements name everything that is counted, and `PRIVACY_VERSION` changes when what is stored about a person changes.
* Cloudflare Web Analytics is switched off for the site.

### Consequences

* Good, because the privacy statement can say in one sentence what is counted, and it is all there is.
* Good, because no banner stands between a visitor and the page.
* Bad, because the number of different people is unknown. Somebody who opens three pages is three page views, and one arrival.
* Bad, because the totals cannot answer a new question about the past, such as which arrivals signed up.
* Bad, because the totals are low: some browsers send Global Privacy Control by default, and some blockers stop the request. They show a trend and a proportion, not an exact number.
* Bad, because somebody can send false counts. That costs us a wrong number and no more.

### Confirmation

* `apps/site/src/worker/count.test.ts` holds what is stored: the four columns, only known names, nothing from the request, and nothing for a browser that asks to be left alone.
* `apps/site/src/config/privacy.test.ts` fails when a counted step, the retention period or the way out is missing from a privacy statement.
* `scripts/validate-csp.ts` and `connect-src 'self'` keep an outside script or address off the site.

## Pros and Cons of the Options

### B. Allow Cloudflare Web Analytics

* Good, because it exists, sets no cookies and also measures loading times.
* Bad, because it needs an outside script in the Content Security Policy, and says nothing about the steps to a sign-up.

### C. A hosted privacy-friendly service, such as Plausible

* Good, because it has a finished dashboard and custom events.
* Bad, because one more company receives every visitor's address, and it needs an account, a contract and a change to the Content Security Policy.

### D. Cloudflare's own count of requests

* Good, because it needs no code at all and already exists.
* Bad, because it counts crawlers and our own checks with the visitors, and on a small site those are most of the requests.

### E. Keep measuring nothing

* Good, because there is nothing to explain.
* Bad, because the owner cannot tell a page nobody visits from a page that persuades nobody.

## More Information

* Refines [ADR-0016](adr-0016-site-sign-ups-are-stored-in-cloudflare-d1-in-the-eu.md). What the Unfold application itself measures is [ADR-0023](adr-0023-unfold-measures-happiness-and-confusion-with-first-party-events-surveys-and-bug-reports.md).
* [The site's architecture](../../apps/site/docs/architecture.md#the-counter) says how it works, and [the deploy guide](../../apps/site/docs/deploy.md#reading-the-totals) how to read the totals.
* 2026-12-30 — The owner asked for this and chose option A. This record is proposed until he accepts its text.
* 2026-12-30 — He asked for a page per audience, to see which one works ([design](../../apps/site/docs/design/audiences-2026-12.md)). Steps were totals for the whole site; they are now totals per page, and using the drawing is one of them.
