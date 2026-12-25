import { state } from '../core/state.js';
import { $, announce, escape, notify } from '../core/dom.js';
import { badge, button, iconButton, segmented, timeAgo } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { isMac, isTyping, keyLabel, singleKeyAllowed } from '../core/keys.js';
import { browserName, buffers, captureScreen, privateRegions, rememberRequest } from '../core/report-capture.js';
import { applyReports, filing, markReportsSeen, refreshReports } from '../core/report-follow.js';
import { claudeCodePrompt, reportChoices, stageLooks, workBrief, workPicture } from '../core/report-looks.js';
import { api, uploadRefusal } from '../core/api.js';
import { createAnnotation, crossedBy, enclosedBy, markAround, markFrom, numberedMarks, pngWithin, sidesOf, strokeBounds, strokeFrom, targetAt, targetOf, touchedBy } from '../core/annotate.js';
import { hasMarkLines, withMarkLines, withoutEmptyMarkLines, withoutMarkNumber } from '../core/mark-lines.js';
import { screenshotUrl } from '../core/report-desk.js';
import { screenFields } from '../core/insight.js';
import { parseHash } from '../core/route.js';
import { followingPreferences, pushOffer, reportOfferMarkup } from '../core/push-offer.js';
import { pushSupported, subscribeBrowser } from './notifications.js';
import { takeShared } from '../core/shared-picture.js';
import { canStartWork, startWorkFrom } from './start-work.js';
import { startWorkOn } from './reports.js';

