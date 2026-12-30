import { state } from '../core/state.js';
import { openPage } from '../core/navigation.js';
import { escape, renderHtml } from '../core/dom.js';
import { foundations } from '../core/design-foundations.js';
import { applyAppearance } from '../core/prefs.js';
import { failureCallout, failureOf } from '../core/failure.js';
import { cluster, segmented, section, sideNav, skeleton, stack } from '../core/ui.js';
import { componentStories } from '../components/stories/index.js';
import { renderStory, storyNames, storyWords } from '../components/stories/render.js';
import { shell } from '../shell.js';

const guide = { page: '', groups: null, error: null, previewing: false, listening: false };
const address = page => page ? `design/${page}` : 'design';
const groupName = module => module.default.title.replace('Components/', '');

/** Whether a hash names a page of the style guide, and which one. */
export function guidePage(hash) {
  const found = /^design(?:\/([a-z-]+))?$/.exec(hash);
  if (!found) return null;
  const [, page = ''] = found;
  return foundations.some(({ id }) => id === page) || Object.hasOwn(componentStories, page) ? { page } : null;
}

/** A page of the guide holds one `h1`, its own, and keeps the focus: a sample's heading steps down and its button does not take the focus. */
const asSample = html => html.replaceAll(/<(\/?)h1\b/g, '<$1h2').replaceAll(' autofocus', '');

/** Every state of one group of components, as its stories draw them. */
export function groupMarkup(file, module) {
  const { uses } = module.default.parameters;
  const named = uses.length ? `<p class="design-uses">${uses.map(name => `<code>${escape(name)}</code>`).join(' ')}</p>` : '';
  const drawn = storyNames(module).map(name => ({ name, ...renderStory(module, name) })).filter(({ parameters }) => parameters.guide !== false);
  return named + drawn.map(({ name, html }) => section({ id: `design-${file}-${name}`, title: storyWords(name), body: `<div class="design-sample">${asSample(html)}</div>` })).join('');
}

function sideMarkup() {
  const link = (id, label) => ({ href: `#${address(id)}`, label, current: id === guide.page });
  const groups = Object.entries(guide.groups ?? {}).map(([file, module]) => link(file, groupName(module)));
  return sideNav({ id: 'design-nav', label: 'Style guide', groups: [{ label: 'Foundations', pages: foundations.map(({ id, label }) => link(id, label)) }, { label: 'Components', pages: groups }] });
}

function previewMarkup() {
  const { theme = 'system', density = 'comfortable' } = document.documentElement.dataset;
  const items = (now, choices) => choices.map(([id, label]) => ({ id, label, selected: id === now }));
  return cluster([
    segmented({ label: 'Preview theme', action: 'design-theme', items: items(theme, [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]) }),
    segmented({ label: 'Preview density', action: 'design-density', items: items(density, [['comfortable', 'Comfortable'], ['compact', 'Compact']]) }),
  ], { gap: 'md' });
}

function bodyMarkup(foundation) {
  if (foundation) return foundation.draw();
  if (guide.error) return failureCallout({ title: 'Could not read the components', failure: guide.error, action: 'design-again' });
  return guide.groups ? groupMarkup(guide.page, guide.groups[guide.page]) : skeleton({ rows: 6 });
}

function renderDesign() {
  const foundation = foundations.find(({ id }) => id === guide.page);
  const group = guide.groups?.[guide.page];
  const title = foundation?.title ?? (group ? groupName(group) : 'Components');
  const subtitle = foundation?.about ?? group?.default.parameters.about;
  renderHtml(shell(`<div class="design-page">${stack([previewMarkup(), bodyMarkup(foundation)], { gap: 'xl' })}</div>`, { title, documentTitle: `${foundation?.label ?? title}, style guide`, subtitle, side: sideMarkup() }));
  applyDemoValues();
}

function applyDemoValues() {
  for (const element of document.querySelectorAll('[data-demo-var]')) element.style.setProperty('--demo', `var(--${element.dataset.demoVar})`);
  for (const element of document.querySelectorAll('[data-demo-size]')) {
    element.style.setProperty('--demo-size', `var(--text-${element.dataset.demoSize})`);
    element.style.setProperty('--demo-leading', `var(--leading-${element.dataset.demoSize})`);
  }
}

async function readGroups() {
  guide.error = null;
  try { guide.groups = Object.fromEntries(await Promise.all(Object.entries(componentStories).map(async ([file, load]) => [file, await load()]))); }
  catch (error) { guide.error = failureOf(error); }
  if (state.view === 'design') renderDesign();
}

/** A sample shows how a link looks and answers to the pointer; it leads nowhere. */
function keepOnThePage(event) {
  if (state.view === 'design' && event.target.closest('.design-sample a[href]')) event.preventDefault();
}

function listenOnce() {
  if (guide.listening) return;
  guide.listening = true;
  document.addEventListener('click', keepOnThePage, true);
}

async function enterDesign({ page }) {
  guide.page = page;
  listenOnce();
  await openPage('design');
  if (!guide.groups) await readGroups();
}

function restoreOnLeave() {
  if (guide.previewing) return;
  guide.previewing = true;
  globalThis.addEventListener('hashchange', function restore() {
    if (guidePage(location.hash.slice(1))) return;
    globalThis.removeEventListener('hashchange', restore);
    guide.previewing = false;
    applyAppearance();
  });
}

function preview(attribute, value, saved) {
  restoreOnLeave();
  if (value === saved) delete document.documentElement.dataset[attribute];
  else document.documentElement.dataset[attribute] = value;
  renderDesign();
}

/** The living style guide at `#design`: what every component is made of, and each component in every state it has. */
export default {
  id: 'design',
  match: guidePage,
  enter: enterDesign,
  render: renderDesign,
  actions: {
    'design-theme': element => preview('theme', element.dataset.id, 'system'),
    'design-density': element => preview('density', element.dataset.id, 'comfortable'),
    'design-again': readGroups,
  },
};
