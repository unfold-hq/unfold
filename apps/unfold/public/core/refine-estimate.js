import { escape } from './dom.js';
import { decimal, listed, plural } from './format.js';
import { contractNote } from './refine-contract.js';
import { answerChoices } from './refine-question.js';
import { answerCards, answersInNoStory, gapList, lacksWork, looseAnswers } from './refine-gaps.js';
import { amount, hoursText } from './refine-money.js';
import { inAmount } from './refine-scope.js';
import { clientSide } from './refine-proposal.js';
import { day, fitsOnceAnswered, verdicts } from './refine-verdict.js';
import { wishesBesideAmount } from './refine-wishes.js';
import { badge, button, callout, card, disclosure, emptyState, section, skeleton } from './ui.js';

const addDays = (date, days) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
const share = value => `${Math.round(value * 100)}%`;
const months = ({ soonest, latest }) => soonest === latest ? plural(soonest, 'month') : `${soonest} to ${plural(latest, 'month')}`;
const range = ({ low, high }) => low === high ? amount(low) : `${amount(low)} to ${amount(high)}`;

const sum = offer => offer.amountCents ? range(offer.amountCents) : offer.open.length ? 'Waits for an answer' : 'Nothing chosen';

function notYet({ missing, waiting, mayEdit }, refinement, admin) {
  if (missing === 'stories') return emptyState({ icon: 'coins', title: 'No amount yet', body: `<p>An amount needs approved stories.${waiting ? ` ${plural(waiting, 'story waits', 'stories wait')} for you.` : ''}</p>`, actions: button({ label: 'Go to the stories', href: `#refine/${refinement.id}/stories` }) });
  return emptyState({ icon: 'coins', title: 'Unfold does not know yet how you estimate', body: `<p>${mayEdit ? 'The hours come from your own finished work, and the rate from you. Unfold never makes them up.' : 'Someone of the agency still has to set how it estimates.'}</p>${mayEdit && !admin ? '<p>An administrator sets this once.</p>' : ''}`, actions: admin ? '<label class="button primary refine-pick">Choose the file with finished work and your rate<input class="sr-only" id="estimate-rules" type="file" accept=".json,application/json"></label>' : '' });
}

const namesShown = 3;

function attentionText(entry, titles) {
  const names = ids => listed([...ids.slice(0, namesShown).map(id => `“${titles.get(id) ?? id}”`), ...(ids.length > namesShown ? [`${ids.length - namesShown} more`] : [])]);
  return {
    stories_waiting: () => `${plural(entry.count, 'story is', 'stories are')} not approved yet, so ${entry.count === 1 ? 'it is' : 'they are'} not in the amount.`,
    hours_not_confirmed: () => `Nobody confirmed the hours of ${entry.count} of ${plural(entry.of, 'story', 'stories')}. They come from comparable work.`,
    hours_outdated: () => `The text of ${names(entry.storyIds)} changed since somebody gave hours, so those no longer count.`,
    criteria_disagree: () => `The number of checks does not fit the hours of ${names(entry.storyIds)}. Look at ${entry.storyIds.length === 1 ? 'it' : 'them'} again.`,
    outside_system: () => `${names(entry.storyIds)} ${entry.storyIds.length === 1 ? 'names' : 'name'} an outside system but ${entry.storyIds.length === 1 ? 'counts' : 'count'} as ordinary work. Connecting to a system or writing to it usually takes longer, so check the kind.`,
    needs_dropped_story: () => `${names(entry.storyIds)} cannot work without something you left out.`,
    mostly_groundwork: () => `${entry.count} of the ${entry.of} stories are called groundwork, such as project setup or hosting. That is too many to be right, so the hours are not to go by. Set the kind of each story, or have the work divided again.`,
    every_story_open: () => 'Every story waits for an answer, so there is no amount yet. Settle the questions first.',
    earlier_date: () => `The client's side also names ${listed([...Map.groupBy(entry.named, one => one.on)].map(([on, named]) => `${day(on)}, in ${listed(named.map(({ where }) => where ? `“${where}”` : 'the summary'))}`))}, but you promise ${day(entry.endsOn)}. Change that text or the date.`,
    cut_finer: () => `Counted by checks, this comes to about ${amount(entry.checksCents)}. The stories may be cut finer than your finished work, and then the amount is too high. Put small ones together, or have a developer give the hours.`,
    over_budget: () => `The expected amount is ${amount(entry.byCents)} above the budget.`,
  }[entry.code]?.() ?? '';
}

const toggle = ({ on, label, action, data }) => `<button type="button" role="switch" class="estimate-switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${escape(label)}" data-action="${action}" data-id="${escape(data)}"><span></span></button>`;

