import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { announce, notify } from '../core/dom.js';
import { onCountsChange, refreshCounts } from '../core/counts.js';
import { onStatusSignal } from '../core/status-signal.js';
import { dayKey } from '../core/format.js';
import { offer as offerLine } from '../components/index.js';
import { connectRequest, nothingYet, readFirstStep } from '../core/first-steps.js';
import { parseHash } from '../core/route.js';
import { prefs } from '../core/prefs.js';
import { insight, screenFields } from '../core/insight.js';
import { afterClosed, afterOffered, afterOpened, keepOfferMemory, mayOffer, readOfferMemory } from '../core/help-offer.js';
import { readAccounts, readStartTasks, startSources, withBriefs } from '../core/start-tasks.js';
import { helpBody, helpFacts, helpPanelMarkup } from '../help.js';
import { closeGuide, guideContext } from './walk.js';
import { openReport } from './report.js';
import { administrator } from '../core/administrators.js';

const narrow = '(max-width: 719.98px)';
const missedAfterMs = 1500;
const stuckWithinMs = 3000;
const tasksKeptMs = 300_000;
const firstStepWaitMs = 1500;
const offers = {
  new: { text: 'New here? See what this page asks of you.', label: 'Show me' },
  stuck: { text: 'Is something not working as you expect?', label: 'Get help' },
};

const closed = () => ({ typed: '', asked: null, unfolded: null, drawn: '', guides: [], opener: null, offered: '', missedTimer: 0, settling: false });
const unread = () => ({ summary: null, notifications: null, startTasks: null, startTasksAt: -Infinity, accounts: [], firstStep: null });
const view = { ...closed(), ...unread() };
onForget(() => { closeHelp(); withdrawOffer(); Object.assign(view, closed(), unread()); });

const panel = () => document.getElementById('help');
const offer = () => document.getElementById('help-offer');
const isOpen = () => Boolean(panel()) && !panel().hidden;
const here = () => parseHash(location.hash).path || state.view;
const track = (name, props) => insight.track(name, { ...screenFields(state.view, here()), props });

const shutMenuOf = element => element.closest('[data-menu]:not([open])');
const inReach = element => (shutMenuOf(element) ?? element).getClientRects().length > 0;

function onPage(selector) {
  return [...document.querySelectorAll(selector)].some(element => inReach(element) && !element.closest('[inert], #help') && !element.disabled);
}

/** What Help knows about the person's own work, from what Unfold read last. */
export function currentFacts() {
  return helpFacts({ now: state.latestNow, snoozes: state.nowSnoozes, path: here(), detail: state.ploegDetail?.item, signal: state.statusSignal, summary: view.summary, notifications: view.notifications, startTasks: view.startTasks, accounts: view.accounts, firstStep: view.firstStep, reports: state.reportDesk });
}

/** Reads the person's own open tasks and whom to assign one to, at most once in five minutes. Resolves to whether it read them now. */
export async function readOwnTasks() {
  if (!guideContext().acts || performance.now() - view.startTasksAt < tasksKeptMs) return false;
  const { epoch } = state;
  view.startTasksAt = performance.now();
  const sources = startSources();
  const [read, accounts] = await Promise.all([readStartTasks().then(async all => ({ ...all, lists: await withBriefs(all.lists) })), readAccounts().catch(() => view.accounts)]);
  if (state.epoch !== epoch) return false;
  Object.assign(view, { startTasks: { sources, ...read }, accounts });
  return true;
}

/** Resolves once Unfold read what waits for this person, or could not. */
function nowRead() {
  if (state.latestNow) return Promise.resolve();
  return new Promise(resolve => {
    const stop = onCountsChange(() => { stop(); resolve(); });
    refreshCounts().catch(() => {});
  });
}

/** Reads what is still to connect while no agent did anything for this person yet. A failed read keeps what Unfold knew. */
export async function readOwnFirstStep() {
  const { acts, hasTasks, starts } = guideContext();
  const { epoch } = state;
  if (!acts) return;
  await nowRead();
  if (state.epoch !== epoch || !nothingYet(state.latestNow)) return;
  const step = await readFirstStep({ read: api, hasTasks, mayStart: starts }).catch(() => view.firstStep);
  if (state.epoch === epoch) view.firstStep = step;
}

