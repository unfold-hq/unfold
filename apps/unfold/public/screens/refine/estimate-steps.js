import { escape } from '../../core/dom.js';
import { button, field, form, openRow, quotes, quotation, row, rows, section, stack, toggle } from '../../core/ui.js';
import { listed, plural } from '../../core/format.js';
import { goesBy } from '../../core/refine.js';
import { heardFields, notCompared } from '../../core/refine-heard.js';
import { amount } from '../../core/refine-money.js';
import { inAmount } from '../../core/refine-scope.js';
import { day, fitsOnceAnswered } from '../../core/refine-verdict.js';
import { wordsOf } from './evidence.js';
import { answers } from './questions.js';

const namesShown = 3;
const small = { size: 'sm', variant: 'ghost' };
const toDo = { icon: 'circle' };

/** Fills in a term with what the client said. */
export const useTheirs = (about, value) => { const { field: name, read } = heardFields[about]; return button({ label: `Use ${read(value)}`, size: 'sm', action: 'estimate-take', data: { field: name, value } }); };
/** What the client literally said about a term. */
export const inTheirWords = ({ evidence: [said] }, language) => said?.quote ? quotes([quotation({ text: said.quote, source: said.path, lang: language, action: 'refine-file', data: { path: said.path, quote: said.quote } })]) : '';

/** Names a few Stories, and says how many more there are. */
export const namesOf = (ids, name) => listed([...ids.slice(0, namesShown).map(name), ...(ids.length > namesShown ? [`${ids.length - namesShown} more`] : [])]);

function remarkText(entry, name) {
  const names = ids => namesOf(ids, name), one = entry.storyIds?.length === 1;
  return {
    stories_waiting: () => `${plural(entry.count, 'story is', 'stories are')} not approved yet, so ${entry.count === 1 ? 'it is' : 'they are'} not in the amount`,
    hours_not_confirmed: () => `Nobody confirmed the hours of ${entry.count} of ${plural(entry.of, 'story', 'stories')}. They come from comparable work`,
    hours_outdated: () => `The text of ${names(entry.storyIds)} changed since somebody gave hours, so those no longer count`,
    criteria_disagree: () => `The number of checks does not fit the hours of ${names(entry.storyIds)}. Look at ${one ? 'it' : 'them'} again`,
    outside_system: () => `${names(entry.storyIds)} ${one ? 'names' : 'name'} an outside system but ${one ? 'counts' : 'count'} as ordinary work. Connecting to a system or writing to it usually takes longer, so check the kind`,
    needs_dropped_story: () => `${names(entry.storyIds)} cannot work without something you left out`,
    mostly_groundwork: () => `${entry.count} of the ${entry.of} stories are called groundwork, such as project setup or hosting. That is too many to be right, so the hours are not to go by. Set the kind of each story, or have the work divided again`,
    every_story_open: () => 'Every story waits for an answer, so there is no amount yet. Settle the questions first',
    earlier_date: () => `The client's side also names ${listed([...Map.groupBy(entry.named, one => one.on)].map(([on, named]) => `${day(on)}, in ${listed(named.map(({ where }) => where ? `“${escape(where)}”` : 'the summary'))}`))}, but you promise ${day(entry.endsOn)}. Change that text or the date`,
    cut_finer: () => `Counted by checks, this comes to about ${amount(entry.checksCents)}. The stories may be cut finer than your finished work, and then the amount is too high. Put small ones together, or have a developer give the hours`,
    over_budget: () => `The expected amount is ${amount(entry.byCents)} above the budget`,
  }[entry.code]?.() ?? '';
}

/** Asks for the start as well, because without one there is no day to lay beside the deadline. */
const startForm = deadlineOn => form({ name: 'estimate-start', compact: true, fields: [`<input type="hidden" name="deadlineOn" value="${escape(deadlineOn)}">`, field({ id: 'estimate-first-start', name: 'startOn', label: 'When can you start?', type: 'date', min: '2000-01-01', required: true, width: 'sm' })], actions: button({ label: 'See if it fits', type: 'submit' }) });

