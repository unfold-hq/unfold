import { actionsCsv, actionsJson, exportButtons, recordRow } from '../action-log.js';
import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { announce, download, notify, renderHtml } from '../core/dom.js';
import { failureOf } from '../core/failure.js';
import { buildHash } from '../core/route.js';
import { dayKey, plural } from '../core/format.js';
import { actionsPage } from '../screens/activity/actions.js';
import { shell } from '../shell.js';
import { listStart } from '../controls/range-filter.js';
import { editing, enterPloegView, ploegVisible } from './ploeg-common.js';
import { listRangeControl } from './time-range-control.js';

const pageSize = 50;
const downloadPageSize = 200;
/** The period the page shows when its address names none: long enough that a person who acts now and then sees something. */
const usualRange = Object.freeze({ from: 'now-30d', to: 'now' });
const outcomeValues = ['done', 'refused', 'failed'];
const page = { person: '', outcome: '', channel: '', records: null, nextBefore: null, error: null, loadingOlder: false, facets: null, request: 0, from: '', to: '', collecting: '' };
let range = null;

const user = () => state.bootstrap?.user || {};
const admin = () => user().role === 'admin';

function renderActions() {
  if (!ploegVisible('actions')) return;
  renderHtml(shell(actionsPage({ ...page, rangeControl: range?.markup() }, { admin: admin(), userId: user().id }), { title: 'Activity', subtitle: admin() ? 'What everyone did in Unfold, newest first.' : 'What you did in Unfold, newest first.', actions: exportButtons({ action: 'actions-export', shown: Boolean(page.records?.length), what: 'every action in this period', collecting: page.collecting }) }));
}

/** The `GET /api/actions` query for the page's person, outcome, channel and period (ISO times), older than `before` when given. */
export function actionsQuery({ person, outcome, channel, from, to }, { isAdmin, userId, before, limit = pageSize } = {}) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (isAdmin && person !== 'all') query.set('userId', person || userId || '');
  if (outcome) query.set('outcome', outcome);
  if (channel) query.set('channel', channel);
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  if (before) query.set('before', String(before));
  if (query.get('userId') === '') query.delete('userId');
  return query;
}

const query = before => actionsQuery(page, { isAdmin: admin(), userId: user().id, before });

async function loadFacets() {
  const scoped = admin() && page.person !== 'all' ? `?${new URLSearchParams({ userId: page.person })}` : '';
  try {
    const [chosen, everyone] = await Promise.all([api(`/api/actions/filters${scoped}`), admin() && scoped ? api('/api/actions/filters') : null]);
    page.facets = { people: (everyone || chosen).people, channels: chosen.channels };
  } catch { page.facets = page.facets || { people: [], channels: [] }; }
  if (!editing()) renderActions();
}

async function load() {
  const request = ++page.request;
  const period = range?.resolved();
  Object.assign(page, { records: null, nextBefore: null, error: null, loadingOlder: false, collecting: '', from: period ? new Date(period.from).toISOString() : '', to: listStart(period, Date.now()) || '' });
  renderActions();
  try {
    const result = await api(`/api/actions?${query()}`);
    if (request !== page.request) return;
    Object.assign(page, { records: result.actions, nextBefore: result.nextBefore ?? null });
  } catch (error) {
    if (request !== page.request) return;
    page.error = failureOf(error);
  }
  renderActions();
  announce(page.records ? `${plural(page.records.length, 'action')}${page.nextBefore ? ' loaded, more are older' : ''}` : 'Could not load who did what');
}

async function loadOlder() {
  if (page.loadingOlder || !page.nextBefore) return;
  const request = page.request;
  page.loadingOlder = true;
  renderActions();
  try {
    const result = await api(`/api/actions?${query(page.nextBefore)}`);
    if (request !== page.request) return;
    Object.assign(page, { records: [...page.records, ...result.actions], nextBefore: result.nextBefore ?? null, error: null });
    announce(`${plural(result.actions.length, 'older action')} shown`);
  } catch (error) {
    if (request !== page.request) return;
    page.error = failureOf(error);
  } finally {
    if (request === page.request) { page.loadingOlder = false; renderActions(); }
  }
}

