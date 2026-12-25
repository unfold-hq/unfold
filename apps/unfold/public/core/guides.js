import { escape } from './dom.js';
import { button } from './ui.js';

/**
 * What a guide's words depend on.
 * @typedef {object} GuideContext
 * @property {boolean} demo
 * @property {boolean} admin
 * @property {boolean} acts Whether the person may change work, so is no viewer.
 * @property {boolean} starts Whether the person has the Start work button.
 * @property {boolean} hasTasks Whether a task list is connected that the person can read here.
 * @property {boolean} hiddenTasks Whether agents take tasks from a task list that only administrators can read here, and the person can read no other.
 * @property {boolean} readsReports Whether the person answers the reports people make, because no tracker takes them.
 * @property {string} tracker The name of the task tracker, for example its product name.
 * @property {'button' | 'assign' | 'either'} handOver How a task reaches the agents: with the button on Tasks, by
 *   assigning it in the tracker, or one or the other per task list.
 */

/**
 * One step: the page it is on, the part of that page to point at and the words beside it. `page` is a hash without
 * `#`, or `work/*` for the page of any Work Item. `target` lists selectors; the first one that is visible wins. `none`
 * is added when nothing on the page matches, and `demo` when the workbench shows demo data. A step in a browser check
 * must find its target in the demo unless it has a `none`.
 * @typedef {object} GuideStep
 * @property {string} page
 * @property {string[]} target
 * @property {string | ((context: GuideContext) => string)} text
 * @property {string} [none]
 * @property {string} [demo]
 * @property {(context: GuideContext) => boolean} [when]
 */

/**
 * One guide. `title` completes the question "How do I …?". `answer` is that answer in at most two sentences. `keywords`
 * are the other words people use for it, Dutch ones included, for Help and the command palette.
 * @typedef {object} Guide
 * @property {string} id
 * @property {string} title
 * @property {string} keywords
 * @property {string | ((context: GuideContext) => string)} answer
 * @property {(context: GuideContext) => boolean} [when]
 * @property {GuideStep[]} steps The walk on the real screens: three at most, because most people leave a longer one.
 */

const anyWorkItem = 'work/*';
const acts = context => context.acts;

const pageNames = {
  now: 'Now',
  tasks: 'Tasks',
  proposed: 'Proposed',
  reports: 'Reports',
  'take-on': 'Take on',
  runs: 'Runs',
  insights: 'Insights',
  status: 'Status',
  'settings/notifications': 'Notifications',
  'settings/editors': 'Signed-in editors',
  'settings/agent-sessions': 'Agent sessions',
  projects: 'Projects',
  'projects/new': 'New project',
};

const needsYou = ['[data-group="needs"] a.list-row[href^="#work/"]', '.loop-unstick a.list-row[href^="#work/"]'];

const readsTasks = context => !context.hiddenTasks;
const pickTask = {
  page: 'tasks', target: ['.tasks-list-card'], when: readsTasks,
  text: context => `**Tasks** lists the tasks from ${context.tracker} that you can give to agents. Open one.`,
  none: 'There is no task list yet. An administrator connects one when they make a project.',
};
const assignTask = ({ tracker }) => `Assign the task in ${tracker} to the account of a Team.`;
const handOverText = {
  button: () => 'Open the task and choose **Hand to** with the name of a Team.',
  assign: assignTask,
  either: ({ tracker }) => `Open the task and choose **Hand to** with the name of a Team. Is that button not there? Then assign the task in ${tracker} to the account it names.`,
};
const handOver = {
  page: 'tasks', target: ['[data-form="task-handoff"]', '.tasks-ploeg', '#task-brief'], when: readsTasks,
  text: context => context.handOver === 'assign' ? `${assignTask(context)} You see here which account that is.` : handOverText[context.handOver](context),
  none: 'Open a task in the list first.',
  demo: 'The demo runs no agents, so it has no **Hand to** button.',
};
const findAccount = {
  page: 'projects', target: ['.projects'], when: context => context.hiddenTasks,
  text: 'Open your project. Under **Tasks** it names the List and the account to assign a task to.',
};
const readyForReview = {
  page: 'now', target: ['[data-group="review"]'],
  text: 'Finished work waits on **Now** under **Ready for your review**. Open it.',
  none: 'Is it not there? Then no pull request waits for you.',
};
const readResult = {
  page: anyWorkItem, target: ['#work-status', '#work-decision'],
  text: 'Here you see whether the checks pass and what it cost. Open the pull request to read the change.',
};
const decideReview = {
  page: anyWorkItem, target: ['[data-action="work-send-back"]', '#work-decision'],
  text: 'Do you agree? Merge the pull request as you always do. Is something missing? Choose **Send back** and say what.',
};

