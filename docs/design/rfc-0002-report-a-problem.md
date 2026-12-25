# RFC-0002: Report a problem

> Status: **Accepted** 2026-10-05 · Date: 2026-10-05 · Decision: [ADR-0024](../adr/adr-0024-bug-reports-are-filed-by-unfold-into-the-tenants-own-tracker.md) · Research: [product insight tooling](../research/2026-10-05-product-insight-tooling.md), [bug-reporting evidence](../research/evidence/2026-10-05-product-insight/bug-reporting.md)
>
> **TL;DR.** One button and one palette command. The browser takes a DOM screenshot with code, diffs and pull-request text blurred, lets the person mark it up, and collects recent errors, failed requests and the ids on screen. Unfold's server files it as an issue or task in the tenant's own tracker, with attachments, in two API calls, and shows the link. Nothing is captured in the background, and nothing leaves the install except to the tenant's tracker.

Accepted with its ADR on 2026-10-05. **Built on 2026-10-11 (VIK-1895), in the web application:** the top-bar button and palette command, the screenshot with private regions blurred, the markup canvas, the console and request buffers, `POST /api/reports`, filing into Forgejo and Vikunja with attachments, and the 24-hour retry. The target is set in the configuration (`reports`, see [task connections](../../apps/unfold/docs/operations/task-connections.md)), not yet in a settings screen.

**Built on 2026-11-17:** filing into GitHub issues, on GitHub.com, GHE.com and Enterprise Server, without attachments: the issue body names the files as not attached.

**Built on 2026-12-25:** filing into a ClickUp List with attachments. Tested against a stand-in for ClickUp, not yet against a real Workspace.

Still proposed: the VS Code extension command, the Settings target screen, GitLab filing, linking GitHub issues to Unfold's stored copy of the files, and the replay attachment.

What building it changed:

* **html-to-image, not snapdom.** snapdom inserts inline `<style>` elements into the live page to measure it, which `style-src 'self'` blocks, so its capture came out the wrong size. html-to-image writes styles only into its detached copy and works under the unchanged CSP. Unfold builds the `@font-face` rules itself with the fonts inlined, because html-to-image would otherwise resolve relative font URLs by setting a document base URI, which `base-uri 'none'` refuses.
* **The private blur** comes from a constructed stylesheet that applies `filter: blur(6px)` to `[data-private]` for the moment of the copy, rather than a change to the clone.
* **Scrolled pages.** html-to-image lays the copy out unscrolled. The capture shifts back the content of the scrolled window and of each scrolled container, leaves fixed elements in place and moves sticky ones to where they are on screen, so the screenshot shows what the person sees.
* **Only what is on screen** (2026-12-25). html-to-image copies every element with each of the browser's 700 properties. On a list of Runs that held the page still for seven seconds, and what somebody typed or pressed in that time seemed lost. The capture now leaves out what is not rendered, copies a box that is out of sight empty and at its own size, and copies only the properties Unfold's stylesheets declare. That takes about half a second.
* **The screenshot is what is on screen** (2026-12-25). A report is often about how something wraps, so the screenshot has to wrap at the same words. html-to-image rounds font sizes down, and lines broke elsewhere. The capture keeps the exact size and gives every line a fiftieth of a pixel to spare for rounded widths. It also corrects a dropdown that came out hatched (Chrome drops `no-repeat` when it writes several backgrounds as one shorthand), a row of buttons that wrapped although it fits, and a table with a sticky header whose card stayed behind on a scrolled page. The `report` browser flow compares the screenshot with the screen pixel by pixel. One thing stays out: a 3D view, such as a card pack, comes out empty, because the browser does not keep its picture.
* **Safari and Firefox** (2026-12-25). The whole path, from `!` to *Start work* and the thanks, was walked in Firefox 162 and in WebKitGTK 2.52, which has Safari's engine, wide and at the width of a phone. In WebKit two things were wrong. The dialog shrank to a line once a report was filed, because a form as high as a dialog that is as high as its form has no height there. Pictures on the page came out empty, because WebKit decodes what is inside an SVG only after it first draws it, so the copy is drawn again. The browser flows still run in Chromium only.
* **`data-private`** marks every `<pre>`, every container that renders tracker or pull-request text through `markdown()`, and the diff view. `test/report-client.test.mjs` fails when one is added without it.

