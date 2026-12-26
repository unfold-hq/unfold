import { escape } from './dom.js';
import { namedDate, decimal, formatLocale, listed, plural } from './format.js';
import { badge, button, callout, card, disclosure, emptyState, section, skeleton } from './ui.js';

const amount = cents => new Intl.NumberFormat(formatLocale() === 'nl' ? 'nl-NL' : undefined, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(cents / 100);
const hoursText = hours => `${decimal(hours, hours < 10 ? 1 : 0)} h`;
const day = date => namedDate(`${date}T12:00`);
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
    stories_waiting: () => `${plural(entry.count, 'story is', 'stories are')} not approved yet, so they are not in the amount.`,
    hours_not_confirmed: () => `Nobody confirmed the hours of ${entry.count} of ${plural(entry.of, 'story', 'stories')}. They come from comparable work.`,
    hours_outdated: () => `The text of ${names(entry.storyIds)} changed since somebody gave hours, so those no longer count.`,
    criteria_disagree: () => `The number of checks does not fit the hours of ${names(entry.storyIds)}. Look at ${entry.storyIds.length === 1 ? 'it' : 'them'} again.`,
    outside_system: () => `${names(entry.storyIds)} ${entry.storyIds.length === 1 ? 'names' : 'name'} an outside system but ${entry.storyIds.length === 1 ? 'counts' : 'count'} as ordinary work. Connecting to a system or writing to it usually takes longer, so check the kind.`,
    needs_dropped_story: () => `${names(entry.storyIds)} cannot work without something you left out.`,
    every_story_open: () => 'Every story waits for an answer, so there is no amount yet. Settle the questions first.',
    after_deadline: () => `The work ends on ${day(entry.endsOn)}, after the deadline of ${day(entry.deadlineOn)}.`,
    cut_finer: () => `Counted by checks, this comes to about ${amount(entry.checksCents)}. The stories may be cut finer than your finished work, and then the amount is too high. Put small ones together, or have a developer give the hours.`,
    over_budget: () => `The expected amount is ${amount(entry.byCents)} above the budget.`,
  }[entry.code]?.() ?? '';
}

const words = {
  nl: { locale: 'nl-NL', expect: 'Wij verwachten', costs: 'Het kost', to: 'tot', buys: 'Daarvoor krijgt u', assumes: 'Waar wij van uitgaan', open: 'Nog open, en van invloed op het bedrag', out: 'Niet inbegrepen', later: 'Bewust niet in deze versie', for: 'Voor', ask: 'Wat vindt u daarvan?', waits: 'Het bedrag volgt zodra de vragen hieronder beantwoord zijn.', nothing: 'Er is nog niets gekozen.', week: 'week', weeks: 'weken', takes: weeks => `Klaar binnen ${weeks}`, between: (from, to) => `van ${from} tot ${to}`, earned: 'Terugverdiend in', month: 'maand', months: 'maanden', basis: 'met wat u zelf noemde als opbrengst per jaar' },
  en: { locale: 'en-IE', expect: 'We expect', costs: 'It costs', to: 'to', buys: 'For that you get', assumes: 'What we go by', open: 'Still open, and able to move the amount', out: 'Not included', later: 'Left out of this version on purpose', for: 'For', ask: 'What do you think?', waits: 'The amount follows once the questions below are answered.', nothing: 'Nothing is chosen yet.', week: 'week', weeks: 'weeks', takes: weeks => `Done within ${weeks}`, between: (from, to) => `from ${from} to ${to}`, earned: 'Earned back in', month: 'month', months: 'months', basis: 'from what you said it brings in per year' },
};
const inLanguage = language => {
  const say = words[language] ?? words.en, { locale } = say;
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }), day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const span = (low, high, one, many) => `${low === high ? low : `${low} ${say.to} ${high}`} ${high === 1 ? one : many}`;
  return {
    say, sum: ({ low, high }) => low === high ? money.format(low / 100) : `${money.format(low / 100)} ${say.to} ${money.format(high / 100)}`,
    takes: ({ weeks, startOn, endsOn }) => weeks ? `${say.takes(span(weeks, weeks, say.week, say.weeks))}${startOn && endsOn ? `, ${say.between(day.format(new Date(startOn)), day.format(new Date(endsOn)))}` : ''}` : '',
    when: ({ from, to }) => from ? from === to ? `${say.week} ${from}` : `${say.week} ${from} ${say.to} ${to}` : '',
    earned: ({ soonest, latest }) => `${say.earned} ${span(soonest, latest, say.month, say.months)}, ${say.basis}`,
  };
};

