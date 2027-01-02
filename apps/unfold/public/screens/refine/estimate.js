import { escape } from '../../core/dom.js';
import { badge, button, callout, cluster, emptyState, figures, filePick, page, partsBar, pinnedBar, row, rows, section, skeleton, stack, standing } from '../../core/ui.js';
import { decimal, listed, plural } from '../../core/format.js';
import { amount, hoursText } from '../../core/refine-money.js';
import { clientSide } from '../../core/refine-proposal.js';
import { day, fits, verdicts } from '../../core/refine-verdict.js';
import { contractNote } from './contract.js';
import { aroundSection, openSection, partsSection, risksSection, termsSection, timeSection } from './estimate-parts.js';
import { firstSteps } from './estimate-steps.js';
import { wordsOf } from './evidence.js';
import { wishesBesideAmount } from './wishes.js';

const months = ({ soonest, latest }) => soonest === latest ? plural(soonest, 'month') : `${soonest} to ${plural(latest, 'month')}`;
const range = ({ low, high }) => low === high ? amount(low) : `${amount(low)} to ${amount(high)}`;
const sum = offer => offer.amountCents ? range(offer.amountCents) : offer.open.length ? 'Waits for an answer' : 'Nothing chosen';
const endOf = ({ offer }) => offer.endsOn ? day(offer.endsOn) : offer.weeks ? plural(offer.weeks, 'week') : '';
/** The time to agree to before the last change. Weeks that only got a start, or lost it, are still the same time. */
const endBefore = (was, { offer }) => was && (Boolean(was.offer.endsOn) === Boolean(offer.endsOn) || was.offer.weeks !== offer.weeks) ? endOf(was) : '';

function notYet({ missing, waiting, mayEdit }, refinement, admin) {
  if (missing === 'stories') return emptyState({ icon: 'coins', title: 'No amount yet', body: `<p>An amount needs approved stories.${waiting ? ` ${plural(waiting, 'story waits', 'stories wait')} for you.` : ''}</p>`, actions: button({ label: 'Go to the stories', href: `#refine/${refinement.id}/stories` }) });
  return emptyState({ icon: 'coins', title: 'Unfold does not know yet how you estimate', body: `<p>${mayEdit ? 'The hours come from your own finished work, and the rate from you. Unfold never makes them up.' : 'Someone of the agency still has to set how it estimates.'}</p>${mayEdit && !admin ? '<p>An administrator sets this once.</p>' : ''}`, actions: admin ? filePick({ id: 'estimate-rules', label: 'Choose the file with finished work and your rate', variant: 'primary', accept: '.json,application/json' }) : '' });
}

const riskParts = [['expected', 'What we expect it to cost'], ['open', 'Answers that are still open'], ['unconfirmed', 'Hours no developer looked at'], ['rest', 'What can still turn out differently']];
const lowerFirst = text => text[0].toLowerCase() + text.slice(1);

/** Where the difference between what it is expected to cost and the amount to agree to comes from. */
function onTopText({ amountCents, parts }) {
  const reasons = riskParts.filter(([key]) => key !== 'expected' && parts[key] > 0).map(([, label]) => lowerFirst(label));
  return reasons.length ? ` The ${amount(amountCents - parts.expected)} on top of that is for ${listed(reasons)}.` : '';
}

function riskBar({ parts }, waiting, behind) {
  const about = { open: `${behind ? ' or changed' : ''}${waiting ? `, ${plural(waiting, 'story', 'stories')}` : ''}` };
  return partsBar(riskParts.map(([key, label]) => ({ label: `${label}${about[key] ?? ''}`, value: parts[key], text: amount(parts[key]) })), { label: 'What the amount is made of' });
}

const pastText = past => past ? `On ${past.within} of your ${plural(past.of, 'finished project')} this would have been enough.` : 'About eight in ten comparable projects are meant to stay inside it.';
const tenths = holds => holds < 0.05 ? 'fewer than 1 in 10' : holds > 0.95 ? 'more than 9 in 10' : `about ${Math.round(holds * 10)} in 10`;
/** How far the client's budget reaches. Few projects can be enough for both amounts, so it always says how much room the lower one gives up. */
function budgetText({ amountCents, holds, past }, safe) {
  if (!past) return `If you agree to ${amount(amountCents)}, ${tenths(holds)} comparable projects would cost less.`;
  const less = safe.amountCents - amountCents, of = !past.within ? 'none of them' : past.within === past.of ? `all ${past.of} of them` : `${past.within} of them`;
  return `With ${amount(amountCents)} it would have been enough on ${of}${less > 0 && past.within === safe.past?.within ? ' too' : ''}${less > 0 ? `, with ${amount(less)} less room for what turns out differently` : ''}.`;
}

