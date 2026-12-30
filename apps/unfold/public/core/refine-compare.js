import { escape } from './dom.js';
import { duration, count as number, namedDate, plural } from './format.js';
import { amount, hoursText } from './refine-money.js';
import { badge, button, disclosure, section, table } from './ui.js';
import { alike } from './refine-scope.js';

const minutes = seconds => Math.max(1, Math.round(seconds / 60));
const amountRead = { read: 'Material of this size', write: 'Stories for a prototype of this size' };
/** How long a reader took before to read or write about as much, as a sentence. Empty when that never happened here. */
export function tookText(kind, reader) {
  const took = reader?.took?.[kind];
  if (!took) return '';
  const [least, most] = [minutes(took.least), minutes(took.most)];
  return `${amountRead[kind]} took ${least === most ? plural(least, 'minute') : `${number(least)} to ${number(most)} minutes`} ${took.times === 1 ? 'the last time' : `the last ${took.times} times`}.`;
}
/** The model that reads this material: the one that did, the one a person chose on the page, or the only one there is. */
export const readerFor = ({ refinement, readers = [], reader = '' }) => readers.find(({ name }) => name === (reader || refinement.reader)) ?? (readers.length === 1 ? readers[0] : undefined);

const readerLine = ({ name, goesTo }, took = '') => `<strong>${escape(name)}</strong>${[goesTo, took].filter(Boolean).map(text => `<span class="meta">${escape(text)}</span>`).join('')}`;

/** Whether a person still has to say which model reads the material. With several models Unfold picks none, because the choice decides where the material goes. */
export const readerMissing = ({ refinement, readers = [], reader = '' }) => readers.length > 1 && !refinement.readAt && !readers.some(({ name }) => name === (reader || refinement.reader));

/** The models to read with. Before the first reading a person chooses one; after it is done the choice stands, and another model reads the same material in a refinement of its own. */
export function readerChoice({ refinement, readers = [], runs = [], reader = '', mayEdit }) {
  const chosen = readerFor({ refinement, readers, reader });
  const read = Boolean(refinement.readAt);
  if (!readers.length || refinement.work) return '';
  if (!read) {
    if (!mayEdit) return '';
    if (readers.length === 1) return chosen.goesTo ? `<p class="refine-reader">${readerLine(chosen)}</p>` : '';
    return `<fieldset class="refine-readers"><legend class="field-label">Which model reads it</legend>${readers.map((entry, index) => `<label class="refine-reader"><input type="radio" name="refine-reader" id="refine-reader-${index}" value="${escape(entry.name)}"${entry === chosen ? ' checked' : ''}><span>${readerLine(entry, tookText('read', entry))}</span></label>`).join('')}</fieldset>`;
  }
  const others = mayEdit ? readers.filter(({ name }) => name !== refinement.reader && !runs.some(run => run.reader === name)) : [];
  return others.length && refinement.reader && refinement.materials.length ? `<div class="refine-readers"><p class="field-label">Compare with another model</p>${others.map(entry => `<div class="refine-reader">${readerLine(entry, tookText('read', entry))}${button({ label: `Read it with ${entry.name} too`, size: 'sm', action: 'refine-other', data: { reader: entry.name } })}</div>`).join('')}<p class="meta">It reads the same files again, next to what is here. Nothing here changes.</p></div>` : '';
}

const approvedOnly = run => run.approved < run.epics.flatMap(({ stories }) => stories).length ? `for ${plural(run.approved, 'approved story', 'approved stories')}` : '';

/** What stands where there is no amount yet, or '' when there is one. */
function noAmount(run, view) {
  if (!run.epics.length) return 'No stories yet';
  if (!view) return '…';
  if (view.error) return escape(view.error);
  if (!view.ready) return view.missing === 'rules' ? 'Set how you estimate first' : 'Approve stories first';
  return view.estimate?.safe || view.offer.amountCents ? '' : 'Nothing is settled yet';
}

function amountOf(run, view) {
  const note = [view?.estimate ? `${hoursText(view.estimate.hours.expected)} expected` : '', approvedOnly(run)].filter(Boolean).join(' ');
  return noAmount(run, view) || `<strong>${amount(view.estimate?.safe?.amountCents ?? view.offer.amountCents.high)}</strong>${note ? `<br><span class="meta">${note}</span>` : ''}`;
}

const doneOf = (run, view) => noAmount(run, view) ? '–' : view.offer.endsOn ? namedDate(`${view.offer.endsOn}T12:00`) : view.offer.weeks ? plural(view.offer.weeks, 'week') : '–';

