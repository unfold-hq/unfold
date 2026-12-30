import { state, disconnect, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { $, renderHtml, announce } from '../core/dom.js';
import { button } from '../core/ui.js';
import { buildHash } from '../core/route.js';
import { shell } from '../shell.js';
import { cardAsOf, copyCard, momentText } from '../cards/collection-model.js';
import { drawThumbnail, thumbnailsSupported } from '../cards/thumbs.js';
import '../cards/unfold-card.js';
import { cardMotion, clearEffects, effects } from '../cards/effects/unfold.js';
import { cardBefore } from '../cards/effects/moments.js';
import { awayMarkup, binderPage, focusFacts } from '../screens/binder/page.js';

const view = { data: null, odds: null, error: '', loading: false, focus: null, team: '', role: '', away: null, awayIndex: 0, awayTimer: 0, played: false, request: 0 };
onForget(() => { stopAway(); Object.assign(view, { data: null, odds: null, error: '', loading: false, focus: null, team: '', role: '', away: null, awayIndex: 0, played: false, request: view.request + 1 }); });

const reducedMotion = () => cardMotion() !== 'full';
const readMs = 1200;
const wait = ms => new Promise(done => { view.awayTimer = setTimeout(done, ms); });

const visibleCopies = () => (view.data?.copies ?? []).filter(entry => (!view.team || entry.card.team === view.team) && (!view.role || entry.copy.role === view.role));

function focused() {
  const copies = view.data?.copies ?? [];
  return copies.find(entry => entry.card.workItemId === view.focus) ?? visibleCopies()[0] ?? copies[0] ?? null;
}

function titleOf(id) {
  return view.data?.copies.find(entry => entry.card.workItemId === id)?.card.title ?? `Work Item #${id}`;
}

const awayBanner = () => awayMarkup((view.away ?? []).map(moment => ({ title: titleOf(moment.workItemId), moment })), { index: view.awayIndex, still: reducedMotion() });

function renderBinder() {
  const actions = [button({ label: 'Packs', icon: 'pack', href: '#packs', size: 'sm' }), button({ label: 'Card logins', icon: 'user', href: '#settings/cards', size: 'sm', variant: 'ghost' })];
  const content = binderPage(view, { copies: visibleCopies(), shown: focused(), away: awayBanner(), painted: thumbnailsSupported() });
  renderHtml(shell(content, { title: 'Binder', subtitle: 'Your copies of Run cards. Only you can see this page.', actions }));
  if (view.data?.copies.length) { mountFocus(); drawThumbs(); }
}

function mountFocus({ asOf = null, card = null } = {}) {
  const element = $('#binder-focus');
  const entry = focused();
  if (!element || !entry) return;
  if (cardMotion() !== 'full') element.setAttribute('motion', 'still');
  else element.removeAttribute('motion');
  element.asOf = asOf;
  element.card = card ?? copyCard(entry.card, entry.copy);
}

function drawThumbs() {
  for (const canvas of document.querySelectorAll('canvas[data-thumb]')) {
    const entry = view.data.copies.find(item => item.card.workItemId === canvas.dataset.thumb);
    if (entry) void drawThumbnail(canvas, copyCard(entry.card, entry.copy)).then(ok => { if (ok) canvas.dataset.drawn = 'true'; else canvas.dataset.drawn = 'failed'; });
  }
}

function setFocus(id) {
  view.focus = id;
  for (const button of document.querySelectorAll('[data-action="binder-focus"]')) button.setAttribute('aria-pressed', String(button.dataset.id === id));
  const facts = $('#binder-focus-facts');
  if (facts) facts.innerHTML = focusFacts(focused(), view.odds);
  mountFocus();
}

function stopAway() {
  clearTimeout(view.awayTimer);
  view.awayTimer = 0;
}

function finishAway() {
  stopAway();
  if (view.away) clearEffects();
  view.away = null;
  const banner = $('#binder-away');
  if (banner) banner.innerHTML = '';
  mountFocus();
}

async function playAway() {
  const away = view.away;
  const run = view.request;
  for (let index = 0; index < away.length; index++) {
    if (view.away !== away || run !== view.request) return;
    view.awayIndex = index;
    const moment = away[index];
    const entry = view.data.copies.find(item => item.card.workItemId === moment.workItemId);
    if (!entry) continue;
    if (view.focus !== entry.card.workItemId) setFocus(entry.card.workItemId);
    const banner = $('#binder-away');
    if (banner) banner.innerHTML = awayBanner();
    const at = Date.parse(moment.at);
    const later = away.slice(index + 1).some(next => next.workItemId === moment.workItemId);
    const shown = later ? cardAsOf(entry.card, at + 1000) : entry.card;
    mountFocus(later ? { asOf: at + 1000, card: copyCard(shown, entry.copy) } : {});
    announce(`${entry.card.title}: ${momentText(moment)}`);
    const host = $('#binder-focus');
    const ticket = effects.request(moment, { key: `binder:${moment.workItemId}`, host, card: copyCard(shown, entry.copy), before: copyCard(cardBefore(shown, moment, cardAsOf), entry.copy) });
    await ticket.done;
    if (view.away !== away || run !== view.request) return;
    await wait(readMs);
  }
  if (view.away === away) finishAway();
}

async function load() {
  const request = ++view.request;
  view.loading = true;
  renderBinder();
  try {
    const [data, odds] = await Promise.all([api('/api/binder'), view.odds ? Promise.resolve(view.odds) : api('/api/packs/odds')]);
    if (request !== view.request) return;
    view.data = data;
    view.odds = odds;
    view.error = '';
    if (!data.copies.some(entry => entry.card.workItemId === view.focus)) view.focus = data.copies[0]?.card.workItemId ?? null;
    if (!view.played && data.away.length) { view.away = data.away; view.awayIndex = 0; }
    view.played = true;
    api('/api/binder/seen', { method: 'POST', body: JSON.stringify({ until: data.seenUntil, cards: [...new Set(data.away.map(moment => moment.workItemId))] }) }).catch(() => {});
  } catch (error) {
    if (request !== view.request) return;
    if (error.status !== 401) view.error = error.message;
  }
  view.loading = false;
  if (state.view !== 'binder') return;
  renderBinder();
  if (view.away?.length && !reducedMotion()) void playAway();
}

async function enterBinder({ query = {} } = {}) {
  disconnect(); state.session = null; state.view = 'binder';
  stopAway();
  clearEffects();
  view.played = false;
  view.away = null;
  if (query.card) view.focus = query.card;
  await load();
}

/** The binder (`#binder`): the signed-in person's own copies of Run cards, newest moment first, filtered by Team and role, a focused card in 3D, personal readouts and, once per visit, what changed while they were away. */
export default {
  id: 'binder',
  match: hash => hash === 'binder' ? {} : null,
  enter: enterBinder,
  render: renderBinder,
  actions: {
    'binder-focus': element => { if (view.away) finishAway(); setFocus(element.dataset.id); const hash = `#${buildHash('binder', { card: element.dataset.id })}`; if (location.hash !== hash) history.replaceState(null, '', hash); $('#binder-focus')?.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); },
    'binder-role': element => { view.role = element.dataset.id; renderBinder(); },
    'binder-away-skip': () => { finishAway(); announce('Caught up'); },
  },
  changes: {
    '#binder-team': element => { view.team = element.value; renderBinder(); },
  },
};