/** Every guide, by group, in the order the page shows them. */
export const guideGroups = [
  { id: 'daily', label: 'Every day', guides: [
    { id: 'give-task', title: 'give a task to agents', keywords: 'hand over assign ticket team start first taak geven toewijzen overdragen uitbesteden beginnen', when: acts,
      answer: context => `${handOverText[context.handOver](context)} The agents work on a branch and open a pull request for you.`,
      steps: [pickTask, handOver, findAccount] },
    { id: 'start-work', title: 'start work without a task', keywords: 'new idea describe brief start prompt nieuw idee werk zonder ticket opdracht starten', when: context => context.acts && context.starts,
      answer: 'Choose **Start work**, say what you want and pick the project. The agents start right away.',
      steps: [{ page: 'now', target: ['[data-action="start-work"]'], text: 'Choose **Start work**. Describe what you want and choose the project it belongs to.' }] },
    { id: 'follow', title: 'see what agents are doing', keywords: 'progress running follow watch status live busy volgen voortgang bezig zien',
      answer: 'You do not have to watch. If you want to, open the Work Item to see who works on it, for how long and what comes next.',
      steps: [
        { page: 'now', target: ['[aria-labelledby="now-running-title"]'], text: '**In flight** shows what the agents work on now, for how long and what it costs. Open one to follow it.', none: 'Is it not there? Then nothing is running or waiting.' },
        { page: anyWorkItem, target: ['#work-rounds', '[id^="lv-unified-flight"]'], text: 'A Work Item shows which agents worked on it, when, and what comes next.' },
      ] },
    { id: 'answer', title: 'answer an agent’s question', keywords: 'question reply unclear waiting needs you vraag antwoord beantwoorden reageren onduidelijk', when: acts,
      answer: 'Choose **Answer** and type what the agent needs to know. The work continues with your answer.',
      steps: [
        { page: 'now', target: ['[id^="now-answer-"]'], text: 'An agent that misses information stops and asks you. Its question is on **Now** with an **Answer** button.', none: 'Is it not there? Then no agent has a question for you.' },
        { page: anyWorkItem, target: ['[data-action="work-answer-open"]', '#work-decision'], text: 'Read the question and choose **Answer**. Before you send it, you see where the work continues and what that may cost.' },
      ] },
    { id: 'review', title: 'review a pull request', keywords: 'merge approve accept send back change request code check beoordelen goedkeuren samenvoegen terugsturen controleren', when: acts,
      answer: 'Read the change in the pull request. Do you agree? Merge it as you always do. Is something missing? Choose **Send back** and the agents continue on the same pull request.',
      steps: [readyForReview, readResult, decideReview] },
    { id: 'proposals', title: 'decide on work that agents suggest', keywords: 'proposed approve reject follow-up suggestion voorstel vervolg afwijzen', when: acts,
      answer: 'Agents suggest follow-up work and start none of it. **Approve** starts it and **Reject** closes it.',
      steps: [{ page: 'proposed', target: ['.proposal-actions'], text: '**Proposed** lists follow-up work that agents suggest. Nothing runs until you choose.', none: 'Is the list empty? Then there is nothing to decide.' }] },
    { id: 'update', title: 'tell a client what was done', keywords: 'update report weekly status progress colleague mail summary client customer klant klanten bijwerken verslag rapport weekoverzicht stand van zaken', when: acts,
      answer: 'Open the project and choose **Write an update**. Unfold gathers what was done and what waits, without prices or code. You read it and send it yourself.',
      steps: [{ page: 'projects', target: ['.projects'], text: 'Open the project of this client and choose **Write an update**. The button is there as soon as agents worked on it.' }] },
  ] },
  { id: 'trouble', label: 'When something is wrong', guides: [
    { id: 'stopped', title: 'get stopped work going again', keywords: 'stuck failed blocked retry try again budget needs you error vastgelopen gestopt mislukt opnieuw proberen fout', when: acts,
      answer: 'Open the Work Item. It says why the work stopped and what to do. After that you choose **Try again**.',
      steps: [
        { page: 'now', target: needsYou, text: 'Work that stopped is on **Now**, with the reason under its name. Open it.', none: 'Is it not there? Then no work needs you.' },
        { page: anyWorkItem, target: ['#work-decision'], text: '**Why this needs you** says what happened and what to do about it. Then choose **Try again** or **Answer**.' },
      ] },
    { id: 'not-started', title: 'find out why a task did not start', keywords: 'refused nothing happens label repository not picked up waiting queued start niet gestart gebeurt niets wachten geweigerd',
      answer: 'A task that agents cannot take is on **Now** under **Could not start**, with the reason. Correct the task, take it off the Team and assign it again.',
      steps: [
        { page: 'now', target: ['.now-refused'], text: 'A task that agents could not take is on **Now** under **Could not start**, with the reason. Correct the task, take it off the Team and assign it again.', none: 'Is it not there? Then no task was refused.' },
        { page: 'status', target: ['#status-tickets', '.status-answer'], text: '**Status** tells you if agents pick up new work at all.' },
      ] },
    { id: 'stop', title: 'stop work', keywords: 'cancel halt abort end running stoppen annuleren afbreken intrekken', when: acts,
      answer: 'Open the Work Item and choose **Cancel Work Item**. The agents stop and the pull request stays as it is.',
      steps: [{ page: 'take-on', target: ['[data-action="take-on-stop"]'], text: '**Take on** lists everything that is running or waiting. **Stop** ends it. You are asked to confirm first.', none: 'Is there no **Stop** button? Then nothing is running or waiting.' }] },
    { id: 'report', title: 'report a problem with Unfold', keywords: 'bug broken feedback issue flag wrong missing expect idea screenshot marker draw share android phone probleem melden kapot werkt niet idee schermfoto delen telefoon',
      answer: 'Choose the flag at the top of the page where something is wrong or missing. Draw round it on the screenshot and say what you expect. On Android, share a screenshot of any other app to Unfold.',
      steps: [{ page: 'now', target: ['[data-report-flag]'], text: 'Choose the flag on the page where something goes wrong or is missing. Draw round it on the screenshot and say what you expect.' }] },
    { id: 'reports', title: 'see what people reported', keywords: 'reports feedback bug idea screenshot answer reporter gemeld antwoord collega', when: context => context.readsReports,
      answer: '**Reports** shows what people marked on their screen and what they expect there. Answer them, or start work on it: the agents get the screenshot.',
      steps: [{ page: 'reports', target: ['.desk-list', '#page-title'], text: '**Reports** lists what people reported, with who waits longest on top. Open one to see the screenshot, answer it or start work on it.', none: 'Is the list empty? Then nobody reported anything.' }] },
  ] },
  { id: 'control', label: 'Stay in control', guides: [
    { id: 'live-code', title: 'keep unread changes out of the live code', keywords: 'safe safety risk production main merge without me trust damage veilig risico productie live zetten zonder mij vertrouwen',
      answer: 'You do not have to do anything for that. Agents work on their own branch and never merge, so a change goes nowhere until one of you merges it.',
      steps: [readyForReview] },
    { id: 'costs', title: 'see what it costs', keywords: 'spend money budget price usage limit cap kosten geld uitgaven prijs limiet budget duur',
      answer: '**Insights** adds up what the agents spent. Every task has a budget, and the agents stop when it is used up.',
      steps: [
        { page: 'insights', target: ['[aria-labelledby="insights-runs-title"]', '#insights-runs-title'], text: '**Insights** adds up what the agents spent. Choose 24 hours, 7 days or 30 days at the top.' },
        { page: 'runs', target: ['.runs-list'], text: '**Runs** shows what each agent cost, one line for every time it worked.', none: 'Is the list empty? Then no agent has worked yet.', demo: 'The demo calls no models, so there is nothing to pay.' },
      ] },
    { id: 'notify', title: 'get a message when work needs me', keywords: 'notification alert push slack teams phone melding bericht seintje telefoon waarschuwing',
      answer: 'Choose where you want the message and for what. After that you only open Unfold when it has something for you.',
      steps: [{ page: 'settings/notifications', target: ['[data-form="notify-preferences"]'], text: 'Choose where you want the message and for what. **Save**, then choose **Send a test notice** to try it.', none: 'Is there nothing to choose? The page tells you why.' }] },
  ] },
  { id: 'setup', label: 'Connect your tools', guides: [
    { id: 'connect', title: 'connect our code and tasks', keywords: 'get started setup install make project tracker repository list administrator github gitlab clickup koppelen instellen project aanmaken', when: acts,
      answer: 'A project holds your code, your tasks and the Team that does the work. Unfold asks for them one at a time and connects them.',
      steps: [{ page: 'projects/new', target: ['.setup-steps', '#page-title'], text: 'Unfold asks for your code, your tasks and a name, one at a time. After that, the page of the project says what the next step is.' }] },
    { id: 'editor', title: 'use Unfold from my editor', keywords: 'vs code claude code terminal connect ide editor koppelen', when: acts,
      answer: 'Connect VS Code or Claude Code once. After that you work with Unfold from your editor or terminal.',
      steps: [
        { page: 'settings/editors', target: ['[aria-labelledby="vscode-connect-title"]', '#vscode-connect-title'], text: 'Do you use VS Code? Connect it under **Signed-in editors**. You then work with Unfold in its Agents window.', none: 'Is it not there? An administrator has to turn VS Code access on first.' },
        { page: 'settings/agent-sessions', target: ['#linked-setup'], text: 'Do you use Claude Code? Follow the steps under **Agent sessions**. Its sessions then show up in Unfold.', none: 'Your sessions are on this page.' },
      ] },
  ] },
];

