import { state } from './state.js';

const entry = { render: () => {}, boot: async () => {} };

/** Installs the entry's `render` and `boot` so views can call them without importing the entry. */
export function useNavigation({ render, boot }) { entry.render = render; entry.boot = boot; }

/** Renders the view named by `state.view`, or the login page while signed out. */
export function render() { return entry.render(); }

/** Reads the bootstrap again and routes to the current hash. */
export function boot() { return entry.boot(); }

/** The shared entry for a page view: stops live updates, makes `id` current and renders it. */
export function openPage(id) { state.view = id; render(); }
