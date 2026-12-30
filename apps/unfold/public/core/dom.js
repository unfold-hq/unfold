import { state } from './state.js';

/** Returns the first element matching `selector`. */
export const $ = selector => document.querySelector(selector);
/** Escapes a value for HTML text and attribute positions. */
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
/** Returns the URL when it is http(s) without embedded credentials, otherwise null. */
export function safeUrl(value) { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; } }

const drawnValue = field => field.tagName === 'SELECT' ? ([...field.options].find(option => option.defaultSelected) ?? field.options[0])?.value : field.defaultValue;
const typedFields = () => [...document.querySelectorAll('#app form :is(textarea, select)[id]')].filter(field => field.value !== drawnValue(field)).map(field => [field.id, field.value]);

/** Empties the text a person typed in `form` once it was sent, and puts its choices back, also in the copy of the form a render drew meanwhile. */
export function clearTyped(form) {
  for (const field of form?.querySelectorAll(':is(textarea, select)[id]') ?? []) {
    for (const each of [field, document.getElementById(field.id)]) if (each) each.value = each.tagName === 'SELECT' ? drawnValue(each) : '';
  }
}

/** A selector that finds the same control in the page once it is drawn again: its id, the fold it opens, or its link and data. */
function sameControl(element) {
  if (element?.id) return `#${CSS.escape(element.id)}`;
  if (!element?.attributes || !$('#app')?.contains(element)) return '';
  const tag = element.tagName.toLowerCase();
  if (tag === 'summary' && element.parentElement.id) return `#${CSS.escape(element.parentElement.id)} > summary`;
  const marks = [...element.attributes].filter(({ name }) => name === 'href' || name.startsWith('data-'));
  return marks.length ? `#app ${tag}${marks.map(({ name, value }) => `[${name}="${CSS.escape(value)}"]`).join('')}` : '';
}

const openMenus = () => [...document.querySelectorAll('#app [data-menu][open][id]')].map(({ id }) => id);
const foldsAsLeft = () => [...document.querySelectorAll('#main details[id]:not([data-menu])')].map(({ id, open }) => [id, open]);

/**
 * Replaces #app with `markup`, keeping focus, the menu that stands open and text selection. After a route change
 * (`state.focusHeading`) it moves focus to the page heading `#page-title` and announces its text. Two options are for a
 * page that redraws while an agent works: `keepTyped` keeps what a person typed in a form's text area or chose in it and did
 * not send (`clearTyped` empties it), and `keepFolds` leaves each fold with an id open or closed as it stood, before the browser
 * measures the page, so what a person reads stays where it is.
 */
export function renderHtml(markup, { keepTyped = false, keepFolds = false } = {}) {
  const typed = keepTyped ? typedFields() : [];
  const active = document.activeElement;
  const focused = sameControl(active);
  const menus = openMenus();
  const folds = keepFolds ? foldsAsLeft() : [];
  const selection = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
  $('#app').innerHTML = markup;
  for (const [id, value] of typed) { const field = document.getElementById(id); if (field) field.value = value; }
  for (const [id, open] of folds) document.getElementById(id)?.toggleAttribute('open', open);
  for (const id of menus) document.getElementById(id)?.setAttribute('open', '');
  if (focused) {
    const replacement = $(focused);
    replacement?.focus({ preventScroll: true });
    if (selection && replacement?.setSelectionRange) try { replacement.setSelectionRange(...selection); } catch {}
  }
  const heading = state.focusHeading && document.getElementById('page-title');
  if (heading) {
    state.focusHeading = false;
    if (!focused || !$(focused)) heading.focus({ preventScroll: true });
    announce(heading.textContent.trim());
  }
}

const alike = (shown, wanted) => shown.nodeType === 1 && shown.tagName === wanted.tagName && shown.id === wanted.id && shown.dataset.action === wanted.dataset.action;

function takeAttributes(shown, wanted) {
  for (const { name } of [...shown.attributes]) if (!wanted.hasAttribute(name)) shown.removeAttribute(name);
  for (const { name, value } of wanted.attributes) if (shown.getAttribute(name) !== value) shown.setAttribute(name, value);
}

function align(node, next) {
  const children = [...next.childNodes];
  children.forEach((wanted, place) => {
    const shown = node.childNodes[place];
    if (!shown) node.append(wanted);
    else if (shown.isEqualNode(wanted)) return;
    else if (alike(shown, wanted)) { takeAttributes(shown, wanted); align(shown, wanted); }
    else shown.replaceWith(wanted);
  });
  while (node.childNodes.length > children.length) node.lastChild.remove();
}

/**
 * Makes `node` hold `markup` and leaves every element in place that stays the same, for a part of a page that is drawn
 * again every second or two. A button someone is pressing or has focused is then still there.
 */
export function updateHtml(node, markup) {
  const next = document.createElement('template');
  next.innerHTML = markup;
  align(node, next.content);
}

/** Draws with `draw` and leaves the first of `places` that a person sees where it was, whatever came or went above it. At the top of a page nothing is held, so what comes there is seen. */
export function inPlace(places, draw) {
  const tops = () => new Map([...document.querySelectorAll(places)].filter(place => place.checkVisibility()).map(place => [place.id, place.getBoundingClientRect().top]));
  const seen = scrollY ? [...tops()].filter(([, top]) => top >= 0 && top < innerHeight) : [];
  draw();
  const now = tops(), held = seen.find(([id]) => now.has(id));
  if (held) scrollBy({ top: now.get(held[0]) - held[1], behavior: 'instant' });
}

/** Saves `content` as a file named `filename`. */
export function download(filename, content, type = 'text/plain') {
  const link = document.createElement('a'); const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let toast;

/**
 * Shows `message` in the toast for a few seconds, styled as an error when `error` is true. While a dialog is open the
 * toast lives inside it, because everything outside an open dialog is dimmed, inert and silent to a screen reader.
 */
export function notify(message, error = false) {
  toast ??= $('#toast');
  raiseToast();
  toast.textContent = message; toast.className = `toast visible ${error ? 'error' : ''}`;
  clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => { toast.className = 'toast'; }, 5500);
}

function raiseToast() {
  const dialog = [...document.querySelectorAll('dialog:modal')].at(-1);
  const host = dialog ?? document.body;
  if (toast.parentElement !== host) {
    host.append(toast);
    dialog?.addEventListener('close', () => { if (toast.parentElement === dialog) raiseToast(); }, { once: true });
  }
  toast.hidePopover?.();
  toast.showPopover?.();
}

/** Speaks `message` through the polite live region. */
export function announce(message) { $('#announcement').textContent = message; }
