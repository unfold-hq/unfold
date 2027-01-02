import { state, onForget } from '../core/state.js';
import { api, unauthorized, uploadRefusal } from '../core/api.js';
import { $, clearTyped, download, escape, inPlace, notify, renderHtml, updateHtml } from '../core/dom.js';
import { button, callout, page as pageBody, skeleton } from '../core/ui.js';
import { live } from '../core/live.js';
import { plural } from '../core/format.js';
import { apartFromProgress, pairNews, readyStories, settledStory, steps, storyInput, tabName, updatedText, worksBeside } from '../core/refine.js';
import { isWasteFolder, packFiles } from '../core/refine-files.js';
import { clientQuestions, storiesCsv, storiesMarkdown, storyBrief } from '../core/refine-exports.js';
import { opensWithoutText } from '../core/refine-contract.js';
import { typedNumber } from '../core/refine-money.js';
import { inAmount } from '../core/refine-scope.js';
import { doneOffer } from '../core/push-offer.js';
import { offerText, scopeText } from '../core/refine-proposal.js';
import { returnedToProject } from '../core/project-draft.js';
import { noKnowledge } from '../core/refine-knowledge.js';
import { wishName } from '../core/refine-wishes.js';
import { comparePage } from '../screens/refine/compare.js';
import { contractSheet } from '../screens/refine/contract.js';
import { epicForm, exportForm, fileSheet, storyForm, summaryForm } from '../screens/refine/dialogs.js';
import { estimatePage } from '../screens/refine/estimate.js';
import { refineList } from '../screens/refine/list.js';
import { materialPage } from '../screens/refine/material.js';
import { questionsPage } from '../screens/refine/questions.js';
import { failureNote, stepLinks, workNote } from '../screens/refine/steps.js';
import { epicsOpen, storiesPage } from '../screens/refine/stories.js';
import { openedStory } from '../screens/refine/story.js';
import { ticketsPage } from '../screens/refine/tickets.js';
import { wishNow } from '../screens/refine/wishes.js';
import { noTickets, ticketsStep } from './refine-tickets.js';
import { knowledgeStep } from './refine-knowledge.js';
import { nameTab, shell } from '../shell.js';
import { openPloegDialog } from './ploeg-common.js';
import { canStartWork, startWorkFrom } from './start-work.js';
import { confirmAction, fieldError } from './dialogs.js';
import { followHere, pushSupported } from '../core/own-notices.js';

const workingPace = 1500;
const awayPace = 10000;
const restingPace = 20000;
const tellingPace = 60000;
const looseFiles = 12;
const uploadLimit = 40 * 1024 * 1024;
const empty = () => ({ id: '', step: '', refinements: null, projects: null, reads: true, readers: [], runs: [], reader: '', amounts: {}, refinement: null, mayEdit: false, error: '', sending: '', filter: 'all', open: new Set(), amount: null, amountError: '', side: 'agency', editing: null, contracting: false, contractNews: '', read: 0, tickets: noTickets(), knowledge: noKnowledge(), story: '', wish: '', asked: '', ended: '', news: '', followed: false, notices: null, learnedAt: 0, telling: '' });
const view = empty();
onForget(() => Object.assign(view, empty(), { read: view.read + 1 }));

const address = (id, rest = '') => `/api/refinements/${encodeURIComponent(id)}${rest}`;
const post = (path, body = {}) => api(path, { method: 'POST', body: JSON.stringify(body) });
const patch = (path, body) => api(path, { method: 'PATCH', body: JSON.stringify(body) });
const visible = id => state.view === 'refine' && view.id === id;
const away = () => document.visibilityState === 'hidden';
const viewer = () => state.bootstrap?.user?.role === 'viewer';
const fileName = suffix => `${view.refinement.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'stories'}-stories.${suffix}`;

function renderList() {
  renderHtml(shell(refineList({ ...view, mayStart: !viewer() }), { title: 'Refine', subtitle: 'From a prototype and what was said about it to stories you can approve, estimate and build.' }));
}

const pages = { material: materialPage, questions: questionsPage, stories: storiesPage, estimate: estimatePage, tickets: ticketsPage, compare: comparePage };
const model = () => ({ ...view, mayStart: canStartWork(), admin: state.bootstrap?.user?.role === 'admin', page: `${location.href.split('#')[0]}#refine/${view.id}/estimate` });
const currentStep = () => view.step || view.refinement?.stage || 'material';

function renderDetail() {
  const { refinement, mayEdit } = view;
  const page = { back: { label: 'Refine', href: '#refine' }, breadcrumbs: [{ label: 'Refine', href: '#refine' }, { label: refinement?.name ?? '…' }] };
  if (!refinement) {
    renderHtml(shell(view.error ? callout({ tone: 'danger', title: 'Could not load this prototype', body: `<p>${escape(view.error)}</p>`, actions: button({ label: 'Try again', action: 'refine-reload' }) }) : skeleton({ rows: 4 }), { title: 'Refine', ...page }));
    return;
  }
  const remove = mayEdit && currentStep() === 'material' ? button({ label: 'Remove', variant: 'danger-ghost', action: 'refine-remove' }) : '';
  renderHtml(shell(pageBody([stepLinks(refinement, currentStep(), view.runs), `<div id="refine-work">${workNote(view)}</div>`, failureNote(refinement, mayEdit), pages[currentStep()](model())], { id: 'refine' }), { title: refinement.name, documentTitle: tabName(refinement, view.ended), subtitle: [refinement.client, updatedText(refinement), refinement.example ? 'An example, made without a model' : ''].filter(Boolean).join(' · '), actions: remove, ...page }), { keepTyped: true });
  watchAmount();
}