/** Reads what only an answer needs: the spend of a week and whether the person gets messages. A failed read leaves its sentence out. */
export async function readForAnswers() {
  const { epoch } = state;
  const read = async (name, path) => {
    if (view[name]) return;
    const answer = await api(path).catch(() => null);
    if (state.epoch === epoch) view[name] = answer;
  };
  await Promise.all([read('summary', '/api/ploeg/summary?window=7d'), read('notifications', '/api/me/notifications')]);
}

function draw() {
  if (!isOpen() || (view.settling && !view.typed.trim())) return;
  const body = document.getElementById('help-body');
  const { html, guides } = helpBody({ typed: view.typed, path: here(), asked: view.asked, open: view.unfolded, context: guideContext(), facts: currentFacts(), on: onPage });
  view.guides = guides;
  if (guides.includes('give-task')) readOwnTasks().then(read => { if (read) draw(); }, () => {});
  if (html === view.drawn) return;
  const focused = body.contains(document.activeElement) ? document.activeElement.id : '';
  view.drawn = html;
  body.innerHTML = html;
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

function showExpanded(open) {
  state.helpOpen = open;
  for (const control of document.querySelectorAll('[data-help-button]')) control.setAttribute('aria-expanded', String(open));
}

function unfold(event) {
  const entry = event.target.closest?.('details[data-guide]');
  if (!entry?.isConnected) return;
  if (entry.open) {
    if (view.unfolded !== entry.dataset.guide) track('help.answered', { guide: entry.dataset.guide, from: view.typed.trim() ? 'search' : 'page' });
    view.unfolded = entry.dataset.guide;
  } else if (view.unfolded === entry.dataset.guide) view.unfolded = '';
}

function follow(event) {
  const control = event.target.closest?.('a[href], [data-action]');
  if (!control || control.dataset.action?.startsWith('help-')) return;
  if (control.dataset.guide) track('help.followed', { guide: control.dataset.guide });
  if (!event.metaKey && !event.ctrlKey && control.target !== '_blank') closeHelp({ refocus: false });
}

/**
 * Opens Help beside the page, on the page's own questions.
 * @param {{ from?: string, guide?: string | null, opener?: Element | null }} [options] `guide` is the question to open first.
 */
export function openHelp({ from = 'button', guide = null, opener = null } = {}) {
  const box = panel();
  if (!box || !state.bootstrap) return;
  closeGuide();
  withdrawOffer();
  keepOfferMemory(afterOpened(readOfferMemory()));
  Object.assign(view, closed(), { asked: guide, unfolded: guide, opener });
  box.innerHTML = helpPanelMarkup();
  box.hidden = false;
  showExpanded(true);
  track('help.opened', { from });
  view.settling = !view.firstStep && (!state.latestNow || nothingYet(state.latestNow));
  const settle = () => { view.settling = false; draw(); };
  readOwnFirstStep().then(settle);
  if (view.settling) setTimeout(settle, firstStepWaitMs); else draw();
  const start = matchMedia(narrow).matches ? box : document.getElementById('help-search');
  start.focus({ preventScroll: true });
  refreshCounts().catch(() => {});
  readForAnswers().then(draw, () => {});
}

/** Closes Help and, unless something else takes over, gives the focus back to what opened it. */
export function closeHelp({ refocus = true } = {}) {
  const box = panel();
  if (!isOpen()) return;
  const focused = box.contains(document.activeElement);
  clearTimeout(view.missedTimer);
  box.hidden = true;
  showExpanded(false);
  if (!focused || !refocus) return;
  const opener = view.opener?.isConnected && view.opener !== document.body ? view.opener : [...document.querySelectorAll('[data-help-button]')].find(control => control.getClientRects().length > 0);
  opener?.focus({ preventScroll: true });
}

function search(input) {
  Object.assign(view, { typed: input.value, asked: null, unfolded: null });
  draw();
  clearTimeout(view.missedTimer);
  if (!input.value.trim()) return;
  const found = view.guides.length;
  announce(found ? `${found} ${found === 1 ? 'answer' : 'answers'}` : 'No answer yet');
  if (!found) view.missedTimer = setTimeout(() => track('help.missed', {}), missedAfterMs);
}

function press(control) {
  const target = [...document.querySelectorAll(control.dataset.press)].find(element => !element.closest('#help') && inReach(element));
  track('help.followed', { guide: control.dataset.guide });
  closeHelp({ refocus: false });
  if (!target) return;
  shutMenuOf(target)?.setAttribute('open', '');
  target.scrollIntoView({ block: 'center', behavior: 'instant' });
  if (target.matches('button, a[href]')) { target.focus({ preventScroll: true }); target.click(); return; }
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

function placeOffer() {
  const control = [...document.querySelectorAll('[data-help-button]')].find(element => element.getClientRects().length > 0);
  if (!control || !offer()) return false;
  const box = control.getBoundingClientRect();
  offer().style.setProperty('--offer-end', `${Math.max(8, Math.round(document.documentElement.clientWidth - box.right))}px`);
  offer().style.setProperty('--offer-top', `${Math.round(box.bottom)}px`);
  return true;
}

function withdrawOffer() {
  const box = offer();
  if (!box || box.hidden) return;
  box.hidden = true;
  box.innerHTML = '';
}

/**
 * Offers Help in one line under its button, when {@link mayOffer} allows it. It opens nothing by itself, takes no
 * focus and leaves when the person goes to another page.
 * @param {'new' | 'stuck'} kind
 */
export function offerHelp(kind) {
  const box = offer();
  const today = dayKey(Date.now());
  const memory = readOfferMemory();
  if (!box || !box.hidden || isOpen() || document.querySelector('dialog[open]') || !document.getElementById('guide')?.hidden) return;
  if (!mayOffer(kind, memory, { today, firstVisit: prefs.get('lastVisit') === null }) || !placeOffer()) return;
  keepOfferMemory(afterOffered(memory, today));
  view.offered = kind;
  const { text, label } = offers[kind];
  box.innerHTML = offerLine({ id: 'help-offer', text, label, takeAction: 'help-offer-take', closeAction: 'help-offer-close' });
  box.hidden = false;
  announce(text);
}

const lastSignal = { 'ui.rage_click': -Infinity, 'ui.dead_click': -Infinity };

/** Offers Help to somebody who presses again and again on something that does nothing, or opens and leaves the same page twice. */
export function helpWhenStuck(signal) {
  if (!state.bootstrap) return;
  if (Object.hasOwn(lastSignal, signal)) lastSignal[signal] = performance.now();
  const pressingInVain = Object.values(lastSignal).every(at => performance.now() - at < stuckWithinMs);
  if (signal === 'ui.u_turn' || pressingInVain) offerHelp('stuck');
}

const pageIsEmpty = () => Boolean(document.querySelector('#main .page-body > .empty-state:only-child'));

/** Starts Help for the signed-in person, and offers it to somebody whose first page is not Now, as from a message, when something stands there. */
export function startHelp() {
  const box = panel();
  if (!box || box.dataset.started) return;
  box.dataset.started = '';
  box.addEventListener('toggle', unfold, true);
  box.addEventListener('click', follow);
  addEventListener('hashchange', () => { withdrawOffer(); if (isOpen()) Object.assign(view, { asked: null, unfolded: null }); requestAnimationFrame(draw); });
  addEventListener('resize', placeOffer);
  onCountsChange(draw);
  onStatusSignal(draw);
  if (['work', 'proposed', 'session'].includes(state.view) && !pageIsEmpty()) offerHelp('new');
}

async function copyRequest() {
  const request = connectRequest(`${location.origin}${location.pathname}#projects/new`);
  try { await navigator.clipboard.writeText(request); notify(`Copied. Send it to ${administrator()}.`); }
  catch { notify(`Unfold could not copy it. Send this: ${request}`, true); }
}

function closeOnEscape(event) {
  if (event.key !== 'Escape' || !isOpen() || document.querySelector('dialog[open]')) return false;
  if (!panel().contains(document.activeElement) && document.activeElement !== document.body) return false;
  event.preventDefault();
  closeHelp();
  return true;
}

/** Help: the panel beside any page with the answers for that page, and the one-line offer under its button. */
export default {
  id: 'help',
  actions: {
    'help-open': control => {
      const guide = control.dataset.value ?? null;
      if (isOpen() && !guide) closeHelp(); else openHelp({ from: guide ? 'search' : 'button', guide, opener: guide ? null : control });
    },
    'help-close': () => closeHelp(),
    'help-press': press,
    'help-copy-request': copyRequest,
    'help-ask': control => { closeHelp({ refocus: false }); return openReport({ kind: 'idea', happened: `I looked in Help for “${control.dataset.typed}” and found no answer.` }); },
    'help-offer-take': () => openHelp({ from: view.offered }),
    'help-offer-close': () => { keepOfferMemory(afterClosed(readOfferMemory())); withdrawOffer(); },
  },
  inputs: { '#help-search': search },
  keys: [closeOnEscape],
};
