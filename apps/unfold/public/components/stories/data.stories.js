import { badge, dl, emptyState, foldCard, meter, stack, stat, stateBadge, table, timeAgo, timeAt } from '../index.js';
import { icon } from '../../core/icons.js';
import { meta, story, words } from './shared.js';

export default meta('Facts and numbers', {
  about: 'Facts stand in a list with their names. A table is for more than four numbers for each thing. What is not known says so and is never zero.',
  uses: ['dl', 'table', 'meter', 'stat', 'foldCard', 'timeAgo', 'timeAt'],
});

const minutesAgo = minutes => new Date(Date.now() - minutes * 60_000).toISOString();
const columns = [{ key: 'run', label: 'Run' }, { key: 'role', label: 'Role' }, { key: 'state', label: 'State' }, { key: 'spend', label: 'Spend', numeric: true }, { key: 'took', label: 'Took', numeric: true }];
const runs = [
  { run: '<span class="mono">41</span>', role: 'Builder', state: stateBadge('run:running'), spend: 'US$ 0,42', took: '4 min' },
  { run: '<span class="mono">40</span>', role: 'Reviewer', state: badge({ tone: 'attention', glyph: 'alert', label: 'Asks for changes' }), spend: 'US$ 1,07', took: '12 min' },
  { run: '<span class="mono">39</span>', role: 'Builder', state: badge({ tone: 'danger', glyph: 'x-circle', label: 'Failed' }), spend: '<span class="subtle">Not reported</span>', took: '45 s' },
];

export const Facts = story(() => dl([['Repository', words.repository], ['Agent', 'Codex'], ['Started by', 'Sam de Vries'], ['Changed', timeAgo(minutesAgo(5))], ['Pull request', null]]));

export const FactsInRows = story(() => dl([['Branch', '<span class="mono">unfold/work-item-101</span>'], ['Held by', 'worker-3 until 21:40'], ['Made', timeAt('2026-09-28T08:12:00Z')]], { rows: true }));

export const Table = story(() => table({ caption: 'Runs', columns, rows: runs }));

export const CompactTable = story(() => table({ caption: 'Runs, compact', columns, rows: runs, compact: true }));

export const TableWithNothing = story(() => table({ caption: 'Runs, none', columns, rows: [], empty: emptyState({ icon: 'runs', title: 'No Runs in these 7 days', compact: true }) }));

export const Budget = story(() => stack([
  meter({ settled: 1.24, reserved: 0.5, authorized: 5 }),
  meter({ settled: 4.7, authorized: 5 }),
  meter({ settled: 6, authorized: 5 }),
  meter({ settled: null, authorized: 5 }),
  meter({ settled: 1.24, authorized: null }),
  meter({ demo: true, authorized: 5 }),
], { gap: 'lg' }));

export const Tiles = story(() => `<div class="stat-row">${stat({ label: 'Waiting on you', value: 5, detail: '2 ready for review, 3 need you', href: '#now', tone: 'attention', icon: 'alert' })}${stat({ label: 'Running', value: 2, detail: 'In 2 Teams', tone: 'live', icon: 'runs' })}${stat({ label: 'Spent in 24 hours', value: 'US$ 12,40', detail: '2 Runs not reported', icon: 'coins' })}${stat({ label: 'Reviews', value: '—', quiet: true, detail: 'None yet' })}</div>`);

export const CardThatFolds = story(() => stack([
  foldCard({ id: 'data-fold-open', title: 'Rules for every agent', icon: 'list', total: 3, note: 'Read before every Run', body: dl([['1', 'Write a test first.'], ['2', 'Never change the invoice numbers.']], { rows: true }), open: true }),
  foldCard({ id: 'data-fold', title: 'Files', icon: 'folder', total: 1, body: dl([['1', 'price-list.csv']], { rows: true }) }),
]));

export const WhatHappened = story(() => `<ol class="timeline">${[['success', 'check-circle', 'The builder opened a pull request', '2026-09-30T08:42:00Z'], ['attention', 'alert', 'The reviewer asked for changes', '2026-09-30T09:05:00Z'], ['live', '', 'The builder works on them', '2026-09-30T09:20:00Z']].map(([tone, glyph, title, at]) => `<li class="timeline-item" data-tone="${tone}"><span class="timeline-marker">${glyph ? icon(glyph) : ''}</span><div class="timeline-content"><span class="timeline-title">${title}</span><span class="timeline-meta">${timeAt(at)}</span></div></li>`).join('')}</ol>`);