const tickets = ticketsStep({ page: view, path: address, visible, show: () => { if (view.refinement && currentStep() === 'tickets') renderDetail(); }, take: show });
const knowledge = knowledgeStep({ page: view, path: address, visible, show: () => { if (view.refinement && currentStep() === 'material') renderDetail(); }, take: show });
const render = () => view.id ? renderDetail() : renderList();

function show(refinement) {
  if (!visible(refinement.id)) return;
  const before = view.refinement;
  view.refinement = refinement;
  const note = $('#refine-work');
  if (note && before && apartFromProgress(before) === apartFromProgress(refinement)) { if (refinement.work) drawWork(); return; }
  if (worksBeside(before?.work) || worksBeside(refinement.work)) inPlace('#refine :is(li, details)[id]', renderDetail); else renderDetail();
}

async function load() {
  const read = ++view.read;
  const { id } = view;
  view.error = '';
  try {
    const answer = await api(id ? address(id) : '/api/refinements');
    if (read !== view.read) return;
    Object.assign(view, answer);
  } catch (error) { if (error.status === 401 || read !== view.read) return; Object.assign(view, { error: error.message, refinement: null, refinements: null }); }
  if (visible(id)) { render(); sawTheEnd(); void learnTelling(); }
  live.wake();
  if (id && view.refinement && showsAmount()) await loadAmount();
  if (id && view.refinement && currentStep() === 'material') void knowledge.open();
  if (id && view.refinement && view.step === 'tickets' && !view.tickets.busy) await tickets.open();
  if (id && view.refinement && view.story) openStory();
  if (id && view.step === 'compare') await loadAmounts();
  if (view.wish && visible(id)) { const wish = view.wish; view.wish = ''; goTo({ dataset: { id: wish } }); }
}

async function loadAmounts() {
  const { id, runs } = view;
  const found = await Promise.all(runs.filter(run => run.epics.length).map(async run => [run.id, await api(address(run.id, '/estimate')).catch(error => ({ error: error.message }))]));
  if (!visible(id)) return;
  view.amounts = Object.fromEntries(found);
  if (currentStep() === 'compare') renderDetail();
}

const figuresOf = ({ offer }) => JSON.stringify([offer.amountCents, offer.endsOn, offer.weeks]);
/** Keeps what the amount was before the last change, so that the page can show both. */
function takeAmount(amount) {
  const { amount: before } = view;
  if (!amount.ready) view.was = null;
  else if (before?.ready && figuresOf(before) !== figuresOf(amount)) view.was = before;
  view.amount = amount;
  if (view.contracting && !document.activeElement?.closest('[data-form="contract-place"]')) drawContract();
}

let amountObserver = null;
/** Shows the line with the amount only while the amount itself is out of view above it. */
function watchAmount() {
  amountObserver?.disconnect();
  const figure = $('#estimate-figures'), bar = $('#estimate-bar');
  if (!figure || !bar || typeof IntersectionObserver !== 'function') return;
  amountObserver = new IntersectionObserver(([{ isIntersecting }]) => { view.barShown = !isIntersecting; bar.toggleAttribute('data-covered', isIntersecting); }, { rootMargin: '-48px 0px 0px 0px' });
  amountObserver.observe(figure);
}

/** Whether the page shows an amount: the estimate itself, or what a wish adds beside its Stories. */
const showsAmount = () => currentStep() === 'estimate' || (currentStep() === 'stories' && view.refinement?.wishes?.some(wish => wish.stories.length));

async function loadAmount() {
  const { id } = view;
  try { const amount = await api(address(id, '/estimate')); if (visible(id)) { takeAmount(amount); view.amountError = ''; } }
  catch (error) { if (error.status !== 401 && visible(id)) view.amountError = error.message; }
  if (visible(id) && view.refinement && showsAmount()) renderDetail();
}

async function loadProjects() {
  if (view.projects) return;
  const answer = await api('/api/client-projects').catch(() => null);
  view.projects = answer?.tenants.flatMap(tenant => tenant.projects) ?? [];
  if (view.id && view.refinement && currentStep() === 'material' && state.view === 'refine') renderDetail();
}

async function refresh() {
  if (view.sending) return false;
  const { id } = view;
  const answer = await api(id ? address(id) : '/api/refinements');
  if (!visible(id) || view.sending) return false;
  if (id) {
    const { work } = view.refinement ?? {}, moved = apartFromProgress(view.refinement) !== apartFromProgress(answer.refinement), { failure } = answer.refinement, ended = work && !answer.refinement.work;
    const others = JSON.stringify(view.runs) !== JSON.stringify(answer.runs);
    Object.assign(view, { mayEdit: answer.mayEdit, reads: answer.reads, readers: answer.readers, runs: answer.runs, followed: answer.followed });
    if (ended && away()) view.ended = failure ? 'Stopped' : 'Ready';
    show(answer.refinement);
    sawTheEnd();
    void learnTelling();
    if (moved && !answer.refinement.work && showsAmount()) await loadAmount();
    if (others && currentStep() === 'compare') { renderDetail(); await loadAmounts(); }
    if (ended && !failure) arrive(work);
    else if (ended && work.kind === 'revise' && failure.code !== 'stopped' && !away()) notify(failure.message, true);
    return;
  }
  const changed = JSON.stringify(answer.refinements) !== JSON.stringify(view.refinements);
  Object.assign(view, answer);
  if (changed) renderList();
}

