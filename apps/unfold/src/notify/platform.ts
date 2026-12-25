import { brokenConnectionWords } from '../../public/core/connection-words.js';
import { whyNotSent } from '../../public/core/notice-trouble.js';
import type { AuditChange } from '../audit/service.ts';
import type { BackupNews } from '../backup/service.ts';
import type { ConnectedTool } from '../connected-tools.ts';
import { plainRedactedText } from '../redaction.ts';
import type { StatusReport } from '../status.ts';
import type { TeamStarts } from '../ticket-starts.ts';
import type { SilentChannel } from './arrival.ts';
import type { NotifyStore } from './store.ts';

/**
 * How long a problem lasts before administrators are told, and how long it stays away before they hear that it is over:
 * three readings a minute apart. A little less than three minutes, so a timer that fires early does not cost a fourth.
 */
export const platformConfirmMs = 3 * 60_000 - 5_000;
/** How long a Team has to stay clear of its spend cap before reaching it again is told again. */
export const budgetSettleMs = 2 * 3_600_000;
const restoredCursor = 'platform-restored';

/**
 * Something that keeps agents or sessions from working, in the words a notice uses: what is wrong, one line of body,
 * the workbench route that says what to do, and the headline once it works again, absent for a wait that ends by itself.
 * `failedAt` is when the newest Run failed, for a problem read from failed Runs.
 */
export type PlatformProblem = { id: string; title: string; body: string; route: string; again?: string; failedAt?: string };
/** What the reading says about a subject without a problem: it works, it is no longer there to work, or nothing can be told. */
export type PlatformVerdict = 'works' | 'over' | 'unknown';
/** How notices fare: the channels on which none arrive, each with its label, and those whose last one did. */
export type NoticeStanding = { silent: (SilentChannel & { label: string })[]; arriving: string[] };
/** One administrator's reading of the platform. */
export type PlatformReading = { problems: PlatformProblem[]; verdict: (id: string) => PlatformVerdict };
/** Problems to tell together, under the key that queues their notice once. */
export type PlatformNews = { key: string; problems: PlatformProblem[] };
/** Told problems that ended, under the key they were told in; `all` when nothing told in it is still wrong. */
export type PlatformRelief = { toldIn: string; all: boolean; ended: { problem: PlatformProblem; ms: number }[] };
/** What a notice about the platform says. */
export type PlatformText = { title: string; body: string; route: string };

/** The reading of an administrator whose Status could not be read: it says nothing about anything. */
export const unreadPlatform: PlatformReading = { problems: [], verdict: () => 'unknown' };

const checkWords = {
  ploeg: { title: 'Unfold cannot work with Ploeg', again: 'Unfold works with Ploeg again' },
  gateway: { title: 'The model gateway does not answer', again: 'The model gateway answers again' },
  workspaces: { title: 'New sessions cannot start', again: 'New sessions can start again' },
} as const;
const bodyLimit = 200;
const line = (text: string, limit = bodyLimit) => {
  const plain = plainRedactedText(text).replace(/\s+/g, ' ').trim();
  return plain.length > limit ? `${plain.slice(0, limit - 1).trimEnd()}…` : plain;
};
const withRepair = (what: string, next = '') => {
  const pointer = ' Status says what to check.';
  return next && what.length + next.length < bodyLimit ? line(`${what} ${next}`) : `${line(what, bodyLimit - pointer.length)}${pointer}`;
};
const named = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

function teamProblem(entry: TeamStarts): PlatformProblem | null {
  if (entry.state === 'budget') return { id: `budget:${entry.team}`, title: `The agents of ${entry.team} wait for budget`, body: 'The Team reached its spend cap, so its next work waits. Status says when it starts again.', route: 'status' };
  if (entry.state !== 'down') return null;
  return { id: `team:${entry.team}`, title: `The agents of ${entry.team} do not start`, body: withRepair(entry.reason, entry.next), route: 'status', again: `The agents of ${entry.team} start again`, ...(entry.last?.event === 'failed' ? { failedAt: entry.last.at } : {}) };
}

function readingProblem(reading: StatusReport['reading']): PlatformProblem | null {
  if (reading?.state !== 'down') return null;
  return { id: 'reading', title: 'The model that reads along does not answer', body: withRepair('Nobody hears it when an agent works on something else or gets stuck.', reading.next), route: 'status', again: 'The model that reads along answers again' };
}

function toolProblem(tool: ConnectedTool): PlatformProblem | null {
  if (tool.state !== 'broken') return null;
  const { title, consequence } = brokenConnectionWords({ name: tool.name, role: tool.role, accounts: tool.lost });
  return { id: `tool:${tool.kind}`, title, body: line(`${consequence} Reconnect it on its page.`), route: (tool.href ?? '#settings/connections').slice(1), again: `${tool.name} is connected again` };
}

const channelKind = 'channel:';
/** The channel a problem is about, or undefined for any other problem. */
export const silentChannelOf = (problem: Pick<PlatformProblem, 'id'>): string | undefined => problem.id.startsWith(channelKind) ? problem.id.slice(channelKind.length) : undefined;