/** What the client sees, all of it in the client's language: the amount, how long it takes, what it buys, what it goes by and what is not in it. */
function clientSide(offer, payback, language) {
  const { say, sum: total, takes, when, earned } = inLanguage(language);
  const known = Boolean(words[language]);
  const parts = offer.parts.map(part => `<li><p><strong>${escape(part.title)}</strong></p>${part.from ? `<span class="meta">${escape(when(part))}</span>` : ''}<p>${escape(part.outcome)}</p></li>`).join('');
  const list = (title, entries) => entries.length ? `<div class="refine-part"><h3>${escape(title)}</h3><ul>${entries.map(entry => `<li>${entry}</li>`).join('')}</ul></div>` : '';
  return `<article class="estimate-client" lang="${escape(known ? language : 'en')}"><header><p class="estimate-client-name">${escape(offer.name)}${offer.client && offer.client !== offer.name ? ` · ${say.for} ${escape(offer.client)}` : ''}</p>${offer.amountCents ? `<p class="estimate-amount">${total(offer.amountCents)}</p>` : `<p class="estimate-client-waits">${offer.open.length ? say.waits : say.nothing}</p>`}${offer.weeks ? `<p class="estimate-client-takes">${escape(takes(offer))}</p>` : ''}${payback ? `<p class="meta">${escape(earned(payback))}</p>` : ''}</header>${parts ? `<div class="refine-part"><h3>${say.buys}</h3><ul class="estimate-client-parts">${parts}</ul></div>` : ''}${list(say.assumes, offer.assumes.map(entry => `${escape(entry.ask)} <strong>${escape(entry.answer)}</strong>`))}${list(say.open, offer.open.map(escape))}${list(say.later, offer.later.map(escape))}${list(say.out, offer.excludes.map(escape))}</article>`;
}

const toggle = ({ on, label, action, data }) => `<button type="button" role="switch" class="estimate-switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${escape(label)}" data-action="${action}" data-id="${escape(data)}"><span></span></button>`;

function storyRow(story, made, { choices }, open) {
  const off = choices.dropped.includes(story.id);
  const own = made.stories.find(entry => entry.storyId === story.id);
  const why = own ? disclosure({ id: `why-${story.id}`, plain: true, open: open.has(`why-${story.id}`), summary: 'Why', body: `<p>${own.basis === 'person' ? `${escape(own.givenBy)} gave these hours, set right for how such hours turned out before.` : own.pieces ? `The average of ${plural(own.pieces, 'finished piece')} of this kind, set right for the size.` : 'There is no finished work of this kind, so this is the average of all work.'} Between ${hoursText(own.hours.low)} and ${hoursText(own.hours.high)}.</p>${own.comparables.length ? `<ul>${own.comparables.map(entry => `<li>${escape(entry.title)} <span class="meta">expected ${hoursText(entry.estimated)}, took ${hoursText(entry.spent)}</span></li>`).join('')}</ul>` : ''}<form data-form="estimate-hours" class="refine-own"><input type="hidden" name="id" value="${story.id}"><label for="hours-${story.id}">Your hours</label><input id="hours-${story.id}" name="hours" inputmode="decimal" size="5" value="${choices.given[story.id] ? escape(String(choices.given[story.id].hours)) : ''}">${button({ label: 'Use these', size: 'sm', type: 'submit' })}</form>` }) : '';
  return `<li class="${off ? 'off' : ''}">${toggle({ on: !off, label: `${story.title} in the amount`, action: 'estimate-story', data: story.id })}<div class="estimate-story"><p>${escape(story.title)}</p>${why}</div><span class="estimate-hours">${off ? 'Left out' : own ? `${hoursText(own.hours.expected)}${made.open.some(entry => entry.storyId === story.id) ? ' <span class="meta">waits</span>' : ''} <span class="meta">${amount(own.amountCents)}</span>` : ''}</span></li>`;
}

