import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { $, notify, announce } from '../core/dom.js';
import { isMac, singleKeysEnabled } from '../core/keys.js';
import { prefs, applyAppearance } from '../core/prefs.js';
import { live } from '../core/live.js';
import { render, boot } from '../core/navigation.js';
import { onCountsChange } from '../core/counts.js';
import { redirect } from '../core/route.js';
import { attention, installAttention } from '../core/attention.js';
import { newestNow, rereadWorkItems, searchNotice, searchPalette, ticketReference } from '../core/search.js';
import { paletteEntries, workItemIndex } from '../core/search-entries.js';
import { list, text } from '../core/search-match.js';
import { createScope, parseRecent, recentFromHash, recentKey, rememberRecent, serializeRecent } from '../core/search-recent.js';
import { chrome, showsSessions, closeTransientChrome } from '../shell.js';
import { readsReports } from '../core/report-follow.js';
import { guidesFor } from '../core/guides.js';
import { emptyMarkup, noticeMarkup, resultsMarkup, searchFrame } from '../screens/search/results.js';
import { canStartWork } from './start-work.js';
import { guideContext } from './walk.js';

const nowFresh = 60000;
const palette = { opener: null, again: null, query: '', active: 0, groups: [], results: [], statusTimer: null, wired: false };
const nowCache = { data: null, error: null, loading: false, at: 0, generation: 0 };
const lookup = { reference: '', items: [], error: null, loading: false, done: false, timer: null };
const lookupDelay = 300;
const scope = createScope();
const firstSeen = new WeakMap();
let pendingRoute = null;

const signedIn = () => (state.bootstrap ? scope.user : null);
const offline = () => ['unconfigured', 'no-access'].includes(state.ploegStatus);

function resetLookup(reference = '') {
  clearTimeout(lookup.timer);
  Object.assign(lookup, { reference, items: [], error: null, loading: Boolean(reference), done: false, timer: null });
}

function resetNowCache() { resetLookup(); Object.assign(nowCache, { data: null, error: null, loading: false, at: 0, generation: nowCache.generation + 1 }); }

function seenAt(data) {
  if (!data) return 0;
  if (!firstSeen.has(data)) firstSeen.set(data, Date.now());
  return firstSeen.get(data);
}

function observe() {
  if (scope.observe(state)) {
    resetNowCache();
    const pending = pendingRoute;
    pendingRoute = null;
    if (pending) rememberRoute(pending);
  }
  seenAt(scope.trusted(state.now?.data));
}

function readRecent() {
  const user = signedIn();
  if (!user) return [];
  try {
    const raw = globalThis.localStorage?.getItem(recentKey);
    const entries = parseRecent(raw, user);
    if (raw && !entries.length) globalThis.localStorage.removeItem(recentKey);
    return entries;
  } catch { return []; }
}
function writeRecent(entries) { const user = signedIn(); if (!user) return; try { globalThis.localStorage?.setItem(recentKey, serializeRecent(user, entries)); } catch {} }

function rememberRoute(hash = globalThis.location?.hash) {
  if (!signedIn()) { pendingRoute = hash; return; }
  const entry = recentFromHash(hash);
  if (entry) writeRecent(rememberRecent(readRecent(), entry));
}

function resolvedRecent(items, sessions) {
  const entries = readRecent();
  const titles = new Map(items.filter(item => item.title).map(item => [`work:${item.id}`, item.title]));
  for (const session of sessions) if (text(session?.title)) titles.set(`session:${session.id}`, text(session.title));
  let changed = false;
  const resolved = entries.map(entry => {
    const title = titles.get(`${entry.kind}:${entry.id}`);
    if (!title || title === entry.title) return entry;
    changed = true;
    return { ...entry, title };
  });
  if (changed) writeRecent(resolved);
  return resolved;
}

const prefersDark = () => Boolean(globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches);

