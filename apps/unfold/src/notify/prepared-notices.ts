import { channelLabel } from '../../public/core/channel-label.js';
import type { PreparedStart } from '../prepared-starts.ts';
import { noticeTitle, routed, type NotificationMessage } from './triggers.ts';

/** What the notifier reads of the starts AI clients prepared: what waits for one person. */
export type NotifyPreparedStarts = { waiting(userId: string): PreparedStart[] };

/** How long a prepared start waits before its person is told: whoever was talking to the AI client already got its link there. */
export const unansweredAfterMs = 10 * 60_000;

/** Whether a prepared start waited so long that its person did not act on the link they got. */
export const isUnanswered = ({ preparedAt }: Pick<PreparedStart, 'preparedAt'>, now: number): boolean => now - Date.parse(preparedAt) >= unansweredAfterMs;

/** The notice to the person whose AI client wants to start work and could not ask them. A click opens the start, ready to read and press. */
export function preparedStartMessage({ id, title, project, channel }: PreparedStart, baseUrl?: string): NotificationMessage {
  return { trigger: 'needs_you', title: `${noticeTitle(channelLabel(channel))} wants to start work`, body: `${noticeTitle(title)}${project ? ` · ${noticeTitle(project.name)}` : ''}\nNothing runs until you press Start work.`, ...routed(baseUrl, `start/${id}`), tag: `prepared-${id}`, about: 'handed_off', subject: { kind: 'prepared-start', id } };
}
