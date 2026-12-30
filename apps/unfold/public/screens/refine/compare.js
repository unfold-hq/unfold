import { escape } from '../../core/dom.js';
import { duration, count as number, namedDate, plural } from '../../core/format.js';
import { onlyIn } from '../../core/refine-compare.js';
import { amount, hoursText } from '../../core/refine-money.js';
import { button, badge, columns, disclosure, emptyState, page, section, stack, table } from '../../core/ui.js';
import { titleList } from './story.js';

/** What stands where there is no amount yet, or '' when there is one. */
function noAmount(run, view) {
  if (!run.epics.length) return 'No stories yet';
  if (!view) return '…';
  if (view.error) return escape(view.error);
  if (!view.ready) return view.missing === 'rules' ? 'Set how you estimate first' : 'Approve stories first';
  return view.estimate?.safe || view.offer.amountCents ? '' : 'Nothing is settled yet';
}

const storiesOf = run => run.epics.reduce((sum, epic) => sum + epic.stories.length, 0);

function amountOf(run, view) {
  const note = [view?.estimate ? `${hoursText(view.estimate.hours.expected)} expected` : '', run.approved < storiesOf(run) ? `for ${plural(run.approved, 'approved story', 'approved stories')}` : ''].filter(Boolean).join(' ');
  return noAmount(run, view) || `<strong>${amount(view.estimate?.safe?.amountCents ?? view.offer.amountCents.high)}</strong>${note ? `<br><span class="meta">${note}</span>` : ''}`;
}

const doneOf = (run, view) => noAmount(run, view) ? '–' : view.offer.endsOn ? namedDate(`${view.offer.endsOn}T12:00`) : view.offer.weeks ? plural(view.offer.weeks, 'week') : '–';

function stateOf(run) {
  if (run.working) return badge({ tone: 'live', label: 'Working now' });
  if (run.failed) return badge({ tone: 'attention', label: 'Stopped' });
  return run.epics.length ? 'Stories written' : run.readAt ? 'Read, no stories yet' : 'Not read yet';
}

/** The outcomes of several models on the same material, side by side. */
export function comparePage({ refinement, runs = [], amounts = {}, open }) {
  if (runs.length < 2) return emptyState({ icon: 'spark', title: 'Only one model read this', body: '<p>Have another model read the same files, and what each made of them stands here side by side.</p>', actions: button({ label: 'Go to the material', href: `#refine/${refinement.id}/material` }) });
  const line = (what, value) => ({ what, ...Object.fromEntries(runs.map(run => [run.id, value(run)])) }), after = (run, value) => run.readAt ? value : '–';
  const heavy = run => { const { length } = run.questions.filter(question => question.heavy); return length ? `, <span class="meta">${length} ${length === 1 ? 'moves' : 'move'} the amount of work</span>` : ''; };
  const lines = [
    line('State', stateOf),
    line('Amount to agree to', run => amountOf(run, amounts[run.id])),
    line('Done by', run => doneOf(run, amounts[run.id])),
    line('Screens found', run => after(run, number(run.screens.length))),
    line('Work no screen shows', run => after(run, number(run.hidden.length))),
    line('Set aside', run => after(run, number(run.setAside.length))),
    line('Questions', run => after(run, `${number(run.questions.length)}${heavy(run)}`)),
    line('Epics and stories', run => after(run, `${number(run.epics.length)} and ${number(storiesOf(run))}`)),
    line('Checks per story', run => storiesOf(run) ? (run.checks / storiesOf(run)).toFixed(1) : '–'),
    line('Points in no story', run => run.epics.length ? number(run.missing.length) : '–'),
    line('Files not fully read', run => after(run, number(run.unread))),
    line('Time the model worked', run => run.use.seconds ? duration(run.use.seconds) : '–'),
    line('Tokens', run => number(run.use.inputTokens + run.use.outputTokens)),
    line('', run => run.id === refinement.id ? '<span class="meta">You are looking at this one</span>' : button({ label: 'Open', size: 'sm', href: `#refine/${run.id}/${run.epics.length ? 'stories' : run.readAt ? 'questions' : 'material'}` })),
  ];
  const beside = (shown, body) => columns(shown.map(run => section({ title: run.reader, level: 3, body: body(run) })));
  const found = run => { const own = onlyIn(run, runs); return own.length ? stack(own.map(({ label, entries }) => section({ title: label, level: 4, body: titleList(entries, refinement) }))) : '<p class="meta">Nothing the others did not find.</p>'; };
  const divided = run => run.epics.map((epic, index) => { const id = `compare-${run.id}-${index}`; return disclosure({ id, open: open.has(id), plain: true, summary: `${epic.title} (${epic.stories.length})`, body: titleList(epic.stories, refinement) }); }).join('');
  const read = runs.filter(run => run.readAt), written = runs.filter(run => run.epics.length);
  return page([
    table({ caption: 'The outcomes side by side', columns: [{ key: 'what', label: 'Compared' }, ...runs.map(run => ({ key: run.id, label: run.reader }))], rows: lines, rowHeader: true }),
    read.length > 1 ? section({ id: 'refine-differences', title: 'What only one of them found', description: 'Compared by the words they use, so the same thing under another name shows up here too.', body: beside(read, found) }) : '',
    written.length ? section({ id: 'refine-divisions', title: 'How each divides the work', body: beside(written, divided) }) : '',
  ]);
}