/** What the client wants, laid beside the time and the amount before those go out. */
function wantedSteps(heard, choices, language) {
  const steps = notCompared(heard, choices).map(({ about, says, value, entry }) => row({ ...toDo, title: `${says}${entry.firm ? '' : ', not settled yet'}`, time: 'Not compared yet', extra: stack([inTheirWords(entry, language), about === 'deadline' && !choices.startOn ? startForm(value) : `<div>${useTheirs(about, value)}</div>`]) }));
  return choices.deadlineOn && !choices.startOn ? [row({ ...toDo, title: `It has to be done before ${day(choices.deadlineOn)}`, time: 'Not compared yet', extra: startForm(choices.deadlineOn) }), ...steps] : steps;
}

/** A question to answer right here, so that whoever answers sees the amount move. */
function questionStep({ ask, questionId }, effect, { refinement, open }) {
  const question = refinement.questions.find(({ id }) => id === questionId), words = wordsOf(refinement), line = { title: ask, titleHtml: words(ask), time: effect };
  if (!question) return row({ ...toDo, ...line });
  if (question.state === 'answered' || question.state === 'assumed') return row({ ...line, icon: 'check', time: 'Counting…' });
  const id = `answer-${question.id}`;
  return openRow({ ...toDo, ...line, id, open: open.has(id), meta: question.state === 'for_client' ? 'Waits for the client' : 'Answer it here', body: stack([question.why ? `<p>${words(question.why)}</p>` : '', answers(question)]) });
}

/** The Stories an answer left behind, to bring up to date right here. */
function behindStep({ storyIds }, name, { work }) {
  const one = storyIds.length === 1;
  return row({ ...toDo, title: `${plural(storyIds.length, 'story', 'stories')} still ${one ? 'goes' : 'go'} by the old answer, so ${one ? 'its' : 'their'} hours can still change`, textHtml: listed(storyIds.map(name)), meta: work ? 'The model is at work. The amount follows when it is done.' : '', time: 'Counted as open work', extra: work ? '' : `<div>${button({ label: one ? 'Bring it up to date' : 'Bring them up to date', icon: 'spark', size: 'sm', action: 'refine-refresh' })}</div>` });
}

/** What is different from the text a person approved, as far as it changes the work. */
function changesOf({ lastApproved: before, size, kind, acceptance }, words) {
  if (!before) return ['New, split off from a story you approved.'];
  const added = acceptance.filter(check => !before.acceptance.includes(check)), gone = before.acceptance.filter(check => !acceptance.includes(check));
  return [...(before.size !== size ? [`Its size went from ${before.size} to ${size}.`] : []), ...(before.kind !== kind ? ['It counts as another kind of work.'] : []), ...added.map(check => `New: ${words(check)}`), ...gone.map(check => `Gone: <s>${words(check)}</s>`)];
}

/** The Stories that were written again, with what changed, to approve right here. */
function againStep({ storyIds }, { refinement, open }) {
  const words = wordsOf(refinement), again = storyIds.map(id => refinement.stories.find(story => story.id === id)).filter(Boolean), fit = again.filter(story => story.acceptance.length);
  const lines = again.map(story => {
    const id = `again-${story.id}`, changes = changesOf(story, words);
    return openRow({ id, title: story.title, titleHtml: words(story.title), meta: 'What changed', open: open.has(id), body: stack([changes.length ? `<ul>${changes.map(change => `<li>${change}</li>`).join('')}</ul>` : '<p>Only the words changed.</p>', `<div>${button({ label: 'Approve', icon: 'check', size: 'sm', action: 'refine-decide', data: { id: story.id, state: 'approved' }, disabled: !story.acceptance.length })}</div>`]) });
  });
  return row({ ...toDo, title: `${plural(again.length, 'story was', 'stories were')} written again and nobody approved ${again.length === 1 ? 'it' : 'them'} yet`, time: 'In the amount as written now', extra: [rows(lines), fit.length > 1 ? `<div>${button({ label: `Approve all ${fit.length}`, icon: 'check', size: 'sm', action: 'estimate-approve-again' })}</div>` : ''] });
}

