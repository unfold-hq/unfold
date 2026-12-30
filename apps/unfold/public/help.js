import { escape, safeUrl } from './core/dom.js';
import { icon } from './core/icons.js';
import { button, skeleton } from './core/ui.js';
import { money, plural } from './core/format.js';
import { answerText, findGuide, guideTitle, guidesFor, richText } from './core/guides.js';
import { nothingYet } from './core/first-steps.js';
import { listReason, waitingGroup } from './core/reasons.js';
import { sortOut } from './core/snoozes.js';
import { trackerOr } from './core/tracker-registry.js';
import { taskStandings } from './core/handoff.js';
import { refusalSentence, refusedTasks } from './screens/now/refused.js';
import { firstTaskWhy, firstTasks, startQueue } from './core/start-queue.js';
import { anAdministrator } from './core/administrators.js';

const shownRows = 3;
const shownSuggestions = 3;
const shownResults = 6;

/**
 * What is going on for the signed-in person, as Help needs it. A Work Item is in one list only. `known` is false until
 * Unfold read the Now page's data once; `item` is the Work Item on screen, with the list it is in.
 * @typedef {object} HelpFacts
 * @property {boolean} known
 * @property {boolean} demo
 * @property {object[]} questions
 * @property {object[]} stopped
 * @property {object[]} reviews
 * @property {object[]} proposed
 * @property {{ waiting: number, next: object[] } | null} reports The reports that wait for this person's answer.
 * @property {object[]} refused
 * @property {object[]} working
 * @property {object[]} queued
 * @property {'down' | 'degraded' | null} signal Whether new work can start, as Status says it.
 * @property {{ id: string, title: string, situation: string, entry: object } | null} item
 * @property {{ usd: number | null, runs: number } | null} week What the agents spent in the last seven days.
 * @property {{ judged: number, unread: number, tasks: { id: string, title: string, detail: string, href: string, assign: { label: string, href: string } | null }[] } | null} first The person's own tasks that suit a first hand-over, out of the `judged` ones agents can take; of `unread` more only the title is known.
 * @property {{ on: boolean } | null} messages Whether Unfold sends this person any message.
 * @property {{ list: string, member: string }[]} accounts Which account to assign a task to, per List.
 * @property {import('./core/first-steps.js').FirstStep | null} firstStep What is still to do before agents can work.
 */

const situations = { questions: 'question', stopped: 'stopped', reviews: 'review', proposed: 'proposed', working: 'working', queued: 'queued' };
const listNames = Object.keys(situations);
const byState = { awaiting_review: 'review', needs_human: 'stopped', stale: 'stopped', proposed: 'proposed', leased: 'working', queued: 'queued' };
const workItemPath = /^work\/([1-9][0-9]{0,19})$/;

const asked = entry => entry.state === 'needs_human' && Boolean(entry.question?.text);

function itemOnScreen(path, lists, detail) {
  const id = workItemPath.exec(path)?.[1];
  if (!id) return null;
  const at = entry => String(entry.id) === id;
  const list = listNames.find(name => lists[name].some(at));
  const entry = list ? lists[list].find(at) : String(detail?.id) === id ? detail : null;
  return { id, title: entry?.title || `Work Item ${id}`, situation: situations[list] ?? byState[entry?.state] ?? 'closed', entry: entry ?? {} };
}

function suited(startTasks, now) {
  const read = [...startTasks?.lists ?? []].filter(([, list]) => !list.error);
  if (!read.length) return null;
  const queue = startQueue(read.map(([sourceId, { tasks }]) => ({ sourceId, tasks })), taskStandings(now), [], { sources: startTasks.sources, connections: startTasks.connections, refused: refusedTasks(now) });
  const { judged, tasks, unread } = firstTasks(queue);
  const inTracker = ({ sourceId, task }) => {
    const source = startTasks.sources.find(({ id }) => id === sourceId);
    const href = source.held && safeUrl(task.url);
    return href ? { label: `Assign in ${trackerOr(source.provider, 'the tracker')}`, href } : null;
  };
  return { judged, unread, tasks: tasks.map(entry => ({ id: `${entry.sourceId}-${entry.task.id}`, title: entry.task.title || String(entry.task.id), detail: firstTaskWhy(entry), href: `#tasks?${new URLSearchParams({ source: entry.sourceId, task: String(entry.task.id) })}`, assign: inTracker(entry) })) };
}