const kinds = [['screens', 'Screens'], ['hidden', 'Not on any screen'], ['setAside', 'Set aside'], ['questions', 'Questions']];
const saidBy = (run, kind) => kind === 'questions' ? run.questions.map(({ ask }) => ask) : run[kind];

/** What only this run names, by kind. Two entries count as the same when they share half of their words. */
export const onlyIn = (run, runs) => kinds.map(([kind, label]) => ({ label, entries: saidBy(run, kind).filter(entry => !runs.some(other => other.id !== run.id && other.readAt && saidBy(other, kind).some(said => alike(said, entry) >= 0.5))) })).filter(({ entries }) => entries.length);

const list = entries => `<ul class="refine-gaps">${entries.map(entry => `<li>${escape(entry)}</li>`).join('')}</ul>`;

const moving = (/** @type {number} */ heavy) => `${heavy} ${heavy === 1 ? 'moves' : 'move'} the amount of work`;

/** The outcomes of several models on the same material, side by side. */
export function comparePage({ refinement, runs = [], amounts = {}, open }) {
  const columns = [{ key: 'what', label: 'Compared' }, ...runs.map(run => ({ key: run.id, label: run.reader }))];
  const row = (what, value) => ({ what, ...Object.fromEntries(runs.map(run => [run.id, value(run)])) });
  const stories = run => run.epics.reduce((sum, epic) => sum + epic.stories.length, 0);
  const after = (run, value) => run.readAt ? value : '–';
  const rows = [
    row('State', run => run.working ? badge({ tone: 'live', label: 'Working now' }) : run.failed ? badge({ tone: 'attention', label: 'Stopped' }) : run.epics.length ? badge({ tone: 'success', label: 'Stories written' }) : run.readAt ? badge({ label: 'Read, no stories yet' }) : badge({ label: 'Not read yet' })),
    row('Amount to agree to', run => amountOf(run, amounts[run.id])),
    row('Done by', run => doneOf(run, amounts[run.id])),
    row('Screens found', run => after(run, number(run.screens.length))),
    row('Work no screen shows', run => after(run, number(run.hidden.length))),
    row('Set aside', run => after(run, number(run.setAside.length))),
    row('Questions', run => after(run, `${number(run.questions.length)} <span class="meta">${moving(run.questions.filter(({ heavy }) => heavy).length)}</span>`)),
    row('Epics and stories', run => after(run, `${number(run.epics.length)} and ${number(stories(run))}`)),
    row('Checks per story', run => stories(run) ? (run.checks / stories(run)).toFixed(1) : '–'),
    row('Points in no story', run => run.epics.length ? number(run.missing.length) : '–'),
    row('Files not fully read', run => after(run, number(run.unread))),
    row('Time the model worked', run => run.use.seconds ? duration(run.use.seconds) : '–'),
    row('Tokens', run => number(run.use.inputTokens + run.use.outputTokens)),
    row('', run => run.id === refinement.id ? '<span class="meta">You are looking at this one</span>' : button({ label: 'Open', size: 'sm', href: `#refine/${run.id}/${run.epics.length ? 'stories' : run.readAt ? 'questions' : 'material'}` })),
  ];
  const lang = escape(refinement.language);
  const read = runs.filter(run => run.readAt);
  const differences = read.length > 1 ? section({ id: 'refine-differences', title: 'What only one of them found', description: 'Compared by the words they use, so the same thing under another name shows up here too.', body: `<div class="refine-runs">${read.map(run => { const own = onlyIn(run, runs); return `<div><h3>${escape(run.reader)}</h3>${own.length ? own.map(({ label, entries }) => `<h4>${label}</h4><div lang="${lang}">${list(entries)}</div>`).join('') : '<p class="meta">Nothing the others did not find.</p>'}</div>`; }).join('')}</div>` }) : '';
  const written = runs.filter(run => run.epics.length);
  const division = written.length ? section({ id: 'refine-divisions', title: 'How each divides the work', body: `<div class="refine-runs">${written.map(run => `<div><h3>${escape(run.reader)}</h3><div lang="${lang}">${run.epics.map((epic, index) => { const id = `compare-${run.id}-${index}`; return disclosure({ id, open: open.has(id), plain: true, summary: `${epic.title} · ${epic.stories.length}`, body: list(epic.stories) }); }).join('')}</div></div>`).join('')}</div>` }) : '';
  return `${table({ caption: 'The outcomes side by side', columns, rows, rowHeader: true })}${differences}${division}`;
}
