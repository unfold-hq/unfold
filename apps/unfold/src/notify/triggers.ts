import { createHash } from 'node:crypto';
import { plainRedactedText } from '../redaction.ts';
import { findTaskProvider } from '../task-providers/index.ts';
import { taskMention } from '../tracker-display.ts';

/** What can notify a person. */
export const triggerIds = ['needs_you', 'question', 'off_course', 'review', 'sign_off', 'budget', 'late_work', 'week', 'platform', 'report'] as const;
export type TriggerId = typeof triggerIds[number];

/** One trigger as the Notifications page lists it, with where Unfold detects it. Only administrators are offered an `administrators` trigger, and only they get its notices. */
export type TriggerSpec = { id: TriggerId; label: string; detectedFrom: string; administrators?: true };

/** Every trigger, in the order the Notifications page lists them. */
export const triggers: readonly TriggerSpec[] = [
  { id: 'needs_you', label: 'A Work Item needs you', detectedFrom: 'Ploeg audit actions work_item.needs_human and work_item.stale' },
  { id: 'question', label: 'A question or tool permission waits for you', detectedFrom: 'work_item.needs_human after a Shift closed question_for_person or with a question from Ploeg\'s check before the first Run, and a pending tool-permission request in your own agent session' },
  { id: 'off_course', label: 'A running agent goes off course', detectedFrom: 'the course of every running Run, which Unfold reads once a minute while runs.course-alerts is on for its Team' },
  { id: 'review', label: 'A pull request is ready for review', detectedFrom: 'Ploeg audit action work_item.awaiting_review' },
  { id: 'sign_off', label: 'A Client Sign-off was recorded', detectedFrom: 'Unfold\'s Client Sign-off store' },
  { id: 'budget', label: 'A Work Item crossed a budget threshold', detectedFrom: 'the latest Shift\'s spent and held share of its budget after each Run\'s outcome' },
  { id: 'late_work', label: 'Work that waits longer than a day, once every working day', detectedFrom: 'the Work Items that wait for a review, an answer or a decision, or that stopped, read as the person who is told' },
  { id: 'week', label: 'The past week in short, on Monday morning', detectedFrom: 'the past seven days on Insights and what waits now, read as the person who is told' },
  { id: 'platform', label: 'Agents stop starting, a connection breaks, backups stop, or somebody changed the audit trail', detectedFrom: 'the Status report, the connected tools and the daily check of the audit trail, read once a minute as the administrator who is told', administrators: true },
  { id: 'report', label: 'Somebody is stuck and reported it, or a report waits longer than a day', detectedFrom: 'the reports no tracker holds, which administrators answer on the Reports page', administrators: true },
];

/** The Work Item states in which a notice of a trigger is still true. A trigger that is not here tells what happened, which stays true. */
export const waitingStates: Readonly<Partial<Record<TriggerId | 'test', readonly string[]>>> = { needs_you: ['needs_human', 'stale'], question: ['needs_human', 'stale'], review: ['awaiting_review'] };
/** The triggers that interrupt a person: agents have stopped until somebody answers, or one spends time on the wrong thing. The others can wait until the person looks. */
export const interrupts: ReadonlySet<TriggerId | 'test'> = new Set(['needs_you', 'question', 'off_course', 'platform']);
/** Whether a notice interrupts a person: its trigger does, or it is `urgent` because a colleague stopped or the task is urgent in its tracker. One that says a problem is over, or that a project is ready, never does. */
export const interrupting = (message: Pick<NotificationMessage, 'trigger' | 'over' | 'urgent' | 'project'>): boolean => (interrupts.has(message.trigger) || message.urgent === true) && !message.over && !message.project;

/** Whether `value` names a trigger. */
export function isTrigger(value: unknown): value is TriggerId { return typeof value === 'string' && (triggerIds as readonly string[]).includes(value); }

/**
 * What a notice is about when it is no Work Item: a tool-permission request of a person's own session, which a channel
 * may offer an action on, a report that waits for an administrator, all of those that wait too long, or news about the
 * person's own report.
 */