/**
 * How the tasks of these task lists reach the agents, for `GuideContext.handOver`.
 * @param {{ handoff?: boolean }[]} sources
 */
export function handOverFor(sources) {
  const withButton = sources.filter(source => source.handoff).length;
  if (withButton === sources.length) return 'button';
  return withButton ? 'either' : 'assign';
}

const resolve = (value, context) => typeof value === 'function' ? value(context) : value;

const applies = context => part => !part.when || part.when(context);

/** The groups and guides this person can use, each with the steps that are theirs, without empty groups. */
export function guidesFor(context) {
  return guideGroups.map(group => ({ ...group, guides: group.guides.filter(applies(context)).map(guide => ({ ...guide, steps: guide.steps.filter(applies(context)) })) })).filter(group => group.guides.length);
}

/** The guide with this id when this person can use it, otherwise null. */
export function findGuide(id, context) {
  for (const group of guidesFor(context)) for (const guide of group.guides) if (guide.id === id) return guide;
  return null;
}

/** The whole question a guide answers. */
export const guideQuestion = guide => `How do I ${guide.title}?`;

/** A guide's title as a heading or list entry. */
export const guideTitle = guide => `${guide.title.charAt(0).toUpperCase()}${guide.title.slice(1)}`;

/** The name of the page a step is on, as the navigation shows it. */
export const pageName = page => pageNames[page] ?? 'Unfold';