/**
 * Sorts what Unfold already read into {@link HelpFacts}. What the person snoozed or dismissed stays out, as on Now.
 * @param {object} input
 * @param {object | null} input.now The last `GET /api/ploeg/now` response.
 * @param {object[] | undefined} [input.snoozes]
 * @param {string} [input.path] The page on screen: a hash without `#` and query.
 * @param {object | null} [input.detail] The Work Item the page shows, for one that is on no list.
 * @param {'down' | 'degraded' | null} [input.signal]
 * @param {object | null} [input.summary] A `GET /api/ploeg/summary?window=7d` response.
 * @param {{ sources: object[], lists: Map<string, { tasks: object[], error?: string }>, connections: object | null } | null} [input.startTasks] The open tasks of the connections agents take tasks from.
 * @param {object | null} [input.notifications] A `GET /api/me/notifications` response.
 * @param {{ list: string, member: string }[]} [input.accounts]
 * @param {import('./core/first-steps.js').FirstStep | null} [input.firstStep]
 * @param {{ waiting: number, next: object[] } | null} [input.reports] The `desk` of a `GET /api/reports/updates` response.
 * @returns {HelpFacts}
 */
export function helpFacts({ now, snoozes, path = '', detail = null, signal = null, summary = null, notifications = null, startTasks = null, accounts = [], firstStep = null, reports = null }) {
  const data = sortOut(now, snoozes).data;
  const rows = name => Array.isArray(data?.[name]) ? data[name] : [];
  const waiting = rows('waiting');
  const runs = new Map(rows('running').map(run => [String(run.workItemId), run]));
  const lists = {
    questions: waiting.filter(asked),
    stopped: waiting.filter(entry => waitingGroup(entry) === 'needs' && !asked(entry)),
    reviews: waiting.filter(entry => waitingGroup(entry) === 'review'),
    proposed: waiting.filter(entry => waitingGroup(entry) === 'proposed'),
    working: rows('active').filter(entry => entry.state === 'leased').map(entry => ({ ...entry, run: runs.get(String(entry.id)) ?? null })),
    queued: rows('active').filter(entry => entry.state === 'queued'),
  };
  const spent = summary?.totals?.spend?.settledUsd;
  return {
    known: Boolean(data), demo: Boolean(data?.demo), ...lists, refused: rows('refused'), signal, reports,
    item: itemOnScreen(path, lists, detail),
    week: summary && !summary.demo ? { usd: typeof spent === 'number' ? spent : null, runs: (summary.totals?.runs?.finished ?? 0) + (summary.totals?.runs?.failed ?? 0) } : null,
    first: suited(startTasks, now),
    messages: notifications ? { on: (notifications.preferences?.channels ?? []).length > 0 } : null,
    accounts, firstStep: nothingYet(now) ? firstStep : null,
  };
}

const perSituation = {
  question: ['answer', 'stop', 'costs'],
  stopped: ['stopped', 'stop', 'costs'],
  review: ['review', 'live-code', 'costs'],
  proposed: ['proposals', 'costs', 'follow'],
  working: ['follow', 'stop', 'notify'],
  queued: ['not-started', 'stop', 'notify'],
  closed: ['review', 'costs', 'give-task'],
};

const perPage = {
  tasks: ['give-task', 'not-started', 'start-work'],
  projects: ['update', 'start-work', 'connect'],
  proposed: ['proposals', 'costs', 'live-code'],
  'take-on': ['stop', 'proposals', 'follow'],
  runs: ['costs', 'follow', 'stop'],
  activity: ['follow', 'notify', 'costs'],
  insights: ['costs', 'follow', 'notify'],
  status: ['not-started', 'stopped', 'report'],
  sessions: ['editor', 'follow', 'costs'],
  session: ['editor', 'follow', 'costs'],
  settings: ['notify', 'editor', 'connect'],
  reports: ['reports', 'report', 'start-work'],
  work: ['stopped', 'review', 'follow'],
};

const beforeAnyWork = ['connect', 'live-code', 'costs'];
const beforeFirstTask = ['give-task', 'start-work', 'live-code'];
const connecting = /^settings\/connect/;
const ownTools = ['settings', 'sessions', 'session'];