export const kinds = Object.freeze({
  broken: { label: 'Something broke', glyph: 'alert', question: 'What went wrong?', example: 'I pressed Approve and nothing happened. The Work Item still says it waits for me.' },
  confusing: { label: 'Confusing', glyph: 'help-circle', question: 'What was confusing?', example: 'I could not tell whether this Run was still going or had stopped.' },
  idea: { label: 'Missing', glyph: 'plus', question: 'What do you expect here?', example: 'A button that continues this work in my own Claude Code.' },
});
export const impacts = Object.freeze({ blocks: 'Blocks me', slows: 'Slows me down', minor: 'Small thing' });
/** The width below which the dialog asks one thing at a time: first the marks on a picture as large as the screen allows, then the words. Keep in step with `styles/report.css`. */
const narrowQuery = '(max-width: 60rem)';
const toolSet = [
  { id: 'pen', glyph: 'marker', label: 'Marker', key: 'm', hint: 'Draw round what you mean, or click a thing to box it' },
  { id: 'box', glyph: 'square', label: 'Highlight', key: 'h', hint: 'Click a thing on the screenshot to box it, or drag a box' },
  { id: 'arrow', glyph: 'arrow-up-right', label: 'Arrow', key: 'a', hint: 'Drag from where the arrow starts to what it points at' },
  { id: 'text', glyph: 'type', label: 'Label', key: 't', hint: 'Click where the label goes, type, then press Enter' },
  { id: 'blur', glyph: 'blur', label: 'Hide', key: 'b', hint: 'Click a thing to blur it, or drag over what to hide' },
];
const pictureHint = () => oneStepAtATime() ? 'Or choose a picture of any other app with the picture button' : 'Or paste a picture of any other app';
const pictureWidth = 2000;
const pictureHeight = 3000;
const draftKey = 'unfold.report.draft';
const draftDays = 7;
const pickable = 'a,button,input,select,textarea,summary,label,img,svg,canvas,h1,h2,h3,h4,p,li,tr,td,th,dt,dd,pre,table,[role],[data-action],[class*="chip"],[class*="badge"],[class*="card"],[class*="stat"],section,article,aside,nav,header,figure';
const controls = 'a,button,summary,label,input,select,textarea,[role="button"],[role="tab"],[role="link"],[role="checkbox"],[data-action]';
const roleNames = { a: 'link', button: 'button', input: 'field', select: 'menu', textarea: 'field', summary: 'disclosure', label: 'label', img: 'image', svg: 'icon', canvas: 'canvas', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', p: 'text', li: 'list item', tr: 'row', td: 'cell', th: 'column header', dt: 'term', dd: 'value', pre: 'code', table: 'table', section: 'section', article: 'article', aside: 'panel', nav: 'navigation', header: 'header', figure: 'figure', div: 'part', span: 'part' };
const parts = new Set(['section', 'article', 'aside', 'header', 'figure', 'li', 'div']);
const landmarks = new Set(['section', 'article', 'aside', 'nav', 'header']);
const headings = 'h1,h2,h3,h4';
const namedAtOnce = 3;
const containers = 'section,article,aside,nav,header,figure,table,dialog,[role="group"],[role="region"],[class*="card"]:not(a,button)';
const written = 'h1,h2,h3,h4,p';
const similarDelayMs = 600;
let current = null;
let similarTimer = null;

/**
 * A suggested title: the page's name and the first sentence of what happened, which the person can change. Something
 * missing or a confusing screen says so first, and the number of a mark is left out. Without a page, for a picture of another app, it is only the sentence.
 * @param {string} page
 * @param {string} happened
 * @param {keyof typeof kinds} [kind]
 */
export function suggestTitle(page, happened, kind = 'broken') {
  const first = withoutMarkNumber(withoutEmptyMarkLines(happened)).split(/(?<=[.!?])\s|\n/)[0].slice(0, 100);
  if (!first) return '';
  if (!page) return first.replace(/[.:]+$/, '');
  return kind === 'idea' ? `Missing on ${page}: ${first}` : kind === 'confusing' ? `Confusing on ${page}: ${first}` : `${page}: ${first}`;
}

const forScreenReaders = '.sr-only,.app-visually-hidden';

/** The words somebody sees in an element, or those only a screen reader says when it shows none. */
function words(element) {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const seen = [];
  const spoken = [];
  for (let node = walker.nextNode(); node && seen.length < 40; node = walker.nextNode()) {
    const said = node.data.trim();
    if (!said || node.parentElement.closest('[hidden]')) continue;
    (node.parentElement.closest(forScreenReaders) ? spoken : seen).push(said);
  }
  return (seen.length ? seen : spoken).join(' ');
}

function squish(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * An element the way a person would say it, `button “Approve”`, and the heading of the section it sits in. Text inside
 * a `[data-private]` region is never used, and a part of the page without a heading or label of its own has no name:
 * all its words after each other say nothing.
 */
function nameAndPlace(element, letters = 60) {
  const tag = element.tagName.toLowerCase();
  const role = element.getAttribute('role') || roleNames[tag] || tag;
  const hidden = Boolean(element.closest('[data-private]'));
  const labelled = element.getAttribute('aria-labelledby')?.split(/\s+/).map(id => element.ownerDocument.getElementById(id)).filter(Boolean).map(words).join(' ');
  const field = /^(input|select|textarea)$/.test(tag) ? element.labels?.[0]?.textContent || element.getAttribute('placeholder') : '';
  const headed = parts.has(tag) ? element.querySelector(headings) : null;
  const name = hidden ? '' : squish(element.getAttribute('aria-label') || labelled || field || (headed || !landmarks.has(tag) ? words(headed ?? element) : '') || element.getAttribute('title') || element.getAttribute('alt'), letters);
  const region = element.parentElement?.closest('section,article,aside,dialog,[role="region"]');
  const above = region && !region.closest('[data-private]') ? region.querySelector(headings) : null;
  const heading = above && above !== headed ? squish(words(above), 40) : '';
  return { name: `${role}${name ? ` “${name}”` : ''}`, place: heading !== name ? heading : '' };
}

/**
 * Names a page element for the report: what it is, what it is called and the section it sits in, for example
 * `button “Approve” in “Delivery gate”`.
 * @param {Element} element
 */
export function describeElement(element) {
  const { name, place } = nameAndPlace(element);
  return squish(`${name}${place ? ` in “${place}”` : ''}`, 200);
}

/**
 * Names everything one line was drawn round, for example `button “Copy link”, button “Close” and 2 more in “Runs”`.
 * Without a section they share it says which part of the page holds them.
 * @param {Element[]} elements
 * @param {Element | null} [holder]
 */
export function describeElements(elements, holder = null) {
  if (elements.length === 1 && !holder) return describeElement(elements[0]);
  const all = elements.map(element => nameAndPlace(element, 36));
  const named = all.slice(0, all.length > namedAtOnce + 1 ? namedAtOnce : all.length).map(entry => entry.name);
  const rest = all.length - named.length;
  const items = rest ? [...named, `${rest} more`] : named;
  const list = items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0];
  const [place] = all.map(entry => entry.place);
  const where = place && all.every(entry => entry.place === place) ? ` in “${place}”` : holder ? ` inside ${nameAndPlace(holder, 36).name}` : '';
  return `${list}${where}`;
}

const samples = [[0.5, 0.5], [0.1, 0.2], [0.9, 0.2], [0.1, 0.8], [0.9, 0.8]];

/** The box of an element. A heading or a paragraph is as wide as its words, not as the line it stands on, so the empty rest of that line is no part of it. */
function writtenBox(element) {
  const box = element.getBoundingClientRect();
  if (!element.matches(written)) return box;
  const range = document.createRange();
  range.selectNodeContents(element);
  const words = range.getBoundingClientRect();
  return words.width ? words : box;
}

/** The box of an element without what lies under a bar of Unfold, so a line round a button of the top bar never means the card scrolled away behind it. */
function besideBars(element, { left, top, right, bottom }, bars) {
  for (const bar of element.closest('dialog,[popover]') ? [] : bars) {
    if (bar.element.contains(element) || element.contains(bar.element) || left >= bar.right || right <= bar.left) continue;
    if (top >= bar.top && top < bar.bottom) top = bar.bottom;
    if (bottom > bar.top && bottom <= bar.bottom) bottom = bar.top;
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/** Whether the person sees any of an element: a part of the page can be scrolled out of its own frame. */
function onScreen(element, box, width, height) {
  const [left, top] = [Math.max(box.left, 0), Math.max(box.top, 0)];
  const [w, h] = [Math.min(box.right, width) - left, Math.min(box.bottom, height) - top];
  return samples.some(([x, y]) => {
    const hit = document.elementFromPoint(left + w * x, top + h * y);
    return hit && (element.contains(hit) || (hit.contains(element) && getComputedStyle(element).pointerEvents === 'none'));
  });
}

function snapshotTargets(exclude) {
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  const found = [];
  const bars = [...document.querySelectorAll('.app-topbar,.app-tabbar')].map(element => { const { left, top, right, bottom } = element.getBoundingClientRect(); return { element, left, top, right, bottom }; }).filter(bar => bar.bottom > bar.top);
  for (const element of document.body.querySelectorAll(pickable)) {
    if (exclude.contains(element) || element.closest('dialog:not([open]),[data-report-skip]')) continue;
    const box = besideBars(element, writtenBox(element), bars);
    if (box.width < 6 || box.height < 6 || box.bottom <= 0 || box.right <= 0 || box.top >= height || box.left >= width) continue;
    if (box.width * box.height > width * height * 0.5 || !onScreen(element, box, width, height)) continue;
    found.push({ element, x: box.left, y: box.top, w: box.width, h: box.height });
    if (found.length >= 3000) break;
  }
  return { found, byElement: new Map(), hidden: privateRegions(document.body, { exclude, height }), width };
}

function scaled(rect, ratio) {
  return { ...rect, x: rect.x * ratio, y: rect.y * ratio, w: rect.w * ratio, h: rect.h * ratio };
}

function pageName() {
  return document.getElementById('page-title')?.textContent?.trim() || state.view || 'Unfold';
}

const filesNowhere = () => !state.bootstrap?.reports?.demo && !state.bootstrap?.reports?.target;
const administers = () => state.bootstrap?.user?.role === 'admin';
const choices = () => reportChoices({ kept: filesNowhere(), administers: administers(), mayStartWork: canStartWork(), picture: Boolean(current?.picture) });

function target() {
  const reports = state.bootstrap?.reports;
  if (reports?.demo) return 'Demo: the report stays in this Unfold.';
  if (reports?.target) return `Files to ${reports.target}`;
  const reader = administers() ? 'keep it on your Reports page' : 'send it to an administrator of this Unfold';
  return canStartWork() ? `Give it to an agent now, or ${reader}.` : 'The administrators of this Unfold read it.';
}

function readDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
    return draft && draft.by === state.bootstrap?.user?.id && Date.now() - draft.at < draftDays * 86_400_000 && draft.happened?.trim() ? draft : null;
  } catch { return null; }
}

function writeDraft(form) {
  if (!current || !form) return;
  const draft = { by: state.bootstrap?.user?.id, kind: current.kind, impact: current.impact, happened: form.elements.happened.value, expected: form.elements.expected.value, title: current.titleEdited ? form.elements.title.value : '', at: Date.now() };
  try { if (draft.happened.trim() || draft.expected.trim()) localStorage.setItem(draftKey, JSON.stringify(draft)); else localStorage.removeItem(draftKey); } catch {}
}

function dropDraft() {
  try { localStorage.removeItem(draftKey); } catch {}
}

function ago(iso) {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return seconds < 60 ? `${seconds} s ago` : seconds < 3600 ? `${Math.round(seconds / 60)} min ago` : `${Math.round(seconds / 3600)} h ago`;
}

function hiddenLine() {
  return current?.picture ? 'Your own picture. Unfold hides nothing in it, so blur what is private.' : 'Code, diffs and pull-request text are hidden.';
}

function includedMarkup(collected, workItemId) {
  const row = (name, label, detail) => `<label class="report-include"><input type="checkbox" name="attach" value="${name}" checked><span class="report-include-text"><span>${escape(label)}</span>${detail ? `<small>${escape(detail)}</small>` : ''}</span></label>`;
  const errors = collected.console.filter(entry => entry.level === 'error');
  const lastMessage = errors.at(-1) ?? collected.console.at(-1);
  const failedRequests = collected.requests.filter(entry => !entry.status || entry.status >= 400);
  const lastRequest = failedRequests.at(-1) ?? collected.requests.at(-1);
  const rows = [
    `<label class="report-include"><input type="checkbox" name="attach" value="screenshot" checked><span class="report-include-text"><span>Screenshot</span><small data-report-marks>${hiddenLine()}</small></span></label>`,
    collected.console.length ? row('console', `${collected.console.length} console ${collected.console.length === 1 ? 'message' : 'messages'}`, lastMessage?.message ?? '') : '',
    collected.requests.length ? row('requests', `${collected.requests.length} recent ${collected.requests.length === 1 ? 'request' : 'requests'}${failedRequests.length ? `, ${failedRequests.length} failed` : ''}`, lastRequest ? `${lastRequest.method} ${lastRequest.path} → ${lastRequest.status ?? 'no answer'} · ${ago(lastRequest.at)}` : '') : '',
  ].join('');
  const always = [...(current?.picture ? [] : ['this page']), ...(workItemId !== undefined ? [`Work Item ${workItemId}`] : []), ...(collected.trail.length > 1 ? [`the last ${collected.trail.length} pages you opened`] : []), 'Unfold version', 'browser', 'window size'];
  return `<div class="report-included" role="group" aria-labelledby="report-included-title"><p class="field-label" id="report-included-title">Sent with it</p>${rows}<p class="report-always">${icon('info')}<span>Also ${escape(always.join(', ').replace(/, ([^,]*)$/, ' and $1'))}. Never headers, request bodies or text outside the screenshot.</span></p></div>`;
}

function sendButtons() {
  const last = { variant: 'primary', type: 'submit', id: 'report-submit', kbd: [keyLabel('Mod', isMac()), '↵'] };
  const { workFirst, fileLabel } = choices();
  if (workFirst) return `${button({ label: fileLabel, action: 'report-file' })}${button({ label: 'Start work on this', ...last })}`;
  return `${canStartWork() ? button({ label: 'Start work on this', action: 'report-work' }) : ''}${button({ label: fileLabel, ...last })}`;
}

function footerMarkup() {
  return `<footer class="dialog-footer report-footer"><p class="report-target">${icon('send')}<span>${escape(target())}</span></p>${button({ label: 'Cancel', variant: 'ghost', action: 'close-dialog' })}${button({ label: 'Next', variant: 'primary', action: 'report-next' })}${sendButtons()}</footer>`;
}

function formMarkup(collected, context, draft, left) {
  const kind = kinds[current.kind];
  const toolbar = toolSet.map(tool => `<button type="button" class="report-tool" data-action="report-tool" data-tool="${tool.id}" aria-pressed="${tool.id === current.tool}" title="${escape(`${tool.hint} (${tool.key.toUpperCase()})`)}" aria-keyshortcuts="${tool.key}" aria-label="${tool.label}">${icon(tool.glyph)}<span aria-hidden="true">${tool.label}</span></button>`).join('');
  const mod = keyLabel('Mod', isMac());
  return `<form data-form="report" data-step="mark" novalidate>
<header class="dialog-header"><h2 id="report-title">Report a problem</h2>${mineLink()}${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header>
<div class="dialog-body report-body">
  <section class="report-stage" aria-label="Screenshot">
    <div class="report-tools" role="toolbar" aria-label="Mark up the screenshot">${toolbar}<span class="report-tools-gap"></span><button type="button" class="report-tool" data-action="report-picture" title="${pictureHint()}" aria-label="Other picture">${icon('image')}<span aria-hidden="true">Other picture</span></button><input type="file" id="report-picture" accept="image/png,image/jpeg,image/webp" tabindex="-1" aria-hidden="true" hidden><button type="button" class="report-tool" data-action="report-undo" disabled aria-keyshortcuts="Control+Z Meta+Z" title="Undo the last mark (${escape(mod)} Z)" aria-label="Undo">${icon('undo')}<span aria-hidden="true">Undo</span></button></div>
    <div class="report-canvas" data-report-canvas><p class="report-taking" role="status"><span class="spinner" aria-hidden="true"></span>Taking a screenshot of the page…</p></div>
    <button type="button" class="report-mark-again" data-action="report-mark-again"><span>${icon('marker')}Draw on it</span></button>
    <p class="report-stage-hint" data-report-hint>${escape(`${toolSet[0].hint}. ${pictureHint()}.`)}</p>
  </section>
  <section class="report-panel" aria-label="Your report">
    ${left ? `<p class="report-draft" role="status">${icon('clock')}<span>Your unsent report is back.</span>${button({ label: 'Start over', variant: 'ghost', size: 'xs', action: 'report-discard-draft' })}</p>` : ''}
    <div class="report-kinds">${segmented({ label: 'What kind of report', action: 'report-kind', items: Object.entries(kinds).map(([id, entry]) => ({ id, label: entry.label, icon: entry.glyph, selected: id === current.kind })) })}</div>
    <div class="field"><label class="field-label" for="report-happened" data-report-question>${escape(kind.question)}</label><textarea id="report-happened" name="happened" rows="5" maxlength="4000" required aria-describedby="report-happened-error" placeholder="${escape(`For example: ${kind.example}`)}"></textarea><p class="field-error" id="report-happened-error" data-error-for="report-happened" hidden></p></div>
    <div class="report-pointed" data-report-pointed hidden></div>
    <div class="report-similar" data-report-similar aria-live="polite" hidden></div>
    <div class="report-expected" data-report-expected${current.kind === 'broken' ? '' : ' hidden'}>
      <button type="button" class="report-reveal" data-action="report-add-expected"${draft?.expected ? ' hidden' : ''}>${icon('plus')}<span>Add what you expected instead</span></button>
      <div class="field" data-report-expected-field${draft?.expected ? '' : ' hidden'}><label class="field-label" for="report-expected">What did you expect instead?</label><textarea id="report-expected" name="expected" rows="3" maxlength="4000"></textarea></div>
    </div>
    <div class="field report-impact" data-report-impact${current.kind === 'broken' ? '' : ' hidden'}><span class="field-label">How much is it in your way? <span class="field-optional">Optional</span></span>${segmented({ label: 'How much is it in your way?', action: 'report-impact', items: Object.entries(impacts).map(([id, label]) => ({ id, label, selected: id === current.impact })) })}</div>
    ${includedMarkup(collected, context.workItemId)}
    <div class="report-title-row">
      <span class="field-label" id="report-title-label">Title</span>
      <p class="report-title-preview" data-report-title-preview>Written from what you type.</p>
      <button type="button" class="report-reveal" data-action="report-edit-title">Edit</button>
      <input id="report-title-input" name="title" maxlength="200" autocomplete="off" aria-labelledby="report-title-label" hidden>
    </div>
    <p class="field-error" data-report-error role="alert" hidden></p>
  </section>
</div>
${footerMarkup()}
</form>`;
}

function point(canvas, event) {
  const box = canvas.getBoundingClientRect();
  return { x: (event.clientX - box.left) * canvas.width / box.width, y: (event.clientY - box.top) * canvas.height / box.height };
}

function liftToControl(target) {
  const control = target.element?.closest(controls);
  return control && control !== target.element ? current.targets.byElement.get(control) : undefined;
}

const numbered = () => numberedMarks(current?.annotation?.marks ?? []);

function pointedAt() {
  const marks = current?.annotation?.marks ?? [];
  const several = numbered();
  const elements = several.some(mark => mark.element)
    ? several.map((mark, index) => `${index + 1}. ${mark.element || 'an empty spot'}`)
    : marks.filter(mark => mark.kind !== 'blur' && mark.element).map(mark => mark.element);
  return [...elements, ...marks.filter(mark => mark.kind === 'text').map(mark => `the words “${mark.text}” written on it`)];
}

function pointedMarkup(elements) {
  if (numbered().length < 2) return elements.length ? `${icon('square')}<span>Marked: ${escape(elements.join('; '))}</span>` : '';
  const happened = $('#report-happened')?.value ?? '';
  const write = hasMarkLines(happened, numbered().length) ? '' : button({ label: 'Write a line for each number', icon: 'plus', size: 'xs', action: 'report-mark-lines' });
  return `${icon('square')}<div class="report-numbered"><p>Your marks have numbers, so you can say what you mean at each.</p>${write}${elements.length ? `<ul>${elements.map(element => `<li>${escape(element)}</li>`).join('')}</ul>` : ''}</div>`;
}

function showPointed() {
  const pointed = $('#report-dialog [data-report-pointed]');
  if (!pointed) return;
  const markup = pointedMarkup(pointedAt());
  pointed.hidden = !markup;
  if (pointed.innerHTML !== markup) pointed.innerHTML = markup;
}

function writeMarkLines(control) {
  const field = control.closest('form').elements.happened;
  const { text, caret } = withMarkLines(field.value, numbered().length);
  field.value = text;
  field.focus();
  field.setSelectionRange(caret, caret);
  typed(field);
}

function repaint(extra) {
  if (!current?.annotation) return;
  const { annotation, view } = current;
  annotation.paint(view.getContext('2d'), extra);
  const undo = $('#report-dialog [data-action="report-undo"]');
  if (undo) undo.disabled = annotation.marks.length === 0;
  const marks = annotation.marks.length;
  const summary = $('#report-dialog [data-report-marks]');
  if (summary) summary.textContent = `${marks ? `${marks} ${marks === 1 ? 'mark' : 'marks'}. ` : ''}${hiddenLine()}`;
  showPointed();
}

function placeText(at) {
  const holder = $('#report-dialog [data-report-canvas]');
  const input = document.createElement('input');
  input.className = 'report-label-input';
  input.maxLength = 120;
  input.setAttribute('aria-label', 'Label text, Enter to place');
  const box = current.view.getBoundingClientRect();
  const frame = holder.getBoundingClientRect();
  input.style.left = `${box.left - frame.left + at.x * box.width / current.view.width}px`;
  input.style.top = `${box.top - frame.top + at.y * box.height / current.view.height}px`;
  holder.append(input);
  input.focus({ preventScroll: true });
  let placed = false;
  const finish = commit => { if (placed) return; placed = true; if (commit) current?.annotation?.add(markFrom('text', at, at, input.value)); input.remove(); repaint(); };
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); finish(true); } if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); finish(false); } });
  input.addEventListener('blur', () => finish(true), { once: true });
}

