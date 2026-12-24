import { onForget } from './state.js';

const draftKey = 'unfold.newProject';
const returnKey = 'unfold.returnToProject';
const returnLifetime = 60 * 60 * 1000;

function read(key) {
  try { return JSON.parse(globalThis.sessionStorage?.getItem(key) ?? 'null'); } catch { return null; }
}

function write(key, value) {
  try { value === null ? globalThis.sessionStorage?.removeItem(key) : globalThis.sessionStorage?.setItem(key, JSON.stringify(value)); } catch { return; }
}

/** The project being made: what is chosen so far, and the step a person opened again. */
export const freshDraft = () => ({ open: '', repository: null, tasks: '', list: null, name: '', named: false, team: '', tenant: '' });

/** The project this browser tab was making, or a fresh one. It survives the trip to a forge or tracker and back. */
export const savedDraft = () => ({ ...freshDraft(), ...read(draftKey) });
/** Keeps the project a person is making until it is made, they sign out or the tab closes. */
export const saveDraft = draft => write(draftKey, draft);
/** Forgets the project a person was making. */
export const dropDraft = () => write(draftKey, null);

/** Remembers the project page a person leaves to connect a tool, so that the tool's page can bring them back. */
export const leaveProject = (path, now = Date.now()) => write(returnKey, { path, at: now });

/** The project page to go back to, or an empty string: nobody left one, or they did more than an hour ago. */
export function projectToReturnTo(now = Date.now()) {
  const left = read(returnKey);
  return left && now - left.at < returnLifetime && /^projects\//.test(left.path) ? left.path : '';
}

/** Forgets the project page to go back to: the person is there. */
export const returnedToProject = () => write(returnKey, null);

/** Goes back to the project page a person left to connect a tool. Answers whether there was one. */
export function backToProject() {
  const path = projectToReturnTo();
  if (path) globalThis.location.hash = path;
  return Boolean(path);
}

/** Where the page `title` that connects a tool stands: under the project a person left for it, or nowhere in particular. */
export function projectBackLink(title) {
  const path = projectToReturnTo();
  if (!path) return {};
  const project = { label: path === 'projects/new' ? 'New project' : 'Your project', href: `#${path}` };
  return { back: project, breadcrumbs: [{ label: 'Projects', href: '#projects' }, project, { label: title }] };
}

onForget(() => { dropDraft(); returnedToProject(); });
