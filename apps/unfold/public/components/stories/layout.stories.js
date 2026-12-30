import { button, card, cluster, columns, figures, inView, note, page, pageHeader, row, rows, section, segmented, split, stack, stateBadge, withBeside } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Page and sections', {
  about: 'A screen is a title and a few sections. Distance shows what belongs together; a card is only for something that stands apart.',
  uses: ['pageHeader', 'page', 'section', 'stack', 'cluster', 'columns', 'split', 'withBeside', 'inView', 'card'],
  page: true,
});

const items = (count, selected) => Array.from({ length: count }, (_, index) => row({ title: index % 2 ? words.usual : words.short, href: '#work', text: words.sentence, selected: index === selected }));

export const Heading = story(() => pageHeader({ title: words.usual, subtitle: words.repository, meta: stateBadge('awaiting_review'), actions: button({ label: 'Open pull request', external: true, href: 'https://example.org/pulls/42' }) }));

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

export const StaysInView = story(() => inView({ shown: [card({ title: 'What you change', body: '<p>It stays in view while you go through the settings beside it.</p>' }), note({ text: 'A sample.' })], body: [section({ title: 'All work', count: 6, body: rows(items(6)) })] }));
export const ListWithoutDetail = story(() => split({ list: rows(items(3)), detail: note({ text: 'Choose a piece of work to see it here.' }) }));

export const Cluster = story(() => stack([
  cluster([button({ label: 'Merge', variant: 'primary' }), button({ label: 'Send back' })], { gap: 'sm' }),
  cluster([note({ text: 'Saved a minute ago' }), button({ label: 'Discard', variant: 'ghost' })], { align: 'between' }),
]));
export const WithSomethingBeside = story(() => withBeside({
  main: section({ title: 'Conversation', level: 3, body: note({ text: 'What a person reads or writes in keeps the width of a line of text.' }) }), mainLabel: 'Conversation',
  beside: section({ title: 'Work', level: 3, body: rows(items(3)) }), besideLabel: 'Work',
  chooser: segmented({ label: 'Show', items: [{ id: 'talk', label: 'Conversation', selected: true }, { id: 'work', label: 'Work', count: 3 }] }),
}));