export type NoticeSubject = { kind: 'permission'; sessionId: string; requestId: string } | { kind: 'report'; id: string } | { kind: 'late-reports' } | { kind: 'own-report'; id: string; news: string } | { kind: 'prepared-start'; id: string };
/**
 * What a channel sends: a headline, one line of body, where a click goes, a tag that collapses repeats of the same
 * notice, and optionally what it is about, for a channel that offers an action on it. `route` is the workbench hash
 * route without its `#` that shows the decision the notice is about; `url` is that route under the configured base URL,
 * or null without one. A notice queued before `route` existed has none. `about` is `handed_off` when the notice goes
 * to the person who handed the Work Item off, under their "work I handed off" choice instead of the trigger, and
 * `own_report` when it goes to the person who made the report, under their "what I reported" choice. `urgent` marks a
 * notice that interrupts although its trigger usually does not, as for a review of a task marked urgent in its tracker.
 * `workItemId` names the Work Item whose state the notice is about, `runId` the Run that is off course, and `project` the
 * project that waits for its next step, for a notice that is only true while it waits.
 * `over` marks the notice that says a problem with the platform is over.
 */
export type NotificationMessage = { trigger: TriggerId | 'test'; title: string; body: string; url: string | null; route?: string; tag: string; subject?: NoticeSubject; about?: 'handed_off' | 'own_report'; urgent?: true; task?: NoticeTask; workItemId?: string; runId?: string; project?: string; over?: true };

/** The tracker task a Work Item came from, as a notice carries it: how to name it (`ClickUp #86c0abc12`), the label of its link (`Open in ClickUp`) and its web address. */
export type NoticeTask = { mention: string; label: string; url: string | null };

/** The Work Item facts a notice may carry. `answered` marks work that waits because its agent wrote an answer and changed nothing. */
export type NoticeWorkItem = { id: string; title: string; team?: string; provider?: string; externalId?: string; url?: string; priority?: number; answered?: true };

const urgentRank = 4;
/** Whether a person marked the task urgent, or higher, in its tracker: Ploeg's rank, where a higher number is more urgent. */
const isUrgent = (workItem: NoticeWorkItem) => (workItem.priority ?? 0) >= urgentRank;
const lowerFirst = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
/** The headline and interruption of a notice that waits for a person: "Urgent: a pull request is ready for review" when the tracker says so. */
const waitingNotice = (trigger: TriggerId, headline: string, workItem: NoticeWorkItem): Pick<NotificationMessage, 'title' | 'urgent'> => waitingStates[trigger] && isUrgent(workItem) ? { title: `Urgent: ${lowerFirst(headline)}`, urgent: true } : { title: headline };

const headlines: Record<Exclude<TriggerId, 'budget' | 'late_work' | 'week' | 'platform' | 'report'>, string> = {
  off_course: 'An agent goes off course',
  needs_you: 'A Work Item needs you',
  question: 'A question waits for you',
  review: 'A pull request is ready for review',
  sign_off: 'A Client Sign-off was recorded',
};

/** The Work Item title as a notice may carry it: one line, secrets masked, at most 120 characters. */
export function noticeTitle(title: string): string {
  const line = plainRedactedText(title).replace(/\s+/g, ' ').trim();
  return line.length > 120 ? `${line.slice(0, 119).trimEnd()}…` : line;
}

const link = (baseUrl: string | undefined, hash: string) => baseUrl ? `${baseUrl.replace(/\/+$/, '')}/#${hash}` : null;
/** Where a click on a notice goes: a workbench route, and its address when Unfold knows its own. */
export const routed = (baseUrl: string | undefined, route: string) => ({ url: link(baseUrl, route), route });

/** The workbench route of a Work Item's page, whose decision box holds its question, its review checklist or why it needs a person. */
export const workItemRoute = (id: string) => `work/${encodeURIComponent(id)}`;
/** The workbench route of a Linked Session's page, which lists its tool prompts with Approve and Deny. */
export const linkedSessionRoute = (sessionId: string) => `linked-session/${encodeURIComponent(sessionId)}`;

/**
 * The address a same-origin client such as the service worker opens for a notice: the route under the origin it runs
 * on, so a click lands on the decision even without a configured base URL or behind another host name. A notice
 * without a route keeps its absolute URL.
 */
export function sameOriginLink(message: Pick<NotificationMessage, 'url' | 'route'>): string | null {
  return message.route ? `/#${message.route}` : message.url;
}

/** The notice with its moment in its link, so Unfold can count how many of a moment's notices were opened. */
export function traceable(message: NotificationMessage): NotificationMessage {
  const marked = (address: string) => `${address}${address.includes('?') ? '&' : '?'}notice=${message.trigger}`;
  return { ...message, url: message.url === null ? null : marked(message.url), ...(message.route ? { route: marked(message.route) } : {}) };
}

