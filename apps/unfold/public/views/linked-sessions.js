import { desktopList, desktopConversation } from '../screens/linked-session/desktop.js';
import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { notify, renderHtml } from '../core/dom.js';
import { failureCallout, failureOf } from '../core/failure.js';
import { page } from '../components/index.js';
import { sessionTitle } from '../core/linked-sessions.js';
import { collisions, collisionsOf, isLiveSession, runningRunsOf } from '../core/collisions.js';
import { conversationTurns, mergedConversation } from '../core/linked-conversation.js';
import { permissionsChangedEvent } from '../core/linked-permissions.js';
import { shell } from '../shell.js';
import { digestPart, minePart, privacyNote } from '../screens/linked-session/mine.js';
import { linkedMeta, linkedSessionPage, loadingLinked } from '../screens/linked-session/page.js';
import { briefCheck } from '../screens/linked-session/start.js';
import { conversationSaid } from '../screens/linked-session/talk.js';
import { renderSettings } from './settings-page.js';

const sessionPath = /^linked-session\/([A-Za-z0-9_-]{8,128})$/;
const turnsShown = 12;
const unread = () => ({ desktop: null, choice: null, hosts: [], chats: [], groups: [], session: null, error: '', titles: {}, clashes: [], suggestions: [], options: null, readiness: null, messages: null, messagesError: '', permissions: null, draft: {}, conversation: null, shown: turnsShown });
const view = { mode: null, id: null, sessions: null, digest: null, window: '7d', request: 0, conversing: 0, ...unread() };
onForget(() => Object.assign(view, { mode: null, id: null, sessions: null, digest: null, window: '7d', request: view.request + 1, conversing: view.conversing + 1, ...unread() }));
const clashItems = 5;
const conversationEveryMs = 3000;

/** The event other views listen for after a Linked Session gained or lost a Work Item here. */
export const linkedChangedEvent = 'unfold:linked-sessions-changed';

function renderLinked() {
  if (view.mode === 'desktop') return renderSettings([view.desktop ? desktopConversation(view.desktop, view.draft.message) : view.error ? failureCallout({ title: 'Could not read this agent session', failure: view.error }) : loadingLinked()], { title: 'Desktop chats', back: { label: 'Agent sessions', href: '#settings/agent-sessions' } });
  if (view.mode === 'settings') return renderSettings([desktopList(view.chats, view.groups, view.choice, view.hosts), digestPart(view), minePart(view), privacyNote], { title: 'Agent sessions', subtitle: 'Your sessions in Claude Code and other agents that report to Unfold.' });
  const { session, error } = view;
  if (session) return renderHtml(shell(linkedSessionPage(view), { title: sessionTitle(session), meta: linkedMeta(session) }));
  renderHtml(shell(error ? page(failureCallout({ title: 'Could not read this agent session', failure: error })) : loadingLinked(), { title: 'Agent session', subtitle: 'A session that runs outside Unfold and reports to it.' }));
}

async function loadSession(id) {
  const request = ++view.request;
  try {
    const { session } = await api(`/api/linked-sessions/${encodeURIComponent(id)}?telemetry=1`);
    if (request !== view.request) return;
    view.session = session; view.error = '';
    renderLinked();
    if (session.mine) { void loadMessages(id, request); void loadPermissions(id, request); if (session.state !== 'ended') void followConversation(id); else view.conversation = mergedConversation(null, { reachable: false, reason: 'ended' }); }
    const details = await Promise.all(session.workItems.slice(0, 10).map(entry => api(`/api/ploeg/work-items/${encodeURIComponent(entry.id)}`).then(detail => [entry.id, detail], () => [entry.id, null])));
    if (request !== view.request) return;
    view.titles = Object.fromEntries(details.filter(([, detail]) => detail?.item?.title).map(([id, detail]) => [id, detail.item.title]));
    view.clashes = isLiveSession(session) ? await clashesOf(session, details.map(([, detail]) => detail)) : [];
    if (request !== view.request) return;
    view.suggestions = session.mine ? await api(`/api/linked-sessions/${encodeURIComponent(id)}/suggestions`).then(answer => answer.suggestions ?? [], () => []) : [];
    if (request !== view.request) return;
    if (session.mine) {
      const [options, readiness] = await Promise.all([
        api(`/api/linked-sessions/${encodeURIComponent(id)}/start-options`).catch(error => ({ error: error.message })),
        session.workItems.length ? api(`/api/linked-sessions/${encodeURIComponent(id)}/handoff`).catch(error => ({ workItems: session.workItems.slice(0, 5).map(entry => ({ id: entry.id, title: '', state: '', available: false, reason: error.message })) })) : null,
      ]);
      if (request !== view.request) return;
      view.options = options; view.readiness = readiness;
    }
  } catch (error) { if (request === view.request) view.error = failureOf(error); }
  if (request === view.request && state.view === 'linked-sessions') renderLinked();
}

