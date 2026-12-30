import { changeRequest } from '../../core/change-request.js';
import { escape, safeUrl } from '../../core/dom.js';
import { originOf } from '../../live/work-view.js';
import { outLink } from './parts.js';
import { prLink, repoName } from './records.js';

/** The quiet facts under a Work Item's title: where it came from, the repository, the Team and its pull request. */
export function headingMeta(detail, session = null) {
  const { item } = detail;
  const task = item.provider === 'manual' ? '' : safeUrl(item.url);
  const { label } = originOf(detail, session);
  const pullRequest = safeUrl(prLink(detail));
  return [
    task ? outLink(task, escape(label), 'tracker') : escape(label), item.target ? escape(`${repoName(item.target)}${item.target.baseBranch ? ` into ${item.target.baseBranch}` : ''}`) : '',
    item.team ? `Team ${escape(item.team)}` : '', pullRequest ? outLink(pullRequest, escape(changeRequest(pullRequest).name)) : '',
  ].filter(Boolean).map(fact => `<span>${fact}</span>`);
}
