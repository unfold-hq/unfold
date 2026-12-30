import { escape } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { badge, button, cluster, disclosure, dl, field, form, openRow, stack } from '../../core/ui.js';
import { listed } from '../../core/format.js';
import { clarityNames, goesBy, inHand, kindNames, namesIn, ready, settledQuestion, sizeNames, worthNames } from '../../core/refine.js';
import { titled } from '../../core/refine-scope.js';
import { ownIdea } from '../../core/refine-text.js';
import { ticketState, ticketUrl } from '../../core/refine-tickets.js';
import { storyChanges } from './changes.js';
import { sources, wordsOf } from './evidence.js';

const waitsForClient = (story, { questions }) => questions.some(question => story.assumes.includes(question.id) && question.weight === 'high' && ['open', 'for_client'].includes(question.state));

/** What a person still has to do about a Story, in at most two words of each kind. */
function warnings(story, refinement) {
  const said = [!story.heldBy && story.outdated && 'An answer changed', waitsForClient(story, refinement) && 'Waits for an answer', story.clarity === 'unclear' && 'Not known yet', ownIdea(story) && 'No source', ticketState(refinement, story) === 'behind' && 'Changed since its ticket'];
  return said.filter(Boolean).map(label => badge({ tone: 'attention', label })).join('');
}

const beingWritten = (story, { work }) => !story.written && !story.heldBy && work?.kind === 'write';
function factsOf(story, refinement) {
  const state = inHand(story, refinement) ? 'Changing now' : beingWritten(story, refinement) ? 'Being written' : story.state === 'approved' ? 'Approved' : story.state === 'left_out' ? story.heldBy ? 'Not in the first version' : 'Left out' : story.written || story.heldBy ? '' : 'Not written yet';
  return [state, story.workItemId ? 'Started' : '', ticketState(refinement, story) === 'same' ? 'Has a ticket' : '', worthNames[story.worth]];
}
const markOf = (story, refinement) => inHand(story, refinement) || beingWritten(story, refinement) ? { lead: '<span class="live-dot"></span>', tone: 'live' } : story.state === 'approved' ? { lead: icon('check-circle'), tone: 'success' } : { lead: icon(story.state === 'left_out' ? 'circle-slash' : 'circle') };

const bullets = entries => entries.length ? `<ul>${entries.map(entry => `<li>${escape(entry)}</li>`).join('')}</ul>` : '';

function goesByPart(story, { refinement, open }) {
  return refinement.questions.filter(question => story.assumes.includes(question.id)).map(question => {
    const id = `goes-${story.id}-${question.id}`;
    return disclosure({ id, open: open.has(id), plain: true, summary: goesBy(question), body: `<p>${escape(question.ask)}</p>${settledQuestion(question) ? '' : `<p class="meta">Still open, so this goes by our proposal. <a href="#refine/${escape(refinement.id)}/questions">Go to the questions</a></p>`}` });
  }).join('');
}

/** Everything a Story says, as one list of names and values. */
function storyFacts(story, model, names) {
  const { refinement } = model;
  const before = refinement.stories.filter(other => story.dependsOn.includes(other.id) && other.state !== 'left_out').map(({ title }) => title);
  const from = story.covers.map(id => names.get(id)).filter(Boolean), basis = story.value.basis === 'client' ? 'The client said so' : 'Our assumption';
  const parts = [
    ['As', escape(story.role)], ['I want', escape(story.want)], ['So that', escape(story.soThat)],
    ['What the client gains', story.value.outcome ? `${escape(story.value.outcome)} <span class="meta">${basis}</span>` : ''],
    ['Done when', bullets(story.acceptance)], ['Not included', bullets(story.outOfScope)], ['Goes by', goesByPart(story, model)],
    ['Kind of work', escape(`${kindNames[story.kind]}, ${sizeNames[story.size].toLowerCase()} beside the others. ${clarityNames[story.clarity]}.`)],
    ['Touches', escape(listed(story.systems))], ['From', escape(listed(from))], ['After', escape(listed(before))],
  ];
  return dl(parts.filter(([, value]) => value), { rows: true });
}

