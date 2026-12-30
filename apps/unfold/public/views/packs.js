import { state, disconnect, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { $, escape, renderHtml, announce, notify } from '../core/dom.js';
import { count } from '../core/format.js';
import { prefs } from '../core/prefs.js';
import { isTyping } from '../core/keys.js';
import { button, packTrayItem } from '../core/ui.js';
import { shell } from '../shell.js';
import { cardView } from '../cards/card-model.js';
import { webglSupport } from '../cards/registry.js';
import { faceFacts } from '../cards/skins/forge/forge-model.js';
import { cardAsOf, copyCard, momentText, packSummaryText, periodLabel, pullIntensity, pullText } from '../cards/collection-model.js';
import { drawThumbnail, thumbnailsSupported } from '../cards/thumbs.js';
import { cardMotion, cardSounds, effects } from '../cards/effects/unfold.js';
import { contentsLine, oddsPage, openedPage, packContents, revealedTitle, shelfPage, skipButton } from '../screens/packs/page.js';

const view = { page: 'shelf', data: null, odds: null, opened: null, error: '', loading: false, request: 0, ceremony: null, release: null };
onForget(() => { endCeremony(); Object.assign(view, { page: 'shelf', data: null, odds: null, opened: null, error: '', loading: false, request: view.request + 1 }); });

const reducedMotion = () => cardMotion() !== 'full';

function drawSummaryThumbs(opened) {
  for (const canvas of document.querySelectorAll('canvas[data-summary]')) {
    const entry = opened.pack.entries.find(item => item.workItemId === canvas.dataset.summary);
    if (entry?.card) void drawThumbnail(canvas, copyCard(entry.card, { role: entry.copy?.role, pull: entry.pull })).then(ok => { canvas.dataset.drawn = ok ? 'true' : 'failed'; });
  }
}

function renderPacks() {
  if (view.ceremony && view.page === 'shelf') return;
  const titles = { shelf: ['Packs', 'Your cards from each period, with a cosmetic pull for every new one.'], odds: ['Pack odds', 'Every chance a pull is drawn with, published before you open a pack.'], pack: ['Opened pack', 'What this pack held and what it pulled.'] };
  const [title, subtitle] = titles[view.page];
  const content = view.page === 'odds' ? oddsPage(view) : view.page === 'pack' ? openedPage(view, { painted: thumbnailsSupported() }) : shelfPage(view, { flat: webglSupport() === 'none', sound: Boolean(prefs.get('cardSound')) });
  const actions = view.page === 'shelf' ? button({ label: 'Odds', href: '#packs/odds', size: 'sm', variant: 'ghost' }) : button({ label: 'Packs', href: '#packs', size: 'sm', variant: 'ghost', icon: 'pack' });
  renderHtml(shell(content, { title, subtitle, actions, breadcrumbs: view.page === 'shelf' ? undefined : [{ label: 'Your cards' }, { label: 'Packs', href: '#packs' }, { label: title }] }));
  if (view.page === 'pack' && view.opened) drawSummaryThumbs(view.opened);
  if (view.page === 'shelf') void startStage();
}

function startStage() {
  const stage = $('#pack-stage');
  const pack = view.data?.packs.find(entry => entry.next);
  if (!stage || !pack || stage.dataset.ready) return view.stageReady;
  stage.dataset.ready = 'true';
  view.stageReady = webglSupport() === 'none' ? Promise.resolve() : buildStage(stage, pack);
  return view.stageReady;
}

async function buildStage(stage, pack) {
  try {
    const { createPackCeremony } = await import('../cards/pack-scene.js');
    if (!stage.isConnected) return;
    const scene = await createPackCeremony(stage, { title: periodLabel(pack.period), subtitle: pack.demo ? 'Demo · no spend' : contentsLine(pack), count: pack.count, demo: pack.demo, seed: [...pack.id].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7), reduced: reducedMotion(), software: webglSupport() === 'software', sounds: cardSounds });
    if (!stage.isConnected) { scene.dispose(); return; }
    stage.dataset.scene = 'ready';
    view.scene = scene;
    scene.onTearProgress = progress => { const hint = $('#pack-hint'); if (hint && progress > 0.05) hint.hidden = true; };
    scene.onTearComplete = () => void tearOpen(pack.id);
  } catch {
    stage.dataset.scene = 'failed';
  }
}

function setPrimary(label, { disabled = false } = {}) {
  const primary = $('#pack-primary');
  if (!primary) return;
  primary.querySelector('.button-label').textContent = label;
  primary.disabled = disabled;
  primary.querySelector('.kbd-group')?.remove();
}

function setPhase(phase) {
  const stage = $('#pack-stage');
  if (stage) stage.dataset.phase = phase;
  if (view.ceremony) view.ceremony.phase = phase;
}