**Redesigned on 2026-10-12.** The owner found the first dialog unusable: a shrunken screenshot, three empty boxes of equal weight, plumbing shown as checkboxes. The redesign follows what the in-app reporters that work have in common (Sentry User Feedback, Google Send feedback, Jam, Marker.io, BugHerd, Vercel comments):

* **One required field.** The person picks what kind of report it is (*Something broke*, *Confusing*, *Idea*, which is *Missing* since 2026-12-25). The question and its example change with the kind. What they expected and how much it is in their way are optional and only offered for something broken. The title is written from the page and the first sentence, shown as a preview, and editable.
* **Point at it.** With Highlight or Hide, a click on the screenshot boxes or blurs the thing under the pointer, using the page's own layout from the moment the dialog opened. The report names it, for example `button “Approve” in “Delivery gate”`, and never uses text inside `[data-private]`. Dragging still draws a free box.
* **A larger screenshot.** The dialog fills most of the window and the screenshot gets the space the form does not need. Regions blurred automatically are outlined and labelled *Hidden automatically* on screen only, so a blur never looks like a rendering fault.
* **Context without plumbing.** Console messages and failed requests appear only when there are any, with the latest one shown. Page, Work Item, the last pages visited, version, browser and window size are one sentence.
* **Fast and forgiving.** `!` opens it, `M`, `H`, `A`, `T` and `B` pick a tool, Ctrl or ⌘ Z undoes, Ctrl or ⌘ Enter files. Text survives an accidental close as a draft in the browser for 7 days. The submit button is never disabled while the screenshot is still being taken; filing waits for it.
* **The loop closes.** After filing, the dialog links the issue, copies the link, and lists the person's earlier reports with their status (`GET /api/reports`, the person's own five).

**Following a report, built on 2026-10-13.** A report that disappears into a tracker teaches people to stop reporting. Two findings shaped this slice: residents of Boston filed more 311 reports after they were shown a photo of a fixed problem, and contributors whose issues a stale bot closed without an answer stopped contributing. So Unfold now follows each filed report and never closes the loop silently:

* **Where it stands, in plain words.** Unfold reads the issue every ten minutes, and again when the person opens their reports. *Got it* until someone acts, *Looking into it* once someone is assigned or comments, *The team replied* when the latest comment is the team's, *Needs more info* when a label asks for it, *Fix in progress* and *Fix merged* from a pull request that names the issue, and *Fixed in 0.4.0-rc.75* once a release of the running Unfold's line, made after the merge, carries the fix. Closing without a fix is *Closed*, *Closed as a duplicate* or *Closed: not planned*, never *Fixed*. The pull request and the release are linked as proof.
* **News comes to the person.** The flag in the top bar gets a dot and a label that counts reports with news, and a toast names the first one, once per stage. *Your reports* (in the dialog header and the palette) lists them with the team's latest comments as plain text, and opening it marks them seen.
* **Answer from Unfold.** Each filed report has a reply box. The reply is posted on the issue by the workbench's tracker account, under the person's name and escaped so it cannot mention anyone. A team question opens the box.
* **Fixed, but is it?** Once the version with the fix runs, *Your reports* shows the person's own picture and **Open the page**, so they can compare. *Not fixed for you?* posts what is still missing and opens the issue again on Forgejo and GitHub, because a comment on a closed issue is easily missed. A plain reply never opens an issue, and an issue closed as a duplicate or as not planned stays the team's decision.
* **When reports go somewhere else.** An issue number means nothing in another repository or tracker, so Unfold checks that the tracker it files into now holds the very issue a report became, before it reads or writes. An earlier report that stayed behind keeps what was last known, says so and links to its issue. It takes no reply in Unfold, and nobody is asked to join it.
* **Repeats join instead of piling up.** While the person types, Unfold suggests up to three open filed reports from the last 180 days with the same words, preferring the same page, and shows only their titles, stage and how many people hit them. *Same problem* adds the new report to that issue as a comment with its screenshot and files, and the person follows the issue like its first reporter. *Not the same* hides that suggestion for the rest of the report.
* **Every recent request, not only the failed ones.** The request log keeps the last 50 requests with method, path, status and duration, still without queries, headers or bodies, so a slow or empty answer shows up too.
* **An optional acknowledgement.** `reports.acknowledgement` sets one line the success screen shows, such as when the team reads reports. Unfold never invents a response time.