function channelProblem({ channel, label, reason }: NoticeStanding['silent'][number]): PlatformProblem {
  return { id: `${channelKind}${channel}`, title: `Notices through ${label} do not arrive`, body: line(`${label}: ${whyNotSent(reason)}. Whoever relies on it hears nothing. Status says since when.`), route: 'status', again: `Notices through ${label} arrive again` };
}

function auditProblem(change: AuditChange, restored: boolean): PlatformProblem {
  if (restored && change.bySignedCopy) return { id: `audit:${change.tenant}`, title: 'The restore cut off the audit trail', body: line(`Unfold came back from an older backup, so records are missing up to record ${change.record}. The system you send the audit trail to may still have them.`), route: 'settings/admin', again: 'The audit trail checks out again' };
  const what = change.gone ? `Record ${change.record} and maybe more are gone.` : change.bySignedCopy ? `Record ${change.record} does not match its signed copy.` : `Record ${change.record} is not what Unfold wrote.`;
  return { id: `audit:${change.tenant}`, title: 'Somebody changed the audit trail', body: line(`${what} Keep the database as it is and compare it with your backups.`), route: 'settings/admin', again: 'The audit trail checks out again' };
}

const ago = (at: string, now: number) => `${lasted(now - Date.parse(at))} old`;

function backupProblems(news: BackupNews, now: number): PlatformProblem[] {
  const { late, restored } = news;
  const age = late?.last ? `The newest one is ${ago(late.last, now)}.` : 'There is none yet.';
  return [
    ...(late ? [{ id: 'backup', title: 'Unfold has no recent backup', body: line(`${age} ${late.reason ? `The last try failed: ${late.reason}.` : 'Administration says more.'}`), route: 'settings/admin', again: 'Unfold makes backups again' }] : []),
    ...(restored ? [{ id: `restored:${restored.name}`, title: 'Unfold came back from a backup', body: line(`${restored.because === 'asked' ? 'An administrator asked for it.' : 'Its data volume was empty.'} The backup was ${ago(restored.at, Date.parse(restored.restoredAt))}: what people did in Unfold after it is gone. The agents’ work is in Ploeg and stays.`, 260), route: 'settings/admin' }] : []),
  ];
}

/**
 * Reads a Status report, the connected tools, the last check of the audit trail, how notices arrive and the state of the backups as one list of problems. Teams are left out while the gateway is down,
 * because every one of them fails on it, and unknown while Ploeg does not answer. `gateway` is false for an
 * installation without a model gateway in Unfold's configuration, which is a choice and not an outage.
 */
export function readPlatform(report: Pick<StatusReport, 'checks' | 'tickets' | 'reading'>, tools: ConnectedTool[] | null, options: { gateway: boolean; audit?: AuditChange[] | null; notices?: NoticeStanding; backup?: BackupNews; now?: number }): PlatformReading {
  const checks = report.checks.filter(check => check.id !== 'gateway' || options.gateway);
  const gatewayDown = checks.some(check => check.id === 'gateway' && check.state === 'down');
  const teams = gatewayDown ? null : report.tickets?.teams ?? null;
  const problems = [
    ...checks.filter(check => check.state === 'down').map(check => ({ id: check.id, ...checkWords[check.id], body: check.next ? withRepair(check.summary, check.next) : line(check.summary), route: 'status' })),
    ...(teams ?? []).map(teamProblem),
    readingProblem(report.reading),
    ...(tools ?? []).map(toolProblem),
    ...(options.audit ?? []).map(change => auditProblem(change, Boolean(options.backup?.restored))),
    ...(options.notices?.silent ?? []).map(channelProblem),
    ...(options.backup ? backupProblems(options.backup, options.now ?? Date.now()) : []),
  ].filter(problem => problem !== null);
  const verdict = (id: string): PlatformVerdict => {
    const [kind, name] = id.includes(':') ? [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)] : [id, ''];
    if (kind === 'team' || kind === 'budget') {
      if (!teams) return 'unknown';
      const state = teams.find(entry => entry.team === name)?.state;
      if (kind === 'budget') return 'over';
      return state === 'ok' ? 'works' : state === 'degraded' || state === 'down' ? 'unknown' : 'over';
    }
    if (kind === 'tool') {
      const state = tools?.find(tool => tool.kind === name)?.state;
      return state === 'works' ? 'works' : state === 'absent' ? 'over' : 'unknown';
    }
    if (kind === 'backup') return options.backup ? 'works' : 'unknown';
    if (kind === 'restored') return 'over';
    if (kind === 'audit') return options.audit ? 'works' : 'unknown';
    if (kind === 'channel') return options.notices?.arriving.includes(name) ? 'works' : 'unknown';
    if (kind === 'reading') return report.reading?.state === 'ok' ? 'works' : 'unknown';
    const state = checks.find(check => check.id === kind)?.state;
    return state === 'ok' ? 'works' : state === 'degraded' ? 'unknown' : 'over';
  };
  return { problems, verdict };
}

