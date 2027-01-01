import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { clearTyped, renderHtml } from '../core/dom.js';
import { live } from '../core/live.js';
import { shell } from '../shell.js';
import { projectRoom } from '../screens/projects/room.js';
import { confirmAction } from './dialogs.js';

let current;
onForget(() => { current = undefined; });
const showing = view => view === current && state.view === 'project-room';
const address = id => `/api/client-projects/${id}/room`;

function render() {
  const { id, room, error } = current;
  renderHtml(shell(projectRoom(room, error), {
    title: 'Team conversation', subtitle: room?.project, back: { label: 'Project', href: `#projects/${id}` },
  }), { keepTyped: true, keepFolds: true });
}

async function refresh() {
  const view = current;
  if (!view || view.busy) return;
  const read = ++view.read;
  try {
    const room = await api(address(view.id));
    if (!showing(view) || read !== view.read || JSON.stringify(room) === JSON.stringify(view.room)) return;
    if (view.room && room.mayEdit && view.room.audience !== room.audience && document.getElementById('room-text')?.value) return;
    view.room = room;
  } catch (error) {
    if (!showing(view) || read !== view.read) return;
    if (view.room && ![401, 403, 404].includes(error.status)) throw error;
    view.room = null;
    view.error = error.message;
  }
  render();
}

async function change(view, method, input, form) {
  if (!showing(view) || view.busy) return;
  view.busy = true;
  view.read++;
  try {
    const room = await api(address(view.id), { method, body: JSON.stringify(input) });
    if (!showing(view)) return;
    view.room = room;
    if (form) { clearTyped(form); form.reset(); }
    render();
  } catch (error) {
    if (showing(view) && [403, 404, 409].includes(error.status)) {
      view.room = null;
      view.busy = false;
      await refresh();
    }
    throw error;
  } finally { view.busy = false; }
}

function remove({ dataset: { name } }) {
  const view = current;
  confirmAction(`Remove ${name} from the conversation?`, 'They lose access to the messages. Their existing project rights stay the same.', 'Remove', () => change(view, 'PUT', { remove: name }), { tone: 'danger' });
}

live.register('project-room', { interval: 5000, refresh });

export default {
  id: 'project-room',
  match: hash => { const match = /^projects\/(cp-[0-9a-f]{12})\/room$/.exec(hash); return match ? { id: match[1] } : null; },
  enter: ({ id }) => {
    state.view = 'project-room';
    current = { id, read: 0 };
    render();
    return refresh();
  },
  render,
  actions: { 'room-remove': remove },
  forms: {
    'room-add': (_, form) => change(current, 'PUT', { add: form.elements.account.value }, form),
    'room-share': (_, form) => change(current, 'POST', { text: form.elements.text.value, audience: form.dataset.audience }, form),
  },
};
