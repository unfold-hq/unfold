import { plural } from '../../public/core/format.js';
import type { User } from '../types.ts';
import { noticeTitle, routed, type NotificationMessage } from './triggers.ts';

/** The reading of a prototype or the writing of its Stories that ended before whoever started it looked: what waits for them now, or `stopped` when the model could not finish. */
export type EndedReading = { id: string; name: string; kind: 'read' | 'write'; at: string; stopped: boolean; questions: number; stories: number; epics: number };

/** What the notifier reads from Refine: what a person started there that ended and they have not seen. */
export type NotifyReadings = { unseen(user: User): EndedReading[] };

/** How long the end goes unseen before the person is told. A page in view shows it, and says so, within seconds. */
export const unseenAfterMs = 20_000;

/** Whether an end went unseen so long that the person is not looking at the page. */
export const isUnseen = ({ at }: Pick<EndedReading, 'at'>, now: number): boolean => now - Date.parse(at) >= unseenAfterMs;

const headlines = {
  read: { done: 'Your prototype is read', stopped: 'Reading your prototype stopped', opens: 'questions' },
  write: { done: 'Your Stories are written', stopped: 'Writing your Stories stopped', opens: 'stories' },
} as const;

/** The notice to whoever had a model read a prototype or write its Stories, once that ended while they looked at something else. A click opens what waits for them. */
export function endedReadingMessage({ id, name, kind, at, stopped, questions, stories, epics }: EndedReading, baseUrl?: string): NotificationMessage {
  const { done, stopped: cutOff, opens } = headlines[kind];
  const left = stopped ? 'What was done is kept' : kind === 'write' ? `${plural(stories, 'Story', 'Stories')} in ${plural(epics, 'Epic')}` : questions ? `${plural(questions, 'question')} for you` : 'nothing left to ask';
  return { trigger: 'needs_you', title: stopped ? cutOff : done, body: `${noticeTitle(name)} · ${left}`, ...routed(baseUrl, `refine/${encodeURIComponent(id)}/${opens}`), tag: `refinement-${id}`, about: 'handed_off', subject: { kind: 'refinement', id, at } };
}