/** Whether `path`, a hash without `#` and query, is the page a step names. */
export const onPage = (page, path) => page === anyWorkItem ? /^work\/[1-9][0-9]{0,19}$/.test(path) : page === path;

/** Whether a step names one page that can be opened by its address. */
export const opensDirectly = page => page !== anyWorkItem;

/** The words of a step for this person. */
export const stepText = (step, context) => resolve(step.text, context);

/** The answer of a guide for this person. */
export const answerText = (guide, context) => resolve(guide.answer, context);

/** Text with `**bold**` parts as HTML; everything else is escaped. */
export const richText = text => escape(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

/**
 * What the panel adds under a step's words, as HTML: that the step is on another page, that nothing on this page
 * matches, or what the demo leaves out. Empty when there is nothing to add.
 * @param {GuideStep} step
 * @param {{ demo?: boolean }} context
 * @param {{ here: boolean, found: boolean | null }} seen `found` is null while the page is still loading.
 * @returns {string}
 */
export function stepNote(step, context, { here, found }) {
  if (!here) return opensDirectly(step.page) ? `This is on <a href="#${escape(step.page)}">${escape(pageName(step.page))}</a>.` : 'You see this when you open a Work Item.';
  if (context.demo && step.demo) return richText(step.demo);
  return found === false ? richText(step.none ?? '') : '';
}

const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * The first of `places` that covers the least of `target`.
 * @param {{ name: string, left: number, top: number, right: number, bottom: number }[]} places
 * @param {{ left: number, top: number, right: number, bottom: number } | null} target
 * @returns {string}
 */
export function clearestPlace(places, target) {
  if (!target) return places[0].name;
  return places.reduce((best, place) => overlap(place, target) < overlap(best, target) ? place : best).name;
}

/** The contents of the panel that walks along, filled in by the view for every step. */
export function guidePanelMarkup() {
  return `<header class="guide-head"><div><p class="overline" id="guide-count"></p><h2 class="guide-title" id="guide-title"></h2></div>${button({ icon: 'x', variant: 'ghost', size: 'sm', action: 'guide-close', id: 'guide-close', ariaLabel: 'Close this guide', title: 'Close this guide' })}</header><div class="guide-body" aria-live="polite"><p id="guide-text"></p><p class="guide-note" id="guide-note" hidden></p></div><footer class="guide-foot">${button({ label: 'Back', variant: 'ghost', size: 'sm', action: 'guide-back', id: 'guide-back' })}${button({ label: 'Next', variant: 'primary', size: 'sm', action: 'guide-next', id: 'guide-next' })}</footer>`;
}