function epicItem(epic, stories, model) {
  const { estimate: made, choices } = model.amount;
  const choice = made.epics.find(entry => entry.epicId === epic.id);
  const on = stories.some(story => !choices.dropped.includes(story.id));
  const titles = new Map(model.refinement.stories.map(story => [story.id, story.title]));
  return `<li class="estimate-epic${on ? '' : ' off'}">${toggle({ on, label: `${epic.title} in the amount`, action: 'estimate-epic', data: epic.id })}<details id="estimate-${epic.id}"${model.open.has(`estimate-${epic.id}`) ? ' open' : ''}><summary><span class="estimate-epic-title">${escape(epic.title)}</span><span class="estimate-epic-amount">${choice ? `${amount(choice.amountCents)} <span class="meta">${share(choice.share)}</span>` : on ? badge({ tone: 'attention', label: 'Waits for an answer' }) : 'Left out'}</span>${choice ? `<span class="estimate-share" aria-hidden="true"><svg viewBox="0 0 100 4" preserveAspectRatio="none"><rect width="${Math.max(0.5, choice.share * 100).toFixed(1)}" height="4" rx="1"/></svg></span>` : ''}</summary><p class="meta">${escape(epic.outcome)}${choice?.neededBy.length ? ` Also needed by ${escape(listed(choice.neededBy.map(id => titles.get(id)).filter(Boolean)))}.` : ''}</p><ul class="estimate-stories">${stories.map(story => storyRow(story, made, model.amount, model.open)).join('')}</ul></details></li>`;
}

const readiness = {
  agree: { tone: 'success', glyph: 'check', label: 'You can agree to this amount' },
  settle_first: { tone: 'attention', glyph: 'alert', label: 'Settle a few things before you agree' },
  above_budget: { tone: 'danger', glyph: 'alert', label: 'Not for this budget' },
  find_out_first: { tone: 'danger', glyph: 'alert', label: 'Too uncertain to agree to yet' },
};
const tenths = holds => holds < 0.05 ? 'fewer than 1 in 10' : holds > 0.95 ? 'more than 9 in 10' : `about ${Math.round(holds * 10)} in 10`;
const riskParts = [['expected', 'What we expect it to cost'], ['open', 'Questions nobody answered yet'], ['unconfirmed', 'Hours no developer looked at'], ['rest', 'What can still turn out differently']];

function riskBar({ amountCents, parts }) {
  const shown = riskParts.filter(([key]) => parts[key] > 0);
  let from = 0;
  const bars = shown.map(([key]) => { const width = parts[key] / amountCents * 100, bar = `<rect data-part="${key}" x="${from.toFixed(2)}" width="${Math.max(0, width - 0.4).toFixed(2)}" height="4"/>`; from += width; return bar; }).join('');
  return `<div class="estimate-risk"><svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">${bars}</svg><ul>${shown.map(([key, label]) => `<li><span class="estimate-key" data-part="${key}" aria-hidden="true"></span><span>${label}</span><strong>${amount(parts[key])}</strong></li>`).join('')}</ul></div>`;
}

const pastText = past => past ? `On ${past.within} of your ${plural(past.of, 'finished project')} this would have been enough.` : 'About eight in ten comparable projects are meant to stay inside it.';
const budgetText = ({ amountCents, holds }) => `If you agree to ${amount(amountCents)}, ${tenths(holds)} comparable projects would cost less.`;