function storyRow(story, made, { choices }, open) {
  const off = choices.dropped.includes(story.id);
  const own = made.stories.find(entry => entry.storyId === story.id);
  const why = own ? disclosure({ id: `why-${story.id}`, plain: true, open: open.has(`why-${story.id}`), summary: 'Why', body: `<p>${own.basis === 'person' ? `${escape(own.givenBy)} gave these hours, set right for how such hours turned out before.` : own.pieces ? `The average of ${plural(own.pieces, 'finished piece')} of this kind, set right for the size.` : 'There is no finished work of this kind, so this is the average of all work.'} Between ${hoursText(own.hours.low)} and ${hoursText(own.hours.high)}.</p>${own.comparables.length ? `<ul>${own.comparables.map(entry => `<li>${escape(entry.title)} <span class="meta">expected ${hoursText(entry.estimated)}, took ${hoursText(entry.spent)}</span></li>`).join('')}</ul>` : ''}<form data-form="estimate-hours" class="refine-own"><input type="hidden" name="id" value="${story.id}"><label for="hours-${story.id}">Your hours</label><input id="hours-${story.id}" name="hours" inputmode="decimal" size="5" value="${choices.given[story.id] ? escape(String(choices.given[story.id].hours)) : ''}">${button({ label: 'Use these', size: 'sm', type: 'submit' })}</form>` }) : '';
  return `<li class="${off ? 'off' : ''}">${toggle({ on: !off, label: `${story.title} in the amount`, action: 'estimate-story', data: story.id })}<div class="estimate-story"><p>${escape(story.title)}</p>${why}</div><span class="estimate-hours">${off ? 'Left out' : own ? `${hoursText(own.hours.expected)}${made.open.some(entry => entry.storyId === story.id) ? ' <span class="meta">waits</span>' : story.state === 'approved' ? '' : ' <span class="meta">not approved again yet</span>'} <span class="meta">${amount(own.amountCents)}</span>` : ''}</span></li>`;
}

function epicItem(epic, stories, model) {
  const { estimate: made, choices } = model.amount;
  const choice = made.epics.find(entry => entry.epicId === epic.id);
  const on = stories.some(story => !choices.dropped.includes(story.id));
  const titles = new Map(model.refinement.stories.map(story => [story.id, story.title])), counted = stories.filter(story => !choices.dropped.includes(story.id));
  const waits = counted.every(story => made.open.some(entry => entry.storyId === story.id)) ? counted.some(story => story.outdated) ? 'goes by an old answer' : 'waits for an answer' : '';
  return `<li class="estimate-epic${on ? '' : ' off'}">${toggle({ on, label: `${epic.title} in the amount`, action: 'estimate-epic', data: epic.id })}<details id="estimate-${epic.id}"${model.open.has(`estimate-${epic.id}`) ? ' open' : ''}><summary><span class="estimate-epic-title">${escape(epic.title)}</span><span class="estimate-epic-amount">${choice ? `${amount(choice.amountCents)} <span class="meta">${waits || share(choice.share)}</span>` : on ? badge({ tone: 'attention', label: stories.some(story => story.outdated) ? 'Goes by an old answer' : 'Waits for an answer' }) : 'Left out'}</span>${choice ? `<span class="estimate-share" aria-hidden="true"><svg viewBox="0 0 100 4" preserveAspectRatio="none"><rect width="${Math.max(0.5, choice.share * 100).toFixed(1)}" height="4" rx="1"/></svg></span>` : ''}</summary><p class="meta">${escape(epic.outcome)}${choice?.neededBy.length ? ` Also needed by ${escape(listed(choice.neededBy.map(id => titles.get(id)).filter(Boolean)))}.` : ''}</p><ul class="estimate-stories">${stories.map(story => storyRow(story, made, model.amount, model.open)).join('')}</ul></details></li>`;
}

const tenths = holds => holds < 0.05 ? 'fewer than 1 in 10' : holds > 0.95 ? 'more than 9 in 10' : `about ${Math.round(holds * 10)} in 10`;
const riskParts = [['expected', 'What we expect it to cost'], ['open', 'Answers that are still open'], ['unconfirmed', 'Hours no developer looked at'], ['rest', 'What can still turn out differently']];
const lowerFirst = text => text[0].toLowerCase() + text.slice(1);

/** Where the difference between what it is expected to cost and the amount to agree to comes from. */
function onTopText({ amountCents, parts }) {
  const reasons = riskParts.filter(([key]) => key !== 'expected' && parts[key] > 0).map(([, label]) => lowerFirst(label));
  return reasons.length ? ` The ${amount(amountCents - parts.expected)} on top of that is for ${listed(reasons)}.` : '';
}

function riskBar({ amountCents, parts }, waiting, behind) {
  const shown = riskParts.filter(([key]) => parts[key] > 0);
  let from = 0;
  const bars = shown.map(([key]) => { const width = parts[key] / amountCents * 100, bar = `<rect data-part="${key}" x="${from.toFixed(2)}" width="${Math.max(0, width - 0.4).toFixed(2)}" height="4"/>`; from += width; return bar; }).join('');
  return `<div class="estimate-risk"><svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">${bars}</svg><ul>${shown.map(([key, label]) => `<li><span class="estimate-key" data-part="${key}" aria-hidden="true"></span><span>${label}${key === 'open' && behind ? ' or changed' : ''}${key === 'open' && waiting ? `, ${plural(waiting, 'story', 'stories')}` : ''}</span><strong>${amount(parts[key])}</strong></li>`).join('')}</ul></div>`;
}

