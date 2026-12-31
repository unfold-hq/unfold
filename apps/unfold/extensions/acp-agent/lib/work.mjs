/** The prefix of an ACP session id that follows a Work Item, as `session/list` offers it and `session/resume` takes it. */
export const workSessionPrefix = 'unfold-work-';

/** The ACP session id `session/list` gives a Work Item. */
export function workSessionId(id) { return `${workSessionPrefix}${id}`; }

/** The Work Item id an ACP session id from `session/list` names, or null. */
export function workItemOfSession(sessionId) {
  const match = /^unfold-work-([1-9][0-9]{0,18})$/.exec(String(sessionId ?? ''));
  return match ? match[1] : null;
}

/** What the Work Item's Shifts spent in total, in US dollars. */
export function spentOf(detail) {
  return (Array.isArray(detail?.shifts) ? detail.shifts : []).reduce((sum, shift) => sum + (Number(shift?.spentUsd) || 0), 0);
}

/** The pull request link of a Work Item, or ''. */
export function pullRequestOf(item) {
  const url = String(item?.pullRequestUrl || item?.ownWork?.pullRequest?.url || item?.pullRequest?.url || item?.prUrl || '');
  return /^https?:\/\//.test(url) ? url : '';
}

/** The tracker task `board/42` names, or null for any other text. */
export function taskReference(text) {
  const [, source, id] = /^([a-z0-9-]{1,64})[/:#]([A-Za-z0-9_-]{1,128})$/.exec(String(text ?? '').trim()) ?? [];
  return source ? { source, id } : null;
}

/** The tracker task and Team a hand-off request names: `<source>/<task> to <team>`, `<source>:<task> <team>` or a bare task id. */
export function handOffRequest(text) {
  const match = /^(?:task\s+)?(\S+?)\s+(?:to\s+)?(?:team\s+)?([^\s.!?]{1,100})[.!?]?$/i.exec(String(text ?? '').trim());
  if (!match) return null;
  const named = taskReference(match[1]), bare = /^#?([A-Za-z0-9_-]{1,128})$/.exec(match[1]);
  return named || bare ? { source: named?.source ?? '', task: named?.id ?? bare[1], team: match[2] } : null;
}
