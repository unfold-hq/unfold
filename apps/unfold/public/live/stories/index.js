/**
 * Every live story file, by the name the workbench and the story checks use. A story's id is `<file>--<export>`.
 * @type {Record<string, () => Promise<object>>}
 */
export const storyFiles = {
  'layout': () => import('../../components/stories/layout.stories.js'),
  'rows': () => import('../../components/stories/rows.stories.js'),
  'settings': () => import('../../components/stories/settings.stories.js'),
  'forms': () => import('../../components/stories/forms.stories.js'),
  'standing': () => import('../../components/stories/standing.stories.js'),
  'evidence': () => import('../../components/stories/evidence.stories.js'),
  'steps': () => import('../../components/stories/steps.stories.js'),
  'choosing': () => import('../../components/stories/choosing.stories.js'),
  'change': () => import('../../components/stories/change.stories.js'),
  'panels': () => import('../../components/stories/panels.stories.js'),
  'dialogs': () => import('../../components/stories/dialogs.stories.js'),
  'conversation': () => import('../../components/stories/conversation.stories.js'),
  'signals': () => import('../../components/stories/signals.stories.js'),
  'run-health': () => import('./run-health.stories.js'),
  'clear-page': () => import('./clear-page.stories.js'),
  'agent-card': () => import('./agent-card.stories.js'),
  'refine': () => import('./refine.stories.js'),
  'action-list': () => import('../../components/stories/action-list.stories.js'),
  'time-picker': () => import('../../controls/stories/time-picker.stories.js'),
};

/**
 * Renders one story the way Storybook's HTML renderer would: the meta's `render` with the merged args, wrapped by its
 * decorators. Returns the markup, the merged story description and the story's `play` function, which the workbench
 * runs after the markup is in the page to make it act and to drive and assert an interaction.
 * @param {object} module A story file's module.
 * @param {string} name The story's export name.
 * @param {object} [overrides] Args that replace the story's own.
 * @returns {{ html: string, args: object, title: string, parameters: object, play: Function|null }}
 */
export function renderStory(module, name, overrides = {}) {
  const fileMeta = module.default;
  const story = module[name];
  if (!fileMeta || !story || name === 'default') throw new Error(`No story ${name} in ${fileMeta?.title ?? 'this file'}`);
  const args = { ...fileMeta.args, ...story.args, ...overrides };
  const render = story.render ?? fileMeta.render;
  const decorators = [...(story.decorators ?? []), ...(fileMeta.decorators ?? [])];
  const html = decorators.reduce((inner, decorate) => () => decorate(inner, { args }), () => render(args))();
  return { html, args, title: `${fileMeta.title}/${story.name ?? name}`, parameters: { ...fileMeta.parameters, ...story.parameters }, play: story.play ?? fileMeta.play ?? null };
}

/** The export names of a story file that are stories. */
export const storyNames = module => Object.keys(module).filter(name => name !== 'default' && /^[A-Z]/.test(name));