**Marker, missing things and work, built on 2026-12-25.** The owner looked at a page, wanted to circle a spot on the screenshot, write "I expect a button here" and have that become work. The dialog could not do that: it had no pen, the *Idea* question asked what would help, and an installation without a tracker for reports only kept the text.

* **Marker.** A freehand pen is the first tool and the one a report starts with (`M`). A stroke names what it is drawn round, each of them when that is several things, or, when the spot is empty, the part of the page it is drawn inside and what stands beside it, so that an agent whose model reads no pictures still knows where a button should go. A click still boxes the thing under the pointer, so nothing is lost for who used Highlight.
* ***Missing* replaces *Idea*.** The question is *What do you expect here?*. The stored kind stays `idea`, and the filed issue heads the text *What I expect here*.
* **Start work on this.** Whoever may start work gets this button beside *File report*. It closes the report and opens [Start work](../../apps/unfold/docs/browser-ui.md) with the text, the page, what the marks point at and the marked-up screenshot as a file. The person still picks the project, Team and repository and starts it there, so a report never spends money by itself. A page of Unfold itself belongs in Unfold's code, so the repository used last for other work is not filled in: it is the one named `unfold`, or the person chooses. Without a tracker for reports it is the main button for an administrator, beside *Keep it for later*, and for a picture of another application. Anybody else sends a page of Unfold to an administrator first, because they rarely have Unfold's own code to start in.
* **Copy for Claude Code.** The success screen and *Your reports* copy one line for the person's own Claude Code. It reads the report with the MCP tool [`unfold_get_report`](../how-to/ask-from-an-ai-client.md#have-your-ai-client-do-what-you-marked-on-a-screen): the text, the page and the marked-up screenshot as a picture. Only the reporter's own reports open this way, and for an administrator the ones on the Reports page.
* **A picture of another application.** Paste, drop or choose a picture and mark that up instead of the page. Unfold then sends no page, console messages or requests with it, and says that it hides nothing in the picture.

**On a phone, built on 2026-12-25.** Whoever sees something on a phone wants to circle it there and then. Below 960 px the dialog showed only the top third of the screenshot, so most of the page could not be marked, and a tall picture was cut off on a wide screen too.