const urgent = facts => [
  facts.questions.length && 'answer',
  facts.reviews.length && 'review',
  facts.stopped.length && 'stopped',
  facts.refused.length && 'not-started',
  facts.proposed.length && 'proposals',
  facts.reports?.waiting && 'reports',
].filter(Boolean);

function likely(path, facts) {
  const page = path.split('/')[0];
  if (facts.item) return { about: 'About this Work Item', ids: perSituation[facts.item.situation] };
  if (facts.firstStep && !ownTools.includes(page)) return { about: 'For you now', ids: facts.firstStep.stage === 'task' ? beforeFirstTask : beforeAnyWork };
  if (connecting.test(path)) return { about: 'On this page', ids: beforeAnyWork };
  if (Object.hasOwn(perPage, page)) return { about: 'On this page', ids: perPage[page] };
  const moving = facts.working.length || facts.queued.length;
  return { about: 'For you now', ids: [...urgent(facts), ...(moving ? ['follow', facts.messages?.on ? 'costs' : 'notify'] : []), 'start-work', 'give-task', 'follow'] };
}

/**
 * The questions a person most likely has on this page, most likely first: about the Work Item on screen, about the first
 * step while nothing can start yet, about the page, or on any other page about what waits for them. `asked` is a question
 * the person already chose; it goes first.
 * @param {string} path
 * @param {HelpFacts} facts
 * @param {import('./core/guides.js').GuideContext} context
 */
export function suggestGuides(path, facts, context, asked = null) {
  return [...new Set([asked, ...likely(path, facts).ids, 'follow', 'costs', 'report'])].map(id => findGuide(id, context)).filter(Boolean).slice(0, shownSuggestions);
}

const smallWords = new Set('how do i can we the a an to my our of in on for with is are it and me what where when why does hoe kan ik je we de het een om te mijn ons onze van op voor met is zijn en er wat waar wanneer waarom doe moet iets'.split(' '));
const plain = text => String(text).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '');
const wordsOf = text => plain(text).split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
const fit = (typed, words) => words.includes(typed) ? 2 : words.some(word => word.startsWith(typed) || (word.length >= 4 && typed.startsWith(word))) ? 1 : 0;

/**
 * The guides that fit what the person typed, best first, in English or Dutch. Every word that says something must fit;
 * when no guide fits all of them, those that fit most of them do.
 * @param {string} typed
 * @param {import('./core/guides.js').GuideContext} context
 */
export function searchGuides(typed, context) {
  const all = wordsOf(typed);
  const telling = all.filter(word => !smallWords.has(word) && (word.length > 1 || all.length === 1));
  const wanted = telling.length ? telling : all;
  if (!wanted.length) return [];
  const scored = guidesFor(context).flatMap(group => group.guides).map(guide => {
    const title = wordsOf(guide.title);
    const other = wordsOf(guide.keywords);
    const fits = wanted.map(word => { const inTitle = fit(word, title); return inTitle ? inTitle + 2 : fit(word, other); });
    return { guide, matched: fits.filter(Boolean).length, score: fits.reduce((sum, fit) => sum + fit, 0) };
  }).filter(entry => entry.matched);
  const best = Math.max(0, ...scored.map(entry => entry.matched));
  return scored.filter(entry => entry.matched === best && best * 2 >= wanted.length).sort((a, b) => b.score - a.score).slice(0, shownResults).map(entry => entry.guide);
}

/**
 * What a guide's answer adds from the person's own work: a sentence, the rows it is about and what can be done now.
 * `press` in an action names a control on the page that Help presses for the person.
 * @typedef {{ label: string, href?: string, external?: boolean, action?: string, press?: string, icon?: string, primary?: boolean }} HelpAction
 * @typedef {{ id: string, title: string, detail: string, actions: HelpAction[] }} HelpRow
 * @typedef {{ note?: string, rows?: HelpRow[], more?: { label: string, href: string } | null, actions?: HelpAction[], count?: number }} HelpAnswer
 */

const smaller = (text, max) => text.length > max ? `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : text;
const pageOf = entry => `#work/${encodeURIComponent(entry.id)}`;
const titleOf = entry => entry.title || `Work Item ${entry.id}`;

