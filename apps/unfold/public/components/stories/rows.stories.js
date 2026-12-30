import { icon } from '../../core/icons.js';
import { avatar, badge, button, card, chip, listRow, note, openRow, row, rows, stateBadge, statusLine } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Lists', {
  about: 'One line for each thing: what it is, one sentence about it, and when. It opens in place, so nobody loses their place.',
  uses: ['rows', 'row', 'openRow', 'listRow'],
});

const facts = [words.repository, 'Codex', 'US$ 0,84'];
const tick = '<time datetime="2026-10-18T07:30:00Z">12 min ago</time>';

export const Work = story(() => rows([
  row({ id: 'r-1', title: words.usual, href: '#work/1', icon: 'eye', tone: 'review', text: 'Ready for your review.', meta: facts, time: tick, controls: button({ label: 'Review', size: 'sm' }) }),
  row({ id: 'r-2', title: words.long, href: '#work/2', live: true, text: words.sentence, meta: facts, time: tick }),
  row({ id: 'r-3', title: words.short, href: '#work/3', icon: 'alert', tone: 'attention', text: 'The agent asks which address it has to use.', meta: facts, time: tick, unread: true, badge: badge({ label: 'New', size: 'sm' }) }),
  row({ id: 'r-4', title: words.short, href: '#work/4', icon: 'check', text: 'Merged.', time: tick, selected: true }),
], { label: 'Work' }));

export const InACard = story(() => card({ title: 'Work', count: 2, flush: true, body: rows([
  row({ title: words.short, href: '#work/1', text: 'Ready for your review.', time: tick }),
  row({ title: words.usual, href: '#work/2', text: words.sentence, time: tick }),
]) }));

export const Framed = story(() => rows([
  row({ title: words.short, href: '#work/1', time: tick }),
  row({ title: words.usual, href: '#work/2', time: tick }),
], { framed: true }));

export const OpensThroughTheScreen = story(() => rows([
  row({ id: 'x-1', title: 'Checked the tests', icon: 'check', text: '1.240 passed.', time: '4 min', expand: { action: 'fold', data: { id: 'x-1' } } }),
  row({ id: 'x-2', title: 'Reviewed the change', icon: 'x', tone: 'danger', text: 'Two findings.', time: '6 min', open: true, more: note({ text: 'The confirmation mail still shows the old date, and the test for it is missing.' }), expand: { action: 'fold', data: { id: 'x-2' } } }),
]));

export const OpensByItself = story(() => rows([
  openRow({ id: 'o-1', title: 'What was asked', text: words.usual, body: note({ text: words.long }), remembered: true }),
  openRow({ id: 'o-2', title: 'Second try', icon: 'check', text: 'Built and checked in 12 minutes.', time: '12 min', open: true, meta: ['Codex', 'US$ 0,84'], body: statusLine({ text: 'The tests pass.' }) }),
  openRow({ id: 'o-3', title: 'First try', icon: 'x', tone: 'danger', badge: badge({ label: 'Stopped', tone: 'danger', size: 'sm' }), text: 'The machine went away.', time: '3 min', body: note({ text: 'Nothing was lost.' }) }),
]));

export const People = story(() => rows([
  row({ title: 'Sam de Vries', lead: avatar({ name: 'Sam de Vries' }), text: 'Administrator', time: tick, controls: button({ label: 'Change', size: 'sm' }) }),
  row({ title: 'Reviewer', lead: avatar({ name: 'Reviewer', kind: 'agent' }), text: 'Reads every change before a person does.', badge: stateBadge('working') }),
]));

export const WholeLineOpens = story(() => [
  listRow({ href: '#work/1', title: words.usual, lead: icon('pull-request'), tone: 'review', meta: chip({ label: words.repository, icon: 'branch' }), trail: tick, selected: true }),
  listRow({ href: '#work/2', title: words.short, lead: icon('alert'), tone: 'attention', meta: 'The agent asks which address it has to use.', trail: tick, data: { unread: true } }),
].join(''));

export const Empty = story(() => rows([], { empty: 'Nothing waits for you.' }));
export const EmptyFramed = story(() => rows([], { empty: 'Nothing waits for you.', framed: true }));