async function clashesOf(session, details) {
  const lists = await Promise.all([api('/api/linked-sessions'), ...session.workItems.slice(0, clashItems).map(entry => api(`/api/linked-sessions?workItemId=${encodeURIComponent(entry.id)}`))].map(call => call.then(answer => answer.sessions || [], () => [])));
  return collisionsOf(collisions({ sessions: [session, ...lists.flat()], runs: details.flatMap(runningRunsOf) }), { sessionId: session.id });
}

async function loadMessages(id, request = view.request) {
  try { const { messages } = await api(`/api/linked-sessions/${encodeURIComponent(id)}/messages`); if (request !== view.request) return; view.messages = messages; view.messagesError = ''; }
  catch (error) { if (request === view.request) view.messagesError = error.message; }
  if (request === view.request && state.view === 'linked-sessions') renderLinked();
}

function showConversation() {
  const said = document.getElementById('linked-conversation');
  if (!said) { renderLinked(); return; }
  const folds = new Map([...said.querySelectorAll('details[id]')].map(({ id, open }) => [id, open]));
  said.innerHTML = conversationSaid(view);
  for (const fold of said.querySelectorAll('details[id]')) if (folds.has(fold.id)) fold.open = folds.get(fold.id);
}

function showEarlier() {
  view.shown += turnsShown;
  showConversation();
  if (conversationTurns(view.conversation?.entries ?? []).length > view.shown) document.getElementById('linked-earlier')?.focus();
}

async function followConversation(id) {
  const turn = ++view.conversing;
  const following = () => turn === view.conversing && state.view === 'linked-sessions' && view.session?.id === id;
  while (following()) {
    if (document.visibilityState === 'visible') {
      const after = Number.isSafeInteger(view.conversation?.cursor) ? `?after=${view.conversation.cursor}` : '';
      const read = await api(`/api/linked-sessions/${encodeURIComponent(id)}/conversation${after}`).catch(error => ({ reachable: false, reason: 'no_answer', message: error.message }));
      if (!following()) return;
      const had = view.conversation;
      view.conversation = mergedConversation(view.conversation, read);
      const changed = !had || had.reachable !== view.conversation.reachable || had.reason !== view.conversation.reason || had.entries.length !== view.conversation.entries.length || read.restarted;
      if (changed) showConversation();
    }
    await new Promise(done => setTimeout(done, conversationEveryMs));
  }
}

async function loadPermissions(id, request = view.request) {
  const requests = await api(`/api/linked-sessions/${encodeURIComponent(id)}/permissions`).then(answer => answer.requests ?? [], () => []);
  if (request !== view.request) return;
  view.permissions = requests;
  if (state.view === 'linked-sessions') renderLinked();
}

if (globalThis.window) window.addEventListener(permissionsChangedEvent, event => { if (state.view === 'linked-sessions' && view.session?.id === event.detail?.session) void loadPermissions(view.session.id); });

async function sendMessage(data, form) {
  const text = String(data.text ?? '').trim();
  if (!text) throw new Error('Write a message first.');
  await api(`/api/linked-sessions/${encodeURIComponent(form.dataset.id)}/messages`, { method: 'POST', body: JSON.stringify({ text }) });
  notify('Sent. The session reads it on its next prompt, command or stop.');
  delete view.draft.message;
  form.reset();
  await loadMessages(form.dataset.id);
}

const desktop = (op, input = {}) => api('/api/desktop-chats', { method: 'POST', body: JSON.stringify({ version: 1, op, ...input }) });

