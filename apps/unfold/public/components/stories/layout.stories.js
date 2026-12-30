import { button, card, cluster, columns, figures, note, page, pageHeader, pageTabs, row, rows, section, sideNav, split, stack, withSideNav } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Layout', undefined, { page: true });

const items = (count, selected) => Array.from({ length: count }, (_, index) => row({ title: index % 2 ? words.usual : words.short, href: '#work', text: words.sentence, selected: index === selected }));

export const Page = story(() => page([
  pageHeader({ title: 'Projects', subtitle: 'Everything your team works on.', actions: button({ label: 'New project', variant: 'primary' }) }),
  section({ id: 'layout-now', title: 'Waiting for you', count: 2, body: rows(items(2), { framed: true }) }),
  section({ id: 'layout-rest', title: 'Agents at work', count: 3, description: 'You hear it when one needs you.', body: rows(items(3), { framed: true }) }),
]));

export const FoldedSections = story(() => page([
  section({ id: 'fold-facts', title: 'Delivery', body: note({ text: 'The pull request has no conflicts.' }) }),
  ...['What it cost', 'Every step', 'What the agents were told'].map((title, index) => section({ id: `fold-${index}`, title, fold: true, open: index === 1, note: ['US$ 1,24 of US$ 5,00', '4 steps, 2 tries', 'The task, two files and the project’s rules'][index], body: note({ text: 'Shown when a person opens it.' }) })),
]));

export const Settings = story(() => page([
  section({ id: 'form-a', title: 'Sign-in', body: rows(items(2), { framed: true }) }),
], { width: 'form' }));

export const Columns = story(() => columns([
  card({ title: 'Read', body: note({ text: 'Three columns when they fit, one on a phone.' }) }),
  card({ title: 'Build', body: note({ text: 'Three columns when they fit, one on a phone.' }) }),
  card({ title: 'Review', body: note({ text: 'Three columns when they fit, one on a phone.' }) }),
]));

export const ListWithDetail = story(() => split({
  list: rows(items(5, 1)),
  detail: stack([section({ title: words.usual, body: figures([{ label: 'Spent', value: 'US$ 1,24', means: 'Of US$ 5,00.' }, { label: 'Agent time', value: '42 min' }]) })], { gap: 'lg' }),
  open: true,
}));

export const ListWithoutDetail = story(() => split({ list: rows(items(3)), detail: note({ text: 'Choose a piece of work to see it here.' }) }));

export const Cluster = story(() => stack([
  cluster([button({ label: 'Merge', variant: 'primary' }), button({ label: 'Send back' })], { gap: 'sm' }),
  cluster([note({ text: 'Saved a minute ago' }), button({ label: 'Discard', variant: 'ghost' })], { align: 'between' }),
]));

const settings = [
  { label: 'You', pages: [{ href: '#settings/preferences', label: 'Preferences', current: true }, { href: '#settings/notifications', label: 'Notifications' }] },
  { pages: [{ href: '#settings/connections', label: 'Connections' }] },
  { label: 'Workbench', pages: [{ href: '#settings/environment', label: 'Environment' }, { href: '#settings/scim', label: 'SCIM provisioning' }] },
];

export const PagesBesideEachOther = story(() => withSideNav(sideNav({ id: 'story-nav', label: 'Settings', groups: settings }), stack([
  pageHeader({ title: 'Preferences', subtitle: 'How Unfold looks and behaves in this browser.' }),
  rows(items(2), { framed: true }),
])));

export const PagesOnOneLine = story(() => pageTabs({ label: 'Agents', pages: [{ href: '#agents', label: 'Agents', current: true }, { href: '#agents/team', label: 'Team' }, { href: '#agents/results', label: 'Results' }] }));
