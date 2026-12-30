import { avatar, badge, disclosure, field, iconButton, menu, menuGroups, button, note, pageHeader, pageTabs, row, rows, segmented, cluster, sideNav, stack, tabs, toolbar, withSideNav } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Getting around', {
  about: 'Pages that belong together stand in a side list, or on one line when there are two to four. A segmented control filters one list. Tabs switch parts that are of equal weight; what a person can do without is a folded section instead.',
  uses: ['sideNav', 'withSideNav', 'pageTabs', 'segmented', 'tabs', 'menu', 'menuGroups', 'toolbar', 'disclosure'],
  page: true,
});

const settings = [
  { label: 'You', pages: [{ href: '#settings/preferences', label: 'Preferences', current: true }, { href: '#settings/notifications', label: 'Notifications' }] },
  { pages: [{ href: '#settings/connections', label: 'Connections' }] },
  { label: 'Workbench', pages: [{ href: '#settings/environment', label: 'Environment' }, { href: '#settings/scim', label: 'SCIM provisioning' }] },
];
const more = [button({ label: 'Pause' }), button({ label: 'Hand it to another agent' }), button({ label: 'Cancel this work', variant: 'danger-ghost' })];
const lanes = segmented({ label: 'Show', items: [{ id: 'needs', label: 'Needs you', count: 3, selected: true }, { id: 'review', label: 'Ready for review', count: 2 }, { id: 'runs', label: 'Running', count: 1 }, { id: 'closed', label: 'Closed' }] });

export const PagesInAList = story(() => withSideNav(sideNav({ id: 'story-nav', label: 'Settings', groups: settings }), stack([
  pageHeader({ title: 'Preferences', subtitle: 'How Unfold looks and behaves in this browser.' }),
  rows([row({ title: words.short, text: words.sentence }), row({ title: words.usual, text: words.sentence })], { framed: true }),
])));

export const PagesOnOneLine = story(() => pageTabs({ label: 'Agents', pages: [{ href: '#agents', label: 'Agents', current: true }, { href: '#agents/team', label: 'Team' }, { href: '#agents/results', label: 'Results' }] }));

export const OneFilter = story(() => stack([lanes, segmented({ label: 'Period', items: [{ id: '24h', label: '24 hours', href: '#insights', selected: true }, { id: '7d', label: '7 days', href: '#insights' }] })]));

export const PartsOfEqualWeight = story(() => tabs({ id: 'nav-tabs', label: 'What the session shows', items: [{ id: 'stream', label: 'Stream', icon: 'terminal', selected: true }, { id: 'changes', label: 'Changes', icon: 'code', count: 3 }, { id: 'checks', label: 'Checks', icon: 'check-circle', count: 1 }] }));

export const Toolbar = story(() => toolbar([field({ id: 'nav-team', label: 'Team', type: 'select', inline: true, options: [{ value: 'delivery', label: 'delivery', selected: true }, { value: 'research', label: 'research' }] }), lanes, '<span class="toolbar-spacer"></span>', iconButton({ icon: 'refresh', label: 'Refresh', variant: 'secondary' })]));

export const MoreToDo = {
  ...story(() => stack([menu({ items: more, align: 'start' }), menu({ items: more, label: 'More about Storefront', iconOnly: true, align: 'start' })])),
  play: ({ canvasElement }) => { canvasElement.querySelector('.menu').open = true; },
};

const account = [
  { items: rows([row({ title: 'Robin Vermeer', text: 'operator', lead: avatar({ name: 'Robin Vermeer' }) })]) },
  { items: segmented({ label: 'Menu theme', items: [{ id: 'system', label: 'System', icon: 'monitor', selected: true }, { id: 'light', label: 'Light', icon: 'sun' }, { id: 'dark', label: 'Dark', icon: 'moon' }] }) },
  { label: 'Your cards', items: [button({ label: 'Binder', icon: 'cards', variant: 'ghost', href: '#binder' }), button({ label: 'Packs', icon: 'pack', variant: 'ghost', href: '#packs' })] },
  { items: button({ label: 'Keyboard shortcuts', icon: 'keyboard', variant: 'ghost', kbd: '?' }) },
];

export const SeveralKindsInOneMenu = {
  ...story(() => cluster([menu({ label: 'Demo', face: badge({ label: 'Demo', style: 'outline' }), groups: [{ items: `<p>${words.sentence}</p>` }], align: 'start' }), menu({ id: 'nav-account', label: 'Account, Robin Vermeer', face: avatar({ name: 'Robin Vermeer' }), groups: account, align: 'start' })])),
  play: ({ canvasElement }) => { canvasElement.querySelector('#nav-account').open = true; },
};

export const TheSameWithoutAButton = story(() => menuGroups(account));

export const TechnicalDetails = story(() => stack([
  disclosure({ summary: 'What the agents read', body: note({ text: words.long }), open: true }),
  disclosure({ summary: 'Show the instructions', body: note({ text: words.sentence }), plain: true }),
]));
