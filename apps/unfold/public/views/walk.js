import { state, onForget } from '../core/state.js';
import { parseHash } from '../core/route.js';
import { providerName, taskSources } from '../core/lookup.js';
import { clearestPlace, findGuide, guideTitle, handOverFor, onPage, opensDirectly, richText, stepNote, stepText } from '../core/guides.js';
import { filing } from '../core/report-follow.js';
import { guidePanel } from '../components/index.js';
import { canStartWork } from './start-work.js';

const savedKey = 'unfold.guide';
const loadingMs = 1500;
const settlingMs = 3000;
const narrow = '(max-width: 719.98px)';
const places = { wide: ['bottom-end', 'bottom-start', 'top-end', 'top-start'], narrow: ['bottom', 'top'] };
const touches = ['wheel', 'touchmove', 'pointerdown', 'keydown'];

const idle = () => ({ guide: null, index: 0, marked: null, found: null, enteredAt: 0, followed: false, focus: '', timer: 0, frame: 0 });
const view = idle();
let observer = null;

const panel = () => document.getElementById('guide');
const here = () => parseHash(location.hash).path;
const step = () => view.guide.steps[view.index];

/** What the guides' words depend on, for the signed-in person. */
export function guideContext() {
  const { user, mode, administratorTaskSources = 0 } = state.bootstrap ?? {};
  const sources = taskSources();
  const hiddenTasks = !sources.length && administratorTaskSources > 0;
  const providers = [...new Set(sources.map(source => source.provider))];
  const demo = mode === 'demo';
  return {
    demo,
    acts: Boolean(user) && user.role !== 'viewer',
    starts: canStartWork(),
    hasTasks: sources.length > 0,
    hiddenTasks,
    readsReports: user?.role === 'admin' && (!filing() || Boolean(state.reportDesk?.total)),
    tracker: !demo && providers.length === 1 ? providerName(providers[0]) : 'your task tracker',
    handOver: demo ? 'button' : hiddenTasks ? 'assign' : handOverFor(sources),
  };
}

function remember() {
  try {
    if (view.guide) sessionStorage.setItem(savedKey, JSON.stringify({ id: view.guide.id, index: view.index }));
    else sessionStorage.removeItem(savedKey);
  } catch { return; }
}

function remembered() {
  try { return JSON.parse(sessionStorage.getItem(savedKey) ?? 'null'); } catch { return null; }
}

const visible = element => element.getClientRects().length > 0 && !element.closest('[inert]');

function findTarget({ page, target } = step()) {
  if (!onPage(page, here())) return null;
  for (const selector of target) {
    const match = [...document.querySelectorAll(selector)].find(visible);
    if (match) return match;
  }
  return null;
}

function mark(element) {
  for (const marked of document.querySelectorAll('[data-guide-target]')) if (marked !== element) delete marked.dataset.guideTarget;
  if (element && !('guideTarget' in element.dataset)) element.dataset.guideTarget = '';
  view.marked = element;
}

function placeRects(names) {
  const box = panel();
  return names.map(name => { box.dataset.place = name; const { left, top, right, bottom } = box.getBoundingClientRect(); return { name, left, top, right, bottom }; });
}

function startOf(element) {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom: Math.min(bottom, top + innerHeight / 3) };
}

function place() {
  const rects = placeRects(places[matchMedia(narrow).matches ? 'narrow' : 'wide']);
  panel().dataset.place = clearestPlace(rects, view.marked ? startOf(view.marked) : null);
}

function bringIntoView(element) {
  const tall = element.getBoundingClientRect().height > innerHeight / 2;
  element.scrollIntoView({ block: tall || matchMedia(narrow).matches ? 'start' : 'center', behavior: 'instant' });
}

function setHtml(element, html) {
  if (element.dataset.html === html) return;
  element.dataset.html = html;
  element.innerHTML = html;
}

function drawNote() {
  const note = document.getElementById('guide-note');
  setHtml(note, stepNote(step(), guideContext(), { here: onPage(step().page, here()), found: view.found }));
  note.hidden = !note.innerHTML;
}

function keepFocus() {
  if (view.followed || !view.focus || panel().contains(document.activeElement)) return;
  document.getElementById(view.focus)?.focus({ preventScroll: true });
}

function locate() {
  view.frame = 0;
  if (!view.guide) return;
  const element = findTarget();
  const loaded = performance.now() - view.enteredAt >= loadingMs;
  const moved = element !== view.marked;
  mark(element);
  view.found = element ? true : loaded ? false : null;
  if (element && !view.followed && moved) { bringIntoView(element); place(); }
  drawNote();
  keepFocus();
}