/** A Story nobody could say yet what it has to do, to write down right here. The checks it has stay, except those that no longer hold. */
function unclearStep(story, name, { language }, open, effect) {
  const what = `Find out what ${name} has to do`;
  if (!story?.written || story.outdated) return row({ ...toDo, title: 'Find out what a story has to do', titleHtml: what, time: effect });
  const id = `settle-${story.id}`, checks = story.acceptance.map((check, at) => toggle({ id: `${id}-${at}`, name: 'holds', value: String(at), label: check, checked: true })).join('');
  const agreed = field({ id: `${id}-what`, name: 'what', label: 'What you agreed', type: 'textarea', rows: 2, maxlength: 600, attrs: { lang: language } });
  return openRow({ ...toDo, id, title: 'Find out what a story has to do', titleHtml: what, time: effect, meta: 'Write it down here', open: open.has(id), body: form({ name: 'estimate-settle-story', data: { id: story.id }, fields: [`<input type="hidden" name="id" value="${escape(story.id)}">`, agreed, checks ? `<div role="group" aria-labelledby="${id}-checks"><p id="${id}-checks">Done when. Untick what no longer holds.</p>${checks}</div>` : ''], actions: button({ label: 'Save and approve', icon: 'check', type: 'submit' }) }) });
}

const answerLines = (questions, words, controls = () => '') => rows(questions.map(question => row({ title: question.ask, titleHtml: words(question.ask), textHtml: words(goesBy(question)), meta: question.finding ? words(question.finding) : '', controls: controls(question) })));

/** What of the prototype is in no Story, to add or to leave out. What is left out, the client reads. */
function missingStep({ points }, words) {
  const lines = points.map(({ id, what }) => row({ title: what, titleHtml: words(what), controls: [button({ label: 'Add a story', ...small, action: 'refine-add', data: { covers: id } }), id.startsWith('c-') ? '' : button({ label: 'Leave it out', ...small, action: 'refine-keep', data: { id, keep: '' } })] }));
  return row({ ...toDo, title: `${plural(points.length, 'point')} of the prototype ${points.length === 1 ? 'is' : 'are'} in no story`, time: 'Not in the amount', extra: rows(lines) });
}

/** The answers no Story goes by, which the client reads as agreed. */
function unplacedStep(questions, words) {
  const checked = questions.every(({ finding }) => finding), one = questions.length === 1;
  const text = `The client reads ${one ? 'it' : 'them'} as agreed. ${checked ? `Add a story for ${one ? 'it' : 'each'}, or change the answer.` : `Add a story if something still has to be made for ${one ? 'it' : 'one of them'}.`}`;
  return row({ ...toDo, title: checked ? `${plural(questions.length, 'answer asks', 'answers ask')} for work that is in no story` : `${plural(questions.length, 'answer is', 'answers are')} named in no story`, text, time: checked ? 'Not in the amount' : 'Maybe not in the amount', extra: answerLines(questions, words, ({ id }) => [button({ label: 'Add a story', size: 'sm', action: 'refine-add', data: { answer: id } }), button({ label: 'Nothing to add', ...small, action: 'refine-checked', data: { id } })]) });
}

/** The smaller questions nobody settled. The Stories go by the proposals, so agreeing with those is enough. */
function proposalsStep(questions, words) {
  const one = questions.length === 1;
  return row({ ...toDo, title: `${plural(questions.length, 'smaller question is', 'smaller questions are')} still open. The stories go by our ${one ? 'proposal' : 'proposals'}`, time: 'No change in the amount', extra: [answerLines(questions, words), `<div>${button({ label: one ? 'Agree with the proposal' : `Agree with the ${questions.length} proposals`, size: 'sm', icon: 'check', action: 'refine-assume', data: { light: '1' } })}</div>`] });
}

/** What to leave for later to stay within the client's budget: whole parts by their name, and otherwise the Stories. */
function fitStep({ amountCents, fit }, { stories, epics }, dropped, words) {
  if (!fit.storyIds.length) return row({ ...toDo, title: `Nothing can be left for later: the goal cannot do without any of this, and it costs more than ${amount(amountCents)}` });
  const left = new Set(fit.storyIds), inIt = stories.filter(story => inAmount(story) && !dropped.includes(story.id));
  const whole = epics.filter(epic => { const own = inIt.filter(story => story.epicId === epic.id); return own.length && own.every(story => left.has(story.id)); });
  const wholeIds = new Set(whole.map(epic => epic.id)), parts = [...whole.map(epic => epic.title), ...inIt.filter(story => left.has(story.id) && !wholeIds.has(story.epicId)).map(story => story.title)];
  return row({ ...toDo, title: fit.fits ? `To stay within ${amount(amountCents)}, leave this for later` : `Even the smallest version that works costs ${amount(fit.amountCents)}. It leaves this for later`, time: `Then ${amount(fit.amountCents)}${fit.weeks ? `, ${plural(fit.weeks, 'week')}` : ''}`, extra: `<ul>${parts.map(part => `<li>${words(part)}</li>`).join('')}</ul><div>${button({ label: fit.fits ? 'Leave it for later' : 'Show that version', size: 'sm', action: 'estimate-fit' })}</div>` });
}

