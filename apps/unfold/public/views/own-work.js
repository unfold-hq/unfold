import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { $, notify } from '../core/dom.js';
import { branchToGoOnWith, ownWorkOf } from '../core/own-work.js';
import { ownWorkBody, ownWorkRequestId, ownWorkSendable, ownWorkStarted, ownWorkWhere } from '../core/own-work-start.js';
import { ownWorkFailure, ownWorkHandOverMarkup, ownWorkNameMarkup, ownWorkPlace, ownWorkStartMarkup } from '../screens/own-work/dialogs.js';
import { openPloegDialog } from './ploeg-common.js';
import { fieldError } from './dialogs.js';

const nothing = () => ({ from: null, options: null, error: '', draft: { branch: '', reviewWhenOpened: false }, request: null, started: null, opened: 0, busy: '', failure: null });
const view = nothing();
onForget(() => Object.assign(view, nothing(), { opened: view.opened + 1 }));

/** Fires on `window` when own work changed here: it was taken on, or a command was answered or refused. */
export const ownWorkChanged = 'unfold:own-work';
const changed = () => globalThis.dispatchEvent?.(new Event(ownWorkChanged));

/** What a Work Item's page shows of the commands on it: whether one is on its way, and why the last was refused. */
export const ownWorkProgress = id => ({ busy: view.busy === id, failure: view.failure?.id === id ? view.failure.message : '' });

const shown = () => Boolean($('#confirm-dialog')?.querySelector('[data-form="own-work-start"]'));

function renderPlace() {
  const place = shown() && $('#own-work-place');
  if (!place) return;
  place.innerHTML = ownWorkPlace(view);
  $('#own-work-submit').disabled = !ownWorkSendable(view);
}

async function loadOptions() {
  const { opened, from } = view;
  Object.assign(view, { options: null, error: '' });
  renderPlace();
  const query = from.kind === 'task' ? `?${new URLSearchParams({ source: from.source })}` : '';
  try { const options = await api(`/api/ploeg/own-work/options${query}`); if (opened === view.opened) view.options = options; }
  catch (error) { if (opened === view.opened) view.error = error.message; }
  if (opened === view.opened) renderPlace();
}

/**
 * Opens "Do this yourself" for a Work Item, a tracker task or what the person wrote. `started` hears the number of the
 * Work Item once it was taken on, before its page opens.
 * @param {import('../core/own-work-start.js').OwnWorkFrom} from
 * @param {{ started?: ((workItemId: string) => void) | null }} [options]
 */
export function openOwnWork(from, { started = null } = {}) {
  Object.assign(view, nothing(), { from, started, opened: view.opened + 1 });
  const dialog = openPloegDialog(ownWorkStartMarkup(view));
  if (from.kind === 'item') dialog.querySelector('#own-work-submit')?.focus();
  else void loadOptions();
}

const shownItem = id => state.ploegDetail?.item?.id === id ? state.ploegDetail.item : null;

function openForItem({ dataset }) {
  const item = shownItem(dataset.id);
  if (item) openOwnWork({ kind: 'item', id: item.id, title: item.title || `Work Item ${item.id}`, branch: branchToGoOnWith(state.ploegDetail) });
}

const keep = key => element => { view.draft[key] = element.value; };

async function submitStart(data, form) {
  if (view.busy || !view.from || !ownWorkSendable(view)) return;
  const { from, opened, started } = view;
  const draft = { branch: String(data.branch ?? ''), reviewWhenOpened: form.elements.reviewWhenOpened.checked };
  const where = from.kind === 'item' ? {} : ownWorkWhere(view.options, from, view.draft);
  if (from.kind !== 'item' && fieldError(form, 'own-work-target', where.target ? '' : 'Choose a repository first.')?.getAttribute('aria-invalid') === 'true') { $('#own-work-target').focus(); return; }
  view.request ??= ownWorkRequestId(from, crypto.randomUUID());
  view.busy = 'start';
  const send = form.querySelector('[type="submit"]');
  send.disabled = true;
  $('#own-work-failure').innerHTML = '';
  try {
    const result = await api('/api/ploeg/own-work', { method: 'POST', body: JSON.stringify({ ...ownWorkBody(from, draft, where), requestId: view.request }) });
    if (opened !== view.opened) return;
    form.closest('dialog')?.close();
    started?.(String(result.workItem.id));
    notify(ownWorkStarted(result));
    location.hash = `work/${result.workItem.id}`;
    changed();
  } catch (error) {
    if (opened !== view.opened) return;
    if (error.code === 'request_conflict') view.request = null;
    const failure = $('#own-work-failure');
    if (failure && shown()) failure.innerHTML = ownWorkFailure('own-work-start', error.message); else notify(error.message, true);
  } finally {
    if (opened === view.opened) view.busy = '';
    send.disabled = false;
  }
}

async function command(id, name, body, said, form = null) {
  if (view.busy) return;
  Object.assign(view, { busy: id, failure: null });
  changed();
  const send = form?.querySelector('[type="submit"]');
  if (send) send.disabled = true;
  try {
    await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/own-work/${name}`, { method: 'POST', body: JSON.stringify(body) });
    form?.closest('dialog')?.close();
    notify(said);
  } catch (error) {
    if (form?.isConnected) form.querySelector('#own-work-failure').innerHTML = ownWorkFailure(form.dataset.form, error.message);
    else { view.failure = { id, message: error.message }; notify(error.message, true); }
  } finally {
    view.busy = '';
    if (send) send.disabled = false;
    changed();
  }
}

const said = { review: 'Ploeg reads your pull request. You get the findings as a comment on it.', finish: 'Done. The Work Item is finished.' };
const sendCommand = ({ dataset }) => command(dataset.id, dataset.command, {}, said[dataset.command]);

function openFor(markup) {
  return ({ dataset }) => {
    const item = shownItem(dataset.id);
    if (!item || view.busy || !ownWorkOf(item)?.mine) return;
    openPloegDialog(markup(item)).querySelector('input, [type="submit"]')?.focus();
  };
}

async function submitName(data, form) {
  const number = Number(String(data.number ?? '').trim());
  if (fieldError(form, 'own-work-number', Number.isSafeInteger(number) && number > 0 ? '' : 'Give the number of the pull request, such as 57.')?.getAttribute('aria-invalid') === 'true') { $('#own-work-number').focus(); return; }
  await command(form.dataset.id, 'pull-request', { number }, `Ploeg follows pull request #${number} now.`, form);
}

const submitHandOver = (_data, form) => command(form.dataset.id, 'hand-over', {}, 'Handed over. Agents go on from your branch.', form);

/**
 * Work a person does themselves (Unfold ADR 0106): the dialog that takes it on, and what they ask of Ploeg about it on
 * the page of the Work Item.
 */
export default {
  id: 'own-work',
  actions: { 'own-work-open': openForItem, 'own-work-retry': () => void loadOptions(), 'own-work-command': sendCommand, 'own-work-name': openFor(ownWorkNameMarkup), 'own-work-hand-over': openFor(ownWorkHandOverMarkup) },
  changes: { '#own-work-team': keep('team'), '#own-work-target': keep('target') },
  forms: { 'own-work-start': submitStart, 'own-work-name': submitName, 'own-work-hand-over': submitHandOver },
};