function paletteContext() {
  observe();
  const user = signedIn();
  const trusted = value => (user ? scope.trusted(value) : null);
  const page = trusted(state.now?.data);
  const { newest, older, error, missing } = newestNow({ page, pageAt: seenAt(page), cache: nowCache });
  const items = workItemIndex({ now: { data: newest }, ploegDetail: trusted(state.ploegDetail), ploeg: trusted(state.ploeg), ploegProposed: trusted(state.ploegProposed), ploegRuns: trusted(state.ploegRuns), ploegFeed: trusted(state.ploegFeed), found: user ? lookup : null }, [older].filter(Boolean));
  const sessions = list(trusted(state.sessions));
  const sessionsShown = Boolean(user) && showsSessions();
  const reportsShown = readsReports();
  const theme = prefs.get('theme');
  return {
    counts: state.counts,
    items,
    sessions,
    recent: resolvedRecent(items, sessions),
    current: recentFromHash(location.hash),
    sessionsShown,
    reportsShown,
    canCreate: sessionsShown && state.bootstrap?.user?.role !== 'viewer',
    canStartWork: canStartWork(),
    connects: state.bootstrap?.connects,
    guides: guidesFor(guideContext()).flatMap(group => group.guides),
    admin: state.bootstrap?.user?.role === 'admin',
    demo: state.bootstrap?.mode === 'demo',
    view: state.view,
    theme,
    dark: theme === 'dark' || (theme === 'system' && prefersDark()),
    density: prefs.get('density'),
    paused: live.paused,
    singleKeys: singleKeysEnabled(),
    mac: isMac(),
    notifications: attention.status(),
    status: { loading: (nowCache.loading && !newest) || lookup.loading, error: lookup.error || (nowCache.loading ? false : error), partial: missing, offline: offline(), found: lookup.items.map(item => String(item.id)), lookedUp: lookup.done },
  };
}

function announceResults(notice) {
  clearTimeout(palette.statusTimer);
  palette.statusTimer = setTimeout(() => {
    const status = $('#palette-status');
    if (!status) return;
    const loading = palette.groups.some(group => group.loading);
    const total = palette.results.filter(result => result.entry.group !== 'next').length;
    const summary = loading && !total ? 'Loading Work Items…' : total ? `${total} ${total === 1 ? 'result' : 'results'}` : palette.results.length ? 'No matches. Enter opens Work.' : 'No matches';
    status.textContent = notice ? `${summary}. ${notice.text}` : summary;
  }, 350);
}

function firstEnabled(from = 0, step = 1) {
  const total = palette.results.length;
  for (let offset = 0; offset < total; offset++) {
    const index = ((from + offset * step) % total + total) % total;
    if (!palette.results[index].entry.disabled) return index;
  }
  return 0;
}

function updateOverflow(list = $('#palette-list')) {
  if (!list) return;
  const start = list.scrollTop > 1;
  const end = list.scrollTop + list.clientHeight < list.scrollHeight - 1;
  const value = [start && 'start', end && 'end'].filter(Boolean).join(' ');
  if (value) list.dataset.overflow = value;
  else delete list.dataset.overflow;
}

