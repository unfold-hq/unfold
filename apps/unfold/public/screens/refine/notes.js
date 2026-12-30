import { escape } from '../../core/dom.js';
import { button, cluster, openRow, row, rows, section, stack, statusLine } from '../../core/ui.js';
import { plural } from '../../core/format.js';
import { goesBy, inScope, namesIn, settledQuestion, untried, worksBeside } from '../../core/refine.js';
import { askedByAnswer, asideOf, calledShort, gaps, shortName, shownByPrototype, standingClashes, unplaced, withoutWork } from '../../core/refine-scope.js';
import { changedLines } from '../../core/refine-changes.js';
import { changeList, correctionList, takeBack } from './changes.js';
import { wordsOf } from './evidence.js';
import { nowLine } from './steps.js';
import { titleList, toRead } from './story.js';

const toLookAt = { icon: 'alert', tone: 'attention' };
const small = { size: 'sm', variant: 'ghost' };
const addStory = (data, more = small) => button({ label: 'Add a story', ...more, action: 'refine-add', data });
const bringBack = (id, more = small) => button({ label: 'Bring back', ...more, action: 'refine-decide', data: { id, state: 'proposed' } });
const goesWithout = id => !id.startsWith('c-');

/** One thing about the Stories as a whole: a line that says it, and what it is about once a person opens it. */
const fold = (model, id, title, body, more = {}) => openRow({ id, title, body, open: model.open.has(id), ...more });

function gapNote(model) {
  const { refinement, mayEdit } = model, missing = gaps(refinement), words = wordsOf(refinement);
  if (!missing.length) return '';
  const point = ({ id, what }) => row({ title: what, titleHtml: words(what), controls: mayEdit ? [addStory({ covers: id }), goesWithout(id) ? button({ label: 'Leave it out', ...small, action: 'refine-keep', data: { id, keep: '' } }) : ''] : '' });
  return fold(model, 'refine-missing', `${plural(missing.length, 'point')} of the prototype ${missing.length === 1 ? 'is' : 'are'} in no story`, rows(missing.map(point)), toLookAt);
}

/** Answers with their questions, each with what the checker found and what a person can do about it. */
const answerRows = (questions, refinement, controls) => { const words = wordsOf(refinement); return rows(questions.map(question => row({ title: question.ask, titleHtml: words(question.ask), textHtml: words(goesBy(question)), meta: question.finding ? words(question.finding) : '', controls: controls(question) }))); };

/** The answers no Story goes by. The client reads them as agreed, so the work has to hold what they ask for. Without a finding nobody looked yet whether they ask for work. */
function answerNote(model) {
  const { refinement, mayEdit } = model, answers = unplaced(refinement).filter(({ state }) => ['answered', 'assumed'].includes(state));
  if (!answers.length) return '';
  const one = answers.length === 1, checked = answers.every(({ finding }) => finding);
  const title = checked ? `${plural(answers.length, 'answer asks', 'answers ask')} for work that is in no story` : `${plural(answers.length, 'answer is', 'answers are')} named in no story`;
  const advice = checked ? `Add a story for ${one ? 'it' : 'each'}, or change the answer.` : `Add a story if something still has to be made for ${one ? 'it' : 'one of them'}.`;
  const controls = question => mayEdit ? [addStory({ answer: question.id }, { size: 'sm' }), button({ label: 'Nothing to add', ...small, action: 'refine-checked', data: { id: question.id } })] : '';
  return fold(model, 'refine-loose', title, `<p>The client reads ${one ? 'it' : 'them'} as agreed. ${advice}</p>${answerRows(answers, refinement, controls)}`, toLookAt);
}

/** What one answer leaves out of the first version, with the way to take it in after all. */
function heldNote(question, model) {
  const { refinement, mayEdit } = model, held = refinement.stories.filter(story => story.heldBy === question.id), one = held.length === 1, words = wordsOf(refinement);
  if (!held.length) return null;
  const changed = held.some(story => story.outdated);
  const doubt = changed ? `<p>This answer changed after the work was divided. Decide whether ${one ? 'it belongs' : 'they belong'} in the first version now.</p>` : settledQuestion(question) ? '' : `<p>This is our proposal, nobody confirmed it yet. <a href="#refine/${escape(refinement.id)}/questions">Go to the questions</a></p>`;
  const list = rows(held.map(story => row({ title: story.title, titleHtml: words(story.title), controls: mayEdit && !one ? bringBack(story.id) : '' })));
  const back = mayEdit ? `<div>${button({ label: one ? 'Bring it back' : 'Bring them all back', size: 'sm', action: 'refine-bring', data: { id: question.id } })}</div>` : '';
  const note = fold(model, `held-${question.id}`, `${plural(held.length, 'story is', 'stories are')} not in the first version, and not in the amount`, stack([`<p>${words(question.ask)} <strong>${words(goesBy(question))}</strong></p>`, doubt, list, back]), changed ? toLookAt : { icon: 'circle-slash' });
  return { note, changed };
}

