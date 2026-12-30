# Design system

What Unfold looks like, why, and the parts every screen is built from. Read it before you change a screen. The brand itself (mark, colours, typeface) is in [docs/brand](../../../docs/brand/README.md); [ADR 0109](adrs/0109-screens-arrange-shared-components-and-have-no-look-of-their-own.md) records the decision. Unfold itself shows all of it at `#design`.

## The philosophy: quiet until it is your turn

People hand work to agents so that they can do something else. Unfold is open beside their real work. It has to say in one glance whether it needs them, and otherwise leave them alone. Seven rules follow from that. When two rules clash, the one that stands first wins.

1. **Quiet until it is your turn.** A screen is ink on paper. A strong colour appears only where a person has to act or where something is wrong. Work that goes well has no colour, no box and no celebration.
2. **One screen answers one question.** Its first line answers it. A screen has at most one primary button, for the thing a person most likely came to do. What they seldom do stands behind **More**.
3. **One line for each thing, and it opens in place.** A list says what a thing is, one sentence about it, and when. Details open under the line, so nobody loses their place. In a line, what was done is dim and what it was done to is bright.
4. **The same thing looks the same everywhere.** A screen arranges shared components and has no look of its own. When a screen needs something new, the component is made first and every screen can use it.
5. **Space before lines, lines before boxes.** Distance shows what belongs together. A line separates items of one list. A box is for something that stands apart from the page: a form, a group of settings, a dialog. Never put a box in a box.
6. **Say what is true.** Unknown is not zero. Work that waits says what for. An old figure says how old. The demo says once that it is one.
7. **For everyone.** Everything works with a keyboard, at 390 px, at 200% zoom, in light and in dark, and with reduced motion. This is part of a component, not a later step.

## Which component for which question

All of them are pure functions in [`public/components/`](../public/components/) that take an object and return HTML. Import them from `components/index.js`. The argument lists are in the doc comment of each function, and the [workbench](workbench.md) shows every state.

| You want to show | Use | Not |
| --- | --- | --- |
| The body of a screen | `pageHeader`, then `page([...], { width })` with `section` | your own margins or maximum width |
| Where something stands, and what a person can do | `standing`: one sentence, one primary button, the rest under More | a coloured banner, a row of badges |
| What happens at this moment | `statusLine` | `callout` |
| A list of things that open | `rows` with `row`, or `openRow` when the screen need not know what is open | a grid of cards |
| What an agent did | `actionList` | a table |
| Pages that belong together, such as those of Settings | `sideNav` with `withSideNav`; `pageTabs` for two to four | a second menu bar |
| Actions a person seldom needs | `menu`, with `groups` when it holds several kinds of things | a row of small buttons |
| Settings | `card({ flush: true })` with `rows` of `switchRow` and `controlRow` | a form with one Save button for loose switches |
| A question to a person | `field`, `fieldset`, `toggle`, `choices` in a `form` | a hand-written `label` and `input` |
| Things to do one after the other | `guidedSteps` | a row of numbered cards |
| What speaks for and against a change | `checks` | badges |
| Two to four numbers | `figures`, each with what it means | a wall of tiles |
| Amounts to compare | `barList`, `shareBar`, `trend` | a chart library |
| What one amount is made of | `partsBar` | a pie chart |
| When each part of the work happens | `spanList` | a drawing without the dates in words |
| More than four numbers for each thing | `table` | `figures` |
| Something a person can do without | `section({ fold: true, note })` with what they learn while it is closed | a tab |
| A list beside what is open | `split` | two scrolling boxes |
| Something to read or write in, with its facts beside it | `withBeside` | two columns that become one long page on a phone |
| A card that stays in view beside what changes it | `inView` | a sticky column of your own |
| One sentence of explanation | `note` | a neutral `callout` |
| Something that went wrong, or that a person must know before they act | `callout` with its tone | a toast |
| What just happened, once a person pressed something | `toast` | a `callout` |
| A decision that interrupts | `dialogFrame` in a `<dialog>`, with the question as its title and the action in the button | "Are you sure?" with OK |
| Something to take elsewhere | `copyLine`, `copyButton` | a text field that is read-only |
| A conversation | `messageList`, `message`, `composer` | |
| Lines that were changed in a file | `codeChange`, with `changeCount` in the line above it | a `pre` with colours of your own |
| One of a long list | `pickList`, with `pickTrail` for where in the list a person is | a `select` with hundreds of options |
| Files a person brings | `dropZone` with `filePick` | a bare file input |
| What a file says | `fileText`, with a `<mark>` around the words somebody points to; `filePicture` | a `pre` with colours of your own |
| What somebody saw on a screen | `pictures`, each opens at full size; `film`; `thumbnail` at the start of a line | a picture with a frame of your own |
| A window to search in | `searchWindow` with `searchResults` and `matched` | |
| A picture to draw on | `markStage` | |
| Run cards to choose from | `cardTiles` with `cardTile` and `cardPicture` | |
| A pack of cards to open | `packStage` with `packTitle` and `packTrayItem` | |
| The words something rests on | `quotation`, under or beside each other with `quotes` | words in italics without the place where they stand |
| What changed in a sentence | `textChanges` | the old and the new text under each other |
| An amount or a few words before and after | `changedWords` | two columns |
| The conditions of a task, and whether each is met | `factChecks` | a list with ticks of your own |
| The screen before and after, or a recording of it | `pictures`, `film` | a bare `img` or `video` |
| What a machine printed | `printedText`; many lines with a time each in `logViewer` | a `pre` with colours of your own |
| Which agent worked when | `laneChart` | a table of start and end times |
| Which agent somebody means | `agentPair`: the harness and the model, each with its kind; `namedHarness` or `namedModel` for one of them | a name alone, because Claude Code is not a model |
| What an agent is made of | `agentParts`, with a button in each part a person may change; `agentBuild` for one that worked | a list of settings |
| Two to eight things that each need some explanation | `pickTiles` with `pickTile`: press one, or drag it to where it goes | `choices` with long texts |
| Steps of the work, with something to choose in each | `stepFlow` | cards with arrows of your own |
| A list a person fills in, with the same fields in every line | `rows` with `fieldRow` | a table with inputs |
| How several things did on several points | `scoreTable` with `score`, and `scorePanel` for the one that is pressed | a heat map |
| How far something came that a person cannot speed up | `progressSteps` | `guidedSteps` |
| What a model writes down while a person waits | `latestLines` | a spinner |
| The answer of a long page while a person changes what it depends on | `pinnedBar` | a second header |
| Something to see beside the work | `sidePanel` | a dialog |
| Something new a person may ignore | `offer`, once per browser | a dialog |
| Nothing yet | `emptyState` for a whole screen, `rows([], { empty })` in a part of one | an empty box |