const forDeveloper = ['outside_system', 'cut_finer', 'criteria_disagree', 'hours_not_confirmed'];
const withStep = { answer_changed: 'behind', approve_again: 'again', in_no_story: 'missing', answer_in_no_story: 'unplaced', proposals_open: 'proposals' };

/** Everything to do before the amount goes out, each with what it does to the amount and the time. What only a developer can judge stands apart. */
export function firstSteps({ refinement, amount: { estimate: made, choices }, open }, titles) {
  const { attention, readiness: { say, findOut }, narrows: { questions, answeredCents, confirm }, budget, safe } = made, words = wordsOf(refinement);
  const name = id => `“${words(titles.get(id) ?? id)}”`;
  const lowers = ({ byCents, byWeeks }) => byCents > 0 ? `${amount(byCents)}${byWeeks > 0 ? ` and ${plural(byWeeks, 'week')}` : ''} less` : 'No change in the amount yet';
  const found = Object.fromEntries(attention.filter(({ code }) => withStep[code]).map(entry => [withStep[entry.code], entry]));
  const named = ({ questionIds }) => refinement.questions.filter(({ id }) => questionIds.includes(id));
  const overBudget = budget && safe && safe.amountCents > budget.amountCents, answersFit = fitsOnceAnswered({ budget, narrows: { answeredCents } });
  const remarks = attention.filter(({ code }) => !withStep[code] && !forDeveloper.includes(code) && code !== 'after_deadline' && !(overBudget && code === 'over_budget'));
  const remark = entry => row({ ...toDo, title: 'Look at this', titleHtml: remarkText(entry, name), controls: entry.named?.some(({ where }) => !where) ? button({ label: 'Edit the summary', size: 'sm', action: 'refine-summary' }) : '' });
  const findOutStep = ({ kind, storyId, amountCents }) => { const effect = `Now counted as ${amount(amountCents)}`; return kind === 'unclear' ? unclearStep(refinement.stories.find(story => story.id === storyId), name(storyId), refinement, open, effect) : row({ ...toDo, title: 'Try a story in a short test', titleHtml: `Try ${name(storyId)} in a short test, because you finished little of this kind`, time: effect }); };
  const steps = [
    ...(safe ? wantedSteps(refinement.heard, choices, refinement.language) : []),
    found.behind && behindStep(found.behind, name, refinement), found.again && againStep(found.again, { refinement, open }), found.missing && missingStep(found.missing, words), found.unplaced && unplacedStep(named(found.unplaced), words),
    ...questions.map(entry => questionStep(entry, lowers(entry), { refinement, open })),
    found.proposals && proposalsStep(named(found.proposals), words),
    budget?.fit && !answersFit && fitStep(budget, refinement, choices.dropped, words),
    ...remarks.map(remark), ...findOut.map(findOutStep),
    confirm && row({ ...toDo, title: 'Let a developer give the hours', titleHtml: `Let a developer give the hours of ${namesOf(confirm.storyIds, name)}`, time: lowers(confirm) }),
  ].filter(Boolean);
  const checks = forDeveloper.flatMap(code => attention.filter(entry => entry.code === code)).map(entry => row({ title: 'For a developer', titleHtml: remarkText(entry, name) }));
  if (checks.length) steps.push(openRow({ id: 'estimate-checks', icon: 'circle', title: `${plural(checks.length, 'thing', 'things')} for a developer to look at`, text: 'They can still change the amount.', open: open.has('estimate-checks'), body: rows(checks) }));
  if (!steps.length) return '';
  const description = [answersFit ? `Answer ${questions.length === 1 ? 'the question' : `the ${questions.length} questions`} below and it is ${amount(answeredCents)}, within the budget of ${amount(budget.amountCents)}.` : '', questions.length ? 'Each answer counts after the ones above it, and only if the work stays the same.' : ''].filter(Boolean).join(' ');
  return section({ id: 'estimate-first', title: say === 'agree' ? 'What makes it safer' : 'What to do first', description, body: rows(steps, { ordered: true, framed: true }) });
}
