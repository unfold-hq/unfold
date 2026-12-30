import { button, count, kbd, matched, searchResults, searchWindow, statusLine } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Search window', {
  about: 'Where a person types to find a thing or run a command. The keyboard moves through the results while the field keeps the focus.',
  uses: ['searchWindow', 'searchResults', 'matched'],
});

const frame = id => searchWindow({ id, title: 'Search and commands', label: 'Search pages and Work Items', placeholder: 'Search or jump to…', help: 'Type a page or a Work Item.', closeAction: 'story-close', keys: [[['↑', '↓'], 'Move'], [['↵'], 'Open'], [['Esc'], 'Close']], tip: 'Paste a task link to open its Work Item' });
const filled = (id, groups, notice = '') => frame(id).replace(`id="${id}-list" role="listbox" aria-label="Results" tabindex="-1">`, `$&${searchResults(groups, { id })}`).replace(`id="${id}-notice" hidden>`, notice ? `id="${id}-notice">${notice}` : '$&');

const groups = [
  { label: 'Work Items', results: [
    { key: '105', icon: 'pull-request', tone: 'review', title: matched('Round half-cent totals consistently', [[0, 5]]), state: { label: 'Ready for review', tone: 'review' }, facts: ['#105', 'DEMO-5', 'delivery'], trail: '2 h ago', action: 'story-open' },
    { key: '106', icon: 'circle', title: matched(words.sentence), facts: ['#106', 'delivery'], action: 'story-open' },
  ] },
  { label: 'Go to', results: [
    { key: 'now', icon: 'inbox', title: 'Now', trail: [count(9, { tone: 'attention', label: '9 waiting on you' }), `<span aria-hidden="true">${kbd(['g', 'n'])}</span>`], action: 'story-open' },
    { key: 'connections', icon: 'link', above: 'Settings', title: 'Connections', action: 'story-open' },
    { key: 'notify', icon: 'bell', title: 'Desktop notifications', facts: ['Blocked for this site'], disabled: true },
  ] },
];

export const Found = story(() => filled('story-found', groups));
export const StillReading = story(() => filled('story-reading', [{ label: 'Work Items', note: 'Loading…', loading: true, results: [] }]));
export const PartlyRead = story(() => filled('story-notice', groups.slice(0, 1), `${statusLine({ text: 'Finished Runs could not be read. Results may be incomplete.', tone: 'attention', icon: 'alert' })}${button({ label: 'Retry', icon: 'refresh', size: 'sm' })}`));