/** Stories the model left out because they are about something that was set aside. */
function againNote(model) {
  const { refinement, mayEdit } = model, { stories, epics, essence } = refinement, words = wordsOf(refinement);
  const again = stories.filter(story => story.state === 'left_out' && !story.heldBy && asideOf(essence, story, epics.find(epic => epic.id === story.epicId)));
  return again.length ? fold(model, 'refine-again-out', `${plural(again.length, 'story is', 'stories are')} left out, because ${again.length === 1 ? 'it is' : 'they are'} about something that was set aside`, rows(again.map(story => row({ title: story.title, titleHtml: words(story.title), controls: mayEdit ? bringBack(story.id) : '' }))), { icon: 'circle-slash' }) : '';
}

/** Stories that rest on an answer that changed; while the model brings them up to date the line stays and says how far it is. */
function oldNote({ refinement, mayEdit }, work) {
  const old = inScope(refinement).filter(story => story.outdated).length, them = old === 1 ? 'it' : 'them';
  if (!old) return '';
  return row({ title: `${plural(old, 'story rests', 'stories rest')} on an answer that changed`, ...toLookAt, extra: work?.step === 'refresh' ? nowLine(work, `The model is bringing ${them} up to date, ${work.done} of ${work.of} done`) : '', controls: mayEdit && !refinement.work ? button({ label: `Bring ${them} up to date`, icon: 'spark', size: 'sm', action: 'refine-refresh' }) : '' });
}

const clashTitles = { same_work: 'The same work twice', contradiction: 'They contradict each other' };
/** The pairs of Stories that do not go together, with a way to change one of them, or every one at once, or to leave it. While the model changes them they stay where they are. */
function clashNote(model) {
  const { refinement, mayEdit, reads } = model, { work, stories } = refinement;
  if (work && !worksBeside(work)) return '';
  if (refinement.clashes === null) return row({ title: 'Nobody checked whether the stories contradict each other', text: 'The check did not work, so look at this yourself while you read them.', ...toLookAt });
  const clashes = standingClashes(refinement), all = work?.step === 'pairs', fresh = untried(refinement).length, words = wordsOf(refinement);
  if (!clashes.length) return '';
  const titleOf = id => stories.find(story => story.id === id).title;
  const decide = ({ id, change }) => work?.storyId === change ? nowLine(work, 'The model is changing this story') : cluster([reads ? button({ label: 'Change it like this', size: 'sm', icon: 'spark', action: 'refine-clash-change', data: { id }, disabled: Boolean(work) }) : '', button({ label: 'Leave both as they are', ...small, action: 'refine-clash-leave', data: { id }, disabled: all })]);
  const side = ({ id, words: said }) => `<li><a href="#refine/${escape(refinement.id)}/stories/${escape(id)}">${words(titleOf(id))}</a>${said === titleOf(id) ? '' : `<br>${words(said)}`}</li>`;
  const pair = clash => row({ id: `clash-${clash.id}`, title: clashTitles[clash.kind], extra: `<div data-private><ul>${clash.stories.map(side).join('')}</ul><p>${words(calledShort(clash.because, stories))}</p><p><strong>Proposal for ${words(`“${shortName(titleOf(clash.change), stories)}”`)}</strong> ${words(calledShort(clash.proposal, stories))}</p></div>${clash.tried ? '<p><strong>The model tried this,</strong> and the two still do not go together. Open the story to say it in your own words, or change it yourself.</p>' : ''}${mayEdit ? decide(clash) : ''}` });
  const together = !mayEdit || !reads ? '' : all ? nowLine(work, `The model is changing these stories, ${work.done} of ${work.of} done`) : fresh > 1 ? `<div>${button({ label: fresh === clashes.length ? `Change all ${fresh} as proposed` : `Change the other ${fresh} as proposed`, icon: 'spark', size: 'sm', action: 'refine-clashes-change', disabled: Boolean(work) })}</div>` : '';
  return fold(model, 'refine-clashes', `${plural(clashes.length, 'pair')} of stories ${clashes.length === 1 ? 'does' : 'do'} not go together`, `${together}${rows(clashes.map(pair))}`, toLookAt);
}

function bareNote({ refinement, mayEdit, reads }) {
  const bare = refinement.failure ? 0 : inScope(refinement).filter(story => !story.written).length;
  return bare ? row({ title: `${plural(bare, 'story has', 'stories have')} only a title`, icon: 'circle', controls: mayEdit && reads ? button({ label: bare === 1 ? 'Write it out' : 'Write them out', icon: 'spark', size: 'sm', action: 'refine-write' }) : '' }) : '';
}

function uncheckedNote(model) {
  const { refinement } = model, failed = inScope(refinement).filter(story => story.check?.failed);
  return failed.length ? fold(model, 'refine-unchecked', `${plural(failed.length, 'story was', 'stories were')} not checked against what was said`, `<p>The check did not work, so read ${failed.length === 1 ? 'it' : 'them'} next to what the client said yourself.</p>${titleList(failed.map(({ title }) => title), refinement)}`, toLookAt) : '';
}

