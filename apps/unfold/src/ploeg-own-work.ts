import { asksItsPerson, ownWorkRefusal, ownWorkStage } from '../public/core/own-work.js';

/**
 * The work a person does, or did, on a Work Item themselves (Ploeg ADR-0227). It is theirs while `handedOverAt` is
 * null. `name` and `mine` are Unfold's: how the person is called here, and whether they are the one who reads this.
 */
export type OwnWork = {
  by: string;
  name: string;
  mine: boolean;
  branch: string;
  startedAt: string;
  pullRequest: { number: number; url: string } | null;
  reviewWhenOpened: boolean;
  reviewRequestedAt: string | null;
  handedOverAt: string | null;
  canReview: boolean;
};
/** What a person says they do themselves: a Work Item that exists, or new work of a Team in a repository, from a tracker task or with a title. */
export type OwnWorkStart = { requestId: string; branch?: string; reviewWhenOpened?: boolean } & (
  | { workItemId: string }
  | { team: string; target: string; description?: string; title: string }
  | { team: string; target: string; description?: string; task: { connection: string; externalId: string } });
/** What the person asks of Ploeg about their own work. */
export type OwnWorkCommand = 'pull-request' | 'review' | 'hand-over' | 'finish';
/** Ploeg's answer to a start or a command: the Work Item with where the work stands. `created` says that Ploeg made the Work Item for it. */
export type OwnWorkAnswer = Omit<OwnWork, 'name' | 'mine'> & { workItemId: string; team: string; state: string; target: { forge: string; owner: string; repo: string; baseBranch: string } | null; created: boolean; replayed: boolean };

const older = 'This Ploeg version cannot record that a person does the work. Update Ploeg to a version with ADR-0227.';
const object = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown, most: number): string => typeof value === 'string' && value.length <= most && !value.includes('\0') ? value : '';
const moment = (value: unknown): string | null => typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value)) ? value : null;

function pullRequest(value: unknown): OwnWork['pullRequest'] {
  const data = object(value);
  const url = text(data?.url, 2048);
  return data && Number.isSafeInteger(data.number) && /^https?:\/\//.test(url) ? { number: data.number as number, url } : null;
}

/** Reads the own work of a Work Item; null when nobody did it themselves or Unfold cannot read it. The name is the person's id until `seenBy` knows better. */
export function ownWork(value: unknown): OwnWork | null {
  const data = object(value);
  const by = text(data?.by, 256), branch = text(data?.branch, 512), startedAt = moment(data?.startedAt);
  if (!data || !by || !branch || !startedAt) return null;
  return {
    by, name: by, mine: false, branch, startedAt, pullRequest: pullRequest(data.pullRequest), reviewWhenOpened: data.reviewWhenOpened === true,
    reviewRequestedAt: moment(data.reviewRequestedAt), handedOverAt: moment(data.handedOverAt), canReview: data.canReview === true,
  };
}

/** Own work as one reader sees it: under the name Unfold knows the person by, and marked when it is the reader's own. */
export const seenBy = (own: OwnWork, readerId: string, nameOf: (id: string) => string | undefined): OwnWork => ({ ...own, name: nameOf(own.by) ?? own.by, mine: own.by === readerId });

/** Reads Ploeg's answer to a start or a command; null when Unfold cannot read it. */
export function ownWorkAnswer(value: Record<string, unknown>): OwnWorkAnswer | null {
  const data = object(value.ownWork);
  const own = ownWork(data);
  const workItemId = text(data?.workItemId, 20), team = text(data?.team, 128), state = text(data?.state, 32);
  if (!data || !own || !/^[1-9][0-9]*$/.test(workItemId) || !team || !state) return null;
  const target = object(data.target);
  const { name: _, mine: __, ...facts } = own;
  return {
    ...facts, workItemId, team, state, created: value.created === true, replayed: value.replayed === true,
    target: target && { forge: text(target.forge, 100), owner: text(target.owner, 512), repo: text(target.repo, 512), baseBranch: text(target.baseBranch, 512) },
  };
}

/** Whether a waiting Work Item waits on this reader: not while somebody works on it themselves, but their open pull request does, and so does the reader's own once a review sent it back. */
export function waitsOnReader(item: { state: string; ownWork?: OwnWork | null }): boolean {
  const stage = ownWorkStage(item);
  return stage === null || (item.ownWork!.mine ? asksItsPerson(item) : stage === 'open');
}

/** Ploeg's refusal of an own-work command in plain words, as status, code and message; null when Unfold has no better words than its own fallback. */
export function ownWorkRefused(status: number, code: string): { status: number; code: string; message: string } | null {
  const message = ownWorkRefusal(code);
  if (message) return { status, code, message };
  return status === 404 && !code || status === 405 ? { status: 501, code: 'ploeg_own_work_unsupported', message: older } : null;
}