function keepFiltersInHash() {
  history.replaceState(null, '', `#${buildHash('activity/actions', { person: admin() && page.person !== user().id ? page.person : '', outcome: page.outcome, channel: page.channel, ...range?.query() })}`);
}

function changeRange() {
  keepFiltersInHash();
  void load();
}

function filter(key) {
  return element => {
    page[key] = element.value;
    if (key === 'person') page.channel = '';
    keepFiltersInHash();
    if (key === 'person') void loadFacets();
    void load();
  };
}

/**
 * Every Action Record that matches a `GET /api/actions` query, read page by page. It rejects when a page cannot be
 * read, so a file is complete or is not made.
 * @param {(before?: number) => Promise<{ actions: object[], nextBefore: number|null }>} read
 * @param {(count: number) => boolean} [goOn] Called after each page with what is read so far; false stops.
 * @returns {Promise<object[]|null>} The records newest first, or null when `goOn` stopped it.
 */
export async function everyAction(read, goOn = () => true) {
  const records = [];
  let before;
  do {
    const result = await read(before);
    records.push(...result.actions);
    before = result.nextBefore ?? null;
    if (!goOn(records.length)) return null;
  } while (before);
  return records;
}

async function exportActions(button) {
  if (page.collecting || !page.records?.length) return;
  const request = page.request;
  const format = button.dataset.format === 'json' ? 'json' : 'csv';
  const until = new Date().toISOString();
  const filters = { person: page.person, outcome: page.outcome, channel: page.channel, from: page.from, to: page.to || until };
  const who = admin() ? page.person === 'all' ? 'everyone' : page.person || user().id : user().id;
  page.collecting = format;
  renderActions();
  try {
    const records = await everyAction(
      before => api(`/api/actions?${actionsQuery(filters, { isAdmin: admin(), userId: user().id, before, limit: downloadPageSize })}`),
      () => request === page.request && ploegVisible('actions'),
    );
    if (!records) return;
    const rows = records.map(recordRow);
    const scope = [`person ${who}`, filters.outcome && `outcome ${filters.outcome}`, filters.channel && `channel ${filters.channel}`, `from ${filters.from} to ${filters.to}`].filter(Boolean).join(', ');
    const name = `unfold-actions-${String(who).replace(/[^A-Za-z0-9_-]/g, '_')}-${dayKey(filters.from)}-to-${dayKey(filters.to)}`;
    if (format === 'json') download(`${name}.json`, actionsJson(rows, { scope }), 'application/json');
    else download(`${name}.csv`, actionsCsv(rows), 'text/csv');
    announce(`Downloaded ${plural(rows.length, 'action')}`);
  } catch (error) {
    if (request === page.request) notify(`Nothing was downloaded, because not every action could be read: ${error.message || 'Unfold did not answer.'}`, true);
  } finally {
    if (request === page.request) { page.collecting = ''; renderActions(); }
  }
}

async function enterActions({ query: params = {} } = {}) {
  enterPloegView('actions');
  page.person = admin() ? params.person || user().id || 'all' : user().id || '';
  page.outcome = outcomeValues.includes(params.outcome) ? params.outcome : '';
  page.channel = params.channel || '';
  range?.picker.destroy();
  range = listRangeControl('actions-range', params, changeRange, usualRange);
  void loadFacets();
  await load();
}

/** Who did what (`#activity/actions?person=&outcome=&channel=&from=&to=`, the last 30 days by default): the signed-in person's Action Records, or anyone's for an administrator, with paging, filters and CSV and JSON downloads of the whole period (system ADR-0037). */
export default {
  id: 'actions',
  match: hash => hash === 'activity/actions' ? {} : null,
  enter: enterActions,
  render: renderActions,
  actions: { 'actions-older': loadOlder, 'actions-retry': () => load(), 'actions-export': button => void exportActions(button), 'actions-range-zoom-out': () => range?.picker.dispatch({ type: 'zoom-out' }) },
  changes: {
    '#actions-person': filter('person'),
    '#actions-outcome': filter('outcome'),
    '#actions-channel': filter('channel'),
  },
};
