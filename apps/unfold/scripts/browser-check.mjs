import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'vite';
import { createApplication } from '../src/main.ts';
import { loadConfig } from '../src/config.ts';
import { startFakeArtModel } from './browser/fake-art-model.mjs';
import { defaultTimeout } from './browser/timeouts.mjs';

const flows = [
  ['now', 'the Now page: a headline equal to the Now badge, each Work Item once, five rows and the rest on request, one primary button, a row that opens in place with the focus kept, a fold that stays open after a reload, h for the hand-off sheet, Refresh and Try again that keep the focus, an agent off course that is fine, j, k, Enter and o, at desktop and 390px without horizontal scrolling'],
  ['tasks', 'task connections for five providers, fixture import with explicit start, duplicate import, binary candidate downloads, changed-revision draft preservation and inert source text, task desktop/mobile layout, task selection in the address, j/k, wide auto-open, Create session and the phone master-detail'],
  ['sessions', 'demo, diff, checks, export, reload, create, pause, evidence keyboard navigation at desktop/mobile widths, draft preservation, stream reading-position and tail-follow preservation, instruction, resume, cancel, actionable ambiguous-failure guidance and escaped error text, the review decision at phone width and its contrast, reviewed labels and list search'],
  ['shell', 'redirects from old links, heading focus, title and announcement on route changes, the status strip, the account menu, live updates, the shortcut help, g chords, opening the command palette, the skip link, mobile navigation'],
  ['redraw', 'drawing a page again: what stays the same is left in place, a pressed button never becomes another one, and the focus, typed text, open menus and folds stay as each page asks'],
  ['palette', 'the command palette (fuzzy search, keyboard from any focus, recent Work Items kept per user, number jumps, commands that keep Preferences in sync, the Work Item failure notice and retry, the no-match next step) at desktop/mobile widths, the favicon dot and opt-in desktop notifications'],
  ['settings', 'the Environment health checks, one content width on every Settings page, theme, density, single-key and live-update preferences kept across a reload and in step with the top bar and account menu, the three sections of Settings with the pages of the one a person is in, and Administration with the background work, an audit trail check and the Tenant export at desktop and 390px'],
  ['connections', 'Settings → Connections against a stand-in for its reads: an empty installation sent to a first project, what agents use beside the person\'s own accounts and the apps that work as them, an app signed out, All checks staying open over Check again, and a broken connection first with its repair, at desktop and 390px without horizontal scrolling'],
  ['connect-clickup', 'Connect ClickUp from nothing to its Lists and back against a stand-in for its routes: a refused token beside its field with focus back on it, a project as the way on, a List removed, and disconnecting, at desktop and 390px without horizontal scrolling'],
  ['connect-forge', 'Connect GitLab from nothing to its repositories and back, and return from GitHub, against stand-ins for their routes: a refused token beside its field, a project as the way on, a repository its Lists still use kept with the reason, a repository removed, a broken connection beside a new one, and disconnecting, at desktop and 390px without horizontal scrolling'],
  ['take-on', 'Take on at 360px from the bottom bar: each row with its Team, what it is and its cost, 44px one-thumb actions, the demo approval and stop confirmations dismissed without a change and focus back on their buttons, no horizontal scroll and no clipped label'],
  ['guides', 'Help: the panel beside a page with that page\'s own questions, a search in English and Dutch, a question without an answer that becomes a report, an answer that presses the button on the page, the tasks to start with, the step that is left while no agent did anything yet, there and on Now instead of its lists, the page with every question, every step of every walk finding what it points at in the demo and keeping it clear of the panel, the walk surviving a reload and closing with Escape, the practice round caught and not caught, on a phone too, and the one offer to somebody whose first page is a Work Item'],
  ['feeds', 'Insights from its first line to the figures for each Team, activity days with their Work Items and paging, Runs by Work Item with its filters, proposed-work approval and rejection at desktop/mobile widths, and a note on Status that a refresh leaves as it was typed'],
  ['effects', 'the effects director: news since the person last saw a Run card plays once and not on reload (a merge seal on Unfold Native, a finish wipe-in on the forge), the calm swap under reduced motion with no overlay and no movement, and Off playing nothing while the news is still announced'],
  ['work', 'Work lanes, reason groups and master-detail, what a stopped demo Work Item asks for with Try again opened and confirmed by keyboard and focus back on its button, Try again as the quieter button with its caution in the dialog of a demo Work Item the cluster kept stopping, the steps with the build of an agent opened and closed, whether a change is good, the demo Run card on its own page turned over by More info, its keyboard tabs and Escape, the day chip, finish and pointer light of released demo cards, their Life tab with deployments and the merge fallback, the still finish under reduced motion, the demo cancel dialog, j/k and Esc, and the one next step on the first screen of a phone'],
  ['progress', 'a Work Item that an Unfold session drives, read through the shared progress statechart: the 059675b9 worst case as one stopped state with its Roles in order, the cut-off reviewer and Ploeg\'s unclosed Run as a fact, the session link by keyboard, at desktop and phone widths without horizontal overflow'],
  ['trace', 'gates, cracks and sets on the Run card: the gates strip with its bounce marker and right-first-time chip, the crack, evolved and set chips, the Gates, Condition and Set tabs, the epic’s children grid, and Trace this bug under On record of a demo bug Work Item with its candidates, a pending crack, the Confirm and Propose dialogs, their field checks and the demo’s nothing-recorded outcome at desktop/phone widths'],
  ['forge', 'the forge skin: the 3D Run card renders under the CSP with painted pixels and the same facts, turns over, draws a still frame on a software rasteriser, pauses its live loop on its back and off screen, holds one still frame under reduced motion, and falls back to Unfold Native without WebGL2'],
  ['world', 'the forge card’s inner world: a demo card’s islands in the art window under the CSP with a screen reader description, flatten and back by button and F, a thing found by its hover cursor reacting to a click and to the keyboard, a crystal placed by pointer and a thing erased by keyboard, the decoration saved for its owner and shown again after a reload, the reset to the card’s own world, and a reduced-motion world that flattens at once without particles'],
  ['collection', 'the collection side of Run cards: card logins, the private binder with forge thumbnails, a focused card and the once-only While you were away replay, a demo pack ripped by keyboard to its summary, the published odds, the reduced-motion ceremony and the Team season page'],
  ['skins', 'the DOM skin packs (holo, loot, arcade, ticker and patch): each demo card under the CSP with the facts every card shows and no amount, the Set Cards, the back tabs, no horizontal scrolling at desktop and phone widths, the mend moment and its event, idle only while on screen and facing front, and the still end state under reduced motion'],
  ['kpis', 'Run card KPIs: three or four headline figures on Unfold Native, the forge and each DOM skin pack, waiting while nobody has responded, reruns and blocked time as the only colours, the Flow tab’s stacked bar, status table, calendar line and what is not collected, the calendar ↔ working-hours toggle remembered across a reload, the Review & CI steps and CI rows, the Change tab’s complexity, Life’s merge to each environment, and phone width without horizontal scrolling'],
  ['designer', 'the card designer: a new theme changes the live forge preview (frame, foil pattern, art preset, colour tokens through the CSSOM, an uploaded set symbol, a pasted shader), a hostile SVG and a broken shader are refused with a reason, the theme saves, versions, reloads and previews on a real Work Item, the page fits 390px, and in live mode generated art retries once with the browser compiler log from a fake model and ends as the card art'],
  ['confusion', 'confusion signals from real clicks: a rage click and a dead click on named elements, no dead click when a menu opens, no rage click for triple-click text selection, a U-turn after two quick visits to one Work Item, a notice counted as opened once with its mark gone from the address, and no screen text in any signal'],
  ['brand', 'the Vouwvlieger at desktop, tablet and three phone sizes: the loading flight lands before the loading screen lifts and never widens the page, the brand link pops on hover in the sidebar and on tap in the phone drawer, the sign-in lockup pops, and reduced motion keeps every mark still'],
  ['report', 'Report a problem: opened from the top bar, the palette and ! without scrolling the page, private text blurred in the screenshot against ordinary text, a click that boxes a control and names it, a marker stroke that names what it is drawn round, a box, an arrow and a label drawn and undone, tool keys, the required field, the suggested title, the optional expectation and impact, a draft kept across an accidental close, Ctrl Enter, a multipart report kept by the demo with its kind and screenshot, something missing handed to Start work with its marked-up screenshot, a chosen or pasted picture of another app, a scrolled page photographed where it is scrolled to with and without reduced motion, and a screenshot that matches the screen pixel by pixel'],
  ['report-phone', 'Report a problem on a phone and a tablet: the whole picture on the screen first with a circle drawn by finger, then the words with a way back to the picture, a screenshot shared from another app through the service worker and without one, its words over a draft, and a tall picture that stays whole at desktop width'],
  ['report-follow', 'following a report: the news dot and a toast once per stage, Your reports from the palette with the fix, the release that carries it and the team’s comment, seen after opening, a reply posted from Unfold, and a repeat report suggested while typing, refused once and not suggested again, then joined with the acknowledgement line'],
  ['report-desk', 'the Reports page in the demo: another person’s report on Now and counted in the sidebar until someone answers, its marked-up screenshot, a refusal that asks for the reason, an answer, work started from it with the screenshot, closing and opening again, and the reporter’s side with Is it there now, Not yet and Yes, at desktop and phone width'],
  ['health', 'Run health: how the running demo Run is doing as a line in its part of the log, with a word, its reason and the demo label, no judge in the demo and no such line on a finished Run, at 1440px in light and 320px in dark without horizontal scrolling'],
  ['flags', 'feature flags: Settings › Labs with nothing to try, and the administrator flag table with a flag on for one Team, for everyone and back to the settings, each change in the list below it, at desktop and 390px'],
  ['start-work', 'Start work from Now, Work and the command palette: the title follows the first line until edited, the sheet names Team, repository, budget and what the agents get before the start, a draft survives closing, the demo refuses, and a start against a stubbed Ploeg sends files, keeps its request id on a retry and opens the Work Item, at desktop and 390px'],
  ['new-project', 'a project from nothing connected to tasks agents take, against a stand-in: one question open at a time, connecting GitLab and ClickUp bringing the person back with their answers, a link that leads nowhere called out, a taken name, and one next step at a time on the project page, at desktop and 390px without horizontal scrolling'],
  ['projects', 'Projects: the demo\'s labelled example with its brief, exact text and file; a new project made one question at a time refuses a taken name, its edit keeps the text when the sheet closes, it takes and removes a file, and starts work whose sheet names what the project adds, its repositories, Team and budget; a stubbed start sends the project and its revision and names a project file Ploeg refused; 390px without horizontal scrolling'],
  ['agents', 'agents people make: the demo\'s examples, a new one that says what is missing, a harness dragged and a model pressed with the sentence that says who does the thinking, skills, a limit that is refused beside its field, a second version, a copy, an agent on a step of every project and of one by pressing, dragging and undoing, a start that takes them with the hint about two steps on one model, and removing, at 1440 and 390px'],
  ['start-permission', 'letting AI clients start work in a project, against a stand-in: what the project needs first, checked limits, the exact text a person agrees to, a change and a stop, at 1440 and 390px'],
  ['refine', 'Refine while a model reads, against a stand-in: what it finds comes in without drawing the page again, so the focused Stop button stays, the page says how the person hears that it is done, and the questions open when it is, at 1440 and 390px. A person then changes the summary, and the keyboard is back on the button they pressed'],
  ['coordination', 'agents that work together in a project: switched on in the demo, a decision for every agent, an answer that is shown with its quotes and sent, and a stop, at 1440 and 390px'],
  ['task-order', 'the order of tasks in a project, against a stand-in: linking an account first, a List that is compared, tasks that change the same part with the words that show it, and one click that puts them in order in the tracker, at 1440 and 390px'],
  ['prepared-start', 'work an AI client asked for where it could not show a form: the link opens it at 390 pixels with who prepared it, Now lists it, what the person changed is kept, putting it away, and the start names what it was prepared as'],
  ['handed', 'following handed-off work: what a person handed off first among the work of its kind on Now, with the app it came from and why it waits in the opened row, agent text kept as text, at desktop and 390px, and the deep link a notification opens answering the Work Item\'s question in place by keyboard at 390px'],
  ['dictation', 'speaking under Send back with a made-up microphone and a stand-in for the model: the words land behind what was typed, nothing can be sent while it records, a silence keeps the text, closing the dialog throws the recording away and a refused microphone says what to do, at 1440 and 390px'],
  ['login', 'live login with a failed attempt that keeps the account name, the password reveal, logout, an expired session that keeps its deep link, and a sign-out after which the next person never sees the previous Now page'],
];

