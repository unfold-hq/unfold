import { state } from '../core/state.js';
import { announce, escape } from '../core/dom.js';
import { configureFormat, dateTime, money } from '../core/format.js';
import { prefs, applyAppearance } from '../core/prefs.js';
import { live } from '../core/live.js';
import { attention } from '../core/attention.js';
import { keyLabel } from '../core/keys.js';
import { language, offeredLanguages, openIn } from '../core/language.js';
import { button, card, choices, cluster, controlRow, densityPicture, kbd, note, rows, stack, switchRow, themePicture } from '../components/index.js';
import { render } from '../core/navigation.js';
import { renderSettings } from './settings-page.js';

const sample = new Date(2026, 8, 30, 21, 30);
const spoken = { theme: { system: 'System theme', light: 'Light theme', dark: 'Dark theme' }, density: { comfortable: 'Comfortable density', compact: 'Compact density' }, format: { nl: 'Dutch number and date format', browser: 'Browser number and date format' }, cardMotion: { auto: 'Card motion follows your device', full: 'Full card motion', calm: 'Calm card motion', off: 'Card ceremonies off' } };

let watching = false;

const notifyHelp = {
  on: 'You hear about each new item that waits on you while an Unfold tab is open.',
  off: 'Off by default. A notification when something new starts waiting on you, only while an Unfold tab is open. Your browser asks for permission first.',
  denied: 'Blocked in this browser’s site settings. Allow notifications for this site, then come back.',
  insecure: 'Browsers allow them only over a secure (HTTPS) connection.',
  unsupported: 'This browser cannot show desktop notifications here.',
};

function example(locale) {
  const previous = prefs.get('format');
  configureFormat({ locale });
  const text = `${money(1234.5)} · ${dateTime(sample)}`;
  configureFormat({ locale: previous });
  return text;
}

const choose = (name, legend, hint, options, look = 'lines') => choices({ name, legend, hint, look, options, value: prefs.get(name), data: { pref: name } });
const flip = (name, label, hintHtml, extra) => switchRow({ id: `pref-${name}`, label, hintHtml, extra, checked: Boolean(prefs.get(name)), data: { pref: name, prefLabel: label } });

function notificationsRow() {
  const status = attention.status();
  return switchRow({ id: 'pref-notify', label: 'Desktop notifications', hint: `${notifyHelp[status]} The tab title and the favicon dot always show what waits on you.`, checked: status === 'on', disabled: status !== 'on' && status !== 'off', data: { notify: '' } });
}

const chooseLanguage = () => offeredLanguages.length > 1 && choices({ name: 'language', legend: 'Language', hint: 'Unfold opens again in the language you choose. What people and agents wrote keeps its own language.', value: language, data: { language: '' }, options: offeredLanguages.map(({ code, name }) => ({ value: code, label: name })) });

function appearance() {
  return card({ id: 'pref-appearance', title: 'Appearance', body: stack([
    chooseLanguage(),
    choose('theme', 'Theme', 'The sidebar stays dark in every theme.', [
      { value: 'system', label: 'System', hint: 'Follows your device', pictureHtml: themePicture('system') },
      { value: 'light', label: 'Light', pictureHtml: themePicture('light') },
      { value: 'dark', label: 'Dark', pictureHtml: themePicture('dark') },
    ], 'tiles'),
    choose('density', 'Density', 'Compact fits more rows on screen; touch screens keep roomy rows.', [
      { value: 'comfortable', label: 'Comfortable', pictureHtml: densityPicture('comfortable') },
      { value: 'compact', label: 'Compact', pictureHtml: densityPicture('compact') },
    ], 'tiles'),
    choose('format', 'Numbers and dates', 'Amounts stay in US dollars; this only changes how they are written.', [
      { value: 'nl', label: 'Dutch', hint: example('nl') },
      { value: 'browser', label: 'Your browser’s language', hint: example('browser') },
    ]),
  ], { gap: 'lg' }) });
}