const arrivals = { read: ['questions', 'Everything is read.'], write: ['stories', 'The stories are written.'], revise: ['', 'The stories are up to date.'], wish: ['', ''] };
const wishNews = wish => wish.question ? 'There is one question first.' : wish.already.length ? 'The first version does this already.' : 'The wish is worked out.';
function arrive({ kind, storyId, step: did }) {
  const [step, message] = arrivals[kind];
  const wish = kind === 'wish' && view.refinement.wishes.find(({ id }) => id === storyId);
  const news = wish ? wishNews(wish) : ['pair', 'pairs'].includes(did) ? pairNews(view.refinement) : message;
  if (away()) view.news = news; else notify(news);
  if (wish && view.asked === wish.id && ['stories', 'estimate'].includes(currentStep())) $(`#${wish.id}`)?.scrollIntoView({ block: 'start' });
  view.asked = '';
  if (step && currentStep() !== step) location.hash = `refine/${view.id}/${step}`;
}

/** Lets Unfold know that the person sees how what they started ended, so that it does not tell them again. */
function sawTheEnd() {
  if (away() || !view.followed || !view.refinement || view.refinement.work) return;
  view.followed = false;
  post(address(view.id, '/seen')).catch(() => {});
}

/** Draws what the model does now, and nothing else of the page. */
function drawWork() {
  const note = $('#refine-work'), wish = view.refinement?.work && $('#refine-wish-now');
  if (note && view.refinement) updateHtml(note, workNote(view));
  if (wish) updateHtml(wish, wishNow(view.refinement));
}

const decidedHere = () => ['asking', 'refused'].includes(view.telling);

/** Finds out how whoever waits for the model hears that it is done, and once a minute whether messages to them still arrive. */
async function learnTelling() {
  if (!view.followed || !view.refinement?.work || decidedHere() || Date.now() - view.learnedAt < tellingPace) return;
  const { id } = view;
  view.learnedAt = Date.now();
  const notices = await api('/api/me/notifications').catch(() => null);
  if (!notices || decidedHere()) return;
  Object.assign(view, { notices, telling: doneOffer({ data: notices, pushReady: pushSupported(), permission: globalThis.Notification?.permission }) ?? '' });
  if (visible(id)) drawWork();
}

async function tellMe() {
  view.telling = 'asking';
  drawWork();
  try {
    view.telling = await followHere(view.notices) ? 'told' : 'refused';
    if (view.telling !== 'told') return;
    await post('/api/me/notifications/test');
    notify('A test message is on its way, so you know that it works.');
  } catch (error) { if (view.telling === 'asking') view.telling = 'push'; throw error; }
  finally { drawWork(); }
}

/** Says what the model finished while the person looked at something else, and takes that off the tab again. */
function comeBack() {
  if (state.view === 'refine') sawTheEnd();
  if (away() || state.view !== 'refine' || !view.ended) return;
  const { news } = view;
  Object.assign(view, { ended: '', news: '' });
  nameTab(tabName(view.refinement ?? { name: 'Refine' }));
  if (news) notify(news);
}
globalThis.document?.addEventListener('visibilitychange', comeBack);

function openStory() {
  const { story: id, refinement } = view;
  view.story = '';
  const story = refinement.stories.find(entry => entry.id === id);
  if (!story) { notify('This story is not here any more. The work was divided again.', true); return; }
  view.filter = 'all';
  view.open.add(id).add(`epic-${story.epicId}`);
  renderDetail();
  goTo({ dataset: { id } });
}

async function enter({ id = '', step = '', story = '' } = {}) {
  state.view = 'refine';
  returnedToProject();
  const same = id && id === view.id && view.refinement;
  if (!same) Object.assign(view, { id, refinement: null, error: '', filter: 'all', open: new Set(), amount: null, was: null, barShown: false, amountError: '', side: 'agency', runs: [], reader: '', amounts: {}, tickets: noTickets(), knowledge: noKnowledge(), ended: '', news: '', followed: false, telling: '' });
  Object.assign(view, { learnedAt: 0, ...(view.telling === 'refused' ? { telling: '' } : {}) });
  view.step = step;
  view.story = story;
  render();
  if (id) void loadProjects();
  await load();
}

async function change(request, { step = '' } = {}) {
  const { id } = view;
  const { refinement } = await request;
  show(refinement);
  if (step && visible(id)) location.hash = `refine/${id}/${step}`;
  live.wake();
  return refinement;
}

/** A change after which the amount follows at once where it is on the page. */
async function changeWithAmount(request) {
  await change(request);
  if (showsAmount()) await loadAmount();
}