function listed(entries, facts, { row, none, all = '#now', about = '', onItem = null }) {
  if (onItem && facts.item?.situation === about) return onItem(facts.item.entry);
  if (!facts.known) return {};
  if (!entries.length) return { note: none };
  const more = entries.length - shownRows;
  return { count: entries.length, rows: entries.slice(0, shownRows).map(entry => ({ id: String(entry.id ?? entry.externalId), title: titleOf(entry), ...row(entry) })), more: more > 0 ? { label: `${more} more`, href: all } : null };
}

const boldList = names => new Intl.ListFormat('en').format(names.map(name => `**${name}**`));

/** Which account to assign a task to, in one sentence per account. */
function whoToAssign(accounts) {
  const members = [...new Set(accounts.map(({ member }) => member))];
  return members.map(member => `In ${boldList([...new Set(accounts.filter(entry => entry.member === member).map(({ list }) => list))])} that account is **${member}**.`).join(' ');
}

const answers = {
  'give-task': ({ first, accounts }) => {
    const account = whoToAssign(accounts);
    const readsTasks = first || !accounts.length;
    if (first?.tasks.length) return { note: `${account} Good ones to start with:`.trim(), rows: first.tasks.map((task, index) => ({ id: task.id, title: task.title, detail: task.detail, actions: [task.assign ? { ...task.assign, external: true, primary: index === 0 } : { label: 'Open', href: task.href, primary: index === 0 }] })) };
    const unclear = !first?.judged ? '' : first.unread ? `None of the first ${first.judged} tasks says when it is done.` : first.judged === 1 ? 'The task agents can take does not say when it is done.' : `None of the ${first.judged} tasks agents can take says when it is done.`;
    return { note: `${account}${unclear && ` ${unclear} Add that to a small one first: agents get nothing but the text of the task.`}`.trim(), actions: readsTasks ? [{ label: 'Open Tasks', href: '#tasks', primary: true }] : [] };
  },
  'start-work': () => ({ actions: [{ label: 'Start work', icon: 'plus', action: 'start-work', primary: true }] }),
  follow: facts => listed([...facts.working, ...facts.queued], facts, {
    about: 'working',
    none: 'No agent is working now and no task is waiting.',
    all: facts.working.length ? '#work?lane=leased' : '#work?lane=queued',
    row: entry => ({ detail: entry.state === 'queued' ? 'It waits for an agent.' : entry.run?.role ? `The ${entry.run.role} is working on it.` : 'An agent is working on it.', actions: [{ label: 'Open', href: pageOf(entry) }] }),
    onItem: entry => ({ note: entry.run?.role ? `The ${entry.run.role} is working on this now.` : 'An agent is working on this now.', actions: [{ label: 'Show the steps', press: '#work-rounds' }] }),
  }),
  answer: facts => listed(facts.questions, facts, {
    about: 'question',
    none: 'No agent has a question for you now.',
    row: entry => ({ detail: entry.question.text, actions: [{ label: 'Answer', icon: 'send', href: `${pageOf(entry)}?answer=open`, primary: true }] }),
    onItem: entry => ({ note: `The agent asks: “${smaller(entry.question.text, 400)}”`, actions: [{ label: 'Answer', icon: 'send', press: '[data-action="work-answer-open"]', primary: true }] }),
  }),
  review: facts => {
    const pull = entry => ({ label: 'Open the pull request', icon: 'pull-request', href: safeUrl(entry.pullRequestUrl) ?? '', external: true });
    return listed(facts.reviews, facts, {
      about: 'review',
      none: 'No pull request waits for you now.',
      row: entry => ({ detail: entry.ci?.state === 'success' ? 'Its checks pass.' : entry.ci?.state === 'pending' ? 'Its checks are still running.' : 'Ready for your review.', actions: [{ ...pull(entry), label: 'Read the change', primary: true }, { label: 'Open', href: pageOf(entry) }] }),
      onItem: entry => ({ actions: [{ ...pull(entry), primary: true }, { label: 'Send back', press: '[data-action="work-send-back"]' }] }),
    });
  },
  proposals: facts => listed(facts.proposed, facts, {
    about: 'proposed',
    none: 'No agent suggests anything now.',
    all: '#proposed',
    row: entry => ({ detail: entry.sourceTitle ? `Follows from “${entry.sourceTitle}”.` : '', actions: [{ label: 'Decide', href: `#proposed?id=${encodeURIComponent(entry.id)}` }] }),
    onItem: entry => ({ actions: [{ label: 'Approve or reject', href: `#proposed?id=${encodeURIComponent(entry.id)}`, primary: true }] }),
  }),
  stopped: facts => {
    const reason = entry => listReason(entry, { demo: facts.demo });
    return listed(facts.stopped, facts, {
      about: 'stopped',
      none: 'No work is stopped now.',
      row: entry => ({ detail: reason(entry)?.sentence ?? '', actions: [{ label: 'See what to do', href: pageOf(entry) }] }),
      onItem: entry => ({ note: [reason(entry)?.sentence, reason(entry)?.fix].filter(Boolean).join(' '), actions: [{ label: 'Try again', icon: 'refresh', press: '[data-action="work-retry"]' }, { label: 'Show the reason', press: '#work-decision' }] }),
    });
  },
  'not-started': facts => {
    if (facts.signal === 'down') return { note: 'New work cannot start right now. **Status** says why.', actions: [{ label: 'Open Status', href: '#status', primary: true }] };
    if (facts.item?.situation === 'queued') return { note: facts.working.length ? 'This task waits for its turn. An agent picks it up when one is free.' : 'This task waits for an agent to pick it up.', actions: [{ label: 'Open Status', href: '#status' }] };
    return listed(facts.refused, facts, {
      none: facts.queued.length ? `No task was refused. ${plural(facts.queued.length, 'task waits', 'tasks wait')} for an agent.` : 'No task was refused and none is waiting.',
      row: entry => ({ detail: refusalSentence(entry), actions: safeUrl(entry.url) ? [{ label: 'Open the task', href: safeUrl(entry.url), external: true }] : [] }),
    });
  },
  stop: facts => {
    const moving = [...facts.working, ...facts.queued];
    const cancel = { label: 'Cancel Work Item', press: '[data-action="work-cancel"]' };
    if (facts.item && facts.item.situation !== 'closed') return { note: 'You are asked to confirm first.', actions: [cancel] };
    return listed(moving, facts, { none: 'Nothing is running or waiting now.', all: '#take-on', row: entry => ({ detail: entry.state === 'leased' ? 'Agents are working on it.' : 'It waits for an agent.', actions: [{ label: 'Open', href: pageOf(entry) }] }) });
  },
  update: () => ({ actions: [{ label: 'Write an update', icon: 'file', press: '[data-action="project-update"]', primary: true }, { label: 'Open Projects', href: '#projects' }] }),
  report: () => ({ actions: [{ label: 'Report a problem', icon: 'flag', action: 'report-open', primary: true }] }),
  reports: facts => {
    const { waiting = 0, next = [] } = facts.reports ?? {};
    const all = { label: waiting > next.length ? `${waiting - next.length} more` : 'All reports', href: '#reports' };
    return waiting
      ? { count: waiting, rows: next.map(report => ({ id: report.id, title: report.title, detail: report.mine ? 'You reported this.' : `${report.reporter} waits for an answer.`, actions: [{ label: 'Open', href: `#reports/${encodeURIComponent(report.id)}` }] })), more: all }
      : { note: 'Nobody waits for an answer now.', actions: [{ label: 'Open Reports', href: '#reports' }] };
  },
  'live-code': () => ({}),
  costs: facts => {
    const spent = facts.item?.entry.spentUsd;
    const mine = !facts.demo && typeof spent === 'number' ? `This Work Item cost ${money(spent)} so far. ` : '';
    const week = facts.demo ? 'The demo calls no models, so it costs nothing.' : facts.week ? `${facts.week.usd === null ? 'The cost of the last 7 days is not reported' : `The last 7 days cost ${money(facts.week.usd)}`} for ${plural(facts.week.runs, 'Run')}.` : '';
    return { note: `${mine}${week}`, actions: [{ label: 'Open Insights', href: '#insights' }] };
  },
  notify: facts => facts.messages?.on
    ? { note: 'You already get messages.', actions: [{ label: 'Change them', href: '#settings/notifications' }] }
    : { note: facts.messages ? 'You get no messages now.' : '', actions: [{ label: 'Choose your messages', icon: 'bell', href: '#settings/notifications', primary: true }] },
  connect: ({ firstStep }) => {
    const make = { label: 'Make a project', icon: 'plus', href: '#projects/new', primary: true };
    if (firstStep?.stage === 'project') return { note: `Next for ${firstStep.name}:`, rows: [{ id: firstStep.id, title: firstStep.title, detail: firstStep.text, actions: [{ label: 'Open the project', href: `#projects/${encodeURIComponent(firstStep.id)}`, primary: true }] }] };
    if (firstStep?.stage !== 'connect') return { actions: [make] };
    if (firstStep.offered) return { note: 'Your code is connected, and no project uses it yet.', actions: [make] };
    if (!firstStep.manage) return { note: `Nothing is connected yet. ${anAdministrator()} does that once. This message tells them where.`, actions: [{ label: 'Copy the message', icon: 'copy', action: 'help-copy-request', primary: true }] };
    return { note: 'Nothing is connected yet. Start with your code.', actions: [make] };
  },
  editor: () => ({ actions: [{ label: 'VS Code', href: '#settings/editors' }, { label: 'Claude Code', href: '#settings/claude-code' }] }),
};