const pastText = past => past ? `On ${past.within} of your ${plural(past.of, 'finished project')} this would have been enough.` : 'About eight in ten comparable projects are meant to stay inside it.';
/** How far the client's budget reaches. Few projects can be enough for both amounts, so it always says how much room the lower one gives up. */
function budgetText({ amountCents, holds, past }, safe) {
  if (!past) return `If you agree to ${amount(amountCents)}, ${tenths(holds)} comparable projects would cost less.`;
  const less = safe.amountCents - amountCents, on = past.within ? past.within === past.of ? `all ${past.of}` : past.within : 'none';
  return `With ${amount(amountCents)} it would have been enough on ${on} of them${less > 0 && past.within === safe.past?.within ? ' too' : ''}${less > 0 ? `, with ${amount(less)} less room for what turns out differently` : ''}.`;
}

function doneText({ often, of, seldom }, titles, language) {
  const named = seldom.slice(0, namesShown).map(id => `“<span lang="${escape(language)}">${escape(titles.get(id) ?? id)}</span>”`);
  return `<p>For ${often} of the ${plural(of, 'story', 'stories')} you finished enough comparable work to go by.${named.length ? ` Not enough for ${listed([...named, ...(seldom.length > namesShown ? [`${seldom.length - namesShown} more`] : [])])}.` : ''}</p>`;
}

const endOf = ({ offer }) => offer.endsOn ? day(offer.endsOn) : offer.weeks ? plural(offer.weeks, 'week') : '';
const wasNote = (before, now) => before && before !== now ? `<span class="estimate-was">was <s>${before}</s></span>` : '';

/** The amount and the time in one line that stays in view once the page is scrolled past them, with what they were before the last change. */
function amountBar({ amount: view, was, barShown }) {
  const figures = [[sum(view.offer), was && sum(was.offer)], [endOf(view), was && endOf(was)]].filter(([now]) => now);
  return `<div class="estimate-bar"${barShown ? '' : ' data-covered'}><p>${figures.map(([now, before]) => `<span><strong>${now}</strong>${wasNote(before, now)}</span>`).join('')}</p></div>`;
}

function decision(model, titles) {
  const { estimate: made, offer, payback, rateCents } = model.amount;
  const { safe, timeline } = made, epics = new Map(model.refinement.epics.map(epic => [epic.id, epic.title]));
  const risky = made.readiness.say === 'find_out_first';
  const named = offer.amountCents && offer.amountCents.low === offer.amountCents.high;
  const figures = `<div class="estimate-figure"><p class="overline">${named ? 'The amount to agree to' : 'What it will probably cost'}</p><p class="estimate-amount">${sum(offer)}</p>${model.was ? wasNote(sum(model.was.offer), sum(offer)) : ''}${offer.amountCents ? `<p class="meta">Expected ${amount(made.amountCents.expected)}, at ${amount(rateCents)} an hour${payback ? ` · earned back in ${months(payback)}` : ''}</p>` : ''}</div>${timeline ? `<div class="estimate-figure"><p class="overline">The time to agree to</p><p class="estimate-amount">${timeline.endsOn ? day(timeline.endsOn) : plural(timeline.weeks, 'week')}</p>${model.was ? wasNote(endOf(model.was), endOf(model.amount)) : ''}<p class="meta">${timeline.endsOn ? `${plural(timeline.weeks, 'week')}. ` : ''}Expected ${timeline.expectedOn ? day(timeline.expectedOn) : plural(timeline.expectedWeeks, 'week')} at ${decimal(timeline.hoursPerWeek, 0)} building hours a week${timeline.paceBy === 'history' ? ', as earlier projects got' : ''}</p></div>` : ''}`;
  const lead = safe ? `<p>${risky ? `With every risk in it, it would be ${amount(safe.amountCents)}. ` : ''}That covers ${hoursText(safe.amountCents / rateCents)}, and we expect ${hoursText(made.hours.expected)}.${onTopText(safe)} ${pastText(safe.past)}${made.budget && made.budget.amountCents !== safe.amountCents ? ` ${budgetText(made.budget, safe)}` : ''}</p>${riskBar(safe, made.open.length, made.attention.some(entry => entry.code === 'answer_changed'))}` : '';
  return `<div class="estimate-total" aria-live="polite"><div class="estimate-verdicts">${verdicts(made)}</div><div class="estimate-figures">${figures}</div>${timeline ? waysOut(timeline, epics) : ''}${lead}${made.done.of ? doneText(made.done, titles, model.refinement.language) : ''}${contractNote(model.amount)}<div class="refine-tools-end">${offer.amountCents && safe ? button({ label: model.amount.contract.made ? 'Make the contract again' : 'Make the contract', icon: 'file', variant: model.amount.contract.made ? 'secondary' : 'primary', action: 'contract-show' }) : ''}${button({ label: 'See what the client sees', icon: 'eye', action: 'estimate-side' })}${button({ label: 'Copy for the client', icon: 'copy', action: 'estimate-copy' })}${offer.amountCents && safe ? button({ label: named ? 'Give the client a range' : 'Give the client one amount', action: 'estimate-as', data: { as: named ? 'range' : 'amount' } }) : ''}</div></div>`;
}