function decisions(story, { refinement, mayEdit, mayStart }) {
  if (!mayEdit) return '';
  const { id } = story, decide = state => ({ id, state }), idle = !refinement.work, url = ticketUrl(refinement, story);
  const verdict = story.state === 'approved' ? button({ label: 'Take approval off', size: 'sm', action: 'refine-decide', data: decide('proposed') }) : story.state === 'left_out' ? button({ label: 'Bring back', size: 'sm', action: 'refine-decide', data: decide('proposed') }) : button({ label: 'Approve', size: 'sm', icon: 'check', action: 'refine-decide', data: decide('approved'), disabled: !ready(story) || inHand(story, refinement) });
  return cluster([
    verdict,
    story.state === 'approved' && mayStart && !story.workItemId ? button({ label: 'Start work', size: 'sm', icon: 'play', action: 'refine-start', data: { id } }) : '',
    story.workItemId ? button({ label: 'Open the work', size: 'sm', href: `#work/${story.workItemId}` }) : '',
    url ? button({ label: 'Open the ticket', size: 'sm', href: url, external: true }) : '',
    button({ label: 'Edit', size: 'sm', action: 'refine-edit', data: { id } }),
    idle && (story.outdated || !story.written) ? button({ label: story.outdated ? 'Bring up to date' : 'Write it out', size: 'sm', icon: 'spark', action: 'refine-update', data: { id } }) : '',
    story.state === 'left_out' ? '' : button({ label: 'Leave out', size: 'sm', variant: 'ghost', action: 'refine-decide', data: decide('left_out') }),
  ]);
}

const remarkForm = ({ id }) => form({ name: 'refine-remark', compact: true, fields: [`<input type="hidden" name="id" value="${escape(id)}">`, field({ id: `remark-${id}`, name: 'remark', label: 'What should be different?', labelHidden: true, type: 'textarea', rows: 1, maxlength: 2000, placeholder: 'Say what should be different, or ask to split it' })], actions: button({ label: 'Change it', type: 'submit', icon: 'spark' }) });

function storyBody(story, model) {
  const { refinement, mayEdit, open } = model, names = namesIn(refinement), idle = mayEdit && !refinement.work;
  const people = [story.changedBy && `Last changed by ${story.changedBy}`, story.approvedBy && `${story.changedBy ? 'approved' : 'Approved'} by ${story.approvedBy}`].filter(Boolean).join(', ');
  return stack([
    ownIdea(story) ? '<p class="meta">Nothing in the material says this. The model added it.</p>' : '',
    storyFacts(story, model, names),
    storyChanges(story, names, { refinement, open, mayUndo: idle }),
    sources(`source-${story.id}`, story.evidence, open),
    decisions(story, model),
    idle && story.written ? remarkForm(story) : '',
    people ? `<p class="meta">${escape(people)}</p>` : '',
  ]);
}

/** One Story as a line that opens in place. What it says is drawn when a person opens it, because a prototype can hold a hundred of them. */
export const storyRow = (story, model) => openRow({ id: story.id, title: story.title, ...markOf(story, model.refinement), badge: warnings(story, model.refinement), meta: factsOf(story, model.refinement), data: { story: story.state }, open: model.open.has(story.id), body: model.open.has(story.id) ? storyBody(story, model) : '' });

/** What a person sees who may only read. */
export const toRead = model => ({ ...model, mayEdit: false, mayStart: false });
/** What one Story says, for when a person opens it. */
export function openedStory(id, shown) {
  const model = { ...shown, refinement: titled(shown.refinement) }, of = stories => stories?.find(entry => entry.id === id);
  const own = of(model.refinement.stories), story = own ?? of(model.refinement.wishes?.flatMap(wish => wish.stories));
  return story ? storyBody(story, own ? model : toRead(model)) : '';
}

/** Titles of Stories, in the language of the material. */
export const titleList = (titles, refinement) => { const words = wordsOf(refinement); return `<ul>${titles.map(title => `<li>${words(title)}</li>`).join('')}</ul>`; };