function behaviour() {
  const keys = `${kbd('j')} and ${kbd('k')} move through lists, ${kbd('g')} then ${kbd('n')} opens Now, ${kbd('?')} shows help. Turn them off if you use speech input; ${kbd([keyLabel('Mod'), 'K'])} keeps working.`;
  return card({ id: 'pref-behaviour', title: 'Behaviour', flush: true, body: rows([
    flip('singleKeyShortcuts', 'Single-key shortcuts', keys, button({ label: 'Show shortcuts', icon: 'keyboard', size: 'sm', variant: 'ghost', action: 'shortcuts-open' })),
    flip('live', 'Refresh automatically', 'Open pages check for news every 15 to 60 seconds while this tab is visible and no dialog is open. The pause button in the top bar switches the same setting.'),
    notificationsRow(),
  ]) });
}

function cardMotion() {
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const options = [
    ['auto', reduced ? 'Automatic (calm)' : 'Automatic (full)'],
    ['full', 'Full'],
    ['calm', 'Calm'],
    ['off', 'Off'],
  ].map(([value, label]) => `<option value="${value}"${prefs.get('cardMotion') === value ? ' selected' : ''}>${escape(label)}</option>`).join('');
  return controlRow({ id: 'pref-cardMotion', label: 'Card motion', hint: 'How a Run card celebrates a merge, a release or a finish step. Automatic follows your device; Calm glows once without movement. Screen readers hear the news whatever you choose.', control: `<select id="pref-cardMotion" data-pref="cardMotion" aria-describedby="pref-cardMotion-hint">${options}</select>` });
}

function runCards() {
  return card({ id: 'pref-cards', title: 'Run cards', flush: true, body: rows([
    cardMotion(),
    flip('cardSound', 'Card sound', 'Off by default. Short synthesised sounds for card ceremonies and pack openings; nothing is downloaded.'),
    controlRow({ label: 'Your own cards', hint: 'Say which logins are yours so your binder finds your cards, or design how a card looks.', control: cluster([button({ label: 'Card logins', href: '#settings/cards', size: 'sm' }), button({ label: 'Card designer', href: '#settings/card-designer', size: 'sm' })]) }),
  ]) });
}

function syncWithChrome() {
  if (state.view !== 'preferences' || !state.bootstrap) return;
  for (const input of document.querySelectorAll('#app [data-pref]')) {
    const value = prefs.get(input.dataset.pref);
    if (input.type === 'select-one') input.value = String(value);
    else input.checked = input.type === 'checkbox' ? Boolean(value) : input.value === String(value);
  }
}

function watchChrome() {
  if (watching) return;
  watching = true;
  live.subscribe(syncWithChrome);
  new MutationObserver(syncWithChrome).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-density'] });
}

function renderPreferences() {
  watchChrome();
  const guide = note({ icon: 'spark', html: 'Building Unfold? The <a href="#design">living style guide</a> shows every component and token in the current theme.' });
  renderSettings([appearance(), behaviour(), runCards(), guide], { title: 'Preferences', subtitle: 'How Unfold looks and behaves in this browser. Stored here only.' });
}

async function changeNotifications(element) {
  const status = element.checked ? await attention.enable() : attention.disable();
  announce(status === 'on' ? 'Desktop notifications on' : element.checked ? 'Your browser did not allow notifications for this site' : 'Desktop notifications off');
  render();
}

/** Stores a changed preference control (`[data-pref]`, on this page or in the shortcuts dialog) and applies it at once. */
export function changePreference(element) {
  const key = element.dataset.pref;
  const value = element.type === 'checkbox' ? element.checked : element.value;
  if (!prefs.set(key, value)) return;
  if (key === 'theme' || key === 'density') applyAppearance();
  if (key === 'format') configureFormat({ locale: value });
  if (key === 'live') live.wake();
  const name = element.dataset.prefLabel || element.labels?.[0]?.querySelector('strong')?.textContent || 'Setting';
  announce(typeof value === 'boolean' ? `${name} ${value ? 'on' : 'off'}` : spoken[key]?.[value] || 'Saved');
  if (state.bootstrap && element.closest('#app')) render();
}

/** Preferences (`#settings/preferences`): language, theme, density, single-key shortcuts, live updates, desktop notifications, the number and date format, card motion and card sound, stored per browser, and a link to the style guide. */
export default {
  id: 'preferences',
  match: hash => hash === 'settings/preferences' ? {} : null,
  render: renderPreferences,
  changes: { '[data-language]': element => openIn(element.value), '[data-pref]': changePreference, '[data-notify]': changeNotifications },
};