const heardFields = {
  deadline: { name: 'When', field: 'deadlineOn', take: entry => entry.date || null, read: day },
  budget: { name: 'Budget', field: 'budgetCents', take: entry => entry.toCents, read: amount },
  worth: { name: 'Worth per year', field: 'yearlyWorthCents', take: entry => entry.fromCents, read: amount },
};

/** What the client said about time and money, each to take over with one click. Of a range it takes the most they want to spend and the least it is worth to them. */
function heardList(heard, choices, language) {
  if (!heard?.length) return '';
  const items = heard.map(entry => {
    const { name, field, take, read } = heardFields[entry.about], value = take(entry);
    const end = value === null ? '' : choices[field] === value ? badge({ tone: 'success', label: `Uses ${read(value)}` }) : button({ label: `Use ${read(value)}`, size: 'sm', action: 'estimate-take', data: { field, value } });
    return `<li><p class="overline">${name}${entry.firm ? '' : ', not settled yet'}</p><p lang="${escape(language)}">${escape(entry.says)}</p>${entry.evidence[0]?.quote ? `<p class="meta" lang="${escape(language)}" data-private><q>${escape(entry.evidence[0].quote)}</q></p>` : ''}${end}</li>`;
  });
  return `<ul class="estimate-heard" aria-label="What the client said about time and money">${items.join('')}</ul>`;
}

const forDeveloper = ['outside_system', 'cut_finer', 'criteria_disagree', 'hours_not_confirmed'];

/** A question to answer right here, so that whoever answers sees the amount move. */
function questionStep({ ask }, question, { open, language, effect }) {
  const words = `<span lang="${escape(language)}">${escape(ask)}</span>`;
  if (!question) return [`Answer: ${words}`, effect];
  if (question.state === 'answered' || question.state === 'assumed') return [words, 'Counting…'];
  const id = `answer-${question.id}`;
  return [`<details id="${id}" class="estimate-answer"${open.has(id) ? ' open' : ''}><summary>${words}<span class="estimate-answer-do">${question.state === 'for_client' ? 'Waits for the client' : 'Answer'}</span></summary><div lang="${escape(language)}">${question.why ? `<p class="meta">${escape(question.why)}</p>` : ''}${answerChoices(question)}</div></details>`, effect];
}

const behindText = count => `${plural(count, 'story', 'stories')} still ${count === 1 ? 'goes' : 'go'} by the old answer, so ${count === 1 ? 'its' : 'their'} hours can still change.`;

/** The Stories an answer left behind, to bring up to date right here. */
function behindStep({ storyIds }, title, { work }) {
  const names = `<p class="meta">${listed(storyIds.map(title))}</p>`;
  const end = work ? '<p class="meta">The model is at work. The amount follows when it is done.</p>' : button({ label: storyIds.length === 1 ? 'Bring it up to date' : 'Bring them up to date', icon: 'spark', size: 'sm', variant: 'primary', action: 'refine-refresh' });
  return [`<div class="estimate-changed"><p>${behindText(storyIds.length)}</p>${names}${end}</div>`, 'Counted as open work'];
}

/** What is different from the text a person approved, as far as it changes the work. */
function changesOf({ lastApproved: before, size, kind, acceptance }, language) {
  if (!before) return ['<li>New, split off from a story you approved.</li>'];
  const added = acceptance.filter(check => !before.acceptance.includes(check)), gone = before.acceptance.filter(check => !acceptance.includes(check));
  return [
    ...(before.size !== size ? [`<li>Its size went from ${before.size} to ${size}.</li>`] : []), ...(before.kind !== kind ? ['<li>It counts as another kind of work.</li>'] : []),
    ...added.map(check => `<li>New: <span lang="${escape(language)}">${escape(check)}</span></li>`), ...gone.map(check => `<li>Gone: <s lang="${escape(language)}">${escape(check)}</s></li>`),
  ];
}

/** The Stories that were written again, with what changed, to approve right here. */
function againStep({ storyIds }, { stories, language }, open) {
  const again = storyIds.map(id => stories.find(story => story.id === id)).filter(Boolean), fit = again.filter(story => story.acceptance.length);
  const rows = again.map(story => {
    const id = `again-${story.id}`, changes = changesOf(story, language);
    return `<li><details id="${id}" class="estimate-answer"${open.has(id) ? ' open' : ''}><summary><span lang="${escape(language)}">${escape(story.title)}</span><span class="estimate-answer-do">What changed</span></summary><div>${changes.length ? `<ul class="refine-gaps">${changes.join('')}</ul>` : '<p class="meta">Only the words changed.</p>'}${button({ label: 'Approve', icon: 'check', size: 'sm', action: 'refine-decide', data: { id: story.id, state: 'approved' }, disabled: !story.acceptance.length })}</div></details></li>`;
  });
  return [`<div class="estimate-changed"><p>${plural(again.length, 'story was', 'stories were')} written again and nobody approved ${again.length === 1 ? 'it' : 'them'} yet.</p><ul>${rows.join('')}</ul>${fit.length > 1 ? button({ label: `Approve all ${fit.length}`, icon: 'check', size: 'sm', variant: 'primary', action: 'estimate-approve-again' }) : ''}</div>`, 'In the amount as written now'];
}