/**
 * The notice for a trigger about one Work Item: a fixed headline that tells an answer apart from work that got stuck, the Work Item's number, title and Team, because every
 * reader of the Team who chose the moment gets it, a link to its page
 * and, for work a tracker holds, the task's name and link. A budget notice names the share used, never an amount.
 * Nothing else from the Work Item is carried.
 */
export function workItemMessage(trigger: Exclude<TriggerId, 'late_work' | 'week' | 'platform' | 'report'>, workItem: NoticeWorkItem, baseUrl?: string, share?: number): NotificationMessage {
  const title = trigger === 'budget' ? `A Work Item used ${Math.round((share ?? 1) * 100)} % of its budget` : tellsAnAnswer(trigger, workItem) ? 'An agent has an answer for you' : headlines[trigger];
  const name = noticeTitle(workItem.title);
  const task = noticeTask(workItem);
  const body = [name ? `#${workItem.id} ${name}` : `Work Item #${workItem.id}`, ...(workItem.team ? [`Team ${noticeTitle(workItem.team)}`] : []), ...(task ? [task.mention] : [])].join(' · ');
  return { trigger, ...waitingNotice(trigger, title, workItem), body, ...routed(baseUrl, workItemRoute(workItem.id)), tag: `${trigger}-${workItem.id}`, ...(task ? { task } : {}), ...(waitingStates[trigger] ? { workItemId: workItem.id } : {}) };
}

/** The tracker task of a Work Item a tracker holds, or undefined for work no tracker the registry knows holds. Only an http(s) address without credentials is kept. */
export function noticeTask(workItem: NoticeWorkItem): NoticeTask | undefined {
  const provider = workItem.provider ?? '';
  const adapter = findTaskProvider(provider);
  if (!adapter || adapter.fixture || !workItem.externalId?.trim()) return undefined;
  return { mention: noticeTitle(taskMention(provider, workItem.externalId)).slice(0, 80), label: `Open in ${adapter.label}`, url: webLink(workItem.url) };
}

