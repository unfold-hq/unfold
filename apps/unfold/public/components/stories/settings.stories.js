import { button, card, controlRow, copyLine, field, rows, segmented, stateBadge, switchRow } from '../index.js';
import { meta, story } from './shared.js';

export default meta('Settings', {
  about: 'A setting is its name, what it does, and its control. A switch works at once and needs no Save button.',
  uses: ['controlRow', 'switchRow'],
});

const choose = (id, options) => `<select id="${id}">${options.map(option => `<option>${option}</option>`).join('')}</select>`;

export const SwitchesAndChoices = story(() => card({ title: 'Notifications', subtitle: 'What reaches you outside Unfold.', flush: true, body: rows([
  switchRow({ id: 's-ask', label: 'An agent asks something', hint: 'Work stands still until you answer.', checked: true }),
  switchRow({ id: 's-ready', label: 'A pull request is ready', hint: 'One message for each, never at night.' }),
  switchRow({ id: 's-off', label: 'Weekly summary', hint: 'An administrator turned mail off.', disabled: true }),
  controlRow({ id: 's-from', label: 'Quiet from', hint: 'Messages wait until the morning.', control: choose('s-from', ['20:00', '21:00', '22:00']) }),
  controlRow({ label: 'Theme', control: segmented({ label: 'Theme', items: [{ id: 'system', label: 'System', selected: true }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }] }) }),
  controlRow({ label: 'Sign out everywhere', hint: 'Every browser and editor asks for your password again.', control: button({ label: 'Sign out', variant: 'danger-ghost', size: 'sm' }) }),
]) }));

export const Connection = story(() => card({ title: 'GitHub', actions: stateBadge('working'), flush: true, body: rows([
  controlRow({ label: 'Repositories', hintHtml: '12 repositories, checked <time datetime="2026-10-18T07:30:00Z">an hour ago</time>.', control: button({ label: 'Choose', size: 'sm' }) }),
  controlRow({ label: 'Webhook address', extra: copyLine({ text: 'https://unfold.example.org/api/webhooks/github' }) }),
]) }));

export const NarrowField = story(() => rows([
  controlRow({ label: 'Budget for one piece of work', hint: 'Work stops when it is spent.', control: field({ id: 's-budget', label: 'Budget', labelHidden: true, type: 'money', value: 5, width: 'xs' }) }),
], { framed: true }));