/** A Story nobody could say yet what it has to do, to write down right here. The checks it has stay, except those that no longer hold. */
function unclearStep(story, name, { open, language }) {
  const what = `Find out what ${name} has to do.`;
  if (!story?.written || story.outdated) return what;
  const id = `settle-${story.id}`, checks = story.acceptance.map((check, at) => `<label class="refine-check"><input type="checkbox" name="holds" value="${at}" checked> <span lang="${escape(language)}">${escape(check)}</span></label>`).join('');
  return `<details id="${id}" class="estimate-answer"${open.has(id) ? ' open' : ''}><summary>${what}<span class="estimate-answer-do">Write it down</span></summary><form data-form="estimate-settle-story" class="estimate-settle" data-id="${story.id}"><input type="hidden" name="id" value="${story.id}"><div class="field"><label class="field-label" for="${id}-what">What you agreed</label><textarea id="${id}-what" name="what" rows="2" maxlength="600" lang="${escape(language)}"></textarea></div>${checks ? `<fieldset><legend>Done when. Untick what no longer holds.</legend>${checks}</fieldset>` : ''}${button({ label: 'Save and approve', icon: 'check', size: 'sm', variant: 'primary', type: 'submit' })}</form></details>`;
}

/** The Story once it is written down what it has to do, as the server takes it. `data` is the filled in form. */
export function settledStory({ version, acceptance }, data) {
  const holds = new Set(data.getAll('holds')), agreed = String(data.get('what') ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  return { version, clarity: 'clear', acceptance: [...acceptance.filter((_, at) => holds.has(String(at))), ...agreed] };
}

/** What of the prototype is in no Story, to add or to leave out. What is left out, the client reads. */
const missingStep = ({ points }, refinement) => [`<div class="estimate-changed"><p>${plural(points.length, 'point')} of the prototype ${points.length === 1 ? 'is' : 'are'} in no story.</p>${gapList(points, refinement, true)}</div>`, 'Not in the amount'];

const unplacedStep = (questions, refinement) => [`<div class="estimate-changed"><p>${answersInNoStory(questions)}.</p>${looseAnswers(questions, refinement, true)}</div>`, lacksWork(questions) ? 'Not in the amount' : 'Maybe not in the amount'];

/** The smaller questions nobody settled. The Stories go by the proposals, so agreeing with those is enough. */
function proposalsStep(questions, refinement) {
  const one = questions.length === 1;
  return [`<div class="estimate-changed"><p>${plural(questions.length, 'smaller question is', 'smaller questions are')} still open. The stories go by our ${one ? 'proposal' : 'proposals'}.</p>${answerCards(questions, refinement)}${button({ label: one ? 'Agree with the proposal' : `Agree with the ${questions.length} proposals`, size: 'sm', icon: 'check', action: 'refine-assume', data: { light: '1' } })}</div>`, 'No change in the amount'];
}

/** What to leave for later to stay within the client's budget: whole parts by their name, and otherwise the Stories. */
function fitStep({ amountCents, fit }, { stories, epics }, dropped, said) {
  if (!fit.storyIds.length) return [`Nothing can be left for later: the goal cannot do without any of this, and it costs more than ${amount(amountCents)}.`, ''];
  const left = new Set(fit.storyIds), inIt = stories.filter(story => inAmount(story) && !dropped.includes(story.id));
  const whole = epics.filter(epic => { const own = inIt.filter(story => story.epicId === epic.id); return own.length && own.every(story => left.has(story.id)); });
  const wholeIds = new Set(whole.map(epic => epic.id)), parts = [...whole.map(epic => epic.title), ...inIt.filter(story => left.has(story.id) && !wholeIds.has(story.epicId)).map(story => story.title)];
  const names = `<ul class="refine-gaps">${parts.map(part => `<li>${said(part)}</li>`).join('')}</ul>`;
  const text = fit.fits ? `To stay within ${amount(amountCents)}, leave this for later:` : `Even the smallest version that works costs ${amount(fit.amountCents)}. It leaves this for later:`;
  return [`<div class="estimate-changed"><p>${text}</p>${names}${button({ label: fit.fits ? 'Leave it for later' : 'Show that version', size: 'sm', variant: fit.fits ? 'primary' : 'secondary', action: 'estimate-fit' })}</div>`, `Then ${amount(fit.amountCents)}${fit.weeks ? `, ${plural(fit.weeks, 'week')}` : ''}`];
}

/** One list of what to do before the amount goes out, each with what it does to the amount and the time. What only a developer can judge stands apart. */
function firstSteps({ attention, readiness: { say, findOut }, narrows: { questions, answeredCents, confirm }, budget, safe }, titles, refinement, open, dropped) {
  const { language, questions: asked, stories } = refinement;
  const said = text => `<span lang="${escape(language)}">${escape(text)}</span>`, title = id => `“${said(titles.get(id) ?? id)}”`;
  const lowers = ({ byCents, byWeeks }) => byCents > 0 ? `${amount(byCents)}${byWeeks > 0 ? ` and ${plural(byWeeks, 'week')}` : ''} less` : 'No change in the amount yet';
  const [behind, again, missing, unplaced, proposals] = ['answer_changed', 'approve_again', 'in_no_story', 'answer_in_no_story', 'proposals_open'].map(code => attention.find(entry => entry.code === code));
  const named = ({ questionIds }) => asked.filter(({ id }) => questionIds.includes(id));
  const known = budget && safe && safe.amountCents > budget.amountCents, notes = attention.filter(entry => ![behind, again, missing, unplaced, proposals].includes(entry) && !forDeveloper.includes(entry.code) && entry.code !== 'after_deadline' && !(known && entry.code === 'over_budget'));
  const answersFit = fitsOnceAnswered({ budget, narrows: { answeredCents } });
  const steps = [
    ...(behind ? [behindStep(behind, title, refinement)] : []), ...(again ? [againStep(again, refinement, open)] : []), ...(missing ? [missingStep(missing, refinement)] : []), ...(unplaced ? [unplacedStep(named(unplaced), refinement)] : []),
    ...questions.map(entry => questionStep(entry, asked.find(question => question.id === entry.questionId), { open, language, effect: lowers(entry) })),
    ...(proposals ? [proposalsStep(named(proposals), refinement)] : []),
    ...(budget?.fit && !answersFit ? [fitStep(budget, refinement, dropped, said)] : []),
    ...notes.map(entry => [escape(attentionText(entry, titles)), '']),
    ...findOut.map(({ kind, storyId, amountCents }) => [kind === 'unclear' ? unclearStep(stories.find(story => story.id === storyId), title(storyId), { open, language }) : `Try ${title(storyId)} in a short test, because you finished little of this kind.`, `Now counted as ${amount(amountCents)}`]),
    ...(confirm ? [[`Let a developer give the hours of ${listed([...confirm.storyIds.slice(0, namesShown).map(title), ...(confirm.storyIds.length > namesShown ? [`${confirm.storyIds.length - namesShown} more`] : [])])}.`, lowers(confirm)]] : []),
  ];
  const checks = forDeveloper.flatMap(code => attention.filter(entry => entry.code === code)).map(entry => `<li>${escape(attentionText(entry, titles))}</li>`);
  return steps.length || checks.length ? card({ title: say === 'agree' ? 'What makes it safer' : 'What to do first', body: `${answersFit ? `<p class="estimate-answers-fit"><strong>Answer ${questions.length === 1 ? 'the question' : `the ${questions.length} questions`} below and it is ${amount(answeredCents)}, within the budget of ${amount(budget.amountCents)}.</strong></p>` : ''}${steps.length ? `<ol class="estimate-steps">${steps.map(([what, effect]) => `<li><div>${what}</div>${effect ? `<strong>${effect}</strong>` : ''}</li>`).join('')}</ol>${questions.length ? '<p class="meta">Each answer counts after the ones above it, and only if the work stays the same.</p>' : ''}` : ''}${checks.length ? `<details class="estimate-checks"><summary>${plural(checks.length, 'thing', 'things')} for a developer to look at, which can still change the amount</summary><ul class="refine-gaps">${checks.join('')}</ul></details>` : ''}` }) : '';
}

/** The ways to still make a deadline the time to agree to is after, or that there is none. */
function waysOut({ deadline, hoursPerWeek, paceBy }, titles) {
  if (deadline?.met !== false) return '';
  const { fits } = deadline, today = new Date().toISOString().slice(0, 10);
  const earlier = decimal(hoursPerWeek, 0), holds = paceBy === 'history' && deadline.hoursPerWeek <= Number(earlier);
  const ways = [
    ...(deadline.hoursPerWeek ? [holds ? `Keep ${deadline.hoursPerWeek} building hours free for it every week. Earlier projects got about ${earlier}, and some of them fewer.` : `Give it ${deadline.hoursPerWeek} building hours a week.`] : []), ...(deadline.startBy > today ? [`Start by ${day(deadline.startBy)}.`] : []),
    ...(fits.length ? [`Do it in two steps. Before that day: ${listed(fits.map(id => titles.get(id) ?? ''))}. The rest after it.`] : []),
  ];
  return ways.length ? `<div class="estimate-ways"><p><strong>To make ${day(deadline.on)}</strong></p><ul>${ways.map(way => `<li>${escape(way)}</li>`).join('')}</ul></div>` : '';
}

function deadlineText({ deadline, endsOn, startOn }) {
  if (!deadline) return endsOn ? `Starting on ${day(startOn)}, it is done by ${day(endsOn)}.` : 'Fill in a start or a deadline to see dates.';
  if (deadline.met === null) return `Start by ${day(deadline.startBy)} to be done before ${day(deadline.on)}.`;
  if (deadline.met) return `Done by ${day(endsOn)}, before the deadline of ${day(deadline.on)}.`;
  return `Done by ${day(endsOn)}, after the deadline of ${day(deadline.on)}.`;
}

function timelineSection(timeline, epics, language) {
  if (!timeline) return '';
  const titles = new Map(epics.map(epic => [epic.id, epic.title])), { weeks } = timeline;
  const until = week => timeline.startOn ? day(addDays(timeline.startOn, week * 7)) : `week ${week}`;
  const rows = timeline.phases.map(({ epicId, from, to, takeOverBy }) => `<li><span lang="${escape(language)}">${escape(titles.get(epicId) ?? '')}</span><svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect data-part="track" width="100" height="4"/>${takeOverBy >= from ? `<rect data-part="room" x="${((from - 1) / weeks * 100).toFixed(2)}" width="${((takeOverBy - from + 1) / weeks * 100).toFixed(2)}" height="4"/>` : ''}<rect x="${((from - 1) / weeks * 100).toFixed(2)}" width="${((to - from + 1) / weeks * 100).toFixed(2)}" height="4"/></svg><span class="meta">${from === to ? `week ${from}` : `week ${from} to ${to}`}</span>${timeline.roomWeeks ? `<span class="meta">${until(takeOverBy)}</span>` : ''}</li>`).join('');
  const room = timeline.roomWeeks ? `<p>There ${timeline.roomWeeks === 1 ? 'is' : 'are'} ${plural(timeline.roomWeeks, 'week')} of room, the light part of each line. Let agents build a part first, and have a developer take it over by the day on the right if it is not done. The time you agreed to then still fits, as long as the work goes as expected.</p>` : '';
  return section({ id: 'estimate-time', title: 'When it is done', description: deadlineText(timeline), body: `${room}<ul class="estimate-time">${timeline.roomWeeks ? '<li class="estimate-time-head"><span>Part</span><span></span><span>When</span><span>Take over by</span></li>' : ''}${rows}</ul>` });
}

function risksSection(risks, titles, language) {
  const said = text => `<span lang="${escape(language)}">${escape(text)}</span>`;
  const costs = ({ byCents, byWeeks }) => `${amount(byCents)}${byWeeks > 0 ? ` and ${plural(byWeeks, 'week')}` : ''}`;
  const look = hours => `Look into it first, about ${hoursText(hours)}. Agree now what the client gets when it does not work out.`;
  const rows = risks.map(risk => ({
    question: () => [risk.what, 'Nobody answered this yet.', `${costs(risk)} stay in the promise until then.`, `Ask the client. ${risk.proposal ? `Without an answer you build your own proposal: ${said(risk.proposal)}` : ''}`],
    unproven: () => [risk.what, 'It turns out harder. You finished little work of this kind.', `It can take ${costs(risk)} more.`, look(risk.lookHours)],
    outside: () => [risk.what, 'It does not do what you need, or access comes late.', `${costs(risk)} of work stand still.`, risk.firstStoryId ? `“${said(titles.get(risk.firstStoryId) ?? '')}” finds out, so build that first. Agree now what the client gets when it does not work out.` : look(risk.lookHours)],
  })[risk.kind]());
  return rows.length ? section({ id: 'estimate-risks', title: 'What can go wrong', description: 'The most expensive first. The amounts overlap, so do not add them up.', body: `<div class="table-wrap"><table class="table estimate-risks"><thead><tr><th scope="col">Risk</th><th scope="col">What it does</th><th scope="col">What to do about it</th></tr></thead><tbody>${rows.map(([what, why, effect, measure]) => `<tr><th scope="row">${said(what)}<span class="meta">${why}</span></th><td>${effect}</td><td>${measure}</td></tr>`).join('')}</tbody></table></div>` }) : '';
}

const euros = cents => cents === null ? '' : String(cents / 100);

function agencySide(model) {
  const { refinement, amount: view } = model;
  const { estimate: made, choices } = view;
  const titles = new Map(refinement.stories.map(story => [story.id, story.title]));
  const approved = refinement.stories.filter(inAmount);
  const coreButton = made.core && !choices.dropped.length ? callout({ tone: 'neutral', icon: 'coins', title: `The smallest version that works: ${amount(made.core.amountCents)}`, body: `<p>${plural(made.core.storyIds.length, 'story', 'stories')} instead of ${approved.length}, only what the goal cannot do without.</p>`, actions: button({ label: 'Show that version', size: 'sm', action: 'estimate-core' }) }) : choices.dropped.length ? callout({ tone: 'neutral', title: `${plural(choices.dropped.length, 'story is', 'stories are')} left out of this amount`, actions: button({ label: 'Put everything back', size: 'sm', action: 'estimate-all' }) }) : '';
  const epics = refinement.epics.map(epic => epicItem(epic, approved.filter(story => story.epicId === epic.id), model)).filter((_, index) => approved.some(story => story.epicId === refinement.epics[index].id)).join('');
  const extra = `<ul class="estimate-extra">${made.surcharges.map(entry => `<li><span>${escape(entry.name)}</span><span>${hoursText(entry.hours)} <span class="meta">${amount(entry.hours * view.rateCents)}</span></span></li>`).join('')}</ul>`;
  const terms = `<form data-form="estimate-terms" class="refine-details"><fieldset><div class="field"><label class="field-label" for="estimate-budget">Budget of the client</label><input id="estimate-budget" name="budgetCents" inputmode="decimal" placeholder="Not known" value="${euros(choices.budgetCents)}"></div><div class="field"><label class="field-label" for="estimate-pace">Building hours a week you can give it</label><input id="estimate-pace" name="hoursPerWeek" inputmode="decimal" placeholder="${made.timeline ? escape(decimal(made.timeline.hoursPerWeek, 0)) : 'Not known'}" value="${choices.hoursPerWeek ?? ''}"></div><div class="field"><label class="field-label" for="estimate-start">Start</label><input id="estimate-start" type="date" min="2000-01-01" name="startOn" value="${escape(choices.startOn ?? '')}"></div><div class="field"><label class="field-label" for="estimate-deadline">Has to be done before</label><input id="estimate-deadline" type="date" min="2000-01-01" name="deadlineOn" value="${escape(choices.deadlineOn ?? '')}"></div><div class="field"><label class="field-label" for="estimate-worth">Worth to the client per year, as they said</label><input id="estimate-worth" name="yearlyWorthCents" inputmode="decimal" placeholder="Not asked yet" value="${euros(choices.yearlyWorthCents)}"></div><div class="field"><label class="field-label" for="estimate-rate">Rate per hour</label><input id="estimate-rate" name="rateCents" inputmode="decimal" value="${euros(view.rateCents)}"></div><div class="field"><label class="field-label" for="estimate-excludes">Not included, one per line</label><textarea id="estimate-excludes" name="excludes" rows="3">${escape(made.excludes.join('\n'))}</textarea></div></fieldset></form>`;
  return `${amountBar(model)}${decision(model, titles)}${firstSteps(made, titles, refinement, model.open, choices.dropped)}<div class="refine-columns"><div class="refine-main">${section({ id: 'estimate-parts', title: 'What it buys', description: 'Switch a part off and the amount follows. Every amount includes the work around the building.', body: `<ul class="estimate-epics" lang="${escape(refinement.language)}">${epics}</ul>` })}${wishesBesideAmount(model)}${timelineSection(made.timeline, refinement.epics, refinement.language)}${risksSection(made.risks, titles, refinement.language)}${made.surcharges.length ? section({ id: 'estimate-around', title: 'Around the building', body: extra }) : ''}${made.open.length ? section({ id: 'estimate-open', title: 'Not settled yet', description: 'Counted in the amount, with extra room because the answer can still change the work.', body: disclosure({ id: 'waiting-stories', open: model.open.has('waiting-stories'), summary: plural(made.open.length, 'story', 'stories'), body: `<ul class="refine-points" lang="${escape(refinement.language)}">${made.open.map(entry => `<li><p><strong>${escape(entry.title)}</strong> ${amount(entry.amountCents)}</p>${refinement.stories.find(story => story.id === entry.storyId)?.outdated ? '<p class="meta" lang="en">Still goes by the old answer.</p>' : ''}${entry.questions.length ? `<p class="meta">${entry.questions.map(escape).join(' ')}</p>` : ''}</li>`).join('')}</ul>` }) }) : ''}</div><div class="refine-side">${coreButton}${card({ title: 'What you decide', body: `${heardList(refinement.heard, choices, refinement.language)}${terms}` })}</div></div>`;
}

/** The amount for the approved Stories, with a switch for every part, or what is still missing for one. */
export function estimatePage(model) {
  const { amount: view, amountError, refinement, side } = model;
  if (amountError) return callout({ tone: 'danger', title: 'Could not work out the amount', body: `<p>${escape(amountError)}</p>`, actions: button({ label: 'Try again', action: 'refine-reload' }) });
  if (!view) return skeleton({ rows: 4 });
  if (!view.ready) return notYet(view, refinement, model.admin);
  if (!view.mayEdit) return `<div class="refine-tools-end">${button({ label: 'Save as PDF', icon: 'download', action: 'estimate-print' })}</div>${clientSide(view.offer, view.payback, refinement.language)}`;
  const priced = view.choices.laterPrices || view.estimate.wishes?.some(price => !price.uncertain && price.byCents > 0 && refinement.wishes?.find(wish => wish.id === price.id)?.state === 'later');
  return side === 'client' ? `<div class="refine-tools-end">${button({ label: 'Back to our own view', icon: 'back', action: 'estimate-side' })}${priced ? button({ label: view.choices.laterPrices ? 'Hide what a later wish costs' : 'Show what a later wish costs', action: 'estimate-later-prices', data: { show: String(!view.choices.laterPrices) } }) : ''}${button({ label: 'Copy as text', icon: 'copy', action: 'estimate-copy' })}${button({ label: 'Save as PDF', variant: 'primary', icon: 'download', action: 'estimate-print' })}</div>${clientSide(view.offer, view.payback, refinement.language)}` : `<div class="estimate-own">${agencySide(model)}</div>`;
}

/** An amount or a number of hours as somebody typed it, also with a decimal comma or thousands points. Null when empty, NaN when it is no number. */
export function typedNumber(text) {
  const plain = String(text ?? '').replace(/[€\s]/g, '');
  if (!plain) return null;
  const mark = /[.,](?=\d{1,2}$)/.exec(plain);
  const [whole, part = ''] = mark ? [plain.slice(0, mark.index), plain.slice(mark.index + 1)] : [plain];
  return /^\d{1,3}(?:[.,]?\d{3})*$|^\d+$/.test(whole) ? Number(`${whole.replace(/[.,]/g, '')}.${part || 0}`) : Number.NaN;
}