function decision(model) {
  const { estimate: made, offer, payback, rateCents } = model.amount;
  const verdict = readiness[made.readiness.say], { safe, timeline } = made;
  const risky = made.readiness.say === 'find_out_first';
  const named = offer.amountCents && offer.amountCents.low === offer.amountCents.high;
  const figures = `<div class="estimate-figure"><p class="overline">${named ? 'The amount to agree to' : 'What it will probably cost'}</p><p class="estimate-amount">${sum(offer)}</p>${offer.amountCents ? `<p class="meta">Expected ${amount(made.amountCents.expected)}, ${hoursText(made.hours.expected)} at ${amount(rateCents)} an hour${payback ? ` · earned back in ${months(payback)}` : ''}</p>` : ''}</div>${timeline ? `<div class="estimate-figure"><p class="overline">The time to agree to</p><p class="estimate-amount">${timeline.endsOn ? day(timeline.endsOn) : plural(timeline.weeks, 'week')}</p><p class="meta">${timeline.endsOn ? `${plural(timeline.weeks, 'week')}. ` : ''}Expected ${timeline.expectedOn ? day(timeline.expectedOn) : plural(timeline.expectedWeeks, 'week')} at ${decimal(timeline.hoursPerWeek, 0)} building hours a week${timeline.paceBy === 'history' ? ', as earlier projects got' : ''}</p></div>` : ''}`;
  const lead = safe ? `<p>${risky ? `With every risk in it, it would be ${amount(safe.amountCents)}. ` : ''}${pastText(safe.past)}${made.budget ? ` ${budgetText(made.budget)}` : ''}</p>${riskBar(safe)}` : '';
  return `<div class="estimate-total" aria-live="polite">${badge(verdict)}<div class="estimate-figures">${figures}</div>${lead}<div class="refine-tools-end">${button({ label: 'See what the client sees', icon: 'eye', action: 'estimate-side' })}${button({ label: 'Copy for the client', icon: 'copy', action: 'estimate-copy' })}${offer.amountCents && safe ? button({ label: named ? 'Give the client a range' : 'Give the client one amount', action: 'estimate-as', data: { as: named ? 'range' : 'amount' } }) : ''}</div></div>`;
}

function surerCard({ readiness: { say, findOut }, narrows: { questions, confirm } }, titles) {
  const title = id => `“${escape(titles.get(id) ?? id)}”`;
  const lowers = ({ byCents, byWeeks }) => byCents > 0 ? `lowers the amount by about ${amount(byCents)}${byWeeks > 0 ? ` and the time by ${plural(byWeeks, 'week')}` : ''}, if the work stays the same` : 'settles the work that waits for it';
  const steps = [
    ...questions.map((entry, index) => [escape(entry.ask), `${index ? 'After that, an answer' : 'An answer'} ${lowers(entry)}.`]),
    ...findOut.map(({ kind, storyId, amountCents }) => kind === 'unclear' ? [`Find out what ${title(storyId)} has to do`, `Now counted as ${amount(amountCents)}.`] : [`Try ${title(storyId)} in a short test first`, `You finished little work of this kind. Now counted as ${amount(amountCents)}.`]),
    ...(confirm ? [[`Have a developer confirm the hours of ${listed(confirm.storyIds.map(title))}`, `Together that ${lowers(confirm)}.`]] : []),
  ];
  return steps.length ? card({ title: say === 'find_out_first' ? 'Find this out first' : say === 'settle_first' ? 'Settle this first' : 'Make it surer', body: `<ol class="refine-points">${steps.map(([what, effect]) => `<li><p><strong>${what}</strong></p><p class="meta">${effect}</p></li>`).join('')}</ol>` }) : '';
}

function deadlineText({ deadline, endsOn, startOn }, titles) {
  if (!deadline) return endsOn ? `Starting on ${day(startOn)}, it is done by ${day(endsOn)}.` : 'Fill in a start or a deadline to see dates.';
  if (deadline.met === null) return `Start by ${day(deadline.startBy)} to be done before ${day(deadline.on)}.`;
  if (deadline.met) return `Done by ${day(endsOn)}, before the deadline of ${day(deadline.on)}.`;
  const ways = [...(deadline.hoursPerWeek ? [`give it ${deadline.hoursPerWeek} building hours a week`] : []), ...(deadline.startBy > new Date().toISOString().slice(0, 10) ? [`start by ${day(deadline.startBy)}`] : [])];
  return `Done by ${day(endsOn)}, after the deadline of ${day(deadline.on)}.${ways.length ? ` To make it, ${ways.join(', or ')}.` : ''}${deadline.fits.length ? ` Before that day you can agree to ${listed(deadline.fits.map(id => titles.get(id) ?? ''))}.` : ''}`;
}