const namesShown = 3;
/** How much of the work the agency finished before, because that is what the hours go by. */
function doneText({ often, of, seldom }, titles, words) {
  const named = seldom.slice(0, namesShown).map(id => `“${words(titles.get(id) ?? id)}”`);
  return `<p>For ${often} of the ${plural(of, 'story', 'stories')} you finished enough comparable work to go by.${named.length ? ` Not enough for ${listed([...named, ...(seldom.length > namesShown ? [`${seldom.length - namesShown} more`] : [])])}.` : ''}</p>`;
}

const wasNote = (before, now) => before && before !== now ? `Was <s>${escape(before)}</s>.` : '';
/** The amount and the time to agree to, with what they were before the last change. */
function amountFigures({ amount: view, was }) {
  const { estimate: made, offer, payback, rateCents } = view, { timeline } = made, now = sum(offer), end = endOf(view), named = isOne(offer);
  const money = offer.amountCents ? `Expected ${amount(made.amountCents.expected)}, at ${amount(rateCents)} an hour.${payback ? ` Earned back in ${months(payback)}.` : ''}` : '';
  const time = timeline ? `${timeline.endsOn ? `${plural(timeline.weeks, 'week')}. ` : ''}Expected ${timeline.expectedOn ? day(timeline.expectedOn) : plural(timeline.expectedWeeks, 'week')} at ${decimal(timeline.hoursPerWeek, 0)} building hours a week${timeline.paceBy === 'history' ? ', as earlier projects got' : ''}.` : '';
  return figures([
    { label: named ? 'The amount to agree to' : 'What it will probably cost', value: now, quiet: !offer.amountCents, meansHtml: `${wasNote(was && sum(was.offer), now)} ${money}` },
    timeline ? { label: 'The time to agree to', value: timeline.endsOn ? day(timeline.endsOn) : plural(timeline.weeks, 'week'), meansHtml: `${wasNote(endBefore(was, view), end)} ${time}` } : null,
  ], { label: 'What to agree to' });
}
const isOne = ({ amountCents }) => Boolean(amountCents) && amountCents.low === amountCents.high;
const badgesOf = (verdict, held) => [...verdict.map(({ tone, label }) => badge({ tone, label })), ...held.map(label => badge({ tone: 'success', label }))].join('');

/** The amount, the time and whether they hold, in one line that stays in view once the page is scrolled past them. */
function amountLine({ amount: view, was, barShown }) {
  const items = [[sum(view.offer), was && sum(was.offer)], [endOf(view), endBefore(was, view)]].filter(([value]) => value).map(([value, before]) => ({ value, was: before === value ? '' : before }));
  return pinnedBar({ id: 'estimate-bar', items, end: badgesOf(verdicts(view.estimate), fits(view.estimate)), covered: !barShown });
}

/** Whether a person can agree to this amount and this time, what that rests on, and what they can do with it. */
function decision(model, titles) {
  const { refinement, amount: view } = model, { estimate: made, offer, rateCents, contract } = view, { safe, timeline } = made;
  const [verdict, ...others] = verdicts(made), held = fits(made), may = Boolean(offer.amountCents && safe), risky = made.readiness.say === 'find_out_first';
  const actions = [
    may ? button({ label: contract.made ? 'Make the contract again' : 'Make the contract', icon: 'file', variant: contract.made ? 'secondary' : 'primary', action: 'contract-show' }) : '',
    button({ label: 'See what the client sees', icon: 'eye', action: 'estimate-side' }),
  ];
  const more = [button({ label: 'Copy for the client', icon: 'copy', variant: 'ghost', action: 'estimate-copy' }), may ? button({ label: isOne(offer) ? 'Give the client a range' : 'Give the client one amount', icon: 'coins', variant: 'ghost', action: 'estimate-as', data: { as: isOne(offer) ? 'range' : 'amount' } }) : ''];
  const covers = safe ? `<p>${risky ? `With every risk in it, it would be ${amount(safe.amountCents)}. ` : ''}That covers ${hoursText(safe.amountCents / rateCents)}, and we expect ${hoursText(made.hours.expected)}.${onTopText(safe)} ${pastText(safe.past)}${made.budget && made.budget.amountCents !== safe.amountCents ? ` ${budgetText(made.budget, safe)}` : ''}</p>` : '';
  return `<div id="estimate-verdict" tabindex="-1" aria-live="polite">${stack([
    standing({ head: verdict.label, tone: verdict.tone, icon: verdict.icon, actions, more, extra: others.length || held.length ? cluster(badgesOf(others, held)) : '' }),
    `<div id="estimate-figures">${amountFigures(model)}</div>`,
    safe ? riskBar(safe, made.open.length, made.attention.some(({ code }) => code === 'answer_changed')) : '',
    covers || made.done.of ? `<div class="prose">${covers}${made.done.of ? doneText(made.done, titles, wordsOf(refinement)) : ''}</div>` : '',
    timeline ? waysOut(timeline, new Map(refinement.epics.map(epic => [epic.id, epic.title]))) : '',
    contractNote(view),
  ], { gap: 'xl' })}</div>`;
}

