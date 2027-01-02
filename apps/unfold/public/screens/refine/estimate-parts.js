import { escape } from '../../core/dom.js';
import { button, columns, disclosure, dl, field, form, row, rows, section, spanList, stack, toggleInput } from '../../core/ui.js';
import { decimal, plural } from '../../core/format.js';
import { heardFields } from '../../core/refine-heard.js';
import { amount, hoursText } from '../../core/refine-money.js';
import { inAmount } from '../../core/refine-scope.js';
import { day } from '../../core/refine-verdict.js';
import { inTheirWords, namesOf, useTheirs } from './estimate-steps.js';
import { wordsOf } from './evidence.js';

const addDays = (date, days) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
const share = value => `${Math.round(value * 100)}% of the amount`;
const partSwitch = ({ id, kind, on, label }) => toggleInput({ id: `in-${id}`, kind: 'switch', checked: on, data: { [kind]: id }, attrs: { 'aria-label': `${label} in the amount` } });

function whyText(own) {
  if (own.basis === 'person') return `${own.givenBy} gave these hours, set right for how such hours turned out before.`;
  return own.pieces ? `The average of ${plural(own.pieces, 'finished piece')} of this kind, set right for the size.` : 'There is no finished work of this kind, so this is the average of all work.';
}

/** Where the hours of a Story come from, with the field to give your own. */
function whyPart(story, own, { choices }, open) {
  const id = `why-${story.id}`, compared = own.comparables.map(entry => `<li>${escape(entry.title)} <span class="meta">expected ${hoursText(entry.estimated)}, took ${hoursText(entry.spent)}</span></li>`).join('');
  const giveOwn = form({ name: 'estimate-hours', compact: true, fields: [`<input type="hidden" name="id" value="${escape(story.id)}">`, field({ id: `hours-${story.id}`, name: 'hours', label: 'Your hours', inputmode: 'decimal', width: 'xs', value: choices.given[story.id]?.hours })], actions: button({ label: 'Use these', type: 'submit' }) });
  return disclosure({ id, plain: true, open: open.has(id), summary: 'Why', body: stack([`<p>${escape(whyText(own))} Between ${hoursText(own.hours.low)} and ${hoursText(own.hours.high)}.</p>`, compared ? `<ul>${compared}</ul>` : '', giveOwn]) });
}

function storyLine(story, { refinement, amount: view, open }) {
  const { estimate: made, choices } = view, off = choices.dropped.includes(story.id), own = made.stories.find(entry => entry.storyId === story.id);
  const meta = off || !own ? '' : made.open.some(entry => entry.storyId === story.id) ? 'Waits for an answer' : story.state === 'approved' ? '' : 'Not approved again yet';
  return row({ title: story.title, titleHtml: wordsOf(refinement)(story.title), meta: [own && !off ? hoursText(own.hours.expected) : '', meta], time: off ? 'Left out' : own ? amount(own.amountCents) : '', controls: partSwitch({ id: story.id, kind: 'estimateStory', on: !off, label: story.title }), extra: own ? whyPart(story, own, view, open) : '' });
}

function epicLine(epic, stories, model) {
  const { refinement, amount: { estimate: made, choices }, open } = model, words = wordsOf(refinement), id = `estimate-${epic.id}`;
  const choice = made.epics.find(entry => entry.epicId === epic.id), counted = stories.filter(story => !choices.dropped.includes(story.id)), on = counted.length > 0;
  const old = on && stories.some(story => story.outdated), allWait = counted.every(story => made.open.some(entry => entry.storyId === story.id));
  const waits = on && allWait ? old ? 'Goes by an old answer' : 'Waits for an answer' : '';
  const needed = (choice?.neededBy ?? []).map(storyId => refinement.stories.find(story => story.id === storyId)?.title).filter(Boolean);
  return row({ id, title: epic.title, titleHtml: words(epic.title), textHtml: words(epic.outcome), meta: [choice ? share(choice.share) : '', waits, needed.length ? `Also needed by ${namesOf(needed, title => `“${words(title)}”`)}` : ''], time: choice ? `<strong>${amount(choice.amountCents)}</strong>` : on ? '' : 'Left out', controls: partSwitch({ id: epic.id, kind: 'estimateEpic', on, label: epic.title }), expand: { action: 'refine-unfold', data: { id }, label: `The stories of ${epic.title}` }, open: open.has(id), more: open.has(id) ? rows(stories.map(story => storyLine(story, model))) : '' });
}

