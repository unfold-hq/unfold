import { button, cluster, iconButton, kbd, keySequence } from '../index.js';
import { meta, story } from './shared.js';

export default meta('Buttons', {
  about: 'A screen has at most one primary button, for the thing a person most likely came to do. A button says what happens. Danger is for what cannot be undone.',
  uses: ['button', 'iconButton', 'kbd', 'keySequence'],
});

export const Kinds = story(() => cluster([button({ label: 'Merge', variant: 'primary' }), button({ label: 'Send back' }), button({ label: 'Skip', variant: 'ghost' }), button({ label: 'Delete', variant: 'danger' }), button({ label: 'Remove', variant: 'danger-ghost' })]));

export const BusyAndOff = story(() => cluster([button({ label: 'Merging', busy: true, variant: 'primary' }), button({ label: 'Refreshing', busy: true }), button({ label: 'Merge', disabled: true, variant: 'primary' }), button({ label: 'Send back', disabled: true })]));

export const Links = story(() => cluster([button({ label: 'Open Work Item', href: '#design', icon: 'arrow' }), button({ label: 'Open GitLab', href: 'https://gitlab.com', external: true }), button({ label: 'Download', icon: 'download', href: '/robots.txt', download: 'unfold.csv' }), button({ label: 'Open in VS Code', icon: 'code', href: 'vscode://unfold-hq.unfold-workbench', opensApp: true }), button({ label: 'Unsafe address', href: 'javascript:alert(1)' })]));

export const Sizes = story(() => cluster([['xs', 'Extra small'], ['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']].map(([size, label]) => button({ label, size }))));

export const OnlyAGlyph = story(() => cluster([iconButton({ icon: 'x', label: 'Close' }), iconButton({ icon: 'more', label: 'More', variant: 'secondary' }), iconButton({ icon: 'copy', label: 'Copy the link', variant: 'secondary', size: 'sm' }), iconButton({ icon: 'eye', label: 'Show the password', pressed: true })]));

export const WithAKey = story(() => cluster([button({ label: 'New session', variant: 'primary', icon: 'plus', kbd: 'N' }), button({ label: 'Search', icon: 'search', kbd: ['Ctrl', 'K'] }), kbd(['Ctrl', 'K']), keySequence([kbd('g'), kbd('n')], 'then')]));

export const LongWordsInLittleRoom = story(() => `<div class="columns" data-min="sm">${button({ label: 'Give it US$ 5,00 more and let the same agent go on' })}</div>`);
