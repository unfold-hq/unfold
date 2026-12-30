import { avatar, badge, callout, chip, cluster, count, disclosure, dl, emptyState, errorCodeNote, iconButton, kbd, meter, note, pageHeader, segmented, skeleton, stack, stateBadge, table, tabs, button } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Small parts');

const tones = ['neutral', 'live', 'attention', 'review', 'success', 'danger', 'severe'];

export const Buttons = story(() => stack([
  cluster([button({ label: 'Merge', variant: 'primary' }), button({ label: 'Send back' }), button({ label: 'Skip', variant: 'ghost' }), button({ label: 'Delete', variant: 'danger' }), button({ label: 'Remove', variant: 'danger-ghost' })]),
  cluster([button({ label: 'Save', busy: true, variant: 'primary' }), button({ label: 'Save', disabled: true }), button({ label: 'Open GitLab', href: 'https://gitlab.com', external: true }), button({ label: 'Download', icon: 'download', href: '/robots.txt', download: 'unfold.csv' }), iconButton({ icon: 'more', label: 'More' })]),
  cluster(['xs', 'sm', 'md', 'lg'].map(size => button({ label: size, size }))),
]));

export const Badges = story(() => stack([
  cluster(tones.map(tone => badge({ label: tone, tone, glyph: 'circle' }))),
  cluster(['working', 'queued', 'done'].map(state => stateBadge(state))),
  cluster([chip({ label: words.repository, icon: 'branch' }), chip({ label: 'Labs', tone: 'review' }), `<span>Work${count(12)}</span>`]),
]));

export const Notices = story(() => stack([
  note({ text: 'These figures are a minute old.', icon: 'clock' }),
  callout({ tone: 'attention', title: 'GitLab does not answer', body: '<p>New work waits until it does. Nothing is lost.</p>', actions: button({ label: 'Try again', size: 'sm' }) }),
  callout({ tone: 'danger', title: 'This was not saved', body: `<p>Someone changed it meanwhile.</p>${errorCodeNote('stale_version')}` }),
  callout({ body: '<p>This is the demo: no model is called and nothing is spent.</p>' }),
]));

export const PageHeading = story(() => pageHeader({ title: words.usual, subtitle: words.repository, meta: stateBadge('working'), actions: button({ label: 'Open pull request' }) }));

export const Empty = story(() => emptyState({ icon: 'inbox', title: 'Nothing waits for you', body: '<p>Agents work on three things. You hear it here when one needs you.</p>', actions: button({ label: 'See what they do' }) }));

export const Loading = story(() => stack([skeleton({ rows: 3 }), skeleton({ rows: 2, variant: 'text' })], { gap: 'lg' }));

export const FactsAndTable = story(() => stack([
  dl([['Repository', words.repository], ['Agent', 'Codex'], ['Started by', 'Sam de Vries']]),
  dl([['Repository', words.repository], ['Agent', 'Codex']], { rows: true }),
  table({ caption: 'Spend', columns: [{ key: 'agent', label: 'Agent' }, { key: 'work', label: 'Work', numeric: true }, { key: 'spent', label: 'Spent', numeric: true }], rows: [{ agent: 'Codex', work: '14', spent: 'US$ 18,40' }, { agent: 'OpenHands', work: '6', spent: 'US$ 6,20' }] }),
], { gap: 'lg' }));

export const Switching = story(() => stack([
  tabs({ id: 'sp-tabs', label: 'Work', items: [{ id: 'open', label: 'Open', count: 4, selected: true }, { id: 'done', label: 'Done' }] }),
  segmented({ label: 'Show', items: [{ id: 'talk', label: 'Conversation', selected: true }, { id: 'work', label: 'Work', count: 3 }] }),
  disclosure({ summary: 'What the agents read', body: note({ text: words.long }), open: true }),
]));

export const MeterAndPeople = story(() => stack([
  meter({ settled: 1.24, reserved: 0.5, authorized: 5 }), meter({ authorized: 5 }), meter({ settled: 6, authorized: 5 }),
  cluster([avatar({ name: 'Sam de Vries' }), avatar({ name: 'Reviewer', kind: 'agent' }), kbd(['Ctrl', 'K'])]),
], { gap: 'lg' }));