/**
 * Where an empty spot is, for somebody who cannot see the picture: `inside header “Runs”, between heading “Runs” and
 * button “Refresh”`. Nothing for a mark inside a control or a text, or one that lies over some of them.
 */
function emptySpotWords(region, holder) {
  if (holder && !holder.matches(containers)) return '';
  const { found } = current.targets;
  if (crossedBy(found, region).some(target => !target.element.matches(containers))) return '';
  const sides = sidesOf(found, region, liftToControl);
  const { width } = current.targets;
  const reachOf = { left: 0.6 * width, right: 0.6 * width, above: 0.3 * width, below: 0.3 * width };
  const nameBeside = side => {
    for (const target of sides[side]) {
      const gap = { left: region.x - target.x - target.w, right: target.x - region.x - region.w, above: region.y - target.y - target.h, below: target.y - region.y - region.h }[side];
      if (gap > reachOf[side]) return '';
      if ((holder && !holder.contains(target.element)) || target.element.matches('nav,aside')) continue;
      const { name } = nameAndPlace(target.element, 44);
      if (name.includes('“')) return name;
    }
    return '';
  };
  const [left, right] = [nameBeside('left'), nameBeside('right')];
  const [above, below] = left && right ? ['', ''] : [nameBeside('above'), nameBeside('below')];
  const line = left && right ? `between ${left} and ${right}` : left ? `right of ${left}` : right ? `left of ${right}` : '';
  const column = above ? `under ${above}` : below ? `above ${below}` : '';
  const where = line || !above || !below ? [line, column].filter(Boolean).join(' and ') : `between ${above} and ${below}`;
  return where && `${holder ? `inside ${nameAndPlace(holder, 44).name}, ` : 'an empty spot '}${where}`;
}