function timelineSection(timeline, epics, language) {
  if (!timeline) return '';
  const titles = new Map(epics.map(epic => [epic.id, epic.title])), { weeks } = timeline;
  const until = week => timeline.startOn ? day(addDays(timeline.startOn, week * 7)) : `the end of week ${week}`;
  const rows = timeline.phases.map(({ epicId, from, to, takeOverBy }) => `<li><span lang="${escape(language)}">${escape(titles.get(epicId) ?? '')}</span><svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect data-part="track" width="100" height="4"/><rect x="${((from - 1) / weeks * 100).toFixed(2)}" width="${((to - from + 1) / weeks * 100).toFixed(2)}" height="4"/></svg><span class="meta">${from === to ? `week ${from}` : `week ${from} to ${to}`}</span>${timeline.roomWeeks ? `<span class="meta">${until(takeOverBy)}</span>` : ''}</li>`).join('');
  const room = timeline.roomWeeks ? `<p>There ${timeline.roomWeeks === 1 ? 'is' : 'are'} ${plural(timeline.roomWeeks, 'week')} of room. Let agents build a part first, and have a developer take it over by the day on the right if it is not done. The time you agreed to then still fits, as long as the work goes as expected.</p>` : '';
  return section({ id: 'estimate-time', title: 'When it is done', description: deadlineText(timeline, titles), body: `${room}<ul class="estimate-time">${timeline.roomWeeks ? '<li class="estimate-time-head"><span>Part</span><span></span><span>When</span><span>Take over by</span></li>' : ''}${rows}</ul>` });
}

const euros = cents => cents === null ? '' : String(cents / 100);

