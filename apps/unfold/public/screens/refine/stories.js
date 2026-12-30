import { escape } from '../../core/dom.js';
import { button, cluster, emptyState, page, rows, section, segmented, stack, standing } from '../../core/ui.js';
import { listed, plural } from '../../core/format.js';
import { inHand, inScope, ready, readyStories, worksBeside } from '../../core/refine.js';
import { titled } from '../../core/refine-scope.js';
import { wordsOf } from './evidence.js';
import { storyNotes } from './notes.js';
import { storyRow, toRead } from './story.js';
import { wishSection } from './wishes.js';

const filters = { all: () => true, todo: story => story.state === 'proposed', approved: story => story.state === 'approved', left_out: story => story.state === 'left_out' };
const filterNames = { all: 'All', todo: 'To decide', approved: 'Approved', left_out: 'Left out' };
const manyEpics = 3;
const epicOpen = ({ open, refinement }, id) => open.has(id) || (refinement.epics.length <= manyEpics && !open.has(`${id}-shut`));
/** Whether every Epic on the Stories page is unfolded. */
export const epicsOpen = model => model.refinement.epics.every(epic => epicOpen(model, `epic-${epic.id}`));

function noStories({ refinement, mayEdit }) {
  if (refinement.work) return '';
  const next = !refinement.essence ? button({ label: 'Go to the material', href: `#refine/${refinement.id}/material` }) : mayEdit ? button({ label: 'Make the stories', icon: 'spark', variant: 'primary', action: 'refine-write' }) : '';
  return emptyState({ icon: 'layers', title: 'No stories yet', body: `<p>${refinement.essence ? 'Settle what you can in the questions, then have the stories made.' : 'Have the material read first.'}</p>`, actions: next });
}

/** What is made and for whom, so that the stories are read with that in mind, and how much there is of it. */
function madeFor(refinement, checks) {
  const { essence, epics } = refinement, words = wordsOf(refinement), people = essence?.people.map(person => person.name) ?? [];
  return `${essence?.purpose ? `<p>${words(essence.purpose)}</p>` : ''}<p>${people.length ? `For ${words(listed(people))}. ` : ''}${plural(epics.length, 'epic')} with ${plural(checks, 'check')} in all.</p>`;
}

/** How much of the work is approved, and what is left to do about it. */
function approvedStanding({ refinement, mayEdit }) {
  if (refinement.work && !worksBeside(refinement.work)) return '';
  const scope = inScope(refinement), approved = scope.filter(story => story.state === 'approved').length, may = readyStories(refinement).length, all = approved > 0 && approved === scope.length;
  const checks = scope.reduce((sum, story) => sum + story.acceptance.length, 0);
  const next = all ? button({ label: 'See what it costs', icon: 'coins', variant: 'primary', href: `#refine/${refinement.id}/estimate` }) : mayEdit && may ? button({ label: `Approve ${plural(may, 'story', 'stories')}`, icon: 'check', variant: 'primary', action: 'refine-approve-all' }) : '';
  const head = all ? `All ${plural(scope.length, 'story is', 'stories are')} approved` : approved ? `${approved} of ${plural(scope.length, 'story is', 'stories are')} approved` : `${plural(scope.length, 'story waits', 'stories wait')} for you to approve`;
  return standing({ id: 'refine-approved', head, icon: all ? 'check-circle' : 'list', tone: all ? 'success' : undefined, subHtml: madeFor(refinement, checks), actions: next });
}

function epicNote(stories, { questions, work }) {
  const active = stories.filter(story => story.state !== 'left_out'), count = test => active.filter(test).length;
  const heavy = new Set(questions.filter(question => question.weight === 'high' && ['open', 'for_client'].includes(question.state)).map(({ id }) => id));
  const approved = count(story => story.state === 'approved'), waiting = count(story => story.assumes.some(id => heavy.has(id))), unwritten = count(story => !story.written);
  if (unwritten) return work?.kind === 'write' ? 'Being written' : `${unwritten} not written yet`;
  if (active.length && approved === active.length) return 'Approved';
  return [waiting ? `${waiting} ${waiting === 1 ? 'waits' : 'wait'} for an answer` : '', approved ? `${approved} approved` : ''].filter(Boolean).join(', ');
}

function epicSection(epic, model) {
  const { refinement, mayEdit, filter } = model, mine = refinement.stories.filter(story => story.epicId === epic.id && filters[filter](story));
  if (!mine.length && filter !== 'all') return '';
  const id = `epic-${epic.id}`, may = mine.filter(story => ready(story) && !inHand(story, refinement)).length;
  const small = { size: 'sm', variant: 'ghost' };
  const actions = mayEdit ? [may > 1 ? button({ label: 'Approve these', ...small, action: 'refine-approve-epic', data: { id: epic.id } }) : '', button({ label: 'Edit the epic', ...small, action: 'refine-epic', data: { id: epic.id } }), button({ label: 'Add a story', ...small, icon: 'plus', action: 'refine-add', data: { epic: epic.id } })] : '';
  return section({ id, title: epic.title, count: mine.filter(story => story.state !== 'left_out').length || null, note: epicNote(mine, refinement), description: epic.outcome, fold: true, action: '', open: epicOpen(model, id), actions, body: rows(mine.map(story => storyRow(story, model)), { empty: 'No stories here yet.' }) });
}

function listTools(model) {
  const { refinement, filter } = model, beside = worksBeside(refinement.work);
  const items = Object.entries(filterNames).map(([id, label]) => ({ id, label, count: refinement.stories.filter(filters[id]).length, selected: id === filter }));
  const fold = refinement.epics.length > 1 ? button({ label: epicsOpen(model) ? 'Fold all' : 'Unfold all', size: 'sm', variant: 'ghost', action: 'refine-epics' }) : '';
  const download = refinement.work && !beside ? '' : button({ label: 'Download', size: 'sm', icon: 'download', variant: 'ghost', action: 'refine-export' });
  return cluster([segmented({ label: 'Show', action: 'refine-filter', items }), cluster([fold, download])], { align: 'between' });
}

/** The third step: the Epics with their Stories, each approved, changed or left out by a person. */
export function storiesPage(shown) {
  const model = { ...shown, refinement: titled(shown.refinement) }, { refinement, mayEdit } = model, scope = inScope(refinement);
  if (!refinement.epics.length) return noStories(model);
  const ends = mayEdit && !refinement.work ? cluster([button({ label: 'Add an epic', size: 'sm', icon: 'plus', action: 'refine-epic' }), scope.some(story => story.state === 'approved') ? '' : button({ label: 'Divide the work again', size: 'sm', variant: 'ghost', action: 'refine-again' })]) : '';
  return page([
    approvedStanding(model),
    ...storyNotes(model),
    section({ id: 'refine-epics', title: 'Epics', body: stack([listTools(model), `<div lang="${escape(refinement.language)}">${stack(refinement.epics.map(epic => epicSection(epic, model)), { gap: 'xl' })}</div>`, ends]) }),
    scope.length && scope.every(story => story.written) ? wishSection(model, story => storyRow(story, toRead(model))) : '',
  ]);
}