function regionWords(region) {
  const about = targetOf(current.targets.found, region, liftToControl);
  const enclosed = enclosedBy(current.targets.found, region, liftToControl);
  const roundOne = about && !about.inside && !(enclosed.length > 1 && enclosed.includes(about.target));
  if (enclosed.length && !roundOne) return describeElements(enclosed.map(target => target.element), about?.inside ? about.target.element : null);
  const spot = emptySpotWords(region, about?.target.element ?? null);
  if (spot) return spot;
  if (about) return `${about.inside ? 'inside ' : ''}${describeElement(about.target.element)}`;
  const names = [...new Set(touchedBy(current.targets.found, region, liftToControl).map(target => describeElement(target.element)))];
  return names.length ? `next to ${names.join(' and ')}` : '';
}

function markWords(mark) {
  if (mark.kind === 'pen') return regionWords(strokeBounds(mark.points));
  if (mark.kind === 'box') return regionWords(mark);
  if (mark.kind !== 'arrow') return '';
  const tip = { x: mark.x2, y: mark.y2 };
  const under = targetAt(current.targets.found, tip, liftToControl);
  return under ? describeElement(under.element) : regionWords({ ...tip, w: 1, h: 1 });
}

function drawn(mark) {
  const element = mark ? markWords(mark) : '';
  return element ? { ...mark, element } : mark;
}

function sayOnStage(text) {
  const hint = $('#report-dialog [data-report-hint]');
  if (hint) hint.textContent = text;
}

/** Marks up a picture the person brings, such as a screenshot of another app, instead of the page they were on. */
async function usePicture(file, first = '') {
  const report = current;
  if (!report || !file) return false;
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { sayOnStage('Unfold could not read that file as a picture. Use a PNG, JPEG or WebP.'); return false; }
  if (current !== report) return false;
  const ratio = Math.min(1, pictureWidth / bitmap.width, pictureHeight / bitmap.height);
  const picture = document.createElement('canvas');
  picture.width = Math.round(bitmap.width * ratio);
  picture.height = Math.round(bitmap.height * ratio);
  picture.getContext('2d').drawImage(bitmap, 0, 0, picture.width, picture.height);
  bitmap.close();
  const { browser, viewport, locale } = report.context;
  Object.assign(report, { picture: true, page: '', context: { browser, viewport, locale }, collected: { console: [], requests: [], trail: [] }, targets: { found: [], byElement: new Map(), hidden: [], width: picture.width }, shot: Promise.resolve() });
  const form = $('#report-dialog form[data-form="report"]');
  form.querySelector('.report-included').outerHTML = includedMarkup(report.collected);
  form.querySelector('.report-footer').outerHTML = footerMarkup();
  attachCanvas(picture);
  updateTitle(form);
  sayOnStage(`${first}Draw round what you mean. Blur what is private, because Unfold hides nothing in your own picture.`);
  return true;
}

function leaveEmpty(dialog, reason) {
  const holder = dialog.querySelector('[data-report-canvas]');
  if (holder) holder.innerHTML = `<p class="report-taking">${icon('alert')}${reason}</p>`;
  const box = dialog.querySelector('input[value="screenshot"]');
  if (box) { box.checked = false; box.disabled = true; }
}

async function useShared(dialog, { picture, pictures }) {
  const report = current;
  const shown = await usePicture(picture, pictures > 1 ? `This is the first of the ${pictures} pictures you shared. ` : '');
  if (!shown && current === report) leaveEmpty(dialog, 'No picture came along. Choose one with Other picture, or go on without one.');
}

function pictureIn(transfer, into) {
  if (isTyping(into) && transfer?.types.includes('text/plain')) return undefined;
  return [...(transfer?.files ?? [])].find(file => file.type.startsWith('image/'));
}

function takePictures(dialog) {
  const open = new AbortController();
  const take = transfer => event => {
    const file = pictureIn(event[transfer], event.target);
    if (!file) return;
    event.preventDefault();
    void usePicture(file);
  };
  const stage = dialog.querySelector('.report-stage');
  document.addEventListener('paste', take('clipboardData'), { signal: open.signal });
  stage.addEventListener('dragover', event => { if ([...event.dataTransfer.types].includes('Files')) event.preventDefault(); });
  stage.addEventListener('drop', take('dataTransfer'));
  dialog.addEventListener('close', () => open.abort(), { once: true });
}

function attachCanvas(shot) {
  const holder = $('#report-dialog [data-report-canvas]');
  const view = document.createElement('canvas');
  view.width = shot.width;
  view.height = shot.height;
  view.setAttribute('role', 'img');
  view.setAttribute('aria-label', current.picture ? 'Your picture, with your marks' : 'Screenshot of the page you were on, with your marks');
  holder.replaceChildren(view);
  const ratio = shot.width / current.targets.width;
  current.targets.found = current.targets.found.map(entry => scaled(entry, ratio));
  current.targets.byElement = new Map(current.targets.found.map(entry => [entry.element, entry]));
  current.view = view;
  current.annotation = createAnnotation(shot, { hidden: current.targets.hidden.map(entry => scaled(entry, ratio)) });
  repaint();
  let start = null;
  let stroke = [];
  const picks = () => current.tool !== 'arrow' && current.tool !== 'text';
  const slack = () => 4 * (view.width / view.getBoundingClientRect().width);
  const hovered = at => {
    const found = targetAt(current.targets.found, at, liftToControl);
    return found ? { kind: 'hover', x: found.x, y: found.y, w: found.w, h: found.h, target: found } : null;
  };
  view.addEventListener('pointerdown', event => {
    if (!current) return;
    if (current.tool === 'text') { event.preventDefault(); placeText(point(view, event)); return; }
    start = point(view, event);
    stroke = [start];
    view.setPointerCapture(event.pointerId);
  });
  view.addEventListener('pointermove', event => {
    if (!current) return;
    const at = point(view, event);
    if (start && current.tool === 'pen') {
      const moves = event.getCoalescedEvents?.() ?? [];
      stroke.push(...(moves.length ? moves : [event]).map(move => point(view, move)));
      repaint(strokeFrom(stroke, slack()) ?? undefined);
      return;
    }
    if (start && Math.hypot(at.x - start.x, at.y - start.y) > slack()) { repaint(markFrom(current.tool, start, at)); return; }
    if (!start && picks()) repaint(hovered(at) ?? undefined);
  });
  view.addEventListener('pointerleave', () => { if (!start) repaint(); });
  view.addEventListener('pointerup', event => {
    if (!start || !current) return;
    const at = point(view, event);
    const dragged = drawn(current.tool === 'pen' ? strokeFrom(stroke, slack()) : markFrom(current.tool, start, at));
    const picked = !dragged && picks() ? hovered(start)?.target : null;
    current.annotation.add(dragged ?? (picked ? markAround(current.tool, { ...picked, label: describeElement(picked.element) }, view) : null));
    start = null;
    repaint();
    const hint = $('#report-dialog [data-report-hint]');
    if (hint && current.annotation.marks.length) hint.textContent = oneStepAtATime() ? 'Marked. Add more, or choose Next.' : 'Marked. Add more, or say what you mean on the right.';
  });
  view.addEventListener('pointercancel', () => { start = null; repaint(); });
}