function agencySide(model) {
  const { refinement, amount: view } = model;
  const { estimate: made, choices } = view;
  const titles = new Map(refinement.stories.map(story => [story.id, story.title]));
  const approved = refinement.stories.filter(story => story.state === 'approved');
  const notes = made.attention.map(entry => attentionText(entry, titles)).filter(Boolean);
  const coreButton = made.core && !choices.dropped.length ? callout({ tone: 'neutral', icon: 'coins', title: `The smallest version that works: ${amount(made.core.amountCents.low)} to ${amount(made.core.amountCents.high)}`, body: `<p>${plural(made.core.storyIds.length, 'story', 'stories')} instead of ${approved.length}, only what the goal cannot do without.</p>`, actions: button({ label: 'Show that version', size: 'sm', action: 'estimate-core' }) }) : choices.dropped.length ? callout({ tone: 'neutral', title: `${plural(choices.dropped.length, 'story is', 'stories are')} left out of this amount`, actions: button({ label: 'Put everything back', size: 'sm', action: 'estimate-all' }) }) : '';
  const epics = refinement.epics.map(epic => epicItem(epic, approved.filter(story => story.epicId === epic.id), model)).filter((_, index) => approved.some(story => story.epicId === refinement.epics[index].id)).join('');
  const extra = `<ul class="estimate-extra">${made.surcharges.map(entry => `<li><span>${escape(entry.name)}</span><span>${hoursText(entry.hours)} <span class="meta">${amount(entry.hours * view.rateCents)}</span></span></li>`).join('')}</ul>`;
  const terms = `<form data-form="estimate-terms" class="refine-details"><fieldset><div class="field"><label class="field-label" for="estimate-budget">Budget of the client</label><input id="estimate-budget" name="budgetCents" inputmode="decimal" placeholder="Not known" value="${euros(choices.budgetCents)}"></div><div class="field"><label class="field-label" for="estimate-pace">Building hours a week you can give it</label><input id="estimate-pace" name="hoursPerWeek" inputmode="decimal" placeholder="${made.timeline ? escape(decimal(made.timeline.hoursPerWeek, 0)) : 'Not known'}" value="${choices.hoursPerWeek ?? ''}"></div><div class="field"><label class="field-label" for="estimate-start">Start</label><input id="estimate-start" type="date" name="startOn" value="${escape(choices.startOn ?? '')}"></div><div class="field"><label class="field-label" for="estimate-deadline">Has to be done before</label><input id="estimate-deadline" type="date" name="deadlineOn" value="${escape(choices.deadlineOn ?? '')}"></div><div class="field"><label class="field-label" for="estimate-worth">Worth to the client per year, as they said</label><input id="estimate-worth" name="yearlyWorthCents" inputmode="decimal" placeholder="Not asked yet" value="${euros(choices.yearlyWorthCents)}"></div><div class="field"><label class="field-label" for="estimate-rate">Rate per hour</label><input id="estimate-rate" name="rateCents" inputmode="decimal" value="${euros(view.rateCents)}"></div><div class="field"><label class="field-label" for="estimate-excludes">Not included, one per line</label><textarea id="estimate-excludes" name="excludes" rows="3">${escape(made.excludes.join('\n'))}</textarea></div></fieldset></form>`;
  return `${decision(model)}${notes.length ? callout({ tone: 'attention', title: 'Look at this before it goes out', body: `<ul class="refine-gaps">${notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` }) : ''}<div class="refine-columns"><div class="refine-main">${section({ id: 'estimate-parts', title: 'What it buys', description: 'Switch a part off and the amount follows. Every amount includes the work around the building.', body: `<ul class="estimate-epics" lang="${escape(refinement.language)}">${epics}</ul>` })}${timelineSection(made.timeline, refinement.epics, refinement.language)}${made.surcharges.length ? section({ id: 'estimate-around', title: 'Around the building', body: extra }) : ''}${made.open.length ? section({ id: 'estimate-open', title: 'Waits for an answer', description: 'Not in what we expect it to cost, but in the amount to agree to.', body: disclosure({ id: 'waiting-stories', open: model.open.has('waiting-stories'), summary: plural(made.open.length, 'story', 'stories'), body: `<ul class="refine-points" lang="${escape(refinement.language)}">${made.open.map(entry => `<li><p><strong>${escape(entry.title)}</strong> ${amount(entry.amountCents)}</p>${entry.questions.length ? `<p class="meta">${entry.questions.map(escape).join(' ')}</p>` : ''}</li>`).join('')}</ul>` }) }) : ''}</div><div class="refine-side">${surerCard(made, titles)}${coreButton}${card({ title: 'What you decide', body: terms })}</div></div>`;
}

/** The amount for the approved Stories, with a switch for every part, or what is still missing for one. */
export function estimatePage(model) {
  const { amount: view, amountError, refinement, side } = model;
  if (amountError) return callout({ tone: 'danger', title: 'Could not work out the amount', body: `<p>${escape(amountError)}</p>`, actions: button({ label: 'Try again', action: 'refine-reload' }) });
  if (!view) return skeleton({ rows: 4 });
  if (!view.ready) return notYet(view, refinement, model.admin);
  if (!view.mayEdit) return clientSide(view.offer, view.payback, refinement.language);
  return side === 'client' ? `<div class="refine-tools-end">${button({ label: 'Back to our own view', icon: 'back', action: 'estimate-side' })}${button({ label: 'Copy for the client', icon: 'copy', action: 'estimate-copy' })}</div>${clientSide(view.offer, view.payback, refinement.language)}` : agencySide(model);
}

/** An amount or a number of hours as somebody typed it, also with a decimal comma or thousands points. Null when empty, NaN when it is no number. */
export function typedNumber(text) {
  const plain = String(text ?? '').replace(/[€\s]/g, '');
  if (!plain) return null;
  const mark = /[.,](?=\d{1,2}$)/.exec(plain);
  const [whole, part = ''] = mark ? [plain.slice(0, mark.index), plain.slice(mark.index + 1)] : [plain];
  return /^\d{1,3}(?:[.,]?\d{3})*$|^\d+$/.test(whole) ? Number(`${whole.replace(/[.,]/g, '')}.${part || 0}`) : Number.NaN;
}

/** The client's side as a text to send. */
export function offerText(offer, language) {
  const { say, sum: total, takes, when } = inLanguage(language);
  const list = (title, entries) => entries.length ? `${title}:\n${entries.map(entry => `- ${entry}`).join('\n')}` : '';
  const costs = offer.amountCents ? `${offer.amountCents.low === offer.amountCents.high ? say.costs : say.expect} ${total(offer.amountCents)}.` : '';
  return `${[offer.name, [costs, offer.weeks ? `${takes(offer)}.` : ''].filter(Boolean).join(' '), list(say.buys, offer.parts.map(part => `${part.title}${part.from ? ` (${when(part)})` : ''}: ${part.outcome}`)), list(say.assumes, offer.assumes.map(entry => `${entry.ask} ${entry.answer}`)), list(say.open, offer.open), list(say.later, offer.later), list(say.out, offer.excludes), offer.amountCents ? say.ask : ''].filter(Boolean).join('\n\n')}\n`;
}
