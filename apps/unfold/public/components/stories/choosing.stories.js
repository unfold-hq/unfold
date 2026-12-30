import { button, choices, densityPicture, pickList, pickTrail, stack, themePicture } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Choosing', {
  about: 'A long list to choose from, one level at a time. For two to five answers use choices, with a picture where words fall short.',
  uses: ['pickList', 'pickTrail', 'themePicture', 'densityPicture'],
});

const repositories = [
  { icon: 'branch', title: 'acme/storefront', action: 'story', note: 'Also in Storefront' },
  { icon: 'branch', title: words.repository, action: 'story' },
  { icon: 'branch', title: 'acme/archive', disabled: true, note: 'Read only' },
];

export const PickOne = story(() => pickList({ label: 'Repositories', items: repositories, foot: button({ label: 'Show more', size: 'sm', variant: 'ghost' }) }));
export const PickSeveral = story(() => pickList({ label: 'Repositories', items: ['acme/storefront', words.repository, 'acme/tools'].map((title, index) => ({ title, note: index === 2 ? 'Connected' : '', check: { value: title, checked: index !== 1 } })) }));
export const WalkTheTracker = story(() => pickList({
  label: 'Lists', head: pickTrail({ label: 'Where you are in ClickUp', steps: [{ title: 'Acme', action: 'story' }, { title: 'Webshop', action: 'story' }, { title: 'Sprints' }] }),
  items: [{ icon: 'folder', title: 'Sprint 12', action: 'story', opens: true }, { icon: 'list', title: 'Bugs', action: 'story' }],
}));
export const NothingToPick = story(() => pickList({ label: 'Lists', items: [], empty: 'This Space has no List your account can see.' }));
export const Pictures = story(() => stack([
  choices({ name: 'story-theme', legend: 'Theme', look: 'tiles', value: 'system', options: ['system', 'light', 'dark'].map(value => ({ value, label: value === 'system' ? 'System' : value === 'light' ? 'Light' : 'Dark', pictureHtml: themePicture(value) })) }),
  choices({ name: 'story-density', legend: 'Density', look: 'tiles', value: 'comfortable', options: [{ value: 'comfortable', label: 'Comfortable', pictureHtml: densityPicture('comfortable') }, { value: 'compact', label: 'Compact', pictureHtml: densityPicture('compact') }] }),
], { gap: 'lg' }));