/**
 * Opens Report a problem: the dialog first, then the screenshot taken behind it with the dialog left out.
 * @param {{ kind: keyof typeof kinds, happened: string } | null} [suggested] What the person already said elsewhere. A draft they left behind wins.
 * @param {import('../core/shared-picture.js').Shared | null} [shared] What they sent from another app. It takes the place of the screenshot, and its words that of a draft.
 */
export async function openReport(suggested = null, shared = null) {
  if (!state.bootstrap) return;
  const dialog = $('#report-dialog');
  if (!dialog || dialog.open) return;
  for (const transient of document.querySelectorAll('#palette[open], #nav-drawer[open], #shortcuts[open]')) transient.close();
  for (const menu of document.querySelectorAll('.app-user-trigger[aria-expanded="true"]')) menu.click();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const collected = buffers();
  const place = screenFields(state.view, parseHash(location.hash).path);
  const left = shared?.text ? null : readDraft();
  const draft = left ?? suggested;
  current = {
    tool: 'pen', kind: draft && kinds[draft.kind] ? draft.kind : 'broken', impact: draft && impacts[draft.impact] ? draft.impact : null, collected,
    context: { route: location.hash || '#now', screen: place.screen, ...(place.workItemId !== undefined ? { workItemId: place.workItemId } : {}), browser: browserName(), viewport: `${window.innerWidth}×${window.innerHeight}`, locale: navigator.language, ...(collected.trail.length > 1 ? { trail: collected.trail } : {}) },
    page: place.workItemId === undefined ? pageName() : `Work Item ${place.workItemId}`, titleEdited: Boolean(draft?.title), targets: snapshotTargets(dialog),
  };
  dialog.className = 'dialog report-dialog';
  dialog.innerHTML = formMarkup(collected, current.context, draft, Boolean(left));
  const form = dialog.querySelector('form');
  if (draft) {
    form.elements.happened.value = draft.happened;
    form.elements.expected.value = draft.expected ?? '';
    if (draft.title) revealTitle(form, draft.title);
  }
  updateTitle(form);
  dialog.showModal();
  dialog.addEventListener('close', () => { writeDraft(form); current = null; }, { once: true });
  if (oneStepAtATime()) form.querySelector('.report-tool').focus({ preventScroll: true });
  else form.elements.happened.focus({ preventScroll: true });
  takePictures(dialog);
  if (shared) { current.shot = useShared(dialog, shared); return; }
  const report = current;
  current.shot = captureScreen({ exclude: dialog }).then(shot => {
    if (dialog.open && current === report && !report.picture) attachCanvas(shot);
  }, () => {
    if (current === report && !report.picture) leaveEmpty(dialog, 'Unfold could not take a screenshot of this page. Paste a picture, or go on without one.');
  });
}

function chooseTool(id) {
  const tool = toolSet.find(entry => entry.id === id);
  if (!current || !tool) return;
  current.tool = id;
  for (const control of document.querySelectorAll('#report-dialog [data-action="report-tool"]')) control.setAttribute('aria-pressed', String(control.dataset.tool === id));
  const hint = $('#report-dialog [data-report-hint]');
  if (hint) hint.textContent = `${tool.hint}.`;
  repaint();
}

function chooseKind(control) {
  if (!current || !kinds[control.dataset.id]) return;
  current.kind = control.dataset.id;
  const form = control.closest('form');
  for (const segment of control.parentElement.querySelectorAll('[data-id]')) segment.setAttribute('aria-pressed', String(segment === control));
  const kind = kinds[current.kind];
  form.querySelector('[data-report-question]').textContent = kind.question;
  form.elements.happened.placeholder = `For example: ${kind.example}`;
  form.querySelector('[data-report-expected]').hidden = current.kind !== 'broken';
  form.querySelector('[data-report-impact]').hidden = current.kind !== 'broken';
  updateTitle(form);
  writeDraft(form);
}

function chooseImpact(control) {
  if (!current || !impacts[control.dataset.id]) return;
  current.impact = current.impact === control.dataset.id ? null : control.dataset.id;
  for (const segment of control.parentElement.querySelectorAll('[data-id]')) segment.setAttribute('aria-pressed', String(segment.dataset.id === current.impact));
  writeDraft(control.closest('form'));
}

function addExpected(control) {
  const form = control.closest('form');
  control.hidden = true;
  form.querySelector('[data-report-expected-field]').hidden = false;
  form.elements.expected.focus();
}

function revealTitle(form, value) {
  const input = form.elements.title;
  if (value !== undefined) input.value = value;
  input.hidden = false;
  form.querySelector('[data-report-title-preview]').hidden = true;
  form.querySelector('[data-action="report-edit-title"]').hidden = true;
}

function editTitle(control) {
  if (!current) return;
  const form = control.closest('form');
  revealTitle(form, form.elements.title.value || suggestTitle(current.page, form.elements.happened.value, current.kind));
  form.elements.title.focus();
  form.elements.title.select();
}

function updateTitle(form) {
  if (!current || current.titleEdited) return;
  const suggested = suggestTitle(current.page, form.elements.happened.value, current.kind);
  form.elements.title.value = suggested;
  const preview = form.querySelector('[data-report-title-preview]');
  if (preview) preview.textContent = suggested || 'Written from what you type.';
}

function discardDraft(control) {
  if (!current) return;
  const form = control.closest('form');
  dropDraft();
  form.elements.happened.value = '';
  form.elements.expected.value = '';
  current.titleEdited = false;
  control.closest('.report-draft')?.remove();
  updateTitle(form);
  form.elements.happened.focus();
}

function undo() {
  current?.annotation?.undo();
  repaint();
}

function typed(input) {
  if (!current) return;
  const form = input.closest('form');
  if (input.name === 'title') current.titleEdited = true;
  else updateTitle(form);
  if (input.name === 'happened') showPointed();
  writeDraft(form);
  if (input.name === 'happened' && filing()) {
    clearTimeout(similarTimer);
    similarTimer = setTimeout(() => { void suggestSimilar(form); }, similarDelayMs);
  }
}

async function suggestSimilar(form) {
  if (!current || !form.isConnected || current.duplicateOf) return;
  const text = `${form.elements.title.value} ${form.elements.happened.value}`.trim();
  const holder = form.querySelector('[data-report-similar]');
  if (text.length < 12) { holder.hidden = true; holder.innerHTML = ''; return; }
  const asked = text;
  let found = [];
  try { ({ reports: found = [] } = await api(`/api/reports/similar?q=${encodeURIComponent(text.slice(0, 600))}${current.context.route ? `&route=${encodeURIComponent(current.context.route)}` : ''}`)); } catch { return; }
  if (!current || current.duplicateOf || `${form.elements.title.value} ${form.elements.happened.value}`.trim() !== asked) return;
  found = found.filter(entry => !current.notSame?.has(entry.id));
  holder.hidden = !found.length;
  holder.innerHTML = found.length ? `<p class="report-similar-lead">${icon('search')}<span>Is it one of these? Joining one tells you when it is fixed, too.</span></p><ul>${found.map(entry => `<li><span class="report-similar-title">${escape(entry.title)}</span><span class="report-similar-meta">${escape(entry.words)} · ${entry.mine ? 'yours' : `${entry.people} ${entry.people === 1 ? 'person' : 'people'}`}</span>${button({ label: 'Same problem', size: 'xs', action: 'report-same', data: { id: entry.id, title: entry.title, people: String(entry.people) } })}</li>`).join('')}</ul>` : '';
}