async function readDesktop() {
  const request = ++view.request;
  try {
    const chat = await desktop('read', { chat: view.id });
    if (request !== view.request || state.view !== 'linked-sessions') return;
    view.error = '';
    view.desktop = chat;
  } catch (error) {
    if (request !== view.request || state.view !== 'linked-sessions') return;
    view.desktop = null;
    view.error = failureOf(error);
  }
  renderLinked();
}

async function sendDesktop(data, form) {
  const text = String(data.text ?? '').trim();
  if (!text || !view.desktop) throw new Error('Write a message first.');
  const id = view.id;
  const message = view.draft.sendId ||= crypto.randomUUID();
  await desktop('send', { chat: id, message, text, revision: view.desktop.revision });
  if (view.id !== id || state.view !== 'linked-sessions') return;
  delete view.draft.message;
  delete view.draft.sendId;
  form.reset();
  await readDesktop();
}

async function toggleDesktopMetrics() {
  const { enabled, revision } = view.choice;
  await api('/api/insight/desktop', { method: 'POST', body: JSON.stringify({ enabled: !enabled, revision }) });
  if (state.view === 'linked-sessions' && view.mode === 'settings') await enterLinked({});
}

async function eraseDesktop() {
  if (!window.confirm('Erase this synced copy and cancel waiting messages? The local chat stays on your computer.')) return;
  await desktop('erase', { chat: view.id });
  location.hash = 'settings/agent-sessions';
}

async function enterLinked(params) {
  state.view = 'linked-sessions';
  view.mode = params.desktop ? 'desktop' : params.id ? 'session' : 'settings';
  Object.assign(view, { id: params.id ?? null, conversing: view.conversing + 1, ...unread() });
  renderLinked();
  if (view.mode === 'desktop') return readDesktop();
  if (view.mode === 'session') return loadSession(view.id);
  const request = ++view.request;
  void loadDigest();
  void desktop('list').then(async result => {
    const [usage, choice] = await Promise.all([desktop('usage').catch(() => ({ groups: [] })), api('/api/insight/desktop').catch(() => null)]);
    if (view.request !== request || state.view !== 'linked-sessions') return;
    view.choice = choice;
    view.chats = result.chats;
    view.hosts = result.hosts ?? [];
    view.groups = usage.groups;
    renderLinked();
  }).catch(() => undefined);
  try { const { sessions } = await api('/api/linked-sessions'); if (request === view.request) view.sessions = sessions; }
  catch (error) { if (request === view.request) view.error = failureOf(error); }
  if (request === view.request && state.view === 'linked-sessions') renderLinked();
}

async function changeLink(id, workItem, linked) {
  const { session } = await api(`/api/linked-sessions/${encodeURIComponent(id)}/work-items/${encodeURIComponent(workItem)}`, { method: linked ? 'PUT' : 'DELETE', body: '{}' });
  window.dispatchEvent(new CustomEvent(linkedChangedEvent, { detail: { id, workItem } }));
  if (state.view === 'linked-sessions' && view.session?.id === id) { view.session = { ...session, telemetry: view.session.telemetry }; renderLinked(); }
  return session;
}

async function unlink(element) {
  element.disabled = true;
  await changeLink(element.dataset.id, element.dataset.workItem, false);
  notify(`Unlinked from Work Item ${element.dataset.workItem}. Its branch will not link it again.`);
}

async function linkSuggested(element) {
  element.disabled = true;
  await changeLink(element.dataset.id, element.dataset.workItem, true);
  view.suggestions = view.suggestions.filter(entry => entry.id !== element.dataset.workItem);
  notify(`Linked to Work Item ${element.dataset.workItem}.`);
  void loadSession(element.dataset.id);
}