function webLink(value: string | undefined): string | null {
  try { const url = new URL(value ?? ''); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
}

/**
 * The notice that a running agent goes off course: a fixed headline, the Work Item's number and title, and `what` is
 * wrong in Unfold's own words. It never carries what the agent wrote or ran. Later notices about the same Run replace it.
 */
export function offCourseMessage(workItem: NoticeWorkItem, runId: string, what: string, handedOff: boolean, baseUrl?: string): NotificationMessage {
  const message = workItemMessage('off_course', handedOff ? { ...workItem, team: undefined } : workItem, baseUrl);
  return { ...message, body: `${what} · ${message.body}`, runId, tag: `off_course-${runId}`, ...(handedOff ? { title: handedHeadlines.off_course, about: 'handed_off' as const } : {}) };
}

/** Whether a notice says that an agent has an answer, instead of that something went wrong or must be decided. */
const tellsAnAnswer = (trigger: TriggerId, workItem: NoticeWorkItem) => trigger === 'needs_you' && workItem.answered === true;

const handedHeadlines: Record<'needs_you' | 'question' | 'review' | 'off_course', string> = {
  off_course: 'Work you handed off goes off course',
  needs_you: 'Work you handed off needs you',
  question: 'Work you handed off asks you a question',
  review: 'Work you handed off has a pull request ready',
};

/**
 * The notice to the person who handed a Work Item off, when it starts needing them or its pull request becomes ready:
 * a fixed headline, the Work Item's number and clipped title, and a link to its page, where its question is answered.
 */
export function handedOffMessage(trigger: 'needs_you' | 'question' | 'review', workItem: NoticeWorkItem, baseUrl?: string): NotificationMessage {
  return { ...workItemMessage(trigger, { ...workItem, team: undefined }, baseUrl), ...waitingNotice(trigger, tellsAnAnswer(trigger, workItem) ? 'Work you handed off has an answer for you' : handedHeadlines[trigger], workItem), about: 'handed_off' };
}

/** The review notice with where to look first in the change, in Unfold's own words: never a path, a diff or an agent's text. */
export function withLookFirst(message: NotificationMessage, title: string | undefined): NotificationMessage {
  return title ? { ...message, body: `Look first: ${title} · ${message.body}` } : message;
}

const sharedStops: Readonly<Record<string, string>> = { shared_budget_spent: 'A shared model budget is spent', writing_run_killed_repeatedly: 'The cluster kept stopping the agent' };
/** What stopped a Work Item, in a few words, when the cause lies outside the work and stops other work as well; undefined for every other close reason of its Shift. */
export const sharedStop = (closeReason: string): string | undefined => Object.hasOwn(sharedStops, closeReason) ? sharedStops[closeReason] : undefined;

/** The notice that a Work Item needs a person, with the shared cause that stopped it in front. */
export function withSharedStop(message: NotificationMessage, cause: string): NotificationMessage {
  return { ...message, body: `${cause} · ${message.body}` };
}

/** One notice for all the work that stops on a shared cause after the first: it opens Now, which lists that work under its cause and starts it again together. */
export function moreStoppedMessage(cause: string, team: string, tag: string, about: 'handed_off' | undefined, baseUrl?: string): NotificationMessage {
  return { trigger: 'needs_you', title: `More work${about ? ' you handed off' : ''} stopped for the same reason`, body: `${cause} · Team ${noticeTitle(team)} · Now lists it all and can start it again together`, ...routed(baseUrl, 'now'), tag, ...(about ? { about } : {}) };
}

/** The notice to whoever corrected a running agent that their words did not reach it, so the work waits for them after all. */
export function correctionFailedMessage(workItem: NoticeWorkItem, baseUrl?: string): NotificationMessage {
  return { ...workItemMessage('needs_you', { ...workItem, team: undefined }, baseUrl), title: 'Your correction did not reach the agent', workItemId: undefined };
}

/** The notice for a tool-permission request in the person's own agent session. It never carries the tool or its arguments. */
export function permissionMessage(sessionId: string, baseUrl?: string, requestId?: string): NotificationMessage {
  return {
    trigger: 'question', title: 'A tool permission waits for you', body: 'Your agent session asks before it runs a tool.', ...routed(baseUrl, linkedSessionRoute(sessionId)), tag: `permission-${sessionId}`,
    ...(requestId ? { subject: { kind: 'permission' as const, sessionId, requestId } } : {}),
  };
}

/** The notice to an administrator about the platform: what stopped or works again, and a link to the page that says what to do. Both share the tag of `key`, so on a device the second replaces the first. */
export function platformMessage(text: { title: string; body: string; route: string }, key: string, baseUrl?: string, over = false): NotificationMessage {
  return { trigger: 'platform', title: text.title, body: text.body, ...routed(baseUrl, text.route), tag: `platform-${createHash('sha256').update(key).digest('hex').slice(0, 16)}`, ...(over ? { over } : {}) };
}

/** The test notice a person sends themselves from the Notifications page. */
export function testMessage(baseUrl?: string): NotificationMessage {
  return { trigger: 'test', title: 'Unfold notifications work', body: 'A notice like this one comes when something waits for you.', ...routed(baseUrl, 'settings/notifications'), tag: 'test' };
}

const counted = (n: number, one: string, many: string) => n ? [`${n} ${n === 1 ? one : many}`] : [];
/** The most notices a summary names; the rest are only counted. */
export const maxSummarised = 5;

/**
 * One notice in place of several that waited for the end of a person's quiet hours: how many of each, then the notices
 * themselves, those that stopped agents first. It opens Now, which lists them all.
 */
export function summaryMessage(messages: readonly NotificationMessage[], baseUrl?: string): NotificationMessage {
  const ordered = [...messages].sort((a, b) => Number(interrupting(b)) - Number(interrupting(a)));
  const of = (...triggers: string[]) => messages.filter(message => triggers.includes(message.trigger)).length;
  const counts = [...counted(of('question'), 'question', 'questions'), ...counted(of('needs_you'), 'needs you', 'need you'), ...counted(of('off_course'), 'agent off course', 'agents off course'), ...counted(of('review'), 'pull request to review', 'pull requests to review'), ...counted(of('sign_off', 'budget', 'late_work', 'week'), 'other notice', 'other notices'), ...counted(of('report'), 'about a report', 'about reports')].join(' · ');
  const more = ordered.length - maxSummarised;
  return {
    trigger: ordered.some(interrupting) ? 'needs_you' : 'review', title: `${messages.length} notices from your quiet hours`,
    body: [counts, ...ordered.slice(0, maxSummarised).map(message => message.body), ...(more > 0 ? [`and ${more} more`] : [])].join('\n'), ...routed(baseUrl, 'now'), tag: 'summary',
  };
}