/** The smallest version that works, or the way back to everything. */
function versionLine({ amount: { estimate: made, choices } }, approved) {
  const { length } = choices.dropped;
  if (length) return row({ icon: 'undo', title: `${plural(length, 'story is', 'stories are')} left out of this amount`, controls: button({ label: 'Put everything back', size: 'sm', action: 'estimate-all' }) });
  return made.core ? row({ icon: 'coins', title: `The smallest version that works: ${amount(made.core.amountCents)}`, text: `${plural(made.core.storyIds.length, 'story', 'stories')} instead of ${approved.length}, only what the goal cannot do without.`, controls: button({ label: 'Show that version', size: 'sm', action: 'estimate-core' }) }) : '';
}

/** What the amount buys, part by part, each with a switch that takes it out. */
export function partsSection(model) {
  const approved = model.refinement.stories.filter(inAmount), lines = model.refinement.epics.map(epic => [epic, approved.filter(story => story.epicId === epic.id)]).filter(([, stories]) => stories.length).map(([epic, stories]) => epicLine(epic, stories, model));
  return section({ id: 'estimate-parts', title: 'What it buys', description: 'Switch a part off and the amount follows. Every amount includes its share of the work besides building.', body: stack([rows(lines, { framed: true }), rows([versionLine(model, approved)])]) });
}

/** What the client said about time and money, each to take over with one press. */
function heardRows({ heard = [], language }, choices, words) {
  return heard.map(entry => {
    const { name, field: at, take, read } = heardFields[entry.about], value = take(entry), used = value !== null && choices[at] === value;
    return row({ title: entry.firm ? name : `${name}, not settled yet`, textHtml: words(entry.says), meta: used ? `Uses ${read(value)}` : '', extra: inTheirWords(entry, language), controls: value === null || used ? '' : useTheirs(entry.about, value) });
  });
}

const euros = cents => cents === null ? '' : String(cents / 100);

/** What a person decides about the amount: the terms, beside what the client said about them. */
export function termsSection({ refinement, amount: { estimate: made, choices, rateCents } }) {
  const said = heardRows(refinement, choices, wordsOf(refinement)), date = (id, name, label, value) => field({ id, name, label, type: 'date', min: '2000-01-01', value: value ?? '' });
  const fields = [
    field({ id: 'estimate-budget', name: 'budgetCents', label: 'Budget of the client', type: 'money', currency: '€', inputmode: 'decimal', placeholder: 'Not known', value: euros(choices.budgetCents) }),
    field({ id: 'estimate-rate', name: 'rateCents', label: 'Rate per hour', type: 'money', currency: '€', inputmode: 'decimal', value: euros(rateCents) }),
    date('estimate-start', 'startOn', 'Start', choices.startOn), date('estimate-deadline', 'deadlineOn', 'Has to be done before', choices.deadlineOn),
    field({ id: 'estimate-pace', name: 'hoursPerWeek', label: 'Building hours a week you can give it', inputmode: 'decimal', placeholder: made.timeline ? decimal(made.timeline.hoursPerWeek, 0) : 'Not known', value: choices.hoursPerWeek ?? '' }),
    field({ id: 'estimate-worth', name: 'yearlyWorthCents', label: 'Worth to the client per year, as they said', type: 'money', currency: '€', inputmode: 'decimal', placeholder: 'Not asked yet', value: euros(choices.yearlyWorthCents) }),
  ];
  const excludes = field({ id: 'estimate-excludes', name: 'excludes', label: 'Not included, one per line', type: 'textarea', rows: 3, value: made.excludes.join('\n') });
  return section({ id: 'estimate-terms', title: 'What you decide', body: stack([said.length ? rows(said, { framed: true, label: 'What the client said about time and money' }) : '', form({ name: 'estimate-terms', label: 'What you decide', fields: [columns(fields), excludes] })], { gap: 'lg' }) });
}

