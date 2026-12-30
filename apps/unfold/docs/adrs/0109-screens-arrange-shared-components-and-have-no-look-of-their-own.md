---
status: accepted
date: 2026-12-30
decision-makers: Ryan Grippeling
review-by: 2027-03-30
---

# Screens arrange shared components and have no look of their own

## Context and Problem Statement

Unfold grew a screen at a time, and every screen brought its own stylesheet. On 30 December the browser application had 39 stylesheets with about 2,700 class names, 95 colours, 32 font sizes and 159 distances written by hand instead of taken from the tokens, and 36 different widths at which something changed shape. A field with its label was written out more than a hundred times, a dialog more than thirty times. One idea, such as "this waits for you", looked different on Now, Projects and the Work Item page.

A person who uses Unfold notices that as noise: many borders, many badges, and no rule for what matters. Whoever changes a screen notices it as work: there is no part to reuse, so they write another one.

How do all screens become calm and alike, and stay that way?

## Decision Drivers

* A person sees in one glance whether Unfold needs them.
* The same thing looks and behaves the same everywhere, on a phone and with a keyboard too.
* A new screen is built from parts that have been checked already.
* No build step and no runtime dependency ([ADR 0024](0024-unfold-opens-on-now-with-one-vocabulary-and-one-token-system.md)).
* Existing screens can move over one at a time.

## Considered Options

* Shared components with one design philosophy, and a check that keeps a look out of the screens
* A component framework such as React with a component library
* Web components with a shadow root
* Only more tokens and a written style guide

## Decision Outcome

Chosen option: **shared components with one design philosophy, and a check that keeps a look out of the screens**, because it gives the same result as a component library without changing how the application is served, and because a written guide alone did not stop the screens from growing apart.

* **The philosophy** is "quiet until it is your turn", in seven rules in [Design system](../design-system.md). They decide what a component may look like.
* **Every component is one module and one stylesheet** in `public/components/`: a pure function that takes an object and returns HTML, as the builders in `core/ui.js` already did. `components/index.js` exports them all.
* **A screen arranges components.** Its own stylesheet may say where a part stands. It should not set a colour, a font, a border, a corner or a shadow.
* **Every component has stories** in the workbench ([ADR 0048](0048-components-are-built-and-checked-in-a-workbench-outside-the-app.md)), which checks them at three widths and in both themes.
* **Screens move over one at a time.** What a screen still sets itself is counted, and the count may only go down.

### Consequences

* Good, because a correction in one component reaches every screen.
* Good, because contrast, target size and names are checked once, in the component.
* Bad, because a screen that needs something new has to make a component first.
* Bad, because the number of stylesheets grows. They are small and cached, but a first visit makes more requests.

### Confirmation

`test/shared-components.test.mjs` checks that components escape text and wire labels, hints and errors. `test/live-stories.test.mjs` checks the markup of every story, `test/style-guide.test.mjs` that every component is in the style guide, and `npm run test:workbench` lays each of them out in a browser at three widths and in both themes. `test/screen-look.test.mjs` counts the colours, lines, corners, shadows, type and breakpoints that each screen's stylesheet still sets, and fails when a screen sets more than `test/screen-look.json` allows. That number only goes down, and a new screen has none.

## Pros and Cons of the Other Options

### A component framework

* Good, because it brings state handling and an ecosystem.
* Bad, because it needs a build step and a runtime dependency, and every screen would have to be rewritten before it looked any different.

### Web components with a shadow root

* Good, because styles cannot leak in or out.
* Bad, because labels, descriptions and form fields do not reach through a shadow root without extra work, and views that return HTML strings would change shape.

### Only more tokens and a written style guide

* Good, because it costs little.
* Bad, because it is what Unfold had. The tokens were there, and the screens went past them.

## More Information

Look at this again when screens keep asking for a look of their own, or when the pages become slow because of the number of stylesheets.
