---
status: proposed
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# The release carries the browser app as a few built files

## Context and Problem Statement

[ADR 0002](0002-native-node-and-single-writer-storage.md) serves every source file of the browser app as it is, without a build. That was decided for a small app. On 2026-12-30 the app had 538 script modules and 99 stylesheets behind its first page, and the owner reported that opening Now on an installation "takes forever".

Measured that day on the deterministic demo, in Chromium 159, with 40 ms between browser and server and 50 Mbit/s, until Now showed its rows:

| | Requests | Received | First visit | Next visit |
| --- | --- | --- | --- | --- |
| Source files over HTTP/1.1 | 654 | 1.8 MB | 5.3 s | 5.1 s |
| Source files over HTTP/2 | 654 | 1.5 MB | 1.4 s | 1.2 s |

A second visit was hardly faster, because the browser has to ask for each of those files again whether it changed. Imports are found one level at a time, seven levels deep, so every extra millisecond of delay counts seven times over HTTP/2 and a hundred times over HTTP/1.1. Each new screen made every page slower.

How does the app reach the browser quickly, without giving up a checkout that starts without a build?

## Decision Drivers

* Opening Unfold is something people do many times a day.
* It has to be fast behind any proxy, also one that speaks HTTP/1.1, and far from the server.
* A new screen may not slow down the others.
* Whoever changes a file sees it after a reload, without a build.
* What tests cover is what people get.

## Considered Options

* Build the browser app with Vite for the release, and serve the source from a checkout
* Keep the source files and name them in the page beforehand with `modulepreload`
* Bundle in the server when it starts
* A build script of our own around a bundler

## Decision Outcome

Chosen option: **build with Vite for the release**, because it takes away both the number of files and the asking again, and because it is a tool people already know, set up in one file.

* **The build.** `npm run browser:build` reads `public/index.html` and writes `dist/`: the entry page, one script, one stylesheet, and separate files for what is loaded only on demand, such as three.js. Every file but the entry page has the hash of its content in its name. [`vite.config.mjs`](../../vite.config.mjs) also writes a Brotli and a gzip copy of each.
* **Nothing is rewritten for older browsers.** The build leaves out what is not used and shortens, and that is all. Vite's own default rewrote `light-dark()` in the styles, which turned the sidebar's text dark on dark.
* **Serving.** `UNFOLD_BROWSER_DIR` names the folder with the build, and the release image sets it. The entry page is asked again on every visit. Everything under `/assets/` is kept by the browser for a year without asking, because a changed file has another name.
* **A checkout serves the source**, as before. Vite is a development dependency and stays out of the image.
* **The browser flows drive the build**, so they test what people get.

### Consequences

* Good, because the first page takes 19 requests instead of 654, of which 15 are for data. Measured as above, Now showed its rows after 0.6 s on a first visit over HTTP/1.1 and over HTTP/2, and after 0.5 s on the next.
* Good, because the server no longer answers 650 requests for each visit, nor compresses files while somebody waits.
* Bad, because there are two ways to serve the app. The unit tests read the source and the browser flows read the build, so a difference between them shows in the flows only.
* Bad, because an error in a browser console names a place in the built file. Someone who needs the source reads it by starting the same version from a checkout.
* Neutral, because the image still carries `public/`: the server itself imports modules from `public/core`, and pages opened before an upgrade may still ask for a source file.

### Confirmation

* [`test/browser-build.test.ts`](../../test/browser-build.test.ts) builds the app and asks a running server for it: what is kept and for how long, the compressed copies, a file of another release, and a limit on the size of the first page.
* `npm run test:browser` runs every browser flow against the build.

## Pros and Cons of the Options

### Name the source files beforehand

* Good, because there is no build.
* Bad, because the number of requests stays the same. Over HTTP/1.1 it changes little, and a next visit still asks for every file.

### Bundle in the server when it starts

* Good, because there is one way to serve the app.
* Bad, because the bundler, a native binary of tens of megabytes, would then run in production, and every start would wait for it.

### A build script of our own

* Good, because it could do exactly this and no more.
* Bad, because hashing, the entry page, preloading and fonts are then ours to maintain. A trial with esbuild also made 33 files of the first page where Vite's bundler makes one.

## More Information

* Vite's [static asset handling](https://vite.dev/guide/assets) and [building for production](https://vite.dev/guide/build), read for version 8.4.6.
* [Browser UI](../browser-ui.md) says what to keep in mind while writing code that gets built.