function refreshResults({ keep = false } = {}) {
  const list = $('#palette-list');
  const input = $('#palette-input');
  if (!list || !input) return;
  const typed = palette.query.trim();
  const reference = offline() || !signedIn() ? '' : ticketReference(typed);
  if (reference !== lookup.reference) resetLookup();
  const context = paletteContext();
  const status = typed ? context.status : {};
  const kept = keep ? palette.results[palette.active]?.entry.id : null;
  const entries = paletteEntries(context);
  palette.groups = searchPalette(palette.query, entries, status);
  if (reference && !lookup.reference && !palette.groups.some(group => group.id === 'items' && group.results.length)) {
    askForTicket(reference);
    status.loading = true;
    palette.groups = searchPalette(palette.query, entries, status);
  }
  palette.results = palette.groups.flatMap(group => group.results);
  const again = kept ? palette.results.findIndex(result => result.entry.id === kept) : -1;
  palette.active = again >= 0 ? again : firstEnabled();
  const matched = palette.groups.some(group => group.id !== 'next');
  const shown = palette.groups.length > 0;
  list.innerHTML = resultsMarkup(palette.groups, palette.active, { singleKeys: context.singleKeys, mac: context.mac });
  list.hidden = !shown;
  input.setAttribute('aria-expanded', String(shown));
  if (palette.results.length) input.setAttribute('aria-activedescendant', `palette-option-${palette.active}`);
  else input.removeAttribute('aria-activedescendant');
  const empty = $('#palette-empty');
  if (empty) { empty.hidden = matched; empty.innerHTML = matched ? '' : emptyMarkup(typed, { offline: context.status.offline, lookedUp: context.status.lookedUp }); }
  const notice = searchNotice(palette.query, palette.groups, status);
  const band = $('#palette-notice');
  if (band) {
    const focused = band.contains(document.activeElement);
    band.hidden = !notice;
    band.innerHTML = noticeMarkup(notice);
    if (focused) input.focus();
  }
  list.closest('.search-frame')?.toggleAttribute('data-unmatched', !matched || !palette.results.length);
  if (!keep) list.scrollTop = 0;
  updateOverflow(list);
  announceResults(notice);
}

function setActive(index, { scroll = true } = {}) {
  if (!palette.results.length) return;
  const next = Math.max(0, Math.min(palette.results.length - 1, index));
  document.getElementById(`palette-option-${palette.active}`)?.setAttribute('aria-selected', 'false');
  palette.active = next;
  const option = document.getElementById(`palette-option-${next}`);
  option?.setAttribute('aria-selected', 'true');
  $('#palette-input')?.setAttribute('aria-activedescendant', `palette-option-${next}`);
  if (scroll) option?.scrollIntoView({ block: 'nearest' });
}

function move(step) {
  if (!palette.results.length) return;
  setActive(firstEnabled(palette.active + step, step));
}

function cycleFocus(dialog, backwards) {
  const stops = [...dialog.querySelectorAll('input, button, a[href]')].filter(element => !element.disabled && element.tabIndex >= 0 && element.getClientRects().length);
  if (!stops.length) return;
  const at = stops.indexOf(document.activeElement);
  stops[backwards ? (at <= 0 ? stops.length - 1 : at - 1) : (at === -1 || at === stops.length - 1 ? 0 : at + 1)].focus();
}

function onKey(event) {
  if (event.isComposing) return;
  const input = $('#palette-input');
  if (!input) return;
  if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); cycleFocus(event.currentTarget, event.shiftKey); return; }
  const typing = event.target === input;
  const control = !typing && Boolean(event.target.closest?.('button, a[href], input'));
  if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(event.key)) {
    event.preventDefault();
    if (!typing) input.focus();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') move(event.key === 'ArrowDown' ? 1 : -1);
    else setActive(palette.active + (event.key === 'PageDown' ? 5 : -5));
    return;
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
    if (control) return;
    event.preventDefault();
    if (!typing) input.focus();
    const option = document.getElementById(`palette-option-${palette.active}`);
    if (option && option.getAttribute('aria-disabled') !== 'true') option.click();
    return;
  }
  if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Backspace' || (event.key.length === 1 && !(control && event.key === ' '))) input.focus();
}

function openerSelector(element) {
  if (!element?.getAttribute) return null;
  if (element.id) return `#${CSS.escape(element.id)}`;
  return element.getAttribute('data-action') === 'palette-open' && element.closest('.app-topbar') ? '.app-topbar [data-action="palette-open"]' : null;
}

function restoreFocus(opener, again) {
  const target = (opener?.isConnected && opener) || (again && document.querySelector(again)) || document.getElementById('page-title');
  target?.focus({ preventScroll: true });
}

const focusLost = () => !document.activeElement || document.activeElement === document.body;

function entryOf(element) {
  const id = element?.dataset.entry;
  if (id === rereadWorkItems.id) return rereadWorkItems;
  return palette.results.find(result => result.entry.id === id)?.entry || null;
}

