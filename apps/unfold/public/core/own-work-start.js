import { startRequestId } from './start-request.js';

/**
 * @typedef {{ kind: 'item', id: string, title: string, branch?: string } | { kind: 'task', source: string, id: string, title: string } | { kind: 'text', title: string, brief: string, team?: string, target?: string }} OwnWorkFrom
 * What a person takes on: a Work Item agents stopped on, a tracker task, or what they wrote in Start work.
 * @typedef {{ team?: string, target?: string, branch: string, reviewWhenOpened: boolean }} OwnWorkDraft
 */

/** The Team and repository the dialog sends: what the person chose, else what the task or their Start work form says, else the only one there is. */
export function ownWorkWhere(options, from, draft) {
  const known = key => options?.targets.some(target => target.key === key);
  const only = options?.targets.length === 1 ? options.targets[0].key : '';
  const team = [draft.team, from.team, options?.team].find(name => name && options?.teams.includes(name)) ?? options?.teams[0] ?? '';
  return { team, target: [draft.target, from.target, options?.target].find(known) ?? only };
}

/** Whether the dialog can be sent: a Work Item always, other work once the Team and repositories are read. */
export const ownWorkSendable = ({ from, options }) => from.kind === 'item' || Boolean(options && !options.message);

/**
 * What the dialog sends to `POST /api/ploeg/own-work`.
 * @param {OwnWorkFrom} from
 * @param {OwnWorkDraft} draft
 * @param {{ team: string, target: string }} where
 */
export function ownWorkBody(from, draft, where) {
  const branch = draft.branch.trim();
  const asked = { ...(branch ? { branch } : {}), ...(draft.reviewWhenOpened ? { reviewWhenOpened: true } : {}) };
  if (from.kind === 'item') return { workItemId: from.id, ...asked };
  if (from.kind === 'task') return { task: { source: from.source, id: from.id }, ...where, ...asked };
  return { title: from.title, brief: from.brief, ...where, ...asked };
}

/** The request id of one press of "Take it on", readable like that of started work. */
export const ownWorkRequestId = (from, unique) => startRequestId(from.title, unique);

/** The note after work was taken on, with the branch to work on. */
export const ownWorkStarted = ({ branch }) => `You’re on it. Your branch is ${branch}.`;
