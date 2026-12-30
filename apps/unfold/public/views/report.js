import { state } from '../core/state.js';
import { $, announce, notify } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { isTyping, singleKeyAllowed } from '../core/keys.js';
import { browserName, buffers, captureScreen, rememberRequest } from '../core/report-capture.js';
import { applyReports, markReportsSeen, filing, refreshReports } from '../core/report-follow.js';
import { impacts, kinds, markTools, reportChoices, suggestTitle, workBrief, workPicture } from '../core/report-looks.js';
import { describeElement, markWords, partAt, snapshotTargets, squish } from '../core/report-places.js';
import { api, uploadRefusal } from '../core/api.js';
import { createAnnotation, markAround, markFrom, numberedMarks, pngWithin, strokeFrom } from '../core/annotate.js';
import { hasMarkLines, withMarkLines, withoutEmptyMarkLines } from '../core/mark-lines.js';
import { screenFields } from '../core/insight.js';
import { parseHash } from '../core/route.js';
import { pushOffer } from '../core/push-offer.js';
import { callout, markWaiting } from '../core/ui.js';
import { fieldError } from './dialogs.js';
import { followHere, noticesPath, pushSupported } from '../core/own-notices.js';
import { takeShared } from '../core/shared-picture.js';
import { canStartWork, startWorkFrom } from './start-work.js';
import { startWorkOn } from './reports.js';
import { closeHelp } from './help.js';
import { joinedReport, pictureWords, pointedWords, reportWindow, sameReports, sentWithIt, windowActions } from '../screens/report/window.js';
import { earlierReports, followList, followRow, mineWindow, reportOffer, sentWindow } from '../screens/report/follow.js';

const pictureHint = () => oneStepAtATime() ? 'Or choose a picture of any other app with the picture button' : 'Or paste a picture of any other app';
const pictureWidth = 2000;
const pictureHeight = 3000;
const draftKey = 'unfold.report.draft';
const draftDays = 7;
const similarDelayMs = 600;
let current = null;
let similarTimer = null;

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

function point(canvas, event) {
  const box = canvas.getBoundingClientRect();
  return { x: (event.clientX - box.left) * canvas.width / box.width, y: (event.clientY - box.top) * canvas.height / box.height };
}