## Colour

The names and values are in [`tokens.css`](../public/styles/tokens.css) and explained in [Browser UI](browser-ui.md#css).

- **Ink and paper** carry the page. `--text` for what something is, `--text-muted` for the sentence about it, `--text-subtle` for when and where.
- **Baken**, the red of the mark, is for links, focus and the selected tab. It never means that something is wrong, so a field that has the focus is outlined in ink.
- **A tone says who has to do something.** Set `data-tone`; never pick a colour.

| Tone | Means | The person |
| --- | --- | --- |
| none | it goes well, or it is done | does nothing |
| `live` | an agent works on it now | does nothing |
| `attention` | it stands still until a person answers | has to act |
| `review` | a change is ready to read | has to act |
| `danger` | it stopped or failed | has to act |
| `severe` | something is wrong for more than one thing, such as a lost connection | an administrator has to act |
| `success` | a check passed, in a list of checks | does nothing |

The tone colours a glyph, or one short word. It colours a surface only in a `callout`, and in the toast of something that failed. A colour never carries a meaning alone: the words say the same.

## Type, space and shape

- **Three sizes on a screen:** the page title (`--text-2xl`), a section title (`--text-lg`), and text (`--text-sm`, or `--text-md` for reading). A number in `figures` is the fourth.
- **Two widths of Archivo:** titles are a little wider than text, as on the website. Text at its normal width is easier to read and takes no more room at 14 px than the wide letters took at 13 px.
- **Two weights:** regular, and medium or semibold for a title. No capitals for emphasis, no overlines above a title.
- **Space** comes from the component: `--space-8` between sections, `--space-4` between parts of one, `--density-pad-y` in a row. A screen passes a `gap`, never a margin.
- **Corners** are `--radius-md`; `--radius-lg` for a dialog and the message field. A shadow is only for what floats: a menu, a dialog, a toast.
- **Widths:** `page(..., { width: 'reading' })` for text, `'form'` for settings and forms, full for lists. A sentence never runs past `--prose-max`.
- **Motion** shows where something came from and takes at most `--duration-slow`. Nothing moves for attention, except the dot of something that runs and a spinner.

## Words

The names are in the [glossary](../../../docs/reference/glossary.md). For components:

- A button says what happens: **Merge**, **Send back**, **Give it US$ 5,00 more**. Never "OK", "Submit" or "Click here".
- A `standing` is one sentence without a full stop at its end. What it means follows below, in at most two sentences.
- A `note` in a closed section holds the answer ("US$ 1,24 of US$ 5,00"), not a description ("Details about the cost").
- Something that failed says what stays, what it means and what to do next.

## Make a component

1. Look in the table above first. A new argument on an existing component is better than a new component, as long as its doc comment stays readable.
2. Add `public/components/<name>.js`: a pure function with one object, text arguments escaped, arguments for markup named `...Html` or described as HTML. No state, no fetch, no listeners.
3. Add `public/components/<name>.css` and import it in [`styles.css`](../public/styles.css) with `layer(components)`. Class names start with the component's name. Use tokens for every colour, size, space, corner and duration.
4. Give it a tone with `data-tone`, a state with an attribute such as `data-state` or `aria-current`, never with a second class.
5. Make it answer to its own width with a container query, so it also fits in a `split` or a dialog.
6. Add stories in `public/components/stories/<group>.stories.js`: the usual case, the longest words, nothing, and something wrong. Name the component in the `uses` of that group, which puts it in the [style guide](browser-ui.md#living-style-guide). Run `mise exec -- npm run test:workbench` and look at it at 390 px and in dark.
7. Export it from `components/index.js` and add it to the table above.

## Change a screen

Start from the question the screen answers and write its first line. Then pick components, in the order a person needs them. When you are about to write CSS for a screen, one of these is true: the component misses an argument (add it), the thing is new (make a component), or the screen says too much (take something away).

A page that draws itself again while an agent works gives each menu, fold and text area an `id`. By it a menu and a fold stay open, and a text area keeps what somebody typed. A `standing` gives its **More** menu one.

A test counts what each screen still decides about its own look: the colours, lines, corners, shadows, type and breakpoints in its stylesheet. [`test/screen-look.json`](../test/screen-look.json) holds what each of them may have. A new screen may have none, and a screen that has more than its number fails `npm test`. When you moved a screen onto components, run `mise exec -- npm run look:lower`; it writes the lower numbers and never a higher one. Where things stand, such as a grid or a gap between two components, does not count.

`test/component-styles.test.mjs` fails when a stylesheet in `public/components/` styles a class that no script or page draws, so a component leaves together with its style.