function deadlineText({ deadline, endsOn, startOn }) {
  if (!deadline) return endsOn ? `Starting on ${day(startOn)}, it is done by ${day(endsOn)}.` : 'Fill in a start or a deadline to see dates.';
  if (deadline.met === null) return `Start by ${day(deadline.startBy)} to be done before ${day(deadline.on)}.`;
  return deadline.met ? `Done by ${day(endsOn)}, before the deadline of ${day(deadline.on)}.` : `Done by ${day(endsOn)}, after the deadline of ${day(deadline.on)}.`;
}

/** The parts in the order they are built, on one stretch of time. */
export function timeSection({ refinement, amount: { estimate: { timeline } } }) {
  if (!timeline) return '';
  const { weeks, roomWeeks } = timeline, titles = new Map(refinement.epics.map(epic => [epic.id, epic.title]));
  const until = week => timeline.startOn ? day(addDays(timeline.startOn, week * 7)) : `week ${week}`;
  const lines = timeline.phases.map(({ epicId, from, to, takeOverBy }) => ({ label: titles.get(epicId) ?? '', lang: refinement.language, from, to, room: takeOverBy, text: from === to ? `week ${from}` : `week ${from} to ${to}`, until: roomWeeks ? until(takeOverBy) : undefined }));
  const room = roomWeeks ? `<p>There ${roomWeeks === 1 ? 'is' : 'are'} ${plural(roomWeeks, 'week')} of room, the light part of each line. Let agents build a part first, and have a developer take it over by the day on the right if it is not done. The time you agreed to then still fits, as long as the work goes as expected.</p>` : '';
  return section({ id: 'estimate-time', title: 'When it is done', description: deadlineText(timeline), body: stack([room, spanList(lines, { of: weeks, label: 'When each part is built', heads: ['Part', 'When', 'Take over by'] })]) });
}

/** What can go wrong, the most expensive first, each with what to do about it. */
export function risksSection({ refinement, amount: { estimate: { risks } } }, titles) {
  if (!risks.length) return '';
  const words = wordsOf(refinement), costs = ({ byCents, byWeeks }) => `${amount(byCents)}${byWeeks > 0 ? ` and ${plural(byWeeks, 'week')}` : ''}`;
  const look = hours => `Look into it first, about ${hoursText(hours)}. Agree now what the client gets when it does not work out.`;
  const told = {
    question: risk => ['Nobody answered this yet.', `${costs(risk)} stay in the promise until then.`, `Ask the client. ${risk.proposal ? `Without an answer you build your own proposal: ${words(risk.proposal)}` : ''}`],
    unproven: risk => ['It turns out harder. You finished little work of this kind.', `It can take ${costs(risk)} more.`, look(risk.lookHours)],
    outside: risk => ['It does not do what you need, or access comes late.', `${costs(risk)} of work stand still.`, risk.firstStoryId ? `“${words(titles.get(risk.firstStoryId) ?? '')}” finds out, so build that first. Agree now what the client gets when it does not work out.` : look(risk.lookHours)],
  };
  const lines = risks.map(risk => { const [why, effect, measure] = told[risk.kind](risk); return row({ title: risk.what, titleHtml: words(risk.what), textHtml: `${why} ${effect}`, extra: `<p>${measure}</p>` }); });
  return section({ id: 'estimate-risks', title: 'What can go wrong', description: 'The most expensive first. The amounts overlap, so do not add them up.', body: rows(lines, { framed: true }) });
}

/** The work besides building. */
export const aroundSection = ({ amount: { estimate: { surcharges }, rateCents } }) => surcharges.length ? section({ id: 'estimate-around', title: 'Besides building', body: dl(surcharges.map(entry => [entry.name, `${hoursText(entry.hours)}, ${amount(entry.hours * rateCents)}`]), { rows: true }) }) : '';

/** The Stories in the amount whose answer can still change the work. */
export function openSection({ refinement, amount: { estimate: made }, open }) {
  const words = wordsOf(refinement);
  const line = entry => row({ title: entry.title, titleHtml: words(entry.title), text: refinement.stories.find(story => story.id === entry.storyId)?.outdated ? 'Still goes by the old answer.' : '', meta: entry.questions.map(words), time: amount(entry.amountCents) });
  return made.open.length ? section({ id: 'waiting-stories', title: 'Not settled yet', count: made.open.length, description: 'Counted in the amount, with extra room because the answer can still change the work.', fold: true, action: '', open: open.has('waiting-stories'), body: rows(made.open.map(line)) }) : '';
}