/** How long something lasted, in words: minutes up to an hour and a half, hours up to two days, then days. */
export function lasted(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  if (minutes < 90) return unit(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return hours < 48 ? unit(hours, 'hour') : unit(Math.round(hours / 24), 'day');
}

const teamOf = (problem: PlatformProblem) => problem.id.slice('team:'.length);
const isTeam = (id: string) => id.startsWith('team:');
const isBudget = (id: string) => id.startsWith('budget:');
const stopsAgents = (id: string) => !['team', 'budget', 'channel', 'audit', 'reading', 'backup', 'restored'].includes(id.split(':')[0]);

/** The notice for problems told together: one in its own words, several Teams by name. */
export function problemText(problems: PlatformProblem[]): PlatformText {
  if (problems.length === 1) return problems[0];
  return { title: `The agents of ${problems.length} Teams do not start`, body: line(`${named(problems.map(teamOf))}. Status says why and what to check.`), route: 'status' };
}

/** The notice for problems that ended together, with how long the longest lasted. */
export function reliefText(ended: PlatformRelief['ended']): PlatformText {
  const time = `The problem lasted about ${lasted(Math.max(...ended.map(entry => entry.ms)))}.`;
  const [{ problem }] = ended;
  if (ended.length === 1) return { title: problem.again!, body: time, route: problem.route };
  return { title: `The agents of ${ended.length} Teams start again`, body: line(`${named(ended.map(entry => teamOf(entry.problem)))}. ${time}`), route: 'status' };
}

/**
 * Turns readings of the platform into news: a problem that has lasted {@link platformConfirmMs}, and later that it has
 * been over that long, so an upgrade or a single failed check tells nobody. Teams that stop together are told
 * together. A Run that failed before the gateway, Ploeg or a connection came back says nothing about now, so it opens
 * no problem of its own. Every open problem is kept in the store, so a restart repeats nothing.
 */
export class PlatformWatch {
  private readonly store: NotifyStore;
  constructor(store: NotifyStore) { this.store = store; }

  private verdict(readings: PlatformReading[], id: string): PlatformVerdict {
    const verdicts = readings.map(reading => reading.verdict(id));
    return verdicts.includes('works') ? 'works' : verdicts.length && verdicts.every(entry => entry === 'over') ? 'over' : 'unknown';
  }

  /** Records what the readings say at `now` and answers the problems to tell, which stay due until {@link told}. */
  observe(readings: PlatformReading[], now: number): PlatformNews[] {
    const at = new Date(now).toISOString();
    const known = new Map(this.store.incidents().map(incident => [incident.id, incident]));
    const present = new Map(readings.flatMap(reading => reading.problems).map(problem => [problem.id, problem]));
    for (const incident of known.values()) {
      if (present.has(incident.id) || incident.goneAt || this.verdict(readings, incident.id) === 'unknown') continue;
      if (stopsAgents(incident.id)) this.store.setCursor(restoredCursor, at, at);
      if (incident.toldAt) this.store.putIncident({ ...incident, goneAt: at }, at);
      else this.store.deleteIncident(incident.id);
    }
    const restored = Date.parse(this.store.cursor(restoredCursor) ?? '') || 0;
    for (const problem of present.values()) {
      const incident = known.get(problem.id);
      if (!incident && problem.failedAt && Date.parse(problem.failedAt) <= restored) continue;
      this.store.putIncident({ id: problem.id, problem, seenAt: incident?.seenAt ?? at, toldAt: incident?.toldAt ?? null, noticeKey: incident?.noticeKey ?? null, goneAt: null }, at);
    }
    const due = this.store.incidents().filter(incident => !incident.toldAt && present.has(incident.id) && now - Date.parse(incident.seenAt) >= platformConfirmMs);
    const teams = due.filter(incident => isTeam(incident.id));
    return [...due.filter(incident => !isTeam(incident.id)).map(incident => [incident]), ...(teams.length ? [teams] : [])]
      .map(group => ({ key: `platform:${group.map(incident => `${incident.id}@${incident.seenAt}`).join(',')}`, problems: group.map(incident => incident.problem) }));
  }

  /** Records that an administrator was told, so the same problem is not told again. */
  told(news: PlatformNews, now: number): void {
    const at = new Date(now).toISOString();
    const ids = new Set(news.problems.map(problem => problem.id));
    for (const incident of this.store.incidents()) if (ids.has(incident.id)) this.store.putIncident({ ...incident, toldAt: at, noticeKey: news.key }, at);
  }

  /** Closes the told problems that have been over long enough and answers them per notice they were told in. */
  settle(readings: PlatformReading[], now: number): PlatformRelief[] {
    const over = this.store.incidents().filter(incident => incident.goneAt && now - Date.parse(incident.goneAt) >= (isBudget(incident.id) ? budgetSettleMs : platformConfirmMs) && this.verdict(readings, incident.id) !== 'unknown');
    for (const incident of over) this.store.deleteIncident(incident.id);
    const open = new Set(this.store.incidents().map(incident => incident.noticeKey));
    return [...new Set(over.map(incident => incident.noticeKey!))].map(key => ({
      toldIn: key, all: !open.has(key), ended: over.filter(incident => incident.noticeKey === key).map(incident => ({ problem: incident.problem, ms: Date.parse(incident.goneAt!) - Date.parse(incident.seenAt) })),
    }));
  }
}