function ordered(entries) {
  return [...entries.filter(entry => entry.kind === 'upgrade'), ...entries.filter(entry => entry.kind === 'new').sort((a, b) => a.intensity.level - b.intensity.level)];
}

function prepare(opened) {
  const odds = view.odds;
  return ordered(opened.pack.entries.filter(entry => entry.card).map(entry => {
    const copy = { role: entry.copy?.role, pull: entry.pull };
    const card = copyCard(entry.card, copy);
    const facts = faceFacts(cardView(card));
    let before = null;
    if (entry.kind === 'upgrade' && entry.moments.length) {
      const at = Date.parse(entry.moments[0].at) - 1000;
      before = faceFacts(cardView(copyCard(cardAsOf(entry.card, at), copy), { now: at }));
    }
    const fresh = entry.kind === 'new' && entry.pull;
    const shown = cardView(card);
    return { ...entry, facts, before, preview: Boolean(fresh && entry.pull.pattern !== 'none' && facts.coverage.level < 3), intensity: fresh ? pullIntensity(entry.pull, odds) : { level: 0, chargeMs: 450, burst: 30 }, pull: fresh ? entry.pull : null, shownPull: entry.pull, finishLabel: shown.finish.label };
  }));
}

function spoken(entry, index, total) {
  return `Card ${index + 1} of ${total}: ${entry.card.title}. ${entry.kind === 'upgrade' ? `Upgrade: ${entry.moments.map(momentText).join(', ')}` : pullText(entry.pull)}.`;
}

async function tearOpen(id) {
  if (view.ceremony) return;
  view.ceremony = { id, phase: 'opening', entries: [], index: -1, startedAt: performance.now(), scene: null };
  view.release = effects.hold('pack');
  await Promise.race([view.stageReady ?? Promise.resolve(), new Promise(done => setTimeout(done, 4000))]);
  if (!view.ceremony) return;
  const scene = view.scene ?? null;
  view.ceremony.scene = scene;
  setPhase('opening');
  setPrimary('Opening…', { disabled: true });
  const hint = $('#pack-hint');
  if (hint) hint.hidden = true;
  setTimeout(() => { if (view.ceremony && !$('#pack-skip')) $('#pack-primary')?.insertAdjacentHTML('afterend', skipButton()); }, effects.rules.skipAfterMs);
  try {
    const [opened] = await Promise.all([api(`/api/packs/${encodeURIComponent(id)}/open`, { method: 'POST', body: '{}' }), scene ? scene.tear() : Promise.resolve()]);
    if (!view.ceremony) return;
    view.ceremony.opened = opened;
    const entries = prepare(opened);
    view.ceremony.entries = entries;
    announce(`Pack opened: ${packSummaryText(opened.pack.entries).replace(/ · .*$/, '')}. Reveal them one by one.`);
    setPhase('dealing');
    if (scene) await scene.deal(entries);
    if (!view.ceremony) return;
    if (!entries.length) return showSummary();
    readyNext();
  } catch (error) {
    endCeremony();
    notify(error.message || 'The pack could not be opened.', true);
    await load();
  }
}

function showProgress({ entries }) {
  const progress = $('#pack-progress'), closed = entries.filter(entry => !entry.revealed).length;
  if (progress) progress.textContent = closed ? `${count(closed)} face down` : 'All open';
}

function readyNext() {
  const ceremony = view.ceremony;
  ceremony.index = ceremony.entries.findIndex(entry => !entry.revealed);
  if (ceremony.index < 0) return showSummary();
  setPhase('ready');
  const total = ceremony.entries.length;
  setPrimary(`Reveal card ${ceremony.index + 1} of ${total}`);
  showProgress(ceremony);
  if (ceremony.scene) setTimeout(() => ceremony.scene?.prepare?.(ceremony.index), 50);
}

async function revealCurrent() {
  const ceremony = view.ceremony;
  const entry = ceremony.entries[ceremony.index];
  if (!entry) return;
  setPhase('charging');
  setPrimary('Revealing…', { disabled: true });
  const title = $('#pack-title');
  if (title) title.innerHTML = '';
  if (ceremony.scene) await ceremony.scene.reveal();
  else fallbackReveal(entry);
  if (view.ceremony !== ceremony) return;
  entry.revealed = true;
  showProgress(ceremony);
  if (title) title.innerHTML = revealedTitle(entry, view.odds);
  announce(spoken(entry, ceremony.index, ceremony.entries.length));
  const tray = $('#pack-tray');
  if (tray) tray.insertAdjacentHTML('beforeend', packTrayItem({ title: entry.card.title, pull: entry.kind === 'upgrade' ? 'Upgrade' : pullText(entry.pull) }));
  setPhase('revealed');
  const last = ceremony.entries.every(item => item.revealed);
  setPrimary(last ? 'See summary' : 'Next card');
}