async function sendOne(id, name, body) {
  if (body.size > uploadLimit) throw new Error('larger than 40 MB');
  const response = await fetch(address(id, `/files?${new URLSearchParams({ name })}`), { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream', 'X-Unfold-Request': '1' }, credentials: 'same-origin' });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) unauthorized();
  if (!response.ok) throw new Error(uploadRefusal(response.status, result, 'Unfold did not keep the file.'));
  return result.refinement;
}

async function packed(files) {
  const parts = await Promise.all(files.map(async ({ path, file }) => ({ path, content: new Uint8Array(await file.arrayBuffer()) })));
  return new Blob(packFiles(parts), { type: 'application/zip' });
}

/** Loose files go one by one, and every folder as one zip, so that a project of hundreds of files is one upload. */
function parcels(found) {
  const loose = found.filter(({ path }) => !path.includes('/'));
  const folders = Map.groupBy(found.filter(({ path }) => path.includes('/')), ({ path }) => path.slice(0, path.indexOf('/')));
  const one = loose.length > looseFiles ? [{ name: 'Files.zip', files: loose }] : loose.map(({ path, file }) => ({ name: path, file }));
  return [...one, ...[...folders].map(([name, files]) => ({ name: `${name}.zip`, files }))];
}

const unnamed = 'New prototype';
const nameFrom = found => {
  const first = found.find(({ path }) => path.includes('/'))?.path.split('/')[0] ?? found.find(({ path }) => /\.zip$/i.test(path))?.path ?? found.find(({ path }) => isPage(path))?.path ?? found[0].path;
  return first.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[-_]+/g, ' ').replace(/\bindex\b/i, '').trim().slice(0, 120) || unnamed;
};
const isPage = path => /\.html?$/i.test(path);
async function titleFrom(found) {
  const name = nameFrom(found);
  const page = found.find(({ path }) => isPage(path));
  if (name !== unnamed || !page) return name;
  const { title } = new DOMParser().parseFromString(await page.file.text(), 'text/html');
  return title.replace(/\s+/g, ' ').trim().slice(0, 120) || name;
}
const browserLanguage = () => { const code = (navigator.language ?? 'en').slice(0, 2); return ['nl', 'en', 'de', 'fr', 'es'].includes(code) ? code : 'en'; };

async function take(found) {
  if (!found.length || view.sending || viewer()) return;
  if (view.refinement?.work) { notify('Wait until the model is done, then add the files.', true); return; }
  const list = parcels(found);
  const tell = text => { view.sending = text; if (state.view === 'refine') render(); };
  tell('Taking it in…');
  const refused = [];
  let { id } = view;
  try {
    if (!id) ({ refinement: { id } } = await post('/api/refinements', { name: await titleFrom(found), language: browserLanguage() }));
    for (const [index, parcel] of list.entries()) {
      tell(`Taking in ${parcel.name}${list.length > 1 ? ` · ${index + 1} of ${list.length}` : ''}`);
      try { await sendOne(id, parcel.name, parcel.files ? await packed(parcel.files) : parcel.file); }
      catch (error) { refused.push(`${parcel.name}: ${error.message}`); }
    }
  } catch (error) { refused.push(error.message); }
  view.sending = '';
  if (refused.length) notify(refused.join(' '), true);
  if (id && !view.id) location.hash = `refine/${id}/material`; else await load();
}

const entryFile = entry => new Promise((resolve, reject) => entry.file(resolve, reject));
async function entriesOf(folder) {
  const reader = folder.createReader();
  const all = [];
  for (;;) {
    const some = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!some.length) return all;
    all.push(...some);
  }
}
async function filesUnder(entry, path = '') {
  if (entry.isFile) return [{ path: `${path}${entry.name}`, file: await entryFile(entry) }];
  if (path && isWasteFolder(entry.name)) return [];
  return (await Promise.all((await entriesOf(entry)).map(child => filesUnder(child, `${path}${entry.name}/`)))).flat();
}

async function dropped(transfer) {
  const entries = [...transfer.items].filter(item => item.kind === 'file').map(item => item.webkitGetAsEntry?.() ?? item.getAsFile()).filter(Boolean);
  const found = await Promise.all(entries.map(entry => entry instanceof File ? [{ path: entry.name, file: entry }] : filesUnder(entry)));
  await take(found.flat());
}