async function link(data, form) {
  const workItem = String(data.workItem ?? '').trim().replace(/^#/, '');
  if (!/^[1-9][0-9]{0,18}$/.test(workItem)) throw new Error('Enter a Work Item id, such as 184.');
  await changeLink(form.dataset.id, workItem, true);
  notify(`Linked to Work Item ${workItem}.`);
  void loadSession(form.dataset.id);
}

async function loadDigest() {
  const chosen = view.window;
  try { const { digest } = await api(`/api/linked-sessions/digest?window=${chosen}`); if (view.window === chosen) view.digest = digest; }
  catch (error) { if (view.window === chosen) view.digest = { error: error.message }; }
  if (state.view === 'linked-sessions' && view.mode === 'settings') renderLinked();
}

async function digestWindow(element) {
  view.window = element.dataset.id === '30d' ? '30d' : '7d';
  view.digest = null;
  renderLinked();
  await loadDigest();
}

async function startWorkItem(data, form) {
  const id = form.dataset.id;
  const result = await api(`/api/linked-sessions/${encodeURIComponent(id)}/work-items`, { method: 'POST', body: JSON.stringify({ team: data.team, target: data.target, title: data.title, brief: data.brief, requestId: `unfold-linked-${crypto.randomUUID()}` }) });
  window.dispatchEvent(new CustomEvent(linkedChangedEvent, { detail: { id, workItem: result.workItem.id } }));
  view.draft = view.draft.message ? { message: view.draft.message } : {};
  notify(result.linkError || `Ploeg queued Work Item ${result.workItem.id} for ${result.workItem.team}. This session is linked to it.`, Boolean(result.linkError));
  void loadSession(id);
}

const keepDraft = key => element => { view.draft[key] = element.value; };

function checkBrief(textarea) {
  view.draft.brief = textarea.value;
  const check = textarea.form?.querySelector('[data-brief-check]');
  if (check) check.innerHTML = briefCheck(textarea.value);
}

function addDoneWhen(element) {
  const brief = element.closest('form')?.querySelector('#linked-start-brief');
  if (!brief) return;
  brief.value = `${brief.value.trimEnd()}${brief.value.trim() ? '\n\n' : ''}Done when:\n- `;
  brief.focus();
  brief.setSelectionRange(brief.value.length, brief.value.length);
  checkBrief(brief);
}

async function handOff(element) {
  element.disabled = true;
  const { id, workItem } = element.dataset;
  try {
    const result = await api(`/api/linked-sessions/${encodeURIComponent(id)}/work-items/${encodeURIComponent(workItem)}/handoff`, { method: 'POST', body: JSON.stringify({ commandId: `unfold-handoff-${crypto.randomUUID()}` }) });
    notify(result.requeue.demo ? 'This is the demo: nothing restarted and nothing was spent.' : `Ploeg started Work Item ${workItem} over from Round ${result.requeue.fromRound}. Its Runs read where your session left off.`);
  } catch (error) { element.disabled = false; throw error; }
  void loadSession(id);
}

async function copy(element) {
  try { await navigator.clipboard.writeText(element.dataset.text); notify('Copied. Paste it into a terminal on the machine that ran the session.'); }
  catch { notify('The browser did not allow copying. Select the command instead.', true); }
}

/**
 * Agent sessions: `#settings/agent-sessions` lists the person's Linked Sessions with what they add up to, and
 * `#linked-session/<id>` shows one with its Work Items, telemetry, commits and the command that resumes it.
 */
export default {
  id: 'linked-sessions',
  match: hash => /^desktop-chat\/[a-f0-9-]{36}$/.test(hash) ? { desktop: true, id: hash.slice(13) } : hash === 'settings/agent-sessions' ? {} : (sessionPath.exec(hash) ? { id: sessionPath.exec(hash)[1] } : null),
  enter: enterLinked,
  render: renderLinked,
  actions: { 'desktop-metrics': toggleDesktopMetrics, 'desktop-refresh': readDesktop, 'desktop-open': async () => { await desktop('open', { chat: view.id }); notify('Desktop has one minute to open the original chat.'); }, 'desktop-erase': eraseDesktop, 'desktop-cancel': async element => { await desktop('cancel', { chat: view.id, message: element.dataset.message }); await readDesktop(); }, 'linked-session-unlink': unlink, 'linked-session-copy': copy, 'linked-session-suggest': linkSuggested, 'linked-session-hand-off': handOff, 'linked-digest-window': digestWindow, 'linked-start-done-when': addDoneWhen, 'linked-earlier': showEarlier },
  inputs: { '#desktop-message': element => { delete view.draft.sendId; view.draft.message = element.value; }, '#linked-start-brief': checkBrief, '#linked-start-title': keepDraft('title'), '#linked-session-message': keepDraft('message') },
  changes: { '#linked-start-team': keepDraft('team'), '#linked-start-target': keepDraft('target') },
  forms: { 'desktop-send': sendDesktop, 'linked-session-link': link, 'linked-session-start': startWorkItem, 'linked-session-message': sendMessage },
};