function chooseSame(control) {
  if (!current) return;
  const form = control.closest('form');
  current.duplicateOf = control.dataset.id;
  const people = Number(control.dataset.people) || 1;
  const holder = form.querySelector('[data-report-similar]');
  holder.hidden = false;
  holder.innerHTML = `<p class="report-similar-chosen" role="status">${icon('check')}<span>You join “${escape(control.dataset.title)}”. ${people} ${people === 1 ? 'person has' : 'people have'} hit it; your text, screenshot and details go on it as a comment, and you hear when it is fixed.</span>${button({ label: 'Not the same', variant: 'ghost', size: 'xs', action: 'report-not-same', data: { id: control.dataset.id } })}</p>`;
  const label = form.querySelector('#report-submit .button-label');
  if (label) label.textContent = 'Add to report';
}

function notSame(control) {
  if (!current) return;
  const form = control.closest('form');
  current.notSame = new Set([...(current.notSame ?? []), control.dataset.id]);
  current.duplicateOf = null;
  const holder = form.querySelector('[data-report-similar]');
  holder.hidden = true;
  holder.innerHTML = '';
  const label = form.querySelector('#report-submit .button-label');
  if (label) label.textContent = choices().workFirst ? 'Start work on this' : choices().fileLabel;
  form.elements.happened.focus();
}

function reportKeys(event) {
  const dialog = $('#report-dialog');
  if (event.key === '!' && !dialog?.open && singleKeyAllowed(event)) { event.preventDefault(); void openReport(); return true; }
  if (!current || !dialog?.open || (event.target !== document.body && !dialog.contains(event.target))) return false;
  const form = dialog.querySelector('form[data-form="report"]');
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && form) { event.preventDefault(); form.requestSubmit(); return true; }
  if (isTyping(event.target)) return false;
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); return true; }
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const tool = toolSet.find(entry => entry.key === event.key.toLowerCase());
  if (tool) { event.preventDefault(); chooseTool(tool.id); return true; }
  return false;
}

const oneStepAtATime = () => window.matchMedia(narrowQuery).matches;

function showStep(form, step) {
  form.dataset.step = step;
  if (!oneStepAtATime()) return;
  if (step === 'say') form.elements.happened.focus();
  else form.querySelector('.report-tool[aria-pressed="true"]').focus({ preventScroll: true });
}

function saidWhat(form) {
  const happened = withoutEmptyMarkLines(form.elements.happened.value);
  const error = form.querySelector('[data-error-for="report-happened"]');
  error.hidden = Boolean(happened);
  if (happened) { form.elements.happened.removeAttribute('aria-invalid'); return happened; }
  error.textContent = 'Say it in a sentence or two. The screenshot and details are already attached.';
  form.elements.happened.setAttribute('aria-invalid', 'true');
  form.dataset.step = 'say';
  form.elements.happened.focus();
  return '';
}

function busy(control, on) {
  control.disabled = on;
  if (on) control.setAttribute('aria-busy', 'true'); else control.removeAttribute('aria-busy');
}

async function evidence(form, report) {
  await Promise.race([report.shot, new Promise(done => setTimeout(done, 15000))]);
  const attach = new Set([...form.querySelectorAll('input[name="attach"]:checked')].map(box => box.value));
  const log = name => attach.has(name) && report.collected[name].length ? new Blob([JSON.stringify(report.collected[name])], { type: 'application/json' }) : null;
  return { screenshot: attach.has('screenshot') && report.annotation ? await pngWithin(report.annotation.flatten()) : null, console: log('console'), requests: log('requests') };
}

const titleOf = (form, report, happened) => form.elements.title.value.trim() || suggestTitle(report.page, happened, report.kind);
const expectedOf = (form, report) => report.kind === 'broken' ? form.elements.expected.value.trim() : '';

const submitReport = (_data, form) => choices().workFirst && !current?.duplicateOf ? workOn(form, form.querySelector('#report-submit')) : fileReport(form, form.querySelector('#report-submit'));

/** Opens Start work with everything the report holds, so the marked-up picture becomes a Work Item instead of a report. */
async function workOn(form, control) {
  const report = current;
  const happened = report ? saidWhat(form) : '';
  if (!happened) return;
  busy(control, true);
  const found = await evidence(form, report);
  if (current !== report) return;
  const files = [[workPicture, found.screenshot], ['console.json', found.console], ['requests.json', found.requests]].flatMap(([name, content]) => content ? [new File([content], name, { type: content.type })] : []);
  const brief = workBrief({ happened, expected: expectedOf(form, report), ...(report.picture ? {} : { page: report.page, route: report.context.route.split('?')[0] }), elements: pointedAt(), files: files.map(file => file.name) });
  const title = titleOf(form, report, happened);
  const kept = reportData(form, report, happened, found);
  dropDraft();
  current = null;
  form.closest('dialog').close();
  startWorkFrom({ title, brief, files, ofUnfold: !report.picture, started: workItemId => { kept.append('startedWork', workItemId); return sendReport(kept).then(refreshReports); } });
}

function reportData(form, report, happened, found) {
  const elements = pointedAt();
  const data = new FormData();
  data.append('kind', report.kind);
  if (report.duplicateOf) data.append('duplicateOf', report.duplicateOf);
  if (report.kind === 'broken' && report.impact) data.append('impact', report.impact);
  data.append('title', titleOf(form, report, happened));
  data.append('happened', happened);
  data.append('expected', expectedOf(form, report));
  data.append('context', JSON.stringify({ ...report.context, ...(elements.length ? { marks: elements.map(element => squish(element, 240)).slice(0, 20) } : {}) }));
  if (found.screenshot) data.append('screenshot', found.screenshot, 'screenshot.png');
  if (found.console) data.append('console', found.console, 'console.json');
  if (found.requests) data.append('requests', found.requests, 'requests.json');
  return data;
}

async function sendReport(data) {
  const started = performance.now();
  const response = await fetch('/api/reports', { method: 'POST', credentials: 'same-origin', headers: { 'X-Unfold-Request': '1' }, body: data });
  const outcome = await response.json().catch(() => ({}));
  if (response.ok) return outcome;
  rememberRequest({ method: 'POST', url: '/api/reports', status: response.status, durationMs: performance.now() - started });
  throw new Error(uploadRefusal(response.status, outcome, 'Unfold could not save the report. Your text is kept; try again.'));
}

async function fileReport(form, submit) {
  const report = current;
  const happened = report ? saidWhat(form) : '';
  if (!happened) return;
  busy(submit, true);
  const failure = form.querySelector('[data-report-error]');
  failure.hidden = true;
  const found = await evidence(form, report);
  if (current !== report) return;
  try {
    const outcome = await sendReport(reportData(form, report, happened, found));
    dropDraft();
    current = null;
    await showOutcome(form, outcome);
  } catch (problem) {
    failure.textContent = problem.message;
    failure.hidden = false;
    busy(submit, false);
  }
}

function mineLink() {
  if (!state.myReports?.length) return '';
  const updates = state.reportUpdates || 0;
  return `<button type="button" class="report-mine-link" data-action="report-mine">${icon('inbox')}<span>Your reports</span>${updates ? `<span class="app-count" data-tone="attention">${updates}<span class="app-visually-hidden"> with news</span></span>` : ''}</button>`;
}

function issueReference(url) {
  const match = url ? /\/([^/]+\/[^/]+)\/(?:issues|pulls)\/(\d+)$/.exec(url) : null;
  return match ? `${match[1]}#${match[2]}` : '';
}

function link(url, text) {
  return `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(text)}</a>`;
}

function copyForClaudeCode(report, size = 'sm') {
  return button({ label: 'Copy for Claude Code', icon: 'copy', size, action: 'report-copy-prompt', data: { prompt: claudeCodePrompt(report) } });
}