const accepts = event => state.view === 'refine' && !viewer() && (!view.id || (view.mayEdit && currentStep() === 'material')) && [...event.dataTransfer?.types ?? []].includes('Files');
const mark = on => document.querySelector('[data-refine-drop]')?.toggleAttribute('data-over', on);
globalThis.document?.addEventListener('dragover', event => { if (!accepts(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; mark(true); });
globalThis.document?.addEventListener('dragleave', event => { if (state.view === 'refine' && !event.relatedTarget) mark(false); });
globalThis.document?.addEventListener('drop', event => { if (!accepts(event)) return; event.preventDefault(); mark(false); void dropped(event.dataTransfer).catch(error => notify(error.message, true)); });

globalThis.document?.addEventListener('toggle', event => {
  const { target } = event;
  if (state.view !== 'refine' || target.tagName !== 'DETAILS' || !target.id || !target.closest('#refine')) return;
  view.open[target.open ? 'add' : 'delete'](target.id);
  view.open[target.open ? 'delete' : 'add'](`${target.id}-shut`);
  const body = 'story' in target.dataset && target.querySelector('.row-fold-body');
  if (body && target.open && !body.firstChild) body.innerHTML = openedStory(target.id, model());
}, true);

function picked(input) {
  const found = [...input.files].map(file => ({ path: file.webkitRelativePath || file.name, file })).filter(({ path }) => !path.split('/').slice(1, -1).some(isWasteFolder));
  input.value = '';
  return take(found);
}

let saving = Promise.resolve();
function keepDetail(element) {
  const { id } = view;
  saving = saving.then(async () => {
    const { refinement } = await patch(address(id), { [element.name]: element.value });
    if (visible(id)) view.refinement = refinement;
  }).catch(error => notify(error.message, true));
  return saving;
}

async function workOutWish(path, body) {
  const { id } = view;
  const refinement = await change(post(address(id, path), body));
  if (!visible(id)) return;
  const wishId = refinement.work.storyId;
  view.open.add(wishId);
  view.asked = wishId;
  if (currentStep() === 'stories') { renderDetail(); goTo({ dataset: { id: wishId } }); } else if (currentStep() === 'estimate') renderDetail(); else openWish({ dataset: { id: wishId } });
}
function openWish({ dataset: { id } }) {
  view.open.add(id);
  view.wish = id;
  location.hash = `refine/${view.id}/stories`;
}
async function askWish(data, form) {
  const ask = String(data.ask).trim();
  if (!ask) { form.querySelector('textarea').focus(); return; }
  await workOutWish('/wishes', { ask });
  clearTyped(form);
  const field = $('#refine-wish-ask');
  if (field) field.value = '';
}
async function answerWish(data, form) {
  const answer = String(data.answer).trim();
  if (!answer) { form.querySelector('textarea').focus(); return; }
  clearTyped(form);
  await workOutWish(`/wishes/${data.id}/answer`, { answer });
}
async function decideWish({ dataset: { id, state: next } }) {
  await changeWithAmount(post(address(view.id, `/wishes/${id}`), { state: next }));
  document.querySelector(`#${id} summary, #${id} button`)?.focus({ preventScroll: true });
}

const startReading = async () => { await saving; await change(post(address(view.id, '/read'), view.reader && !view.refinement.readAt ? { reader: view.reader } : {})); $('#refine-work')?.scrollIntoView({ block: 'center' }); };
function readWithOther({ dataset: { reader } }) {
  const placeOf = name => { const goesTo = view.readers.find(entry => entry.name === name)?.goesTo; return goesTo ? `${name}: ${goesTo}` : name; };
  confirmAction(`Send the material to ${reader}?`, `All files, conversations included, then also go to ${placeOf(reader)}. Until now they went to ${placeOf(view.refinement.reader)}. Check that the client agrees.`, `Read it with ${reader}`, () => sendToOther(reader));
}
async function sendToOther(reader) {
  await saving;
  const { refinement } = await post(address(view.id, '/again'), { reader });
  notify(`${reader} reads the same files now.`);
  location.hash = `refine/${refinement.id}/material`;
}
function read() {
  if (!view.refinement.readAt) return startReading();
  confirmAction('Read everything again?', 'The questions and stories are made again. Answers you gave are kept.', 'Read again', startReading);
}
function removeWish({ dataset: { id } }) {
  const wish = view.refinement.wishes.find(entry => entry.id === id), drop = () => change(api(address(view.id, `/wishes/${id}`), { method: 'DELETE' }));
  if (!wish?.stories.length) return drop();
  confirmAction('Remove this wish?', `“${wishName(wish)}” goes, with what was worked out for it.`, 'Remove', drop, { tone: 'danger' });
}
const write = () => change(post(address(view.id, '/write')), { step: 'stories' });
const again = () => confirmAction('Divide the work again?', 'Every epic and story here is replaced, also the ones you changed.', 'Divide again', () => change(post(address(view.id, '/write'), { again: true })), { tone: 'danger' });

/** Settles a question. Where the amount is on the page, the amount follows at once. */
async function settleWith(id, body) {
  view.open.delete(`change-${id}`);
  view.open.delete(`answer-${id}`);
  await changeWithAmount(post(address(view.id, `/questions/${id}`), body));
  if (currentStep() === 'estimate') $('#estimate-first summary')?.focus({ preventScroll: true });
}
const settle = ({ dataset: { id, state: next, answer } }) => settleWith(id, { state: next, answer });
async function ownAnswer(data, form) {
  const answer = String(data.answer).trim();
  if (!answer) { form.querySelector('textarea').focus(); return; }
  clearTyped(form);
  await settleWith(data.id, { state: 'answered', answer });
}
function goTo({ dataset: { id } }) {
  const place = document.getElementById(id);
  place?.scrollIntoView({ block: 'center' });
  place?.setAttribute('tabindex', '-1');
  place?.focus({ preventScroll: true });
}
function foldEpics() {
  const shut = epicsOpen(model());
  for (const { id } of view.refinement.epics) {
    view.open[shut ? 'delete' : 'add'](`epic-${id}`);
    view.open[shut ? 'add' : 'delete'](`epic-${id}-shut`);
  }
  renderDetail();
}
function unfoldRow({ dataset: { id } }) {
  view.open[view.open.has(id) ? 'delete' : 'add'](id);
  renderDetail();
}
function changeAnswer({ dataset: { id } }) { view.open.add(`change-${id}`); renderDetail(); $(`#own-${id}`)?.focus(); }

const decide = (stories, next) => changeWithAmount(post(address(view.id, '/decide'), { stories, state: next }));
async function decideOne({ dataset: { id, state: next } }) {
  if (next !== 'proposed') view.open.delete(id);
  await decide([id], next);
  document.querySelector(`#${id} summary`)?.focus({ preventScroll: true });
}
function approveAll() {
  const ids = readyStories(view.refinement).map(story => story.id);
  confirmAction(`Approve ${plural(ids.length, 'story', 'stories')}?`, 'You can still change or leave out each one later.', 'Approve', () => decide(ids, 'approved'));
}
const approveEpic = ({ dataset: { id } }) => decide(readyStories(view.refinement).filter(story => story.epicId === id).map(story => story.id), 'approved');

/** A form or a file beside the page. A page that was drawn again meanwhile gives the focus back to the button that opened it, or to its title when that button is gone. */
function sheet(markup) {
  const { action, id } = document.activeElement?.dataset ?? {};
  const dialog = openPloegDialog(markup);
  dialog.classList.add('sheet-dialog');
  dialog.addEventListener('close', () => {
    view.editing = null;
    if (document.activeElement === document.body) (action && document.querySelector(`[data-action="${action}"]${id ? `[data-id="${id}"]` : ''}`) || $('#page-title'))?.focus({ preventScroll: true });
  }, { once: true });
  return dialog;
}
function editStory({ dataset: { id } }) {
  const story = view.refinement.stories.find(entry => entry.id === id);
  sheet(storyForm(view.refinement, story));
  view.editing = story;
}
const addStory = ({ dataset: { epic, covers, answer } }) => sheet(storyForm(view.refinement, null, epic ?? view.refinement.epics[0]?.id, covers ? [covers] : [], answer ? [answer] : []));
function editEpic({ dataset: { id } }) {
  const epic = view.refinement.epics.find(entry => entry.id === id);
  sheet(epicForm(epic));
  view.editing = epic ?? null;
}
const editSummary = () => sheet(summaryForm(view.refinement));

async function saveSheet(form, request) {
  try { await changeWithAmount(request); form.closest('dialog')?.close(); }
  catch (error) { const failure = $('#refine-form-failure'); if (failure) failure.innerHTML = callout({ tone: 'danger', title: 'Not saved', body: `<p>${escape(error.message)}</p>` }); }
}
async function saveStory(_, form) {
  const input = storyInput(new FormData(form));
  if (!String(input.title).trim()) { fieldError(form, 'story-title', 'Give the story a title.')?.focus(); return; }
  const story = view.editing;
  await saveSheet(form, story ? patch(address(view.id, `/stories/${story.id}`), { ...input, version: story.version }) : post(address(view.id, '/stories'), input));
}
const saveEpic = (data, form) => saveSheet(form, view.editing ? patch(address(view.id, `/epics/${view.editing.id}`), data) : post(address(view.id, '/epics'), data));
const saveSummary = ({ purpose, ...core }, form) => saveSheet(form, patch(address(view.id, '/essence'), { purpose, core: Object.entries(core).map(([id, what]) => ({ id, what })) }));

async function remark(data, form) {
  const text = String(data.remark).trim();
  if (!text) { form.querySelector('textarea').focus(); return; }
  await change(post(address(view.id, `/stories/${data.id}/revise`), { remark: text }));
  clearTyped(form);
}
const bringUpToDate = ({ dataset: { id } }) => change(post(address(view.id, `/stories/${id}/revise`)));

function changeClash({ dataset: { id } }) {
  const clash = view.refinement.clashes.find(entry => entry.id === id);
  view.open.add('refine-changed');
  return change(post(address(view.id, `/stories/${clash.change}/revise`), { remark: clash.proposal, clash: id }));
}

function changeClashes() {
  view.open.add('refine-changed');
  return change(post(address(view.id, '/clashes')));
}

function startStory({ dataset: { id } }) {
  const { refinement } = view;
  const story = refinement.stories.find(entry => entry.id === id);
  startWorkFrom({ title: story.title, brief: storyBrief(refinement, story), project: refinement.projectId || null, started: workItemId => post(address(refinement.id, `/stories/${id}/work`), { workItemId }) });
}

async function openFile({ dataset: { path, quote = '' } }) {
  const source = view.refinement.materials.find(material => material.path === path)?.source;
  const dialog = openPloegDialog(fileSheet({ path, quote, source }));
  dialog.classList.add('sheet-dialog', 'refine-file-dialog');
  dialog.addEventListener('close', () => dialog.classList.remove('refine-file-dialog'), { once: true });
  const answer = await api(address(view.id, `/files?${new URLSearchParams({ name: path })}`)).catch(error => ({ error: error.message }));
  if (!dialog.open) return;
  dialog.innerHTML = fileSheet({ path, quote, source, ...answer });
  $('#refine-mark')?.scrollIntoView({ block: 'center' });
}

const takeOut = ({ dataset: { path } }) => change(api(address(view.id, `/files?${new URLSearchParams({ name: path })}`), { method: 'DELETE' }));
async function addNote(data, form) {
  await change(post(address(view.id, '/notes'), { name: data.name, text: data.text }));
  clearTyped(form);
  const name = $('#refine-note-name');
  if (name) name.value = '';
}

function remove() {
  confirmAction(`Remove ${view.refinement.name}?`, 'Its files, questions and stories are deleted. Work that started from a story keeps running.', 'Remove', async () => { await api(address(view.id), { method: 'DELETE' }); location.hash = 'refine'; }, { tone: 'danger' });
}

/** Copies a text, or saves it as a file where the browser does not allow copying. */
async function copyText(text, { told = 'Copied. Paste it in a mail to the client.', name, suffix = 'txt', type }) {
  try { await navigator.clipboard.writeText(text); notify(told); }
  catch { download(fileName(suffix).replace('-stories', name), text, type); }
}
/** Copies while the click still counts, because that same click opens a tab that takes the focus the clipboard needs. */
function copyAtOnce(text, shown) {
  const give = event => { event.clipboardData.setData('text/plain', text); event.preventDefault(); }, selected = getSelection();
  selected.selectAllChildren(shown);
  addEventListener('copy', give);
  document.execCommand('copy');
  removeEventListener('copy', give);
  selected.removeAllRanges();
}
const copyQuestions = () => copyText(clientQuestions(view.refinement), { name: '-questions' });
const exports = { md: ['text/markdown', storiesMarkdown], csv: ['text/csv', storiesCsv] };
const save = ({ dataset: { form } }) => { const [type, made] = exports[form]; download(fileName(form), made(view.refinement), type); $('#confirm-dialog').close(); };

const weigh = async input => {
  const { id } = view;
  const amount = await patch(address(id, '/estimate'), input);
  if (!visible(id)) return;
  takeAmount(amount);
  renderDetail();
};
/** Lays the client's deadline beside the time from this start, and goes to what comes out of it. */
async function tryStart({ deadlineOn, startOn }) {
  await weigh({ deadlineOn, startOn });
  const verdict = $('#estimate-verdict');
  verdict?.scrollIntoView({ block: 'start' });
  verdict?.focus({ preventScroll: true });
}
const approvedStories = () => view.refinement.stories.filter(inAmount);
const approveAgain = () => decide(view.amount.estimate.attention.find(entry => entry.code === 'approve_again').storyIds.filter(id => view.refinement.stories.find(story => story.id === id)?.acceptance.length), 'approved');
function flip(ids) {
  const dropped = new Set(view.amount.choices.dropped);
  const off = ids.some(id => !dropped.has(id));
  for (const id of ids) dropped[off ? 'add' : 'delete'](id);
  return weigh({ dropped: [...dropped] });
}
const flipEpic = async ({ dataset: { estimateEpic: id } }) => { await flip(approvedStories().filter(story => story.epicId === id).map(story => story.id)); focusSwitch(id); };
const flipStory = async ({ dataset: { estimateStory: id } }) => { await flip([id]); focusSwitch(id); };
const focusSwitch = id => document.getElementById(`in-${id}`)?.focus({ preventScroll: true });
const onlyCore = () => { const core = new Set(view.amount.estimate.core.storyIds); return weigh({ dropped: approvedStories().map(story => story.id).filter(id => !core.has(id)) }); };
/** Writes down what an unclear Story has to do and approves it, so that the amount and the verdict follow at once. */
async function settleStory({ id }, form) {
  const what = form.elements.what, story = view.refinement.stories.find(entry => entry.id === id);
  if (!what.value.trim()) { what.focus(); return; }
  await change(patch(address(view.id, `/stories/${id}`), settledStory(story, new FormData(form))));
  clearTyped(form);
  view.open.delete(`settle-${id}`);
  await decide([id], 'approved');
  $('#estimate-first summary')?.focus({ preventScroll: true });
}
async function giveHours(data) {
  const hours = typedNumber(data.hours);
  if (Number.isNaN(hours)) throw new Error('Write the hours as a number, such as 6 or 6.5.');
  await weigh({ given: { [data.id]: hours } });
}
const keepDate = (name, { value, validity }) => validity.valid ? weigh({ [name]: value || null }).catch(error => notify(error.message, true)) : notify('Fill in the whole date, with four digits for the year.', true);
async function keepTerm(element) {
  if (element.name === 'excludes') return weigh({ excludes: element.value.split('\n').map(entry => entry.trim()).filter(Boolean) }).catch(error => notify(error.message, true));
  if (element.type === 'date') return keepDate(element.name, element);
  const euros = typedNumber(element.value);
  if (element.name === 'hoursPerWeek') return Number.isNaN(euros) ? notify('Write the hours as a number, such as 24.', true) : weigh({ hoursPerWeek: euros }).catch(error => notify(error.message, true));
  if (Number.isNaN(euros)) { notify('Write the amount as a number, such as 50000.', true); return; }
  await weigh({ [element.name]: euros === null ? null : Math.round(euros * 100) }).catch(error => notify(error.message, true));
}
const copyOffer = () => copyText(offerText(view.amount.offer, view.amount.payback, view.refinement.language), { name: '-estimate' });
function printOffer() {
  const shown = document.title;
  document.title = view.refinement.name;
  addEventListener('afterprint', () => { document.title = shown; }, { once: true });
  print();
}

const contractText = () => scopeText(view.amount.offer, view.refinement.language);
function showContract() {
  view.contractNews = '';
  sheet(contractSheet(model())).addEventListener('close', () => { view.contracting = false; }, { once: true });
  view.contracting = true;
}
/** Draws the open contract again after a change. What had the focus keeps it. */
function drawContract() {
  const held = document.activeElement?.id;
  $('#confirm-dialog').innerHTML = contractSheet(model());
  if (held) document.getElementById(held)?.focus();
}
/** Keeps what the contract was opened with, while the contract system opens in a new tab. When a colleague changed the figures meanwhile, the page says so and shows the new ones. */
async function contractOpened() {
  const { id } = view;
  if (opensWithoutText(view.amount.contract.place)) copyAtOnce(contractText(), $('#contract-text'));
  try {
    const amount = await post(address(id, '/contract'), view.amount.contract.terms);
    if (!visible(id)) return;
    takeAmount(amount);
    $('#confirm-dialog').close();
    renderDetail();
  } catch (error) {
    if (error.code !== 'estimate_changed') throw error;
    view.contractNews = error.message;
    await loadAmount();
  }
}
async function forgetContract() {
  const { id } = view, amount = await api(address(id, '/contract'), { method: 'DELETE' });
  if (visible(id)) { takeAmount(amount); renderDetail(); }
}
function printContract() {
  const { side } = view;
  $('#confirm-dialog').close();
  view.side = 'client';
  renderDetail();
  addEventListener('afterprint', () => { view.side = side; renderDetail(); }, { once: true });
  printOffer();
}

const putRules = rules => api(`/api/estimate-rules/${encodeURIComponent(view.refinement.tenant)}`, { method: 'PUT', body: JSON.stringify(rules) });
async function setPlace(contract) {
  try { await putRules({ contract }); await loadAmount(); if (view.contracting) drawContract(); }
  catch (error) { const failure = $('#contract-place-failure'); if (failure) failure.innerHTML = callout({ tone: 'danger', title: 'Not saved', body: `<p>${escape(error.message)}</p>` }); }
}
async function setRules(input) {
  try { await putRules(JSON.parse(await input.files[0].text())); notify('Unfold now knows how you estimate.'); await loadAmount(); }
  catch (error) { notify(error instanceof SyntaxError ? 'This file is not JSON.' : error.message, true); }
  input.value = '';
}

const working = () => view.refinement?.work || view.refinements?.some(entry => entry.working) || (view.id && view.runs.some(run => run.working));
live.register('refine', { interval: () => !working() ? restingPace : away() ? awayPace : workingPace, hidden: () => Boolean(view.refinement?.work), refresh });

/**
 * Refine (`#refine`, `#refine/<id>` and `#refine/<id>/<step>`): a prototype and what was said about it become an
 * essence, questions, and Epics with Stories a person approves. The page follows the model while it works.
 */
export default {
  id: 'refine',
  match(path) { const found = /^refine(?:\/(rf-[0-9a-f]{12})(?:\/([a-z]+)(?:\/(st-\d+))?)?)?$/.exec(path); return !found || (found[2] && !steps.some(([id]) => id === found[2])) ? null : { id: found[1], step: found[2], story: found[3] }; },
  enter,
  render,
  actions: {
    ...knowledge.actions,
    'refine-reload': load,
    'refine-read': read,
    'refine-other': readWithOther,
    'refine-write': write,
    'refine-again': again,
    'refine-stop': () => change(post(address(view.id, '/stop'))),
    'refine-tell': tellMe,
    'refine-tell-settings': () => { location.hash = '#settings/notifications'; },
    'refine-settle': settle,
    'refine-change-answer': changeAnswer,
    'refine-assume': ({ dataset: { light } }) => changeWithAmount(post(address(view.id, '/assume'), light ? { weight: 'normal' } : {})),
    'refine-checked': ({ dataset: { id } }) => changeWithAmount(post(address(view.id, `/questions/${id}`), { checked: true })),
    'refine-epics': foldEpics,
    'refine-unfold': unfoldRow,
    'refine-go': goTo,
    'refine-keep': ({ dataset: { id, keep } }) => changeWithAmount(post(address(view.id, `/aside/${id}`), { keep: Boolean(keep) })),
    'refine-wish-aside': ({ dataset: { id } }) => workOutWish('/wishes', { asideId: id }),
    'refine-wish-open': openWish,
    'refine-wish-again': ({ dataset: { id } }) => workOutWish(`/wishes/${id}/answer`, {}),
    'refine-wish-choose': ({ dataset: { id, answer } }) => workOutWish(`/wishes/${id}/answer`, { answer }),
    'refine-wish-decide': decideWish,
    'refine-wish-remove': removeWish,
    'refine-filter': ({ dataset: { id } }) => { view.filter = id; renderDetail(); },
    'refine-decide': decideOne,
    'refine-bring': ({ dataset: { id } }) => decide(view.refinement.stories.filter(story => story.heldBy === id).map(story => story.id), 'proposed'),
    'refine-approve-all': approveAll,
    'refine-approve-epic': approveEpic,
    'estimate-fit': () => weigh({ dropped: [...view.amount.choices.dropped, ...view.amount.estimate.budget.fit.storyIds] }),
    'estimate-approve-again': approveAgain,
    'refine-edit': editStory,
    'refine-add': addStory,
    'refine-epic': editEpic,
    'refine-summary': editSummary,
    'refine-update': bringUpToDate,
    'refine-clash-change': changeClash,
    'refine-clashes-change': changeClashes,
    'refine-take-back': ({ dataset: { id } }) => change(api(address(view.id, `/stories/${id}/change`), { method: 'DELETE' })),
    'refine-clash-leave': ({ dataset: { id } }) => change(api(address(view.id, `/clashes/${id}`), { method: 'DELETE' })),
    'refine-refresh': () => change(post(address(view.id, '/refresh'))),
    'refine-start': startStory,
    'refine-file': openFile,
    'refine-file-remove': takeOut,
    'refine-remove': remove,
    'refine-copy-questions': copyQuestions,
    'estimate-later-prices': ({ dataset: { show } }) => weigh({ laterPrices: show === 'true' }),
    'estimate-core': onlyCore,
    'estimate-all': () => weigh({ dropped: [] }),
    'estimate-side': () => { view.side = view.side === 'client' ? 'agency' : 'client'; renderDetail(); scrollTo(0, 0); },
    'estimate-as': ({ dataset: { as } }) => weigh({ offerAs: as }),
    'estimate-take': ({ dataset: { field, value } }) => weigh({ [field]: field.endsWith('On') ? value : Number(value) }),
    'estimate-copy': copyOffer,
    'estimate-print': printOffer,
    'contract-show': showContract,
    'contract-opened': contractOpened,
    'contract-copy': () => copyText(contractText(), { told: 'Copied. Paste it in the contract.', name: '-contract', suffix: 'md', type: 'text/markdown' }),
    'contract-print': printContract,
    'contract-forget': forgetContract,
    'contract-place-remove': () => setPlace(null),
    'refine-export': () => openPloegDialog(exportForm(view.refinement)),
    'refine-download': save,
    ...tickets.actions,
  },
  changes: { ...tickets.changes, ...knowledge.changes, '#refine-files': picked, '#refine-folder': picked, '[name="refine-reader"]': input => { view.reader = input.value; renderDetail(); }, '[data-form="refine-details"] :is(input, select, textarea)': keepDetail, '[data-form="estimate-terms"] :is(input, textarea)': keepTerm, '#estimate-rules': setRules, '[data-estimate-epic]': flipEpic, '[data-estimate-story]': flipStory, '#contract-start': input => keepDate('startOn', input) },
  forms: { ...knowledge.forms, 'contract-place': ({ name, address: opens }) => setPlace({ name, address: opens }), 'estimate-terms': () => {}, 'estimate-hours': giveHours, 'estimate-start': tryStart, 'estimate-settle-story': settleStory, 'refine-details': () => {}, 'refine-note': addNote, 'refine-answer': ownAnswer, 'refine-wish': askWish, 'refine-wish-answer': answerWish, 'refine-remark': remark, 'refine-story': saveStory, 'refine-epic': saveEpic, 'refine-summary': saveSummary },
};
