import { escape } from './dom.js';
import { decimal, formatLocale, listed, plural } from './format.js';
import { badge, button, callout, card, disclosure, emptyState, section, skeleton } from './ui.js';

const amount = cents => new Intl.NumberFormat(formatLocale() === 'nl' ? 'nl-NL' : undefined, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(cents / 100);
const hoursText = hours => `${decimal(hours, hours < 10 ? 1 : 0)} h`;
const share = value => `${Math.round(value * 100)}%`;
const months = ({ soonest, latest }) => soonest === latest ? plural(soonest, 'month') : `${soonest} to ${plural(latest, 'month')}`;
const range = ({ low, high }) => `${amount(low)} to ${amount(high)}`;

const sum = offer => offer.amountCents ? range(offer.amountCents) : offer.open.length ? 'Waits for an answer' : 'Nothing chosen';

function notYet({ missing, waiting, mayEdit }, refinement, admin) {
  if (missing === 'stories') return emptyState({ icon: 'coins', title: 'No amount yet', body: `<p>An amount needs approved stories.${waiting ? ` ${plural(waiting, 'story waits', 'stories wait')} for you.` : ''}</p>`, actions: button({ label: 'Go to the stories', href: `#refine/${refinement.id}/stories` }) });
  return emptyState({ icon: 'coins', title: 'Unfold does not know yet how you estimate', body: `<p>${mayEdit ? 'The hours come from your own finished work, and the rate from you. Unfold never makes them up.' : 'Someone of the agency still has to set how it estimates.'}</p>${mayEdit && !admin ? '<p>An administrator sets this once.</p>' : ''}`, actions: admin ? '<label class="button primary refine-pick">Choose the file with finished work and your rate<input class="sr-only" id="estimate-rules" type="file" accept=".json,application/json"></label>' : '' });
}

function attentionText(entry, titles) {
  const names = ids => listed(ids.map(id => `“${titles.get(id) ?? id}”`));
  return {
    stories_waiting: () => `${plural(entry.count, 'story is', 'stories are')} not approved yet, so they are not in the amount.`,
    hours_not_confirmed: () => `Nobody confirmed the hours of ${entry.count} of ${plural(entry.of, 'story', 'stories')}. They come from comparable work.`,
    hours_outdated: () => `The text of ${names(entry.storyIds)} changed since somebody gave hours, so those no longer count.`,
    criteria_disagree: () => `The number of checks does not fit the hours of ${names(entry.storyIds)}. Look at ${entry.storyIds.length === 1 ? 'it' : 'them'} again.`,
    outside_system: () => `${names(entry.storyIds)} ${entry.storyIds.length === 1 ? 'names' : 'name'} an outside system but ${entry.storyIds.length === 1 ? 'counts' : 'count'} as ordinary work. Connecting to a system or writing to it usually takes longer, so check the kind.`,
    needs_dropped_story: () => `${names(entry.storyIds)} cannot work without something you left out.`,
    every_story_open: () => 'Every story waits for an answer, so there is no amount yet. Settle the questions first.',
    over_budget: () => `The expected amount is ${amount(entry.byCents)} above the budget.`,
  }[entry.code]?.() ?? '';
}

const plainList = (title, entries) => entries.length ? `<div class="refine-part"><h4>${title}</h4><ul>${entries.map(entry => `<li>${entry}</li>`).join('')}</ul></div>` : '';

/** What the client sees: the range, what it buys, what it goes by and what is not in it. */
function clientSide(offer, payback, language) {
  return `<div class="estimate-client" lang="${escape(language)}"><p class="estimate-amount">${sum(offer)}</p>${payback ? `<p class="meta">Earned back in ${months(payback)}, from what the client said it is worth.</p>` : ''}<ul class="refine-points">${offer.parts.map(part => `<li><p><strong>${escape(part.title)}</strong> ${escape(part.outcome)}</p></li>`).join('')}</ul>${plainList('Goes by', offer.assumes.map(entry => `${escape(entry.ask)} <strong>${escape(entry.answer)}</strong>`))}${plainList('Still open, and can move the amount', offer.open.map(escape))}${plainList('Not included', offer.excludes.map(escape))}</div>`;
}

const toggle = ({ on, label, action, data }) => `<button type="button" role="switch" class="estimate-switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${escape(label)}" data-action="${action}" data-id="${escape(data)}"><span></span></button>`;

function storyRow(story, made, { choices, rateCents }, open) {
  const off = choices.dropped.includes(story.id);
  const own = made.stories.find(entry => entry.storyId === story.id);
  const why = own ? disclosure({ id: `why-${story.id}`, plain: true, open: open.has(`why-${story.id}`), summary: 'Why', body: `<p>${own.basis === 'person' ? `${escape(own.givenBy)} gave these hours, set right for how such hours turned out before.` : own.pieces ? `The average of ${plural(own.pieces, 'finished piece')} of this kind, set right for the size.` : 'There is no finished work of this kind, so this is the average of all work.'} Between ${hoursText(own.hours.low)} and ${hoursText(own.hours.high)}.</p>${own.comparables.length ? `<ul>${own.comparables.map(entry => `<li>${escape(entry.title)} <span class="meta">expected ${hoursText(entry.estimated)}, took ${hoursText(entry.spent)}</span></li>`).join('')}</ul>` : ''}<form data-form="estimate-hours" class="refine-own"><input type="hidden" name="id" value="${story.id}"><label for="hours-${story.id}">Your hours</label><input id="hours-${story.id}" name="hours" inputmode="decimal" size="5" value="${choices.given[story.id] ? escape(String(choices.given[story.id].hours)) : ''}">${button({ label: 'Use these', size: 'sm', type: 'submit' })}</form>` }) : '';
  return `<li class="${off ? 'off' : ''}">${toggle({ on: !off, label: `${story.title} in the amount`, action: 'estimate-story', data: story.id })}<div class="estimate-story"><p>${escape(story.title)}</p>${why}</div><span class="estimate-hours">${off ? 'Left out' : own ? `${hoursText(own.hours.expected)}${made.open.some(entry => entry.storyId === story.id) ? ' <span class="meta">waits</span>' : ''} <span class="meta">${amount(own.hours.expected * rateCents)}</span>` : ''}</span></li>`;
}

function epicItem(epic, stories, model) {
  const { estimate: made, choices } = model.amount;
  const choice = made.epics.find(entry => entry.epicId === epic.id);
  const on = stories.some(story => !choices.dropped.includes(story.id));
  const titles = new Map(model.refinement.stories.map(story => [story.id, story.title]));
  return `<li class="estimate-epic${on ? '' : ' off'}">${toggle({ on, label: `${epic.title} in the amount`, action: 'estimate-epic', data: epic.id })}<details id="estimate-${epic.id}"${model.open.has(`estimate-${epic.id}`) ? ' open' : ''}><summary><span class="estimate-epic-title">${escape(epic.title)}</span><span class="estimate-epic-amount">${choice ? `${amount(choice.amountCents)} <span class="meta">${share(choice.share)}</span>` : on ? badge({ tone: 'attention', label: 'Waits for an answer' }) : 'Left out'}</span>${choice ? `<span class="estimate-share" aria-hidden="true"><svg viewBox="0 0 100 4" preserveAspectRatio="none"><rect width="${Math.max(0.5, choice.share * 100).toFixed(1)}" height="4" rx="1"/></svg></span>` : ''}</summary><p class="meta">${escape(epic.outcome)}${choice?.neededBy.length ? ` Also needed by ${escape(listed(choice.neededBy.map(id => titles.get(id)).filter(Boolean)))}.` : ''}</p><ul class="estimate-stories">${stories.map(story => storyRow(story, made, model.amount, model.open)).join('')}</ul></details></li>`;
}

function narrowerCard({ questions, confirm }, titles) {
  const quoted = ids => listed(ids.map(id => `“${titles.get(id) ?? id}”`));
  const entries = [
    ...questions.map((entry, index) => `<li><p><strong>${escape(entry.ask)}</strong></p><p class="meta">${index ? 'After that, an answer' : 'An answer'} brings low and high about ${amount(entry.byCents)} closer, if the work stays the same.</p></li>`),
    ...(confirm ? [`<li><p><strong>Have a developer confirm the hours of ${escape(quoted(confirm.storyIds))}</strong></p><p class="meta">Together that brings low and high about ${amount(confirm.byCents)} closer, if the hours stay the same.</p></li>`] : []),
  ];
  return entries.length ? card({ title: 'Make the range smaller', body: `<ol class="refine-points">${entries.join('')}</ol>` }) : '';
}

const euros = cents => cents === null ? '' : String(cents / 100);

function agencySide(model) {
  const { refinement, amount: view } = model;
  const { estimate: made, offer, payback, choices, proof } = view;
  const titles = new Map(refinement.stories.map(story => [story.id, story.title]));
  const approved = refinement.stories.filter(story => story.state === 'approved');
  const notes = made.attention.map(entry => attentionText(entry, titles)).filter(Boolean);
  const coreButton = made.core && !choices.dropped.length ? callout({ tone: 'neutral', icon: 'coins', title: `The smallest version that works: ${amount(made.core.amountCents.low)} to ${amount(made.core.amountCents.high)}`, body: `<p>${plural(made.core.storyIds.length, 'story', 'stories')} instead of ${approved.length}, only what the goal cannot do without.</p>`, actions: button({ label: 'Show that version', size: 'sm', action: 'estimate-core' }) }) : choices.dropped.length ? callout({ tone: 'neutral', title: `${plural(choices.dropped.length, 'story is', 'stories are')} left out of this amount`, actions: button({ label: 'Put everything back', size: 'sm', action: 'estimate-all' }) }) : '';
  const measured = proof?.byHistory.tries ? `Tried on ${plural(proof.byHistory.tries, 'group')} of your finished work it had not seen: ${proof.byHistory.inside} ended inside the range.` : 'The range is meant to hold eight in ten comparable projects.';
  const total = `<div class="estimate-total" aria-live="polite"><p class="estimate-amount">${sum(offer)}</p>${offer.amountCents ? `<p>Expected ${amount(made.amountCents.expected)} <span class="meta">${hoursText(made.hours.expected)} at ${amount(view.rateCents)} an hour${payback ? ` · earned back in ${months(payback)}` : ''}</span></p>` : ''}<p class="meta">${escape(measured)}</p><div class="refine-tools-end">${button({ label: 'See what the client sees', icon: 'eye', action: 'estimate-side' })}${button({ label: 'Copy for the client', icon: 'copy', action: 'estimate-copy' })}</div></div>`;
  const epics = refinement.epics.map(epic => epicItem(epic, approved.filter(story => story.epicId === epic.id), model)).filter((_, index) => approved.some(story => story.epicId === refinement.epics[index].id)).join('');
  const extra = `<ul class="estimate-extra">${made.surcharges.map(entry => `<li><span>${escape(entry.name)}</span><span>${hoursText(entry.hours)} <span class="meta">${amount(entry.hours * view.rateCents)}</span></span></li>`).join('')}</ul>`;
  const terms = `<form data-form="estimate-terms" class="refine-details"><fieldset><div class="field"><label class="field-label" for="estimate-budget">Budget of the client</label><input id="estimate-budget" name="budgetCents" inputmode="decimal" placeholder="Not known" value="${euros(choices.budgetCents)}"></div><div class="field"><label class="field-label" for="estimate-worth">Worth to the client per year, as they said</label><input id="estimate-worth" name="yearlyWorthCents" inputmode="decimal" placeholder="Not asked yet" value="${euros(choices.yearlyWorthCents)}"></div><div class="field"><label class="field-label" for="estimate-rate">Rate per hour</label><input id="estimate-rate" name="rateCents" inputmode="decimal" value="${euros(view.rateCents)}"></div><div class="field"><label class="field-label" for="estimate-excludes">Not included, one per line</label><textarea id="estimate-excludes" name="excludes" rows="3">${escape(made.excludes.join('\n'))}</textarea></div></fieldset></form>`;
  return `${total}${notes.length ? callout({ tone: 'attention', title: 'Look at this before it goes out', body: `<ul class="refine-gaps">${notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` }) : ''}<div class="refine-columns"><div class="refine-main">${section({ id: 'estimate-parts', title: 'What it buys', description: 'Switch a part off and the amount follows.', body: `<ul class="estimate-epics" lang="${escape(refinement.language)}">${epics}</ul>` })}${made.surcharges.length ? section({ id: 'estimate-around', title: 'Around the building', body: extra }) : ''}${made.open.length ? section({ id: 'estimate-open', title: 'Waits for an answer', description: 'Not in the expected amount, but in the high one.', body: `<ul class="refine-points" lang="${escape(refinement.language)}">${made.open.map(entry => `<li><p><strong>${escape(entry.title)}</strong> ${amount(entry.amountCents)}</p>${entry.questions.length ? `<p class="meta">${entry.questions.map(escape).join(' ')}</p>` : ''}</li>`).join('')}</ul>` }) : ''}</div><div class="refine-side">${narrowerCard(made.narrows, titles)}${coreButton}${card({ title: 'What you decide', body: terms })}</div></div>`;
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

const words = {
  nl: { expect: 'Wij verwachten', to: 'tot', buys: 'Daarvoor krijgt u', assumes: 'Waar wij van uitgaan', open: 'Nog open, en van invloed op het bedrag', out: 'Niet inbegrepen', ask: 'Wat vindt u daarvan?' },
  en: { expect: 'We expect', to: 'to', buys: 'For that you get', assumes: 'What we go by', open: 'Still open, and able to move the amount', out: 'Not included', ask: 'What do you think?' },
};
/** The client's side as a text to send. */
export function offerText(offer, language) {
  const say = words[language] ?? words.en;
  const money = cents => new Intl.NumberFormat(language === 'nl' ? 'nl-NL' : 'en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(cents / 100);
  const list = (title, entries) => entries.length ? `${title}:\n${entries.map(entry => `- ${entry}`).join('\n')}` : '';
  return `${[offer.name, offer.amountCents ? `${say.expect} ${money(offer.amountCents.low)} ${say.to} ${money(offer.amountCents.high)}.` : '', list(say.buys, offer.parts.map(part => `${part.title}: ${part.outcome}`)), list(say.assumes, offer.assumes.map(entry => `${entry.ask} ${entry.answer}`)), list(say.open, offer.open), list(say.out, offer.excludes), offer.amountCents ? say.ask : ''].filter(Boolean).join('\n\n')}\n`;
}
