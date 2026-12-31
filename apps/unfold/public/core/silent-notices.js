import { escape } from './dom.js';
import { button, callout, timeAt } from './ui.js';
import { plural } from './format.js';
import { administrator } from './administrators.js';
import { whatToCheck, whyNotSent } from './notice-trouble.js';

const open = () => button({ label: 'Open notifications', icon: 'bell', size: 'sm', href: '#settings/notifications' });

function backlog({ waiting, lost }) {
  const waits = waiting ? `${plural(waiting, 'notice waits and goes', 'notices wait and go')} out once it works.` : '';
  const given = lost ? `${plural(lost, 'notice was', 'notices were')} given up.` : '';
  return [waits, given].filter(Boolean).join(' ');
}

function reliesOnIt(people, you) {
  if (!you) return `${plural(people, 'person counts', 'people count')} on it.`;
  return people > 1 ? `You count on it, and so ${people > 2 ? `do ${people - 1} others` : 'does one other'}.` : 'You count on it.';
}

function channelCallout(channel, own) {
  const you = Boolean(own?.channels.some(entry => entry.id === channel.channel));
  const facts = `${reliesOnIt(channel.people, you)} ${backlog(channel)}`.trim();
  return callout({ tone: 'danger', icon: 'bell', title: `Notices through ${channel.label} do not arrive`, body: `<p>Nothing has arrived since ${timeAt(channel.since)}: ${escape(`${whyNotSent(channel.reason)}. ${whatToCheck(channel.reason)}`)}</p><p>${escape(facts)}</p>`, actions: open() });
}

const ownLine = channel => `${escape(`${channel.label}: ${whyNotSent(channel.reason)}`)}${channel.since ? `, since ${timeAt(channel.since)}` : ''}.${backlog(channel) ? ` ${escape(backlog(channel))}` : ''}`;

/**
 * What a person should know while a channel they count on carries nothing to them: which one, why, and whom to ask or
 * what to do. '' while each one works. `partly` also tells when another channel still reaches them, and `repairs`
 * says that the reader is the administrator to ask.
 * @param {{ all: boolean, another: boolean, channels: { id: string, label: string, reason: string, since: string|null, waiting: number, lost: number, everybody: boolean }[] }|null|undefined} own
 * @param {{ partly?: boolean, actions?: boolean, repairs?: boolean }} [options]
 * @returns {string}
 */
export function ownSilenceMarkup(own, { partly = false, actions = true, repairs = false } = {}) {
  if (!own?.channels?.length || (!own.all && !partly)) return '';
  const installation = own.channels.find(channel => channel.everybody);
  const repair = !installation ? 'Connect it again' : repairs ? whatToCheck(installation.reason).slice(0, -1) : `Ask ${administrator()} to look at it`;
  const ask = `${repair}${own.another ? ', or choose another channel' : ''}.`;
  const only = own.all ? ' Until then only Unfold itself shows what waits for you.' : '';
  return callout({ tone: own.all ? 'danger' : 'attention', icon: 'bell', title: own.all ? 'Your notices do not arrive' : 'Some of your notices do not arrive', body: `${own.channels.map(channel => `<p>${ownLine(channel)}</p>`).join('')}<p>${escape(ask + only)}</p>`, actions: actions ? open() : '' });
}

/**
 * The callouts about notices that do not arrive: for an administrator one for each channel that carries nothing, and
 * for a person the one about their own channels, unless an administrator's callout says it already.
 * @param {{ own?: object|null, repairs?: boolean, channels?: { channel: string, label: string, since: string, people: number, waiting: number, lost: number, reason: string }[] }|null|undefined} silence
 * @returns {string}
 */
export function silentNoticesMarkup(silence) {
  const channels = silence?.channels ?? [];
  const told = new Set(channels.map(entry => entry.channel));
  const covered = silence?.own?.channels?.every(entry => told.has(entry.id));
  return `${channels.map(channel => channelCallout(channel, silence.own)).join('')}${covered ? '' : ownSilenceMarkup(silence?.own, { repairs: silence?.repairs })}`;
}

/** What a `GET /api/status` report says about notices that do not arrive, and until when the reader is away. */
export const silenceFrom = report => ({ away: typeof report?.away === 'string' ? report.away : null, own: report?.ownSilence ?? null, channels: Array.isArray(report?.silentChannels) ? report.silentChannels : [], repairs: Array.isArray(report?.silentChannels) });
