import { state, disconnect, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml } from '../core/dom.js';
import { quarterLabel, seasonPage } from '../screens/season/page.js';
import { shell } from '../shell.js';

const view = { data: null, error: '', loading: false, request: 0, team: '', quarter: '' };
onForget(() => Object.assign(view, { data: null, error: '', loading: false, request: view.request + 1, team: '', quarter: '' }));

function renderSeason() {
  const { data } = view;
  renderHtml(shell(seasonPage(view), { title: data?.team ? `Season · ${data.team}` : 'Season', subtitle: data?.quarter ? `What the Team’s cards did in ${quarterLabel(data.quarter.id)}.` : 'What a Team’s cards did each quarter.' }));
}

async function load() {
  const request = ++view.request;
  view.loading = true;
  renderSeason();
  try {
    const data = await api(`/api/season?${new URLSearchParams(Object.entries({ team: view.team, quarter: view.quarter }).filter(([, value]) => value))}`);
    if (request !== view.request) return;
    view.data = data;
    view.error = '';
  } catch (error) { if (request !== view.request) return; if (error.status !== 401) view.error = error.message; view.data = null; }
  view.loading = false;
  if (state.view === 'season') renderSeason();
}

async function enterSeason({ query = {} } = {}) {
  disconnect(); state.session = null; state.view = 'season';
  view.team = query.team ?? '';
  view.quarter = /^[0-9]{4}-Q[1-4]$/.test(query.quarter ?? '') ? query.quarter : '';
  await load();
}

/** A Team's season page (`#season?team=&quarter=`): the quarter's Team totals from its cards, and never a number per person. */
export default {
  id: 'season',
  match: hash => hash === 'season' ? {} : null,
  enter: enterSeason,
  render: renderSeason,
};