/** What the model changed after a remark, until a person decides on the Story. */
function changeNote(model) {
  const { refinement, mayEdit } = model, changed = inScope(refinement).filter(story => story.previous), names = namesIn(refinement), words = wordsOf(refinement);
  return changed.length ? fold(model, 'refine-changed', `${plural(changed.length, 'story', 'stories')} changed after a remark`, rows(changed.map(story => row({ title: story.title, titleHtml: words(story.title), extra: [changeList(changedLines(story, names), refinement.language), mayEdit ? takeBack(story) : ''] })))) : '';
}

/** The sentences the check against the words of the client put right. */
function checkNote(model) {
  const { refinement } = model, mended = inScope(refinement).filter(story => story.check?.changed.length), count = mended.reduce((sum, story) => sum + story.check.changed.length, 0), words = wordsOf(refinement);
  return count ? fold(model, 'refine-checked', `${plural(count, 'sentence')} put right after a check against what was said`, rows(mended.map(story => row({ title: story.title, titleHtml: words(story.title), extra: correctionList(story.check.changed, refinement.language) })))) : '';
}

/** What was missing and the model added to a Story: values nobody filled in, work an answer asked for and steps of the prototype. */
function addedNotes(model) {
  const { refinement } = model, words = wordsOf(refinement);
  const filled = inScope(refinement).flatMap(story => (story.fills ?? []).map(fill => ({ ...fill, story })));
  const asked = filled.filter(askedByAnswer), steps = filled.filter(shownByPrototype), joined = filled.filter(fill => !askedByAnswer(fill) && !shownByPrototype(fill));
  const lines = (entries, where) => rows(entries.map(entry => row({ title: entry.what, titleHtml: words(entry.what), textHtml: where(entry) })));
  const userOf = id => refinement.stories.find(story => story.id === id), questionOf = id => refinement.questions.find(question => question.id === id);
  return [
    joined.length ? fold(model, 'refine-joined', `${plural(joined.length, 'value')} that a story uses and nobody filled in, now added`, lines(joined, ({ story, usedBy }) => `${userOf(usedBy) ? `Used by ${words(userOf(usedBy).title)}, filled` : 'Filled'} in with ${words(story.title)}`)) : '',
    asked.length ? fold(model, 'refine-asked', `${plural(asked.length, 'answer')} asked for work that was in no story, now added`, lines(asked, ({ story, usedBy }) => `${questionOf(usedBy) ? `Asked for in the answer to ${words(`“${questionOf(usedBy).ask}”`)}, now` : 'Now'} in ${words(story.title)}`)) : '',
    steps.length ? fold(model, 'refine-steps', `${plural(steps.length, 'step')} of the prototype that no story held, now added`, lines(steps, ({ story }) => `Added to ${words(story.title)}`)) : '',
  ];
}

function joinNote({ refinement, mayEdit, reads }) {
  const scope = inScope(refinement), nobody = !scope.some(story => (story.fills ?? []).some(fill => !askedByAnswer(fill) && !shownByPrototype(fill)));
  return nobody && scope.length && scope.every(story => story.written) && !refinement.joined && mayEdit && reads ? row({ title: 'Nobody checked yet whether everything the stories use is filled in somewhere', icon: 'circle', controls: button({ label: 'Check it now', icon: 'spark', size: 'sm', action: 'refine-write' }) }) : '';
}

function idleNote(model) {
  const { refinement, mayEdit } = model, idle = withoutWork(refinement);
  return idle.length ? fold(model, 'refine-idle', `${plural(idle.length, 'answer asks', 'answers ask')} for nothing to be built`, answerRows(idle, refinement, question => mayEdit ? addStory({ answer: question.id }) : '')) : '';
}

const present = items => items.flat(Infinity).filter(Boolean);

/** What a person has to know about the Stories as a whole, above the list of them: first what asks for a decision, then what the model did by itself. */
export function storyNotes(shown) {
  const { work } = shown.refinement, beside = worksBeside(work);
  const model = beside ? { ...toRead(shown), refinement: { ...shown.refinement, work: null } } : shown, { refinement } = model, scope = inScope(refinement), idle = !refinement.work;
  const held = refinement.questions.map(question => heldNote(question, model)).filter(Boolean);
  const heldBecause = changed => held.filter(entry => entry.changed === changed).map(({ note }) => note);
  const decide = present([oldNote(model, work), idle ? [gapNote(model), answerNote(model)] : '', heldBecause(true), clashNote(shown), idle ? [uncheckedNote(model), bareNote(model), joinNote(model)] : '']);
  const know = present([heldBecause(false), againNote(model), idle ? [changeNote(model), checkNote(model), addedNotes(model), idleNote(model)] : '']);
  const complete = idle && scope.length && scope.every(story => story.written) && !gaps(refinement).length;
  return [
    decide.length ? section({ id: 'refine-look', title: 'Look at this first', body: rows(decide, { framed: true }) }) : '',
    know.length || complete ? section({ id: 'refine-know', title: 'Good to know', body: stack([complete ? statusLine({ icon: 'check-circle', tone: 'success', text: `Every screen${refinement.combed === 'all' ? ', button and step' : ''} of the prototype that you kept is in a story` }) : '', rows(know, { framed: true })]) }) : '',
  ];
}