function onClick(event) {
  const dialog = event.currentTarget;
  if (event.target === dialog) { closePalette(true); return; }
  const option = event.target.closest('[role="option"]');
  if (!option || option.getAttribute('aria-disabled') === 'true') return;
  const entry = entryOf(option);
  if (entry && !entry.keepOpen) closePalette(Boolean(entry.restore) || (Boolean(entry.hash) && location.hash === `#${entry.hash}`));
}

function wire(dialog) {
  if (palette.wired) return;
  palette.wired = true;
  dialog.addEventListener('keydown', onKey);
  dialog.addEventListener('input', event => { if (event.target.id !== 'palette-input') return; palette.query = event.target.value; refreshResults(); });
  dialog.addEventListener('click', onClick);
  dialog.addEventListener('scroll', event => { if (event.target.id === 'palette-list') updateOverflow(event.target); }, { capture: true, passive: true });
  dialog.addEventListener('mousedown', event => { if (event.target.closest('[role="option"]')) event.preventDefault(); });
  dialog.addEventListener('pointermove', event => {
    const option = event.target.closest('[role="option"]');
    if (!option || option.getAttribute('aria-disabled') === 'true') return;
    const index = Number(option.id.replace('palette-option-', ''));
    if (Number.isInteger(index) && index !== palette.active) setActive(index, { scroll: false });
  });
  dialog.addEventListener('close', () => {
    if (dialog.open || !palette.opener) return;
    clearTimeout(palette.statusTimer);
    const opener = palette.opener;
    palette.opener = null;
    if (focusLost()) restoreFocus(opener, palette.again);
  });
}

async function loadWorkItems(force = false) {
  observe();
  const user = signedIn();
  if (!user || nowCache.loading || offline()) return;
  const page = scope.trusted(state.now?.data);
  if (!force) {
    if (page && (state.view === 'now' || Date.now() - seenAt(page) < nowFresh)) { resetNowCache(); return; }
    if (!nowCache.error && nowCache.data && Date.now() - nowCache.at < nowFresh) return;
  }
  const generation = nowCache.generation;
  const current = () => generation === nowCache.generation && signedIn() === user;
  Object.assign(nowCache, { loading: true, error: null });
  if ($('#palette')?.open) refreshResults({ keep: true });
  try {
    const data = await api('/api/ploeg/now');
    if (current()) nowCache.data = data;
  } catch (error) {
    if (current()) {
      if (['ploeg_unconfigured', 'ploeg_scope'].includes(error.code)) nowCache.data = null;
      else nowCache.error = { message: error.message, code: error.code || '' };
    }
  } finally {
    if (current()) { nowCache.at = Date.now(); nowCache.loading = false; }
    if ($('#palette')?.open) refreshResults({ keep: true });
  }
}

function askForTicket(reference) {
  resetLookup(reference);
  lookup.timer = setTimeout(() => void findTicket(reference), lookupDelay);
}

async function findTicket(reference) {
  const user = signedIn();
  const current = () => lookup.reference === reference && signedIn() === user;
  try {
    const { items } = await api(`/api/ploeg/find?${new URLSearchParams({ reference })}`);
    if (current()) Object.assign(lookup, { items: list(items), done: true });
  } catch (error) {
    if (current()) lookup.error = error.message || true;
  } finally {
    if (current()) { lookup.loading = false; if ($('#palette')?.open) refreshResults({ keep: true }); }
  }
}

function closePalette(restore = true) {
  const dialog = $('#palette');
  if (!dialog?.open) return;
  const opener = palette.opener;
  palette.opener = null;
  clearTimeout(palette.statusTimer);
  dialog.close();
  if (restore) restoreFocus(opener, palette.again);
}

function openPalette() {
  const dialog = $('#palette');
  if (!dialog || !state.bootstrap) return;
  if (dialog.open) { closePalette(true); return; }
  closeTransientChrome();
  const help = $('#shortcuts');
  if (help?.open) help.close();
  if (document.querySelector('dialog[open]')) return;
  const active = document.activeElement;
  palette.opener = active && active !== document.body ? active : null;
  palette.again = openerSelector(palette.opener);
  palette.query = '';
  palette.active = 0;
  observe();
  rememberRoute();
  wire(dialog);
  dialog.innerHTML = searchFrame({ offline: offline() });
  refreshResults();
  dialog.showModal();
  $('#palette-input')?.focus();
  void loadWorkItems();
}