function fallbackReveal(entry) {
  const card = $('#pack-flat-card'), pack = $('.pack-flat');
  if (pack) pack.hidden = true;
  if (!card) return;
  card.hidden = false;
  card.innerHTML = `<b>${escape(entry.card.title)}</b><span>${escape(pullText(entry.shownPull))}</span>`;
}

async function advance() {
  const ceremony = view.ceremony;
  setPhase('moving');
  setPrimary('Next card', { disabled: true });
  const title = $('#pack-title');
  if (title) title.innerHTML = '';
  if (ceremony.scene) await ceremony.scene.advance();
  if (view.ceremony !== ceremony) return;
  readyNext();
}

function showSummary() {
  const ceremony = view.ceremony;
  const opened = ceremony?.opened;
  endCeremony();
  if (!opened) return void load();
  const stage = $('#pack-stage')?.closest('section');
  if (stage) stage.outerHTML = packContents(opened, { fresh: true, painted: thumbnailsSupported() });
  drawSummaryThumbs(opened);
  const heading = $('#pack-summary-title');
  if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  announce(`Pack opened. ${packSummaryText(opened.pack.entries)}.`);
  view.lastOpened = opened;
}

function endCeremony() {
  view.ceremony?.scene?.dispose();
  view.scene?.dispose();
  view.scene = null;
  view.stageReady = null;
  view.ceremony = null;
  view.release?.();
  view.release = null;
}

async function primary(element) {
  const ceremony = view.ceremony;
  if (!ceremony) return tearOpen(element.dataset.id);
  if (ceremony.phase === 'ready') return revealCurrent();
  if (ceremony.phase === 'revealed') return ceremony.entries.every(entry => entry.revealed) ? showSummary() : advance();
}

function skip() {
  const ceremony = view.ceremony;
  if (!ceremony?.opened) return;
  ceremony.scene?.skip();
  showSummary();
}

function packKeys(event) {
  if (state.view !== 'packs' || view.page !== 'shelf' || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return false;
  if (event.key !== ' ' && event.key !== 'Enter') return false;
  if (event.target instanceof Element && event.target.closest('button, a, input, select, summary')) return false;
  const button = $('#pack-primary');
  if (!button || button.disabled) return false;
  event.preventDefault();
  button.click();
  return true;
}

async function load() {
  const request = ++view.request;
  view.loading = true;
  view.error = '';
  renderPacks();
  try {
    if (view.page === 'odds') view.odds = await api('/api/packs/odds');
    else if (view.page === 'pack') { const [opened, odds] = await Promise.all([api(`/api/packs/${encodeURIComponent(view.packId)}`), view.odds ? view.odds : api('/api/packs/odds')]); if (request !== view.request) return; view.opened = opened; view.odds = odds; }
    else { const [data, odds] = await Promise.all([api('/api/packs'), view.odds ? view.odds : api('/api/packs/odds')]); if (request !== view.request) return; view.data = data; view.odds = odds; }
  } catch (error) { if (request !== view.request) return; if (error.status !== 401) view.error = error.message; }
  view.loading = false;
  if (state.view === 'packs' && request === view.request) renderPacks();
}

async function enterPacks({ page = 'shelf', id } = {}) {
  disconnect(); state.session = null; state.view = 'packs';
  endCeremony();
  view.page = page;
  view.packId = id;
  if (page === 'pack') view.opened = null;
  await load();
}

/** Packs (`#packs`, `#packs/odds`, `#packs/<id>`): the signed-in person's packs in order, the rip ceremony for the next sealed one, the published odds and each opened pack's contents. */
export default {
  id: 'packs',
  match: hash => {
    if (hash === 'packs') return { page: 'shelf' };
    if (hash === 'packs/odds') return { page: 'odds' };
    const opened = /^packs\/([A-Za-z0-9_.:@~-]{1,120})$/.exec(hash);
    return opened ? { page: 'pack', id: decodeURIComponent(opened[1]) } : null;
  },
  enter: enterPacks,
  render: renderPacks,
  actions: {
    'pack-stage': () => { const phase = view.ceremony?.phase; if (phase === 'ready' || phase === 'revealed') $('#pack-primary')?.click(); },
    'pack-primary': primary,
    'pack-skip': skip,
    'pack-to-binder': () => { location.hash = '#binder'; },
    'pack-back': (element, event) => { event?.preventDefault?.(); void load(); },
  },
  changes: { '[data-pack-sound]': element => { prefs.set('cardSound', element.checked); announce(element.checked ? 'Card sound on' : 'Card sound off'); } },
  keys: [packKeys],
};
