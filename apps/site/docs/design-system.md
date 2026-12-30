# The site's design system

Every page takes its type, space, colour and shared parts from here. The values live in `src/styles/tokens.css`, the classes in `src/styles/global.css`, and the brand's colours and font in `src/styles/brand.css`. A component names a token or a class and never sets a font size, a colour or a breakpoint of its own.

## Type

One family, Archivo, in one variable file with a weight and a width axis. Wide is for speaking, normal width is for reading: a title stands at 110%, running text at 100%, and everything between them in between.

| Class or element        | For                                 | Size from phone to desktop | Weight, width |
| ----------------------- | ----------------------------------- | -------------------------- | ------------- |
| `h1`, `type-display`    | The title of a page                 | 32 to 88 px                | 800, 110%     |
| `h1` in a `split`       | The same, in half a page            | 32 to 72 px                | 800, 110%     |
| `h2`, `type-title`      | The title of a section              | 30 to 52 px                | 800, 110%     |
| `type-statement`        | The one sentence a section is about | 24 to 34 px                | 600, 104%     |
| `h3`, `type-heading`    | A heading above text                | 21 to 26 px                | 700, 106%     |
| `lede`, `type-lede`     | The line under a title              | 19 to 22 px                | 400, 100%     |
| the body                | Running text                        | 17 to 18 px                | 400, 100%     |
| `type-small`, `caption` | Notes, and the line under a picture | 14.4 to 15 px              | 400, 100%     |
| `reader`                | Who a page is for, above its title  | the body's                 | 600, 104%     |
| `type-code`             | Code, in the reader's own monospace | 0.875 of its surroundings  | 400           |

- Sizes grow with the window between 360 and 1440 px and always contain a `rem` part, so zooming to 200% still enlarges them.
- The box of an `h1` and an `h2` runs from the top of its capitals to the baseline of its last line. The space you set beside it is the space you see (a `lede` right under an `h1` brings its own), and a title lines up with the top of the picture next to it.
- Large letters stand 0.045 em to the left, because the white inside a glyph grows with it. That puts a title's stem exactly above the text below it.
- `Sentences.astro` starts every sentence of a title on its own line and hangs an opening quotation mark outside the column on wide screens.
- Running text is at most 38 rem wide, about 66 characters. Titles are balanced over their lines; paragraphs avoid a last line of one word. Dutch text hyphenates long words on a phone.
- On the dark ground the body weighs 380 instead of 400, because light letters on dark look heavier.
- Before Archivo has arrived the page uses the reader's Arial, stretched to Archivo's width and height, so nothing moves when it does.

`prose` sets all of this for running text from Markdown: headings, lists, code, tables and quotes. `CodeLines.astro` around it keeps an option or a path in code on one line and lets what does not fit hang under its own line.

## Space and columns

| Name                  | For                                                                   |
| --------------------- | --------------------------------------------------------------------- |
| `--space-1` to `-9`   | Distances inside a component, 4 to 96 px                              |
| `section`             | A section of a page, 56 to 112 px above and below                     |
| `section--tight`      | A section that belongs to its neighbours, 40 to 72 px                 |
| `page-top`            | The space above the title of a page                                   |
| `--space-title`       | Between a title and its `lede`, 18 to 26 px; that pair has it already |
| `container`           | The page's width, at most 80 rem                                      |
| `split`               | Two halves. Every page has one middle axis, and this is it            |
| `thirds`              | Three equal columns                                                   |
| `rail`, `rail--ruled` | A narrow first column for a date or label, with a line above each row |
| `--inset`             | The space inside a surface, 20 to 32 px                               |

There are two breakpoints: columns stack at 56 rem, and at 40 rem the page is a phone.

## Colour

Components use the meaning of a colour, never the brand's name for it.

| Token                                | Meaning                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `--you`, `--on-you`, class `yours`   | Where the reader comes in: their turn, their limit, their yes. The sign-up form has the same red |
| `--accent-fill`                      | The one button that matters most                                                                 |
| `--accent-decor`                     | The line under a link, and graphics                                                              |
| `--bg`, `--bg-sunken`, `--bg-raised` | The page, the stage a picture stands on, and a surface that lies on the page                     |
| `--border`, `--border-strong`        | Lines between rows, and the edge of a surface                                                    |
| `--border-control`                   | The edge of something you can press. It has 3:1 against the page                                 |
| `--fg`, `--fg-muted`                 | Text, and text that may be skipped                                                               |

A link is text with a red line under it. Red text appears only on hover, so red keeps its meaning. On `--bg-sunken` and on a raised dark surface red text falls below 4.5:1: use it there only as decoration.

`on-dark`, `on-accent`, `panel--ink` and `yours` set the tokens for what is inside them, so a component works on any ground.

## Motion

Motion answers something the reader did or shows the one thing a page is about. It takes `--duration-fast` for a press or a hover, `--duration-base` for something that appears and `--duration-slow` for a drawing, always with `--ease-out`. From page to page the text fades while the header stays where it is, in browsers that can do that. With reduced motion everything stands in its end state at once, so the end state must tell the same story.

## Shared parts

| Part                    | Use                                                                                                                                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `button`                | `button--primary` for what to do next, `button--secondary` beside it                                                                                                                                                                      |
| `choices` with `choice` | Picking something: a label around a radio or checkbox and a `span`, or a button with `aria-pressed` and a `span`. 48 px high, ink when chosen                                                                                             |
| `panel`, `panel--ink`   | A surface with one border and one radius; the second is a terminal and dark in both themes                                                                                                                                                |
| `Still.astro`           | A picture of Unfold in the theme of the page. `only-light` and `only-dark` do the same for anything else that differs per theme                                                                                                           |
| `StoryPage.astro`       | The parts of a page about one moment: the moment with its drawing, the answer on its stage, the details, what is good to know, the form with the page's own question, other moments. `FeaturePage.astro` and `AudiencePage.astro` fill it |
| `ProofPicture.astro`    | A `Still` with the line that says it is made up and the link to the same screen in the demo                                                                                                                                               |
| `MomentLinks.astro`     | Moments as a list of links, on the middle axis. `FeatureLinks.astro` fills it with features                                                                                                                                               |
| `SignupForm.astro`      | The form. `title`, `lead` and `submit` replace the general words, for a page that offers something else                                                                                                                                   |
| `PracticeTask.astro`    | The first task somebody gives away, on an ink sheet. It stands in the form after signing up and on `/thanks`                                                                                                                              |

## What keeps it this way

- `src/lib/tokens.test.ts` compares the two dark palettes, and `src/lib/brand.test.ts` refuses a colour outside `brand.css`.
- `src/lib/design-system.test.ts` refuses a font size, a weight, a breakpoint or a `--brand-*` colour of a component's own.
- `corepack pnpm run validate:a11y` scans every page twice after a build: on a desktop in light, and on a phone of 320 px in dark. It also fails when a page scrolls sideways there, or at 390, 768 or 1024 px.