/** The ids of the guides whose answer adds something from the person's own work or a way to do it now. */
export const answeredGuides = Object.keys(answers);

/**
 * What a guide's answer adds for this person now. Actions that press something on the page stay only when `on` finds it.
 * @param {string} id
 * @param {HelpFacts} facts
 * @param {(selector: string) => boolean} [on]
 * @returns {HelpAnswer}
 */
export function helpAnswer(id, facts, on = () => false) {
  const answer = answers[id]?.(facts) ?? {};
  return { ...answer, actions: (answer.actions ?? []).filter(action => action.press ? on(action.press) : action.href !== '') };
}

function actionMarkup(guide, action, id, title = '') {
  const { label, href, external, press, primary } = action;
  const pressed = press ? { action: 'help-press', data: { press, guide: guide.id } } : { action: action.action, data: { guide: guide.id } };
  return button({
    id, label, icon: action.icon, size: 'sm', variant: primary ? 'primary' : 'secondary', href, external,
    ...pressed,
    ariaLabel: title ? `${label}: ${title}` : undefined,
  });
}

function rowMarkup(guide, row, spot) {
  const actions = row.actions.map((action, index) => actionMarkup(guide, action, `help-${spot}-${guide.id}-${row.id}-${index}`, row.title)).join('');
  return `<li class="help-row"><div class="help-row-text" data-private><p class="help-row-title">${escape(row.title)}</p>${row.detail ? `<p class="help-row-detail">${escape(smaller(row.detail, 240))}</p>` : ''}</div>${actions ? `<div class="help-row-actions">${actions}</div>` : ''}</li>`;
}