function redraw() {
  const again = palette.again;
  render();
  if (focusLost()) restoreFocus(null, again);
}

function redrawPreferences() { if (state.view === 'preferences') redraw(); }

function toggleDensity() {
  const compact = prefs.get('density') !== 'compact';
  prefs.set('density', compact ? 'compact' : 'comfortable');
  applyAppearance();
  redrawPreferences();
  announce(compact ? 'Compact density' : 'Comfortable density');
}

function toggleSingleKeys() {
  const on = !singleKeysEnabled();
  prefs.set('singleKeyShortcuts', on);
  redraw();
  announce(on ? 'Single-key shortcuts on' : 'Single-key shortcuts off');
}

function setTheme(element) {
  chrome.actions['theme-set'](element);
  redrawPreferences();
}

function toggleLive() {
  chrome.actions['live-toggle']();
  redrawPreferences();
}

async function toggleNotifications() {
  if (attention.status() === 'on') { attention.disable(); notify('Desktop notifications are off.'); redrawPreferences(); return; }
  const status = await attention.enable();
  if (status === 'on') notify('Desktop notifications are on. While an Unfold tab is open, you hear about each new item that waits on you.');
  else if (status === 'denied') notify('This browser blocks notifications for Unfold. Allow them in the site settings, then turn them on again.', true);
  else if (status === 'off') notify('Desktop notifications stay off: the browser did not get permission.');
  else notify('This browser cannot show desktop notifications here.', true);
  redrawPreferences();
}

async function copyLink() {
  try { await navigator.clipboard.writeText(location.href); notify('Link to this page copied.'); }
  catch { notify('Could not copy the link. Copy it from the address bar instead.', true); }
}

async function refreshPage() {
  const again = palette.again;
  resetNowCache();
  await boot();
  if (focusLost()) restoreFocus(null, again);
  announce('Page refreshed');
}

function runEntry(element) {
  const entry = entryOf(element);
  if (!entry || entry.disabled) return;
  if (entry.run === 'go') { location.hash = entry.hash; return; }
  if (entry.run === 'theme') return setTheme(element);
  if (entry.run === 'live') return toggleLive();
  if (entry.run === 'refresh') return refreshPage();
  if (entry.run === 'density') return toggleDensity();
  if (entry.run === 'single-keys') return toggleSingleKeys();
  if (entry.run === 'notify') return toggleNotifications();
  if (entry.run === 'copy-link') return copyLink();
  if (entry.run === 'retry') { $('#palette-input')?.focus(); resetLookup(); return loadWorkItems(true); }
}

installAttention();
onCountsChange(data => {
  observe();
  const user = signedIn();
  if (user && data && typeof data === 'object' && !Array.isArray(data)) Object.assign(nowCache, { data, error: null, at: Date.now() });
});
live.subscribe(() => observe());
if (globalThis.window && globalThis.location) {
  pendingRoute = redirect(location.hash) ?? location.hash;
  window.addEventListener('hashchange', () => { observe(); rememberRoute(); });
  document.addEventListener('click', event => { if (event.target.closest?.('[data-action="logout"]')) { scope.leave(state); resetNowCache(); } }, true);
}

/**
 * The command palette (`#palette`): `palette-open` (the search button, `/` and ⌘K or Ctrl K) opens a combobox
 * over a grouped listbox of recent items, commands, destinations, Work Items and sessions with fuzzy matching;
 * `palette-run` runs a result or reads the Work Items again, and `palette-close` closes it. Loading
 * the view also connects the favicon dot and desktop notifications to the counts, and records the Work Items and
 * sessions each user opens as recent.
 */
export default {
  id: 'palette',
  actions: {
    'palette-open': () => openPalette(),
    'palette-run': element => runEntry(element),
    'palette-close': () => closePalette(true),
  },
};