function locateSoon() {
  if (view.guide && !view.frame) view.frame = requestAnimationFrame(locate);
}

function settle() {
  if (view.guide && view.marked && !view.followed) { bringIntoView(view.marked); place(); }
  view.followed = true;
}

function leaveToPerson(event) {
  if (!panel()?.contains(event.target)) view.followed = true;
}

function drawStep() {
  const { guide, index } = view;
  const count = guide.steps.length;
  document.getElementById('guide-title').textContent = guideTitle(guide);
  document.getElementById('guide-count').textContent = count > 1 ? `Step ${index + 1} of ${count}` : 'How do I…';
  setHtml(document.getElementById('guide-text'), richText(stepText(step(), guideContext())));
  const back = document.getElementById('guide-back');
  const next = document.getElementById('guide-next');
  if (index === 0 && document.activeElement === back) next.focus();
  back.hidden = index === 0;
  next.querySelector('.button-label').textContent = index === count - 1 ? 'Done' : 'Next';
}

function enterStep(index) {
  clearTimeout(view.timer);
  mark(null);
  Object.assign(view, { index, found: null, followed: false, enteredAt: performance.now() });
  remember();
  drawStep();
  view.timer = setTimeout(() => { locate(); view.timer = setTimeout(settle, settlingMs - loadingMs); }, loadingMs);
  place();
  locate();
}

function goTo(index) {
  const from = view.marked;
  const { page } = view.guide.steps[index];
  const focused = panel().contains(document.activeElement) ? document.activeElement.id : '';
  const link = from?.closest('a[href^="#work/"]') ?? from?.querySelector('a[href^="#work/"]');
  if (!onPage(page, here())) {
    if (opensDirectly(page)) location.hash = page;
    else if (link) location.hash = parseHash(link.getAttribute('href')).path;
  }
  view.focus = focused;
  enterStep(index);
}

function followPerson() {
  if (!view.guide) return;
  const following = view.guide.steps[view.index + 1];
  if (following && !onPage(step().page, here()) && onPage(following.page, here())) enterStep(view.index + 1);
  else enterStep(view.index);
}

function watchPage() {
  if (observer) return;
  observer = new MutationObserver(locateSoon);
  observer.observe(document.getElementById('app'), { childList: true, subtree: true, attributeFilter: ['data-guide-target'] });
  for (const type of touches) document.addEventListener(type, leaveToPerson, { passive: true, capture: true });
  addEventListener('hashchange', followPerson);
  addEventListener('resize', place);
}

function stopWatching() {
  observer?.disconnect();
  observer = null;
  for (const type of touches) document.removeEventListener(type, leaveToPerson, { capture: true });
  removeEventListener('hashchange', followPerson);
  removeEventListener('resize', place);
}

/** Ends the walk and takes its ring and panel off the screen. */
export function closeGuide() {
  stopWatching();
  clearTimeout(view.timer);
  cancelAnimationFrame(view.frame);
  mark(null);
  Object.assign(view, idle());
  remember();
  const box = panel();
  if (!box) return;
  const focused = box.contains(document.activeElement);
  box.hidden = true;
  box.innerHTML = '';
  if (focused) document.getElementById('main')?.focus({ preventScroll: true });
}

function openGuide(id) {
  const guide = findGuide(id, guideContext());
  const box = panel();
  if (!guide || !box) return false;
  closeGuide();
  view.guide = guide;
  box.innerHTML = guidePanel();
  box.hidden = false;
  watchPage();
  return true;
}

/** Continues the guide a reload interrupted at the same step, and leaves the person on the page they opened. */
export function startGuides() {
  const saved = remembered();
  if (view.guide || !Number.isInteger(saved?.index) || saved.index < 0) return;
  if (openGuide(String(saved.id))) enterStep(Math.min(saved.index, view.guide.steps.length - 1));
}

onForget(closeGuide);

function next() {
  if (view.index === view.guide.steps.length - 1) closeGuide();
  else goTo(view.index + 1);
}

function closeOnEscape(event) {
  if (event.key !== 'Escape' || !view.guide || !panel()?.contains(document.activeElement)) return false;
  event.preventDefault();
  closeGuide();
  return true;
}

/** The panel that walks along on the real screens a guide names, from the step on the page where the person is. */
export default {
  id: 'walk',
  actions: {
    'guide-start': button => {
      if (!openGuide(button.dataset.id)) { location.hash = 'guides'; return; }
      goTo(Math.max(0, view.guide.steps.findIndex(one => findTarget(one))));
      view.focus = panel().id;
      keepFocus();
    },
    'guide-back': () => goTo(view.index - 1),
    'guide-next': next,
    'guide-close': closeGuide,
  },
  keys: [closeOnEscape],
};