/**
 * One question that unfolds into its answer, what it means for the person's own work and what to press.
 * @param {import('./core/guides.js').Guide} guide
 * @param {{ context: import('./core/guides.js').GuideContext, facts: HelpFacts, on?: (selector: string) => boolean, open?: boolean, spot: string }} view `spot` names the place, so the same guide can be on screen twice.
 */
export function guideEntry(guide, { context, facts, on, open = false, spot }) {
  const { note = '', rows = [], more = null, actions, count = 0 } = helpAnswer(guide.id, facts, on);
  const list = rows.length ? `<ul class="help-rows" aria-label="${escape(guideTitle(guide))}: yours now">${rows.map(row => rowMarkup(guide, row, spot)).join('')}</ul>` : '';
  const rest = more ? button({ label: more.label, variant: 'ghost', size: 'sm', href: more.href, data: { guide: guide.id }, id: `help-${spot}-${guide.id}-more` }) : '';
  const show = button({ label: 'Show me where', icon: 'arrow', variant: 'ghost', size: 'sm', action: 'guide-start', data: { id: guide.id, guide: guide.id }, ariaLabel: `Show me where to ${guide.title}`, id: `help-${spot}-${guide.id}-show` });
  const badge = count ? `<span class="help-count num" aria-label="${escape(`${count} now`)}">${count}</span>` : '';
  return `<details class="disclosure help-entry" id="${spot}-${escape(guide.id)}" data-guide="${escape(guide.id)}" name="${spot}"${open ? ' open' : ''}><summary id="${spot}-${escape(guide.id)}-summary"><span class="disclosure-summary">${escape(guideTitle(guide))}</span>${badge}${icon('chevron-down')}</summary><div class="disclosure-body"><p class="help-answer">${richText(answerText(guide, context))}</p>${note ? `<p class="help-note" data-private>${richText(note)}</p>` : ''}${list}<div class="help-actions">${actions.map((action, index) => actionMarkup(guide, action, `help-${spot}-${guide.id}-${index}`)).join('')}${rest}${show}</div></div></details>`;
}