function showActions(form) {
  const footer = form.querySelector('.dialog-footer'), joins = Boolean(current.duplicateOf);
  footer.replaceChildren(footer.querySelector('.dialog-note'));
  footer.querySelector('.dialog-note').textContent = target();
  footer.insertAdjacentHTML('beforeend', windowActions({ choices: choices(), mayStartWork: canStartWork(), joins }).join(''));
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

function showPointed() {
  const pointed = $('#report-dialog [data-report-pointed]');
  if (!pointed) return;
  const several = numbered().length > 1, markup = pointedWords(pointedAt(), { several, written: several && hasMarkLines($('#report-happened').value, numbered().length) });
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
  const summary = $('#report-attach-screenshot-hint');
  if (summary) summary.textContent = pictureWords({ marks: annotation.marks.length, own: current.picture });
  showPointed();
}

function placeText(at) {
  const holder = $('#report-dialog [data-mark-frame]');
  const input = document.createElement('input');
  input.className = 'mark-label';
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

function drawn(mark) {
  const element = mark ? markWords(current.targets, mark) : '';
  return element ? { ...mark, element } : mark;
}

function sayOnStage(text) {
  const hint = $('#report-dialog [data-mark-hint]');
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
  form.querySelector('[data-report-sent]').innerHTML = sentWithIt({ collected: report.collected, own: true });
  showActions(form);
  attachCanvas(picture);
  updateTitle(form);
  sayOnStage(`${first}Draw round what you mean. Blur what is private, because Unfold hides nothing in your own picture.`);
  return true;
}

function leaveEmpty(dialog, reason) {
  const holder = dialog.querySelector('[data-mark-frame]');
  if (holder) holder.innerHTML = markWaiting(reason, { failed: true });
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
  const stage = dialog.querySelector('.mark-stage');
  document.addEventListener('paste', take('clipboardData'), { signal: open.signal });
  stage.addEventListener('dragover', event => { if ([...event.dataTransfer.types].includes('Files')) event.preventDefault(); });
  stage.addEventListener('drop', take('dataTransfer'));
  dialog.addEventListener('close', () => open.abort(), { once: true });
}

function attachCanvas(shot) {
  const holder = $('#report-dialog [data-mark-frame]');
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
    const found = partAt(current.targets, at);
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
    if (current.annotation.marks.length) sayOnStage(oneStepAtATime() ? 'Marked. Add more, or choose Next.' : 'Marked. Add more, or say what you mean on the right.');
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
  for (const menu of document.querySelectorAll('details[data-menu][open]')) menu.open = false;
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
  dialog.className = 'dialog full';
  dialog.innerHTML = reportWindow({ kind: current.kind, impact: current.impact, tool: current.tool, target: target(), draft, back: Boolean(left), collected, workItemId: place.workItemId, mine: { reports: state.myReports?.length ?? 0, news: state.reportUpdates || 0 }, choices: choices(), mayStartWork: canStartWork() });
  const form = dialog.querySelector('form');
  if (draft) {
    form.elements.happened.value = draft.happened;
    form.elements.expected.value = draft.expected ?? '';
    form.elements.title.value = draft.title ?? '';
  }
  updateTitle(form);
  dialog.showModal();
  sayOnStage(`${markTools[0].hint}. ${pictureHint()}.`);
  dialog.addEventListener('close', () => { writeDraft(form); current = null; }, { once: true });
  if (oneStepAtATime()) form.querySelector('.mark-tools button').focus({ preventScroll: true });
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

function press(group, isChosen) {
  for (const control of group.querySelectorAll('[data-id]')) control.setAttribute('aria-pressed', String(isChosen(control.dataset.id)));
}

function chooseTool(id) {
  const tool = markTools.find(entry => entry.id === id);
  if (!current || !tool) return;
  current.tool = id;
  press($('#report-dialog .mark-tools'), entry => entry === id);
  sayOnStage(`${tool.hint}.`);
  repaint();
}

function chooseKind(control) {
  if (!current || !kinds[control.dataset.id]) return;
  current.kind = control.dataset.id;
  const form = control.closest('form');
  press(control.parentElement, id => id === current.kind);
  const kind = kinds[current.kind];
  form.querySelector('label[for="report-happened"]').textContent = kind.question;
  form.elements.happened.placeholder = `For example: ${kind.example}`;
  form.querySelector('[data-report-expected]').hidden = current.kind !== 'broken';
  form.querySelector('[data-report-impact]').hidden = current.kind !== 'broken';
  updateTitle(form);
  writeDraft(form);
}

function chooseImpact(control) {
  if (!current || !impacts[control.dataset.id]) return;
  current.impact = current.impact === control.dataset.id ? null : control.dataset.id;
  press(control.parentElement, id => id === current.impact);
  writeDraft(control.closest('form'));
}

function addExpected(control) {
  const form = control.closest('form');
  control.hidden = true;
  form.querySelector('[data-report-expected-field]').hidden = false;
  form.elements.expected.focus();
}

function updateTitle(form) {
  if (!current || current.titleEdited) return;
  form.elements.title.value = suggestTitle(current.page, form.elements.happened.value, current.kind);
}

function discardDraft(control) {
  if (!current) return;
  const form = control.closest('form');
  dropDraft();
  form.elements.happened.value = '';
  form.elements.expected.value = '';
  current.titleEdited = false;
  control.closest('[data-report-draft]').remove();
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
  if (input.name === 'title') current.titleEdited = Boolean(input.value.trim());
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
  holder.innerHTML = sameReports(found);
}

function chooseSame(control) {
  if (!current) return;
  const form = control.closest('form');
  current.duplicateOf = control.dataset.id;
  const holder = form.querySelector('[data-report-similar]');
  holder.hidden = false;
  holder.innerHTML = joinedReport({ id: control.dataset.id, title: control.dataset.title, people: Number(control.dataset.people) || 1 });
  showActions(form);
  form.elements.happened.focus();
}

function notSame(control) {
  if (!current) return;
  const form = control.closest('form');
  current.notSame = new Set([...(current.notSame ?? []), control.dataset.id]);
  current.duplicateOf = null;
  const holder = form.querySelector('[data-report-similar]');
  holder.hidden = true;
  holder.innerHTML = '';
  showActions(form);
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
  const tool = markTools.find(entry => entry.key === event.key.toLowerCase());
  if (tool) { event.preventDefault(); chooseTool(tool.id); return true; }
  return false;
}

/** Whether the window asks one thing at a time, first the marks on a picture as large as the screen allows and then the words. `screens/report/report.css` decides that. */
function oneStepAtATime() {
  const drawAgain = $('#report-dialog .mark-again'), next = $('#report-dialog [data-action="report-next"]');
  return [drawAgain, next].some(control => control && getComputedStyle(control).display !== 'none');
}

function showStep(form, step) {
  form.dataset.step = step;
  if (!oneStepAtATime()) return;
  if (step === 'say') form.elements.happened.focus();
  else form.querySelector('.mark-tools [aria-pressed="true"]').focus({ preventScroll: true });
}

function saidWhat(form) {
  const happened = withoutEmptyMarkLines(form.elements.happened.value);
  const input = fieldError(form, 'report-happened', happened ? '' : 'Say it in a sentence or two. The screenshot and details are already attached.');
  if (happened) return happened;
  form.dataset.step = 'say';
  input.focus();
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

async function showOutcome(form, outcome) {
  const dialog = form.closest('dialog');
  dialog.className = 'dialog';
  dialog.innerHTML = sentWindow(outcome);
  dialog.querySelector('[data-action="close-dialog"][autofocus]').focus();
  dialog.querySelector('.dialog-frame').addEventListener('click', leaveByLink);
  void offerToTell(dialog);
  const recent = dialog.querySelector('[data-report-recent]');
  try {
    const data = await api('/api/reports');
    applyReports(data);
    recent.innerHTML = earlierReports(data.reports ?? [], outcome.id);
  } catch { recent.remove(); }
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
  dialog.className = 'dialog lg';
  dialog.innerHTML = mineWindow();
  dialog.querySelector('.dialog-frame').addEventListener('click', leaveByLink);
  if (!dialog.open) dialog.showModal();
  const holder = dialog.querySelector('[data-report-mine]');
  try {
    const data = await api('/api/reports');
    applyReports(data, { listed: true });
    if (!holder.isConnected) return;
    holder.innerHTML = followList(data.reports ?? [], { chosen: id, startable: canStartWork() });
    const chosen = holder.querySelector(id ? `#report-follow-${id} > summary` : 'summary');
    chosen?.scrollIntoView({ block: 'nearest' });
    chosen?.focus({ preventScroll: true });
    void offerToTell(holder);
    await markReportsSeen().catch(() => {});
  } catch (problem) {
    if (holder.isConnected) holder.innerHTML = callout({ tone: 'danger', title: 'Unfold could not read your reports', body: escape(problem.message) });
  }
}


async function offerToTell(holder) {
  const place = holder.querySelector('[data-report-offer]');
  if (!place) return;
  const data = await api(noticesPath).catch(() => null);
  place.innerHTML = reportOffer(pushOffer({ due: true, answered: false, data, pushReady: pushSupported(), permission: globalThis.Notification?.permission }));
}

async function tellMe(control) {
  const place = control.closest('[data-report-offer]');
  busy(control, true);
  try {
    if (!await followHere(await api(noticesPath))) { place.innerHTML = reportOffer('settings', { refused: true }); return; }
    place.innerHTML = reportOffer('push', { accepted: true });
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

const rowOf = report => followRow(report, { open: true, startable: canStartWork() });

async function sendReply(data, form) {
  const input = `report-reply-${form.dataset.id}`, text = String(data.text ?? '').trim();
  fieldError(form, input, text ? '' : 'Write what you want to add first.');
  if (!text) { form.elements.text.focus(); return; }
  try {
    const reopen = 'reopen' in form.dataset;
    const { report } = await api(`/api/reports/${encodeURIComponent(form.dataset.id)}/replies`, { method: 'POST', body: JSON.stringify({ text, ...(reopen ? { reopen } : {}) }) });
    form.closest('.row-fold').outerHTML = rowOf(report);
    announce(report.here ? 'Your reply is with the administrators.' : reopen && !report.closed ? 'Your reply is on the issue, and the issue is open again.' : reopen ? 'Your reply is on the issue, but the issue stayed closed.' : 'Your reply is on the issue.');
  } catch (problem) { fieldError(form, input, problem.message); }
}

async function settle(control) {
  const line = control.closest('.row-fold');
  await api(`/api/reports/${encodeURIComponent(control.dataset.id)}/answers`, { method: 'POST', body: JSON.stringify({ outcome: 'done' }) });
  await refreshReports();
  const report = state.myReports.find(entry => entry.id === control.dataset.id);
  if (report && line?.isConnected) line.outerHTML = rowOf(report);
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
    'help-ask': control => { closeHelp({ refocus: false }); return openReport({ kind: 'idea', happened: `I looked in Help for “${control.dataset.typed}” and found no answer.` }); },
    'report-tool': control => chooseTool(control.dataset.id),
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