* **One thing at a time.** On a phone or a tablet the dialog first shows the whole picture, as large as the screen allows, with the tools above it. **Next** asks for the words, with the marked picture small above them, and **Draw on it** goes back.
* **Share from any other application.** An installed Unfold is in the share sheet of an Android phone, through [`share_target`](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/share_target) in the manifest. `public/sw.js` keeps the first picture and the words in the browser and opens Unfold, which takes them out again and starts the report with them. Nothing goes to the server before the person sends the report. Someone who is signed out signs in first; a picture that waited longer than an hour is thrown away. Chrome on Android offers this and Safari on an iPhone does not ([support](https://caniuse.com/mdn-manifests_webapp_share_target)), so *Other picture* stays the way there.
* **Another website can post to the same address,** because the browser does not say who sent a share. All it reaches is an open dialog with a picture the person did not choose, which they close; it sends nothing and changes nothing.
* **Marks grow with the picture.** A line drawn on a phone screenshot of 1080 by 2400 pixels was one pixel wide on the screen, too thin for the next person to see.
* **A picture always fits.** A phone screen full of photographs is a PNG of more than 6 MB, which the server refuses, and an AI client reads less than that. The browser makes such a picture smaller until it is 3.7 MB, with the marks already drawn in it.

**Several things in one picture, built on 2026-12-25.** One look at a page often turns up two or three things. With two marks on the picture nobody could tell which sentence belonged to which mark, and the list of what they pointed at was cut off after 240 characters.

* **Every mark has a number** once there are two or more: in the picture, in the list of what the marks point at, and in the text. *Write a line for each number* puts `1.`, `2.` in the text with the cursor behind the first. A number the person wrote nothing behind is left out.
* **The same numbers reach everyone:** the administrator, the agent, the Work Item page and the person's own Claude Code.
* **A mark names only what the person sees.** Something scrolled under the top bar or out of its frame is no longer a candidate, because it sent an agent to a button nobody had pointed at.

**Who reads a report, built on 2026-12-25.** An installation without a tracker for reports kept what people wrote, and nobody ever saw it: no page listed the kept reports, so *Thanks, it's saved* was the end. The question behind this slice is who looks, and when:

| Who | What they need | What Unfold does |
| --- | --- | --- |
| The person who reported | To know that somebody read it, and what came of it | *Your reports* shows the picture and says *Waits for an administrator*, *Seen by* a name, *An agent works on it*, *Waits for a review*, and shows every answer. The dot and the toast come only for an answer, for work that started or ended, and for a closed report. Being seen is no news |
| An administrator who works in Unfold | To see that somebody waits, without another inbox to check | **Now** shows a card with the three that wait longest, and the sidebar counts them. Both are gone when nobody waits |
| An administrator who opens **Reports** | To decide | The marked-up screenshot, the words and the page, with *Start work on this*, *Copy for Claude Code*, an answer, *Done* and *Will not happen* (which asks for the reason, because the reporter reads it) |
| The agent that gets the work | To know what is meant and where | The words, the page, what the marks point at in text, and the marked-up screenshot as a file. A model that reads no pictures still gets the place in words |
| Whoever judges the result | To compare what was made with what was asked | The marked-up screenshot under *The task* on the Work Item page |

* **It is no alert, unless somebody is stuck.** Most reports wait quietly: one line per report on Now is all it takes. A message leaves Unfold only for a person who chose a [notification channel](../../apps/unfold/docs/operations/notifications.md), and only in the moments below.

| Who gets a message | When | Why not sooner or more often |
| --- | --- | --- |
| Administrators who ticked the moment | At once when somebody chose *Blocks me* | That person cannot go on, so it interrupts as an agent's question does |
| The same administrators | Once a report waits longer than a day, at most one message a day that names all of them | Nobody seems to open Unfold; before that, Now is enough |
| The person who reported | Their report has an answer or a question, its work is over and they can check *Is it there now?*, or it is closed | That somebody looked or that work started changes nothing for them; *Your reports* shows it |

A message carries the title of the report and a link, never the answer, the text or who wrote it. Nobody gets one about what they did themselves, or about news they already saw. The success screen and *Your reports* offer it with one button, because that is the moment somebody wants to know.
* **Who sees the picture on a Work Item.** Everyone who may read that Work Item, because the person who started the work attached it there. Ploeg keeps the file and does not hand it back, so Unfold shows its own copy, and only when the digest Ploeg reports is that of the screenshot. A screenshot somebody left out of the work stays with the report.
* **When somebody waits.** From the first thing the reporter wrote that nobody answered. An answer or started work ends it; asking again does not make it younger; work that was stopped puts it back.
* **Is it there now?** When the work a report became is merged or finished, the reporter gets that question, with their marked-up picture to remember it by and *Open the page* to go and look. *Yes, it is there* closes the report. *Not yet* takes a sentence and puts it back with the administrators, who can start new work that names the first try. After two weeks without a word the report closes as done.
* **Start work on this from the dialog** keeps the report too, linked to its Work Item, so whoever started the work gets the same question at the end.
* **Where a tracker takes reports** the team answers there. The ticket holds the words and the picture, but Ploeg hands an agent only the words of a ticket. So the ticket links to its report in Unfold: *Start work on it in Unfold, and the agent gets the screenshot too*. That page shows the report to its reporter and to administrators, with *Start work on this* and *Open the ticket*, and *Your reports* has the same button. Once work starts, the ticket says who started which Work Item, so nobody who reads the list starts it again, and *Your reports* follows that work until the ticket says more. Only a report the tracker refused lands on the Reports page, with the reason and a button to send it again: after a day, after an hour when the tracker refuses the token or the project, and at once when the repository is archived. Until then nobody would know, while the reporter thinks the team has it.
* **Marks in words.** A box and an arrow now name what they are about, as the marker did. A mark between two parts of a page names both, and the text of a label is passed on.

Hover highlighting of the element under the pointer was already part of the redesign. Instant replay stays proposed: it needs the masked recorder from RFC-0001, which is off by default for each tenant.

## What it looks like

![Report a problem dialog: a large screenshot of a Work Item page with a circle drawn beside the Copy link button, the kind switch set to Missing, the question What do you expect here, what is sent with it, the suggested title, and the buttons Start work on this and File report](img/report-a-problem.png)

1. The screenshot is of the current page, taken in the browser. The person draws on it with the marker, clicks or drags to highlight or hide, and can add arrows and labels.
2. Regions marked private (code, diffs, pull-request text, secrets) are blurred before the person sees the screenshot. They can blur more, never less.
3. Each attachment that has content is listed and can be unticked.
4. The masked 60-second replay appears only on an instance whose tenant has replay switched on, and is unticked by default.

And what lands in the tracker:

![The filed Forgejo issue: title, what happened, what was expected, a table with page, Work Item, Shift, versions and browser, the screenshot, and three attachments](img/report-filed.png)

## Flow

```mermaid
sequenceDiagram
  autonumber
  actor P as Person
  participant B as Unfold in the browser
  participant S as Unfold server
  participant T as Tenant's tracker
  P->>B: Report a problem (button or palette)
  B->>B: blur private regions, rasterise the page
  B-->>P: dialog with screenshot, form, attachments
  P->>B: mark up, describe, File report
  B->>S: POST /api/reports (multipart)
  S->>S: validate, size caps, strip request bodies, store report
  alt Forgejo
    S->>T: POST /repos/{owner}/{repo}/issues
    S->>T: POST /repos/{owner}/{repo}/issues/{index}/assets (per file)
  else Vikunja
    S->>T: PUT /projects/{id}/tasks
    S->>T: PUT /tasks/{id}/attachments
  end
  T-->>S: issue or task URL
  S-->>B: filed, URL
  B-->>P: Filed as webgrip/unfold#252
  opt tracker refuses or is down
    S-->>B: kept, will retry
    B-->>P: Saved. Unfold will file it when the tracker answers
  end
```

## Capture in the browser

* **Screenshot.** `@zumer/snapdom` (MIT) rasterises the document to a PNG data URL, which `img-src 'self' data:` already allows. `html-to-image` (MIT) is the fallback if a spike finds snapdom misses Unfold's styles. `getDisplayMedia` is not used, because VS Code webviews do not allow `display-capture`.
* **Private regions.** Components that render code, diffs, pull-request bodies, prompts, logs or secrets set `data-private`. Before rasterising, the clone gets `filter: blur(6px)` on those nodes and a "blurred automatically" tag. A test lists every component that renders such content and fails if one lacks the attribute.
* **Annotation.** An in-house canvas with pen, box, arrow, text, blur and undo, flattened into the PNG. marker.js is not used: its free licence needs a visible link, and its OEM licence (US$ 2,990) covers developer tools.
* **Console.** `console.error`, `window.onerror` and `unhandledrejection` feed a ring buffer of the last 50 entries from the last 10 minutes: message, source file, line and time. Arguments that are objects are summarised by type, not serialised.
* **Requests.** Unfold's own `fetch` wrapper keeps the last 50 requests, failed or not (20 failed ones until 2026-10-13): method, path without query string, status, duration and time. No headers and no bodies.
* **Context.** Route, Work Item, Shift and Run ids on screen, Unfold and Ploeg versions, browser, viewport and locale.
* **Replay.** Only when the tenant's replay setting is on: the last 60 s of the masked recorder from [RFC-0001](rfc-0001-product-events-and-confusion-signals.md), gzip-compressed rrweb JSON.

In the VS Code extension, the palette command "Unfold: Report a problem" opens the same dialog inside the webview. The webview posts the result to the extension host, which calls the server route.

## Route

`POST /api/reports`, multipart: `title`, `happened`, `expected`, `screenshot.png`, `console.json`, `requests.json`, optional `replay.json.gz`. Limits: 8 MB in total, 5 files (Forgejo's default `MAX_FILES`). The server:

1. Checks the session, the tenant's "Report a problem" setting and the CSRF header.
2. Stores the report in a `report` table with status `pending`, so nothing is lost if the tracker fails.
3. Resolves the tenant's report target (below) and files it.
4. Sets status `filed` with the URL, or `failed` with the tracker's answer, and retries `failed` reports with backoff for 24 hours.
5. Records a `report.filed` product event with no text.

The issue body is Markdown in the shape shown above, and gets the label `reported-in-app` when the tracker has it.

## Where reports go

Settings → Insight and feedback names a target per tenant: a provider and a repository or project. It defaults to the tracker source the tenant already uses for work.

| Provider | Create | Attach | Status |
| --- | --- | --- | --- |
| Forgejo | `POST /repos/{owner}/{repo}/issues` (`issueCreateIssue`) | `POST /repos/{owner}/{repo}/issues/{index}/assets` (`issueCreateIssueAttachment`), field `attachment` | first |
| Vikunja | `PUT /projects/{id}/tasks` | `PUT /tasks/{id}/attachments`, field `files` | first |
| GitHub | `POST /repos/{owner}/{repo}/issues` | none in the REST API; the issue names the files as not attached | built without attachments |
| GitLab | `POST /projects/{id}/issues` | `POST /projects/{id}/uploads`, then embed | later |
| ClickUp | `POST /list/{list_id}/task` | `POST /task/{task_id}/attachment`, field `attachment` | built 2026-12-25 |

Unfold's tracker clients in `apps/unfold/src/tasks.ts` read every provider but write only Vikunja comments and assignees. This adds a `createIssue` per provider, with its own tests. The credential is the tenant's existing source credential, which needs issue-write scope. Ploeg's `TrackerProvider` is not changed.

For GitHub, where the API has no attachment upload, the built adapter names the files in the issue body as not attached. Proposed: Unfold keeps the files and links them from the issue for 90 days.

## Unfold's own reports

Reports about Unfold itself, from the owner's instance, go to `webgrip/unfold` on Forgejo. Repository issue templates (`.forgejo/ISSUE_TEMPLATE/bug.md`) mirror the report's sections, so hand-filed issues look the same.

## Privacy

* The person starts every report and sees every attachment before filing. That is a service the user explicitly asked for, which the research record argues sits outside the need for consent. That is an inference, not a regulator statement.
* No background capture. The console and request buffers live in the page's memory only and vanish on reload.
* The files of a report are deleted 90 days after it was filed or closed. The words and the address stay. A report nobody closed keeps its screenshot.
* A report can be read in Unfold by its reporter and by the administrators of that Unfold, whether a tracker holds it or not. Anyone else who follows the link in a ticket reads that they cannot open it.

## Tests

* A browser test files a report into a Forgejo fixture and a Vikunja fixture and asserts the issue, the three attachments and the URL shown.
* A screenshot test renders a page with a diff and asserts the diff region is blurred in the PNG.
* A store test shows a `failed` report is retried and becomes `filed` when the fixture recovers.
* The request buffer test proves no header, query string or body is kept.

## Decided questions

Answered by the owner on 2026-10-05, as proposed.

1. Should Unfold suggest a title from the screen and the first sentence? Decided: yes, editable.
2. Should a report on a Work Item also comment on that Work Item's ticket? Decided: no, the report goes to Unfold's feedback target, not the client's ticket.