const searchField = (id, value) => `<div class="help-search">${icon('search')}<input id="${id}" class="input" type="search" data-help-search value="${escape(value)}" placeholder="What do you want to do?" aria-label="What do you want to do?" autocomplete="off" spellcheck="false" enterkeyhint="search"></div>`;

/** What Help says when nothing fits: the closest thing to do is to tell the people who can add it. */
function missedMarkup(typed) {
  return `<div class="help-missed"><p>There is no answer for “${escape(smaller(typed.trim(), 80))}” yet.</p>${button({ label: 'Ask for it', icon: 'flag', size: 'sm', action: 'help-ask', data: { typed: smaller(typed.trim(), 200) }, id: 'help-ask' })}</div>`;
}

/** The frame of the Help panel. Its answers are drawn into `#help-body` with {@link helpBody}, so the search field keeps what is typed; until then it shows that they are on their way. */
export function helpPanelMarkup() {
  return `<header class="help-head"><h2 class="help-title" id="help-title">Help</h2>${button({ icon: 'x', variant: 'ghost', size: 'sm', action: 'help-close', id: 'help-close', ariaLabel: 'Close Help', title: 'Close Help' })}</header>${searchField('help-search', '')}<div id="help-body" class="help-body" aria-live="polite">${skeleton({ rows: 3 })}</div><footer class="help-foot">${button({ label: 'All questions', icon: 'list', variant: 'ghost', size: 'sm', href: '#guides', id: 'help-all' })}${button({ label: 'Practice', icon: 'play', variant: 'ghost', size: 'sm', href: '#practice', id: 'help-practice' })}${button({ label: 'Report', icon: 'flag', variant: 'ghost', size: 'sm', action: 'report-open', id: 'help-report', ariaLabel: 'Report a problem' })}</footer>`;
}

/**
 * The answers in the Help panel: for what was typed, or for the page on screen with the most likely question unfolded.
 * @param {{ typed: string, path: string, asked?: string | null, open: string | null, context: object, facts: HelpFacts, on: (selector: string) => boolean }} view `asked` is the guide to put first, `open` is the guide the person unfolded, '' when they folded all of them, null when they did neither.
 * @returns {{ html: string, guides: string[] }}
 */
export function helpBody({ typed, path, asked = null, open, context, facts, on }) {
  const searching = Boolean(typed.trim());
  const guides = searching ? searchGuides(typed, context) : suggestGuides(path, facts, context, asked);
  if (searching && !guides.length) return { html: missedMarkup(typed), guides: [] };
  const chosen = open === null ? guides[0]?.id : open;
  const entries = guides.map(guide => guideEntry(guide, { context, facts, on, open: guide.id === chosen, spot: 'help' })).join('');
  return { html: `<p class="overline">${searching ? 'Answers' : likely(path, facts).about}</p><div class="help-list">${entries}</div>`, guides: guides.map(guide => guide.id) };
}

/** The search field of the Help page. Its answers are drawn into `#guides-body` with {@link guidesMarkup}. */
export function guidesPageMarkup(typed, body) {
  return `<div class="guides"><div class="guides-top">${searchField('guides-search', typed)}${button({ label: 'Practice', icon: 'play', href: '#practice' })}</div><div id="guides-body" class="guides-body">${body}</div></div>`;
}

/**
 * Every question the person can have, by group, with `open` unfolded, or only those that fit what was typed.
 * @param {{ typed?: string, open?: string, context: object, facts: HelpFacts }} view
 */
export function guidesMarkup({ typed = '', open = '', context, facts }) {
  const entry = guide => guideEntry(guide, { context, facts, open: guide.id === open, spot: 'how' });
  if (typed.trim()) {
    const found = searchGuides(typed, context);
    return found.length ? `<div class="help-list">${found.map(entry).join('')}</div>` : missedMarkup(typed);
  }
  return guidesFor(context).map(group => `<section class="guide-group" aria-labelledby="guide-group-${group.id}"><h2 class="section-title" id="guide-group-${group.id}">${escape(group.label)}</h2><div class="help-list">${group.guides.map(entry).join('')}</div></section>`).join('');
}
