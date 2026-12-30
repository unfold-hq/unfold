import type { UntoldNotice } from './store.ts';

/** A channel on which nothing arrives: since when, how many people count on it, how many notices still wait or were given up, and why the last try failed. */
export type SilentChannel = { channel: string; since: string; people: number; waiting: number; lost: number; reason: string };
/** A channel a person chose that carries nothing to them: why, since when if notices failed on it, how many wait or were given up, and whether it is silent for everybody. */
export type OwnSilentChannel = { id: string; label: string; reason: string; since: string | null; waiting: number; lost: number; everybody: boolean };
/** The channels a person chose that carry nothing to them, whether no other one of theirs is left, and whether this installation offers another. */
export type OwnSilence = { all: boolean; another: boolean; channels: OwnSilentChannel[] };

const triedEnough = (notice: UntoldNotice) => notice.state === 'dead' || notice.attempts > 1;
const refusedAddress = /^(http_4\d\d|not_public)$/;

/** The channels on which notices were tried and none arrived since the last one that did. One failed try is no news: the next follows within a minute. */
export function silentChannels(notices: readonly UntoldNotice[]): SilentChannel[] {
  return [...new Set(notices.map(notice => notice.channel))].flatMap(channel => {
    const own = notices.filter(notice => notice.channel === channel);
    if (!own.some(triedEnough)) return [];
    const waiting = own.filter(notice => notice.state === 'pending').length;
    const last = own.reduce((newest, notice) => notice.triedAt > newest.triedAt ? notice : newest);
    return [{ channel, since: own[0].createdAt, people: new Set(own.map(notice => notice.userId)).size, waiting, lost: own.length - waiting, reason: last.reason }];
  });
}

/** Whether a silent channel is a fault of the installation, rather than one person's address that was refused. */
export const silentForAll = (channel: SilentChannel): boolean => channel.people > 1 || !refusedAddress.test(channel.reason);
