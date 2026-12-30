import { state, disconnect } from './state.js';
import { api } from './api.js';

const entry = { render: () => {}, boot: async () => {} };

/** Installs the entry's `render` and `boot` so views can call them without importing the entry. */
export function useNavigation({ render, boot }) { entry.render = render; entry.boot = boot; }

/** Renders the view named by `state.view`, or the login page while signed out. */
export function render() { return entry.render(); }

/** Reads the bootstrap again and routes to the current hash. */
export function boot() { return entry.boot(); }

/** Reads the session list into `state.sessions` and returns whether it changed. An answer for somebody who signed out meanwhile is dropped. */
export async function readSessions() {
  const { epoch } = state;
  const sessions = await api('/api/sessions');
  if (state.epoch !== epoch) return false;
  const changed = JSON.stringify(sessions) !== JSON.stringify(state.sessions);
  state.sessions = sessions;
  return changed;
}

/**
 * The shared entry for a page view: stops live updates, makes `id` current and renders it with the sessions already known.
 * It reads the session list again behind the page, unless `sessionsJustRead`, and renders once more only when that changed something.
 */
export function openPage(id, { sessionsJustRead = false } = {}) {
  disconnect(); state.session = null; state.view = id; render();
  if (sessionsJustRead) return;
  readSessions().then(changed => { if (changed && state.view === id) render(); }, () => {});
}