/**
 * One of the person's reports as the dialog lists it: where it stands in words, the proof (the Work Item it became,
 * the pull request, the release that carries it, how many others hit it), the team's latest comments and, when `reply`
 * is set, a box to add details that lands on the issue or, without a tracker, with the administrators of this Unfold.
 * Their marked-up picture reminds them what it was about, and once its work ended they open that page and say whether
 * it is there now.
 * @param {Record<string, any>} report
 * `chosen` is the id of the report a notice led to; its row is marked. With `startable` a report in a tracker that no agent has yet can become work.
 * @param {{ reply?: boolean, chosen?: string, startable?: boolean }} [options]
 */
export function followRow(report, { reply = false, chosen = '', startable = false } = {}) {
  const [glyph, tone] = stageLooks[report.stage] ?? stageLooks.kept;
  const title = report.url ? link(report.url, report.title) : escape(report.title);
  const proof = [
    report.work ? `became <a href="#work/${encodeURIComponent(report.work.id)}">Work Item ${escape(report.work.id)}</a>` : '',
    report.fix ? `${report.fix.merged ? 'Fixed by' : 'Fix in'} ${report.fix.url ? link(report.fix.url, issueReference(report.fix.url) || `#${report.fix.number}`) : `#${escape(report.fix.number)}`}` : '',
    report.release ? `${report.release.live ? 'live in' : 'coming in'} ${report.release.url ? link(report.release.url, report.release.tag) : escape(report.release.tag)}` : '',
    report.joined ? 'you joined this report' : '',
    report.others ? `${report.others} ${report.others === 1 ? 'other person' : 'other people'} hit this too` : '',
    `${report.here ? 'reported' : 'filed'} ${timeAgo(report.createdAt)}`,
  ].filter(Boolean).join(' · ');
  const comments = (report.comments ?? []).slice(-2).map(comment => `<li class="report-comment${comment.mine ? ' is-mine' : ''}"><span class="report-comment-who">${comment.mine ? 'You' : escape(comment.author)} · ${timeAgo(comment.at)}</span><p>${escape(comment.text)}</p></li>`).join('');
  const ended = report.here && report.stage === 'fix-merged';
  const open = report.stage === 'needs-info' || report.stage === 'replied';
  const live = report.stage === 'shipped';
  const summary = ended ? 'Not yet' : report.reopens ? 'Not fixed for you?' : open ? 'Answer the team' : 'Reply or add details';
  const missing = ended || report.reopens;
  const reader = report.here ? 'The administrators of this Unfold read it.' : report.reopens ? 'Opens the issue again, with your words under your name.' : 'Posted on the issue under your name.';
  const settles = reply && report.here && !report.closed && (ended || !report.work || report.work.ended);
  const verdict = settles ? button({ label: ended ? 'Yes, it is there' : 'No longer needed', icon: 'check', size: 'xs', variant: ended ? 'primary' : 'ghost', action: 'report-settle', data: { id: report.id } }) : '';
  const picture = reply && report.screenshot ? `<a class="report-follow-picture${ended || live ? ' is-large' : ''}" href="${screenshotUrl(report.id)}" target="_blank" rel="noopener" aria-label="Open your picture at full size (opens in a new tab)"><img src="${screenshotUrl(report.id)}" alt="" loading="lazy" decoding="async"></a>` : '';
  const start = startable && report.status === 'filed' && !report.closed && (!report.work || report.work.ended) ? button({ label: 'Start work on this', icon: 'plus', size: 'xs', action: 'report-start', data: { id: report.id } }) : '';
  const look = reply && (live || (settles && ended)) && report.route ? button({ label: 'Open the page', icon: 'eye', size: 'xs', href: report.route }) : '';
  const stayed = reply && report.elsewhere ? `<p class="report-follow-stayed">Reports go to another place now, and this one stayed behind. ${link(report.url, 'Open it there')} to read on or reply.</p>` : '';
  const box = reply && !report.elsewhere && (report.here || (report.status === 'filed' && report.url)) ? `<details class="report-reply"${open ? ' open' : ''}><summary>${summary}</summary><form data-form="report-reply" data-id="${escape(report.id)}"${report.reopens ? ' data-reopen' : ''} novalidate><label class="app-visually-hidden" for="report-reply-${escape(report.id)}">Your reply on “${escape(report.title)}”</label><textarea id="report-reply-${escape(report.id)}" name="text" rows="3" maxlength="4000" placeholder="${missing ? 'What is still missing?' : 'What else should the team know?'}"></textarea><div class="report-reply-row"><small>${reader}</small>${button({ label: report.reopens ? 'Send and open again' : 'Send', icon: 'send', size: 'xs', variant: 'primary', type: 'submit' })}</div><p class="field-error" data-reply-error role="alert" hidden></p></form></details>` : '';
  return `<li class="report-follow${report.unread ? ' is-new' : ''}"${report.id === chosen ? ' data-chosen tabindex="-1"' : ''} data-stage="${escape(report.stage)}"><div class="report-follow-head">${badge({ tone, glyph, label: report.words, size: 'sm' })}${report.unread ? '<span class="report-follow-new">New</span>' : ''}</div><p class="report-follow-title">${title}</p><p class="report-follow-proof">${proof}</p>${picture}${comments ? `<ul class="report-comments" data-private>${comments}</ul>` : ''}${reply ? `<div class="report-follow-actions">${look}${verdict}${start}${copyForClaudeCode(report, 'xs')}</div>` : ''}${stayed}${box}</li>`;
}

const ownRow = (report, chosen = '') => followRow(report, { reply: true, chosen, startable: canStartWork() });

async function recentReports(skip) {
  try {
    const data = await api('/api/reports');
    applyReports(data);
    const rows = (data.reports ?? []).filter(report => report.id !== skip).slice(0, 3).map(report => followRow(report)).join('');
    return rows ? `<section class="report-recent" aria-labelledby="report-recent-title"><h3 id="report-recent-title">Your earlier reports</h3><ul class="report-follows">${rows}</ul>${data.reports.length > 1 ? button({ label: 'See all your reports', variant: 'ghost', size: 'xs', action: 'report-mine' }) : ''}</section>` : '';
  } catch { return ''; }
}

async function showOutcome(form, outcome) {
  const body = form.querySelector('.report-body');
  const filed = outcome.status === 'filed' && outcome.url;
  const linkText = issueReference(outcome.url) || 'the filed report';
  const others = outcome.others ? ` ${outcome.others} ${outcome.others === 1 ? 'other person' : 'other people'} hit it before you.` : '';
  const lead = filed
    ? outcome.joined
      ? `Added to ${link(outcome.url, linkText)} as a comment.${escape(others)} You hear here when it is fixed.`
      : `Filed as ${link(outcome.url, linkText)}. Unfold tells you here when the team answers or fixes it.`
    : escape(outcome.message || 'Unfold kept the report.');
  body.classList.add('is-done');
  form.closest('dialog')?.classList.add('is-done');
  const heading = filed ? (outcome.joined ? 'Thanks, you’re on it too' : 'Thanks, it’s filed') : 'Thanks, it’s saved';
  body.innerHTML = `<div class="report-outcome" role="status">${icon(filed ? 'check-circle' : 'clock')}<h3>${heading}</h3><p>${lead}</p>${outcome.acknowledgement ? `<p class="report-acknowledgement">${escape(outcome.acknowledgement)}</p>` : ''}${outcome.id ? `<div class="report-claude">${copyForClaudeCode({ id: outcome.id })}<small>Paste it in your own Claude Code. It reads this report and your marks through Unfold’s tools.</small></div>` : ''}<div data-report-offer></div></div>`;
  void offerToTell(body);
  const actions = filed ? `${button({ label: 'Copy link', icon: 'copy', action: 'report-copy-link', data: { url: outcome.url } })}${button({ label: 'Open issue', href: outcome.url, external: true })}` : '';
  form.querySelector('.dialog-footer').innerHTML = `${actions}${button({ label: 'Done', variant: 'primary', action: 'close-dialog', autofocus: true })}`;
  form.querySelector('.dialog-footer [data-action="close-dialog"]')?.focus();
  body.addEventListener('click', leaveByLink);
  const recent = await recentReports(outcome.id);
  if (recent && body.isConnected) body.insertAdjacentHTML('beforeend', recent);
}

