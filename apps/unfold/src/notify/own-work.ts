import { turnSentence } from '../../public/core/own-work.js';
import type { WorkItemFacts } from '../cards/facts.ts';
import type { PloegEvent } from '../ploeg.ts';
import { workItemMessage, type NoticeWorkItem, type NotificationMessage } from './triggers.ts';

/** Whether a person does the Work Item themselves now, so that nobody else is asked to go on with it. */
export const inPersonsHands = (facts: WorkItemFacts | undefined): boolean => Boolean(facts?.workItem.ownWork && !facts.workItem.ownWork.handedOverAt);

function headline(kind: 'review' | 'needs_you', event: Pick<PloegEvent, 'detail'>, { workItem, shifts }: WorkItemFacts): string {
  if (kind === 'review') return 'Your pull request is approved by its reader';
  if (/closed without merging/.test(String(event.detail?.reason ?? ''))) return 'Your pull request was closed without merging';
  const latestShift = shifts.toSorted((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt))[0];
  return turnSentence({ ownWork: { mine: true, startedAt: workItem.ownWork!.startedAt }, latestShift }).replace(/\.$/, '');
}

/** The notice to the person who does a Work Item themselves, once the review of their pull request ended: in its headline what came of it, and never what the reader wrote. */
export function ownWorkMessage(kind: 'review' | 'needs_you', event: Pick<PloegEvent, 'detail'>, facts: WorkItemFacts, workItem: NoticeWorkItem, baseUrl?: string): NotificationMessage {
  return { ...workItemMessage(kind, { ...workItem, team: undefined, priority: undefined }, baseUrl), title: headline(kind, event, facts) };
}