/** The ways to still make a deadline the time to agree to is after, each to take with one press where a person can decide it here. */
function waysOut({ deadline, hoursPerWeek, paceBy }, titles) {
  if (deadline?.met !== false) return '';
  const { fits: before, hoursPerWeek: needed, startBy, on } = deadline, today = new Date().toISOString().slice(0, 10), earlier = paceBy === 'history' ? decimal(hoursPerWeek, 0) : '';
  const take = (label, field, value) => button({ label, size: 'sm', action: 'estimate-take', data: { field, value } });
  const ways = [
    needed ? row({ title: `${needed <= Number(earlier) ? `Keep ${needed} building hours free for it` : `Give it ${needed} building hours`} every week`, text: earlier ? `Earlier projects got about ${earlier}, and some of them fewer.` : '', controls: take(`Count on ${needed} hours a week`, 'hoursPerWeek', needed) }) : '',
    startBy > today ? row({ title: `Start by ${day(startBy)}`, controls: take(`Start on ${day(startBy)}`, 'startOn', startBy) }) : '',
    before.length ? row({ title: 'Do it in two steps', text: `Before that day: ${listed(before.map(id => titles.get(id) ?? ''))}. The rest after it.` }) : '',
  ].filter(Boolean);
  return ways.length ? section({ id: 'estimate-ways', title: `To make ${day(on)}`, level: 3, body: rows(ways, { framed: true }) }) : '';
}

function ownSide(model) {
  const titles = new Map(model.refinement.stories.map(story => [story.id, story.title]));
  return page([amountLine(model), decision(model, titles), firstSteps(model, titles), partsSection(model), termsSection(model), wishesBesideAmount(model), timeSection(model), risksSection(model, titles), aroundSection(model), openSection(model)]);
}

const printed = (view, refinement, actions) => page([cluster(actions), clientSide(view.offer, view.payback, refinement.language)]);
const save = primary => button({ label: 'Save as PDF', icon: 'download', variant: primary ? 'primary' : 'secondary', action: 'estimate-print' });

/** What the client gets to read, with the ways to send it. */
function theirSide({ refinement, amount: view }) {
  const later = view.estimate.wishes?.some(price => !price.uncertain && price.byCents > 0 && refinement.wishes?.find(wish => wish.id === price.id)?.state === 'later'), shown = view.choices.laterPrices;
  return printed(view, refinement, [
    save(true), button({ label: 'Copy as text', icon: 'copy', action: 'estimate-copy' }), refinement.essence ? button({ label: 'Edit the summary', action: 'refine-summary' }) : '',
    shown || later ? button({ label: shown ? 'Hide what a later wish costs' : 'Show what a later wish costs', action: 'estimate-later-prices', data: { show: String(!shown) } }) : '',
    button({ label: 'Back to our own view', icon: 'back', variant: 'ghost', action: 'estimate-side' }),
  ]);
}

/** The fourth step: the amount and the time for the approved Stories, or what is still missing for them. */
export function estimatePage(model) {
  const { amount: view, amountError, refinement, side } = model;
  if (amountError) return callout({ tone: 'danger', title: 'Could not work out the amount', body: `<p>${escape(amountError)}</p>`, actions: button({ label: 'Try again', action: 'refine-reload' }) });
  if (!view) return skeleton({ rows: 4 });
  if (!view.ready) return notYet(view, refinement, model.admin);
  if (!view.mayEdit) return printed(view, refinement, save(false));
  return side === 'client' ? theirSide(model) : ownSide(model);
}