/** A link to a page of Unfold leaves the dialog, which would otherwise stay on top of that page. */
function leaveByLink(event) {
  if (event.target.closest('a[href^="#"]')) event.currentTarget.closest('dialog').close();
}

/** Shows the person's own reports in the dialog: where each stands, the proof, the team's comments and a reply box. `id` names the one to go to. */
export async function openMine(id = '') {
  const dialog = $('#report-dialog');
  if (!dialog || !state.bootstrap) return;
  const form = dialog.querySelector('form[data-form="report"]');
  if (form && current) writeDraft(form);
  current = null;
  dialog.className = 'dialog report-dialog report-mine-dialog';
  dialog.innerHTML = `<div class="report-mine">
<header class="dialog-header"><h2 id="report-title">Your reports</h2>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header>
<div class="dialog-body report-mine-body" data-report-mine><p class="report-taking" role="status"><span class="spinner" aria-hidden="true"></span>${filing() ? 'Asking the tracker where your reports stand…' : 'Reading where your reports stand…'}</p></div>
<footer class="dialog-footer">${button({ label: 'Report a new problem', icon: 'flag', variant: 'primary', action: 'report-new' })}</footer>
</div>`;
  dialog.querySelector('.report-mine').addEventListener('click', leaveByLink);
  if (!dialog.open) dialog.showModal();
  const holder = dialog.querySelector('[data-report-mine]');
  try {
    const data = await api('/api/reports');
    applyReports(data, { listed: true });
    if (!holder.isConnected) return;
    const reports = data.reports ?? [];
    holder.innerHTML = reports.length
      ? `<p class="report-mine-lead">Your last ${reports.length === 1 ? 'report' : `${reports.length} reports`} and what happened with ${reports.length === 1 ? 'it' : 'them'}.</p><ul class="report-follows">${reports.map(report => ownRow(report, id)).join('')}</ul><div data-report-offer></div>`
      : `<p class="report-mine-lead">You have not reported anything yet. When you do, you follow it here: the answers, the work and whether it is there.</p>`;
    const row = holder.querySelector('[data-chosen]');
    row?.scrollIntoView({ block: 'start' });
    row?.focus({ preventScroll: true });
    void offerToTell(holder);
    await markReportsSeen().catch(() => {});
  } catch (problem) {
    if (holder.isConnected) holder.innerHTML = `<p class="report-taking">${icon('alert')}${escape(problem.message)}</p>`;
  }
}

const notificationsPath = '/api/me/notifications';

async function offerToTell(holder) {
  const place = holder.querySelector('[data-report-offer]');
  if (!place) return;
  const data = await api(notificationsPath).catch(() => null);
  place.innerHTML = reportOfferMarkup(pushOffer({ due: true, answered: false, data, pushReady: pushSupported(), permission: globalThis.Notification?.permission }));
}

async function tellMe(control) {
  const place = control.closest('[data-report-offer]');
  busy(control, true);
  try {
    const offered = await api(notificationsPath);
    const subscribed = await subscribeBrowser(offered.channels.find(channel => channel.id === 'web-push').publicKey).catch(problem => { if (problem instanceof DOMException) return null; throw problem; });
    if (!subscribed) { place.innerHTML = reportOfferMarkup('settings', { refused: true }); return; }
    await api(notificationsPath, { method: 'PUT', body: JSON.stringify(followingPreferences(subscribed.preferences)) });
    place.innerHTML = `<p class="report-tell">${icon('check-circle')}<span>You get a message in this browser. Change it under Settings › Notifications.</span></p>`;
  } catch (problem) { busy(control, false); notify(problem.message, true); }
}

/** Opens on top of Now what a link asks for: the report a notice was about, or a new report with what the person shared from another app. */
async function openFromLink({ id, shared }) {
  location.replace('#now');
  if (!shared) { await openMine(id); return; }
  const came = await takeShared() ?? { text: '', picture: null, pictures: 0 };
  await openReport(came.text ? { kind: 'broken', happened: came.text } : null, came);
}

async function newReport() {
  const dialog = $('#report-dialog');
  if (dialog?.open) dialog.close();
  await openReport();
}

async function sendReply(data, form) {
  const error = form.querySelector('[data-reply-error]');
  const text = String(data.text ?? '').trim();
  if (!text) { error.textContent = 'Write what you want to add first.'; error.hidden = false; form.elements.text.focus(); return; }
  error.hidden = true;
  try {
    const reopen = 'reopen' in form.dataset;
    const { report } = await api(`/api/reports/${encodeURIComponent(form.dataset.id)}/replies`, { method: 'POST', body: JSON.stringify({ text, ...(reopen ? { reopen } : {}) }) });
    const row = form.closest('.report-follow');
    row.outerHTML = ownRow(report);
    announce(report.here ? 'Your reply is with the administrators.' : reopen && !report.closed ? 'Your reply is on the issue, and the issue is open again.' : reopen ? 'Your reply is on the issue, but the issue stayed closed.' : 'Your reply is on the issue.');
  } catch (problem) {
    error.textContent = problem.message;
    error.hidden = false;
  }
}

async function settle(control) {
  const row = control.closest('.report-follow');
  await api(`/api/reports/${encodeURIComponent(control.dataset.id)}/answers`, { method: 'POST', body: JSON.stringify({ outcome: 'done' }) });
  await refreshReports();
  const report = state.myReports.find(entry => entry.id === control.dataset.id);
  if (report && row?.isConnected) row.outerHTML = ownRow(report);
  announce('Closed. Thanks for telling us.');
}

async function copyFrom(control, text) {
  const label = control.querySelector('.button-label');
  try {
    await navigator.clipboard.writeText(text);
    if (label) label.textContent = 'Copied';
  } catch {
    if (label) label.textContent = 'Copy failed';
  }
}

/** Report a problem: the dialog, its markup tools and the form that files the report. */
export default {
  id: 'report',
  match(path) {
    if (path === 'shared') return { id: '', shared: true };
    const found = /^your-reports(?:\/([0-9a-f-]{36}))?$/.exec(path);
    return found ? { id: found[1] ?? '', shared: false } : null;
  },
  enter: openFromLink,
  actions: {
    'report-open': () => openReport(),
    'report-tool': control => chooseTool(control.dataset.tool),
    'report-undo': () => undo(),
    'report-picture': () => $('#report-picture')?.click(),
    'report-next': control => showStep(control.closest('form'), 'say'),
    'report-mark-again': control => showStep(control.closest('form'), 'mark'),
    'report-work': control => workOn(control.closest('form'), control),
    'report-file': control => fileReport(control.closest('form'), control),
    'report-kind': control => chooseKind(control),
    'report-impact': control => chooseImpact(control),
    'report-add-expected': control => addExpected(control),
    'report-mark-lines': control => writeMarkLines(control),
    'report-edit-title': control => editTitle(control),
    'report-discard-draft': control => discardDraft(control),
    'report-copy-link': control => copyFrom(control, control.dataset.url),
    'report-copy-prompt': control => copyFrom(control, control.dataset.prompt),
    'report-settle': control => settle(control),
    'report-start': control => { control.closest('dialog').close(); return startWorkOn(control.dataset.id); },
    'report-mine': () => openMine(),
    'report-tell': control => tellMe(control),
    'report-tell-settings': () => { location.hash = '#settings/notifications'; $('#report-dialog')?.close(); },
    'report-new': () => newReport(),
    'report-same': control => chooseSame(control),
    'report-not-same': control => notSame(control),
  },
  forms: { report: submitReport, 'report-reply': sendReply },
  inputs: { '#report-happened': typed, '#report-expected': typed, '#report-title-input': typed },
  changes: { '#report-picture': input => { void usePicture(input.files[0]); input.value = ''; } },
  keys: [reportKeys],
};
