/**
 * The story files of the shared components, in the order the style guide lists them. A story's id is `<file>--<export>`.
 * @type {Record<string, () => Promise<object>>}
 */
export const componentStories = {
  'layout': () => import('./layout.stories.js'),
  'navigation': () => import('./navigation.stories.js'),
  'standing': () => import('./standing.stories.js'),
  'rows': () => import('./rows.stories.js'),
  'action-list': () => import('./action-list.stories.js'),
  'steps': () => import('./steps.stories.js'),
  'timed-steps': () => import('./timed-steps.stories.js'),
  'agent-build': () => import('./agent-build.stories.js'),
  'agents': () => import('./agents.stories.js'),
  'evidence': () => import('./evidence.stories.js'),
  'change': () => import('./change.stories.js'),
  'pictures': () => import('./pictures.stories.js'),
  'cards': () => import('./cards.stories.js'),
  'data': () => import('./data.stories.js'),
  'printed': () => import('./printed.stories.js'),
  'forms': () => import('./forms.stories.js'),
  'choosing': () => import('./choosing.stories.js'),
  'settings': () => import('./settings.stories.js'),
  'dialogs': () => import('./dialogs.stories.js'),
  'search': () => import('./search.stories.js'),
  'panels': () => import('./panels.stories.js'),
  'sources': () => import('./sources.stories.js'),
  'conversation': () => import('./conversation.stories.js'),
  'buttons': () => import('./buttons.stories.js'),
  'status': () => import('./status.stories.js'),
  'messages': () => import('./messages.stories.js'),
  'text': () => import('./text.stories.js'),
};
