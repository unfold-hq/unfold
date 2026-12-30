import { micros, rfc3339Micros } from './go.ts';
import type { FactsPullRequest } from './facts.ts';

/** When a pull request became ready for review, when a person first answered it, and how long that answer and the merge took. */
export type Timeline = { readyAt: string | null; firstFeedbackAt: string | null; toFirstFeedbackSeconds: number | null; openToMergeSeconds: number | null };

const answers = new Set(['comment', 'review_comment', 'review']);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const moment = (value: string | null | undefined) => value ? micros(value) : null;
const stamp = (at: number | null) => at === null ? null : rfc3339Micros(at);

function readyMoment(pr: FactsPullRequest): number | null {
  const opened = moment(pr.openedAt);
  if (opened === null || pr.activityCapturedAt === null) return null;
  const toggles = pr.events.filter(event => event.kind === 'ready' || event.kind === 'draft');
  const openedAsDraft = toggles.length ? toggles[0]!.kind === 'ready' : pr.draft === true;
  return openedAsDraft ? moment(toggles.find(event => event.kind === 'ready')?.at) : opened;
}

/** The timeline of one pull request, or null when Ploeg knows nothing of its conversation. Feedback counts only from people other than the author. */
export function timelineOf(pr: FactsPullRequest, human: (login: string) => boolean): Timeline | null {
  if (pr.openedAt === null && !pr.reviews.length && pr.activityCapturedAt === null) return null;
  const fromReviewer = (login: string) => human(login) && !(pr.author && same(login, pr.author));
  const moments = [
    ...pr.reviews.filter(review => fromReviewer(review.reviewer)).map(review => micros(review.receivedAt)),
    ...pr.events.filter(event => answers.has(event.kind) && fromReviewer(event.actor)).map(event => micros(event.at)),
  ];
  const first = moments.length ? Math.min(...moments) : null;
  const ready = readyMoment(pr);
  const opened = moment(pr.openedAt);
  const merged = pr.state === 'merged' ? moment(pr.mergedAt) : null;
  return {
    readyAt: stamp(ready), firstFeedbackAt: stamp(first),
    toFirstFeedbackSeconds: ready === null || first === null ? null : Math.max(0, Math.trunc((first - ready) / 1e6)),
    openToMergeSeconds: opened === null || merged === null || merged < opened ? null : Math.trunc((merged - opened) / 1e6),
  };
}