const only = (process.env.UNFOLD_BROWSER_FLOWS ?? '').split(',').map(name => name.trim()).filter(Boolean);
const unknown = only.filter(name => !flows.some(([flow]) => flow === name));
if (unknown.length) throw new Error(`UNFOLD_BROWSER_FLOWS names unknown flows: ${unknown.join(', ')}`);
const selected = only.length ? flows.filter(([name]) => only.includes(name)) : flows;

const root = await mkdtemp(join(tmpdir(), 'unfold-browser-'));
const previousDataDir = process.env.UNFOLD_DATA_DIR;
process.env.UNFOLD_DATA_DIR = join(root, 'demo');
const browserDir = join(root, 'browser');
await build({ configFile: fileURLToPath(new URL('../vite.config.mjs', import.meta.url)), logLevel: 'error', build: { outDir: browserDir } });
const demoConfig = { ...loadConfig(['--demo']), browserDir };
if (previousDataDir === undefined) delete process.env.UNFOLD_DATA_DIR;
else process.env.UNFOLD_DATA_DIR = previousDataDir;
const app = await createApplication(demoConfig);
const artModel = await startFakeArtModel();
process.env.UNFOLD_BROWSER_ART_KEY = randomBytes(12).toString('hex');
const password = randomBytes(24).toString('hex');
const live = await createApplication({ ...demoConfig, mode: 'live', dataDir: join(root, 'live'), litellm: undefined, runtime: { ...demoConfig.runtime, kind: 'opencode' }, cardThemes: { assetQuotaMb: 64, ai: { baseUrl: artModel.url, model: 'fake-art', keyEnv: 'UNFOLD_BROWSER_ART_KEY', maxTokens: 2048, timeoutMs: 10000, requestsPerHour: 30 } }, auth: { ...demoConfig.auth, secureCookies: false, bootstrapName: 'browser-operator', bootstrapPassword: password } });
let browser;
const greyLetterEdges = '--disable-lcd-text';
const madeUpMicrophone = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const screenshots = process.env.UNFOLD_SCREENSHOTS ? resolve(process.env.UNFOLD_SCREENSHOTS) : undefined;
try {
  await Promise.all([new Promise(done => app.server.listen(0, '127.0.0.1', done)), new Promise(done => live.server.listen(0, '127.0.0.1', done))]);
  browser = await chromium.launch({ headless: true, args: [greyLetterEdges, ...madeUpMicrophone, ...(process.env.UNFOLD_CHROMIUM_BIN ? ['--no-sandbox', '--no-zygote', '--single-process', '--disable-dev-shm-usage', '--disable-gpu'] : [])], ...(process.env.UNFOLD_CHROMIUM_BIN ? { executablePath: process.env.UNFOLD_CHROMIUM_BIN } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1040 } });
  page.setDefaultTimeout(defaultTimeout);
  const resize = page.setViewportSize.bind(page);
  const nextLayout = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  page.setViewportSize = async size => { await resize(size); await nextLayout(); };
  const errors = [];
  let flow = '';
  page.on('pageerror', error => errors.push(`[${flow}] ${error.message}`));
  const refusedOnPurpose = message => /\b400\b/.test(message.text()) && ['/api/card-assets?purpose=symbol', '/api/agent-placements/lines'].some(path => String(message.location()?.url ?? '').includes(path));
  page.on('console', message => { if (message.type() === 'error' && !/\b(401|409|503)\b/.test(message.text()) && !refusedOnPurpose(message)) errors.push(`[${flow}] ${message.text()} ${message.location()?.url ?? ''}`.trim()); });
  const screenshot = async name => { if (screenshots) { await mkdir(screenshots, { recursive: true }); await page.screenshot({ path: join(screenshots, `${name}.png`), fullPage: true }); } };
  for (const [name] of selected) {
    flow = name;
    const { run } = await import(`./browser/${name}.mjs`);
    const started = performance.now();
    process.stderr.write(`${name}: started\n`);
    try { await run({ page, app, live, password, assert, screenshot, artModel }); }
    catch (error) { throw new Error(`[${name} flow] ${error.message}`, { cause: error }); }
    process.stderr.write(`${name}: passed in ${((performance.now() - started) / 1000).toFixed(1)} s\n`);
  }
  assert.deepEqual(errors, [], 'Browser script or CSP errors occurred');
  process.stdout.write(`PASS: Chromium ${browser.version()}; ${selected.map(([, covers]) => covers).join(', ')}, navigation. No inference requests: generated art comes from a local fake model.\n`);
} finally {
  await browser?.close();
  await Promise.all([app.close(), live.close(), artModel.close()]);
  await rm(root, { recursive: true, force: true });
}
