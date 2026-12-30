import { state, onForget } from '../core/state.js';
import { renderHtml } from '../core/dom.js';
import { openPage } from '../core/navigation.js';
import { onCountsChange } from '../core/counts.js';
import { guidesMarkup, guidesPageMarkup } from '../help.js';
import { shell } from '../shell.js';
import { currentFacts, readForAnswers, readOwnFirstStep, readOwnTasks } from './help.js';
import { guideContext } from './walk.js';

const view = { typed: '', open: '' };
onForget(() => Object.assign(view, { typed: '', open: '' }));

const shown = () => state.view === 'guides';
const body = () => guidesMarkup({ ...view, context: guideContext(), facts: currentFacts() });

function render() {
  renderHtml(shell(guidesPageMarkup(view.typed, body()), { title: 'Help', subtitle: 'Pick what you want to do. The answer comes with your own work.' }));
}

function drawBody() {
  const element = document.getElementById('guides-body');
  if (!shown() || !element) return;
  const focused = element.contains(document.activeElement) ? document.activeElement.id : '';
  const opened = element.querySelector('details[open]')?.dataset.guide ?? '';
  view.open = opened;
  element.innerHTML = body();
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

async function openPageAt(id) {
  Object.assign(view, { typed: '', open: id });
  await openPage('guides');
  if (id) document.getElementById(`how-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  await Promise.all([readForAnswers(), readOwnTasks(), readOwnFirstStep()]);
  drawBody();
}

function search(input) {
  view.typed = input.value;
  drawBody();
}

onCountsChange(drawBody);

/** Every question Help answers, by group (`#guides`), with one unfolded (`#guides/<id>`). */
export default {
  id: 'guides',
  match: hash => { const found = /^guides(?:\/([a-z][a-z-]*))?$/.exec(hash); return found ? (found[1] ? { id: found[1] } : {}) : null; },
  enter: ({ id = '' }) => openPageAt(id),
  render,
  inputs: { '#guides-search': search },
};
