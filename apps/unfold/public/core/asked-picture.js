import { escape } from './dom.js';

const pictureUrl = (workItemId, item) => `/api/ploeg/work-items/${encodeURIComponent(workItemId)}/context/${encodeURIComponent(item.id)}/picture`;

/**
 * The marked-up screenshot a Work Item started from, for whoever judges the result: the text of the task says that the
 * marks show it, so the picture belongs right under it. Empty for work that started without one.
 * @param {string} workItemId
 * @param {{ id: string, picture?: boolean }[]} [files] The context files of the Work Item; `picture` marks the ones Unfold can show.
 * @returns {string}
 */
export function askedPicture(workItemId, files = []) {
  return files.filter(item => item.picture).map(item => `<figure class="asked-picture" data-private><a href="${escape(pictureUrl(workItemId, item))}" target="_blank" rel="noopener" aria-label="Open the marked-up screenshot at full size (opens in a new tab)"><img src="${escape(pictureUrl(workItemId, item))}" alt="The screenshot this task is about, with the marks drawn on it"></a><figcaption>The agents have this picture too.</figcaption></figure>`).join('');
}
