import { componentStories } from '../../components/stories/index.js';

export { renderStory, storyNames } from '../../components/stories/render.js';

/**
 * Every live story file, by the name the workbench and the story checks use. A story's id is `<file>--<export>`.
 * @type {Record<string, () => Promise<object>>}
 */
export const storyFiles = {
  ...componentStories,
  'run-health': () => import('./run-health.stories.js'),
  'clear-page': () => import('./clear-page.stories.js'),
  'agent-card': () => import('./agent-card.stories.js'),
  'refine': () => import('./refine.stories.js'),
  'time-picker': () => import('../../controls/stories/time-picker.stories.js'),
};
