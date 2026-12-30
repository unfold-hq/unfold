import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { prefs } from '../core/prefs.js';
import { opensByItself, unseenReleases } from '../core/changelog.js';
import { updateNoticeMarkup, whatsNewMarkup } from '../screens/whats-new/window.js';

const updateCheckMs = 5 * 60_000;
const listeners = new Set();
let changelog = null;
let dismissedVersion = null;
let offeredVersion = null;
let watching = false;

function changed() { for (const listener of listeners) { try { listener(); } catch {} } }

/** Calls `listener` whenever the unread state of What's new changes. */
export function onWhatsNew(listener) { listeners.add(listener); return () => listeners.delete(listener); }

const running = () => state.bootstrap?.version;
const seen = () => prefs.get('seenVersion');

/** How many releases with notes this person has not read on this browser, as counted when this version first ran here. */
export function unreadReleases() {
  const [version, count] = (prefs.get('unreadNotes') ?? '').split(' ');
  return version === running() && seen() !== version ? Number(count) || 0 : 0;
}

function markSeen() {
  if (!running()) return;
  prefs.set('seenVersion', running());
  changed();
}

async function loadChangelog() {
  if (changelog?.version !== running()) changelog = await api('/api/changelog');
  return changelog;
}

async function openWhatsNew() {
  const dialog = document.getElementById('whats-new');
  if (!dialog || dialog.open) return;
  const notes = await loadChangelog();
  if (dialog.open) return;
  dialog.innerHTML = whatsNewMarkup(notes, seen());
  dialog.addEventListener('close', markSeen, { once: true });
  dialog.showModal();
}

/** Reads the release notes, a quarter of a megabyte, only the first time this browser meets the running version; the count of unread releases is kept. */
async function lookForNews() {
  if (!seen()) { markSeen(); return; }
  if (seen() === running() || unreadReleases()) return;
  try { await loadChangelog(); } catch { return; }
  const unread = unseenReleases(changelog, seen()).length;
  if (!unread) { markSeen(); return; }
  if (opensByItself(changelog, seen())) {
    if (!document.querySelector('dialog[open]')) await openWhatsNew();
    return;
  }
  prefs.set('unreadNotes', `${running()} ${unread}`);
  changed();
}

function showUpdate(version) {
  const notice = document.getElementById('update-notice');
  if (!notice) return;
  notice.innerHTML = updateNoticeMarkup(version);
  notice.hidden = false;
}

function hideUpdate() {
  const notice = document.getElementById('update-notice');
  if (notice) { notice.hidden = true; notice.innerHTML = ''; }
}

async function checkForUpdate() {
  if (!state.bootstrap?.version || document.visibilityState !== 'visible') return;
  let deployed;
  try { deployed = (await api('/api/health')).version; } catch { return; }
  if (typeof deployed !== 'string' || deployed === state.bootstrap.version || deployed === dismissedVersion) return;
  offeredVersion = deployed;
  showUpdate(deployed);
}

/** Looks for unread release notes after sign-in and starts watching for a newer deploy than the one this page runs. */
export function startWhatsNew() {
  void lookForNews();
  if (watching) return;
  watching = true;
  setInterval(() => { void checkForUpdate(); }, updateCheckMs);
  document.addEventListener('visibilitychange', () => { void checkForUpdate(); });
}

/** What's new: the dialog behind the sidebar version, and the notice that offers a reload after a deploy. */
export default {
  id: 'whats-new',
  actions: {
    'whats-new-open': () => openWhatsNew(),
    'reload-app': () => location.reload(),
    'dismiss-update': () => { dismissedVersion = offeredVersion; hideUpdate(); },
  },
};
